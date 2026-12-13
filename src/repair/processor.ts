import { Transform } from './fft'
import { separate } from './separate'
import type { Repair, Channel } from './model'

export type Audio = Float32Array[]
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const db = (value: number) => 10 ** (value * 0.05)
const ramp = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1))

export function channelsFor(data: Audio, mode: Channel) {
  if (data.length < 2 || mode === 'Stereo') return data
  if (mode === 'Right') return [data[1]]
  if (mode === 'Left') return [data[0]]
  const side = mode === 'Side' ? -1 : 1
  const out = new Float32Array(data[0].length)
  for (let k = 0; k < out.length; k++) out[k] = (data[0][k] + side * data[1][k]) * 0.5
  return [out]
}
function weights(spec: Repair, n: number, rate: number) {
  const h = rate / n,
    top = rate / 2
  return Float64Array.from({ length: n / 2 + 1 }, (_, i) => {
    const hz = i * h
    if (spec.kind === 'Rumble') {
      const cutoff = clamp(spec.sensitivity, 30, 350)
      return 1 - ramp((hz - cutoff * 0.65) / (cutoff * 0.6))
    }
    if (spec.low === 0 && spec.high >= top) return 1
    const a = Math.min(Math.max(h * 1.8, spec.low * 0.12), (spec.high - spec.low) * 0.3)
    const b = Math.min(Math.max(h * 1.8, spec.high * 0.12), (spec.high - spec.low) * 0.3)
    return (
      (spec.low > 0 ? ramp((hz - spec.low + a * 0.65) / a) : 1) *
      (spec.high < top ? ramp((spec.high - hz + b * 0.65) / b) : 1)
    )
  })
}
// An explicit noise print averages the selected room tone. Without one,
// estimate the spectral floor separately for each bin over the target.
function profile(raw: Float32Array, rate: number, spec: Repair, fft: Transform) {
  const [from, to] = spec.profile || [spec.from, spec.to],
    n = fft.size
  const a = clamp(Math.round(from * rate), 0, raw.length - 1),
    b = clamp(Math.round(to * rate), a + 1, raw.length)
  const count = clamp(Math.floor((b - a) / (n / 3)), 1, 112)
  const rows = Array.from({ length: count }, (_, k) =>
    fft.read(raw, Math.floor(a + ((k + 0.5) * (b - a)) / count)).slice(),
  )
  const p = new Float64Array(n / 2 + 1)
  const values = new Float64Array(count)
  for (let i = 0; i < p.length; i++) {
    if (spec.profile) {
      for (const row of rows) p[i] += row[i] / count
    } else {
      for (let k = 0; k < count; k++) values[k] = rows[k][i]
      values.sort()
      p[i] = values[Math.floor(count * 0.22)] * 3.7
    }
  }
  return p
}
function spectral(raw: Float32Array, rate: number, from: number, to: number, spec: Repair) {
  const n = rate >= 32000 ? 2048 : 1024,
    hop = n / 4
  const fft = new Transform(n),
    shape = weights(spec, n, rate)
  const out = new Float32Array(to - from),
    temp = new Float64Array(n / 2 + 1)
  const before = spec.kind === 'Heal' ? fft.read(raw, Math.max(0, from - n / 2)).slice() : undefined
  const after = spec.kind === 'Heal' ? fft.read(raw, Math.min(raw.length - 1, to + n / 2)).slice() : undefined
  const noise = spec.kind === 'Denoise' ? profile(raw, rate, spec, fft) : undefined
  const strength = db(-clamp(Math.abs(spec.amount), 0, 80)),
    bias = 10 ** (clamp(spec.sensitivity, -20, 30) / 10)
  const gain = db(clamp(spec.amount, -96, 24))
  const memory = new Float64Array(n / 2 + 1)
  let first = true
  // Four overlapping Hann windows have a sum of squared weights of 1.5.
  // Render past the selection in both directions to reconstruct the edges.
  for (let center = from - hop; center < to + n / 2; center += hop) {
    const p = fft.read(raw, center)
    const t = ramp((center - from) / (to - from))
    let reduction = strength
    if (spec.kind === 'De-ess') {
      let sum = 1e-16
      for (let k = 1; k < p.length; k++) sum += p[k] * shape[k]
      const over = 10 * Math.log10(sum / 1.5) - spec.sensitivity
      reduction = db(-Math.min(Math.abs(spec.amount), Math.max(0, over) * 0.8))
    }
    for (let k = 0; k < p.length; k++) {
      let g = spec.kind === 'Gain' ? gain : reduction
      if (noise) {
        const ratio = clamp(1 - (noise[k] * bias) / Math.max(1e-14, p[k]), 0, 1)
        g = Math.max(strength, Math.sqrt(ratio))
        g = first ? g : memory[k] + (g - memory[k]) * (g > memory[k] ? 0.84 : 0.34)
        memory[k] = g
      } else if (before && after) {
        const target = before[k] * (1 - t) + after[k] * t
        const limit = Math.min(1, Math.sqrt(target / Math.max(1e-12, p[k])))
        g = 1 - (1 - limit) * clamp(spec.amount * 0.01, 0, 1)
      }
      temp[k] = g
    }
    first = false
    for (let k = 0; k < p.length; k++) {
      const g = noise
        ? (temp[Math.max(0, k - 1)] + temp[k] * 2 + temp[Math.min(p.length - 1, k + 1)]) * 0.25
        : temp[k]
      fft.gain(k, 1 + shape[k] * (g - 1))
    }
    fft.fft(true)
    const offset = center - n / 2 - from
    for (let k = Math.max(0, -offset); k < Math.min(n, out.length - offset); k++)
      out[k + offset] += (fft.real[k] * fft.hann[k]) / 1.5
  }
  return out
}
function hum(raw: Float32Array, rate: number, a: number, b: number, spec: Repair) {
  const lead = Math.max(0, a - Math.round(rate * 0.4)),
    skip = a - lead
  const values = raw.slice(lead, b)
  const fundamental = clamp(spec.sensitivity, 40, 72)
  const mix = 1 - db(-Math.abs(spec.amount))
  for (let harmonic = 1; harmonic <= 10 && fundamental * harmonic < rate * 0.48; harmonic++) {
    const omega = (2 * Math.PI * fundamental * harmonic) / rate
    const alpha = Math.sin(omega) / (2 * (harmonic < 3 ? 24 : 40)),
      b0 = 1 / (1 + alpha)
    const b1 = -2 * Math.cos(omega) * b0,
      a2 = (1 - alpha) * b0
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0
    for (let k = 0; k < values.length; k++) {
      const x = values[k]
      const y = b0 * (x + x2) + b1 * (x1 - y1) - a2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      values[k] += mix * (y - x)
    }
  }
  return values.subarray(skip)
}
function declick(data: Float32Array, rate: number, amount: number, sensitivity: number) {
  const out = data.slice(),
    radius = Math.max(8, Math.round(rate * 0.00075))
  const limit = clamp(18 - sensitivity * 0.15, 3, 18)
  const strength = clamp(amount * 0.01, 0, 1)
  const gap = (i: number) => Math.abs(data[i] - data[i - 1])
  const tolerance = db(-60)
  let floor = 0
  for (let k = 1; k <= Math.min(radius, data.length - 1); k++) floor += gap(k) / radius
  for (let i = radius + 1; i < data.length - 2 * radius; i++) {
    if (i > radius + 1) floor += (gap(i - 1) - gap(i - 1 - radius)) / radius
    const base = Math.max(tolerance, floor)
    if (gap(i) < limit * base || gap(i) < 0.006) continue
    let last = i,
      peak = gap(i)
    for (let j = 1; j <= radius; j++) {
      const edge = gap(i + j)
      if (edge > limit * base * 0.45 && (data[i] - data[i - 1]) * (data[i + j] - data[i + j - 1]) < 0) {
        last = i + j
        break
      }
      peak = Math.max(peak, edge)
    }
    if (last === i) continue
    const post = Math.abs(data[last + 1] - data[last])
    if (post > Math.max(3 * base, peak * 0.19)) continue
    for (let j = i; j < last; j++) {
      const t = (j - i + 1) / (last - i + 1)
      const interp = data[i - 1] + (data[last] - data[i - 1]) * t
      out[j] = data[j] + strength * (interp - data[j])
    }
  }
  return out
}
function processChannel(raw: Float32Array, rate: number, spec: Repair, a: number, b: number, peak: number) {
  const start = raw.subarray(a, b)
  switch (spec.kind) {
    case 'Tonal':
    case 'Transients':
      return separate(raw, rate, a, b, spec.kind === 'Tonal', spec.amount)
    case 'De-click':
      return declick(start, rate, spec.amount, spec.sensitivity)
    case 'De-hum':
      return hum(raw, rate, a, b, spec)
    case 'Normalize': {
      if (peak < 1e-8) return start
      const gain = Math.min(db(48), db(clamp(spec.amount, -30, 0)) / peak)
      return start.map((v) => v * gain)
    }
    case 'Fade in':
    case 'Fade out': {
      const up = spec.kind === 'Fade in'
      return start.map(
        (v, k) =>
          v *
          Math.pow(
            (up ? k : start.length - 1 - k) / Math.max(1, start.length - 1),
            clamp(spec.amount, 0.05, 6),
          ),
      )
    }
    case 'Invert':
      return start.map((v) => -v)
    case 'DC offset': {
      const mean = start.reduce((a, b) => a + b, 0) / start.length
      return start.map((v) => v - mean)
    }
    case 'Gain':
      if (spec.low <= 0 && spec.high >= rate / 2) {
        const gain = db(clamp(spec.amount, -96, 24))
        return start.map((v) => v * gain)
      }
  }
  return spectral(raw, rate, a, b, spec)
}
export function repairInPlace(samples: Audio, rate: number, steps: Repair[], status?: (n: number) => void) {
  const len = samples[0]?.length || 0
  for (const [n, step] of steps.entries()) {
    if (step.disabled) continue
    const a = clamp(Math.round(step.from * rate), 0, len),
      b = clamp(Math.round(step.to * rate), 0, len)
    if (b <= a) continue
    const mode = samples.length > 1 ? step.channel : 'Stereo'
    const input = channelsFor(samples, mode)
    let peak = 0
    if (step.kind === 'Normalize')
      for (const data of input) for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(data[j]))
    const margin = Math.min((b - a) * 0.5, step.edge * 0.001 * rate)
    for (const [ch, data] of input.entries()) {
      const adjusted = processChannel(data, rate, step, a, b, peak)
      const mid = mode === 'Mid' || mode === 'Side'
      const both = mode === 'Side' ? -1 : 1
      for (let j = a; j < b; j++) {
        const fade = margin
          ? ramp(Math.min(a === 0 ? margin : j - a, b === len ? margin : b - 1 - j) / margin)
          : 1
        const v = adjusted[j - a]
        const diff = fade * (clamp(v, -32, 32) - data[j])
        if (mid) {
          samples[0][j] += diff
          samples[1][j] += both * diff
        } else data[j] += diff
      }
      status?.((n + (ch + 1) / input.length) / steps.length)
    }
  }
  return samples
}
