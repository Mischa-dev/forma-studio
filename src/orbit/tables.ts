import type { Wave } from './schema'

export const size = 1024
export const bandCount = 8
const tau = 2 * Math.PI
const limit = (n: number) => Math.max(-1, Math.min(1, n))
export type Tables = Float32Array[]
export type Bin = { cos: number; sin: number }
const empty = () => ({ cos: 0, sin: 0 })

/** One cycle is sufficient for its Fourier coefficients. The DC bin is
 * deliberately omitted so drawn waves don't shift the output off centre. */
export function analyze(samples: ArrayLike<number>, count = 32): Bin[] {
  const n = samples.length
  return Array.from({ length: count }, (_, i) => {
    const k = i + 1
    if (k >= n / 2) return empty()
    let cos = 0,
      sin = 0
    for (let j = 0; j < n; j++) {
      const phase = (tau * k * j) / n
      cos += samples[j] * Math.cos(phase)
      sin += samples[j] * Math.sin(phase)
    }
    return { cos: (cos * 2) / n, sin: (sin * 2) / n }
  })
}
export function synthesize(bins: Bin[], length: number) {
  const result = new Float32Array(length)
  for (let j = 0; j < length; j++) {
    const x = (tau * j) / length
    let value = 0
    for (let i = 0; i < bins.length; i++) {
      const { cos, sin } = bins[i]
      value += cos * Math.cos((i + 1) * x) + sin * Math.sin((i + 1) * x)
    }
    result[j] = value
  }
  return normalize(result)
}
export function normalize(samples: ArrayLike<number>) {
  const n = samples.length
  if (!n) return []
  let sum = 0
  for (let j = 0; j < n; j++) sum += samples[j]
  const bias = sum / n
  let peak = 0.00001
  for (let j = 0; j < n; j++) peak = Math.max(peak, Math.abs(samples[j] - bias))
  return Array.from(samples, (x) => limit((x - bias) / peak))
}
function strength(shape: Wave['shape'], h: number) {
  const ring = (center: number, width: number) => Math.exp(-0.5 * ((h - center) / width) ** 2)
  switch (shape) {
    case 'Saw':
      return 1 / h
    case 'Square':
      return h % 2 ? 1 / h : 0
    case 'Triangle':
      return h % 2 ? (h % 4 === 1 ? 1 : -1) / h ** 2 : 0
    case 'Pulse':
      return Math.sin(0.44 * h) / h
    case 'Fold':
      return [0, 0.89, 0.16, -0.64, 0.05, 0.41, 0, -0.23, 0, 0.15, 0, 0, 0, -0.12][h] || 0
    case 'Reed':
      return (h % 2 ? 1 : 0.18) * (1.6 * ring(1, 0.8) + 1 / h ** 0.74 + 0.51 * ring(6, 2) + 0.2 * ring(12, 2))
    case 'Organ':
      return [0, 1, 0.58, 0.39, 0.35, 0, 0.24, 0, 0.15, 0, 0, 0, 0.09][h] || 0
    case 'Vowel':
      return (
        (1.4 / h + 1.2 * ring(4, 0.7) + 0.9 * ring(7, 1) + 0.63 * ring(12, 1) + 0.42 * ring(17, 1.6)) /
        (1 + h * 0.12)
      )
    case 'Wire':
      return Math.sin(h * 1.37) * (0.3 * ring(8, 1.2) + 1 / h + 0.12 * ring(21, 2.5))
    case 'Chime':
      return h === 1
        ? 1
        : h === 4
          ? 0.56
          : h === 9
            ? 0.31
            : h === 14
              ? 0.28
              : h === 25
                ? 0.18
                : h === 36
                  ? 0.08
                  : 0
    case 'Glass':
      return h === 1 ? 1 : h === 3 ? 0.25 : h === 7 ? 0.21 : h === 13 ? 0.12 : h === 22 ? 0.12 : 0
    default:
      return h === 1 ? 1 : 0
  }
}
export function partials(w: Wave, count = 128): Bin[] {
  if (w.shape === 'Custom' && w.cycle) return analyze(w.cycle, count)
  return Array.from({ length: count }, (_, i) => ({ sin: strength(w.shape, i + 1), cos: 0 }))
}
const cache = new Map<string, Tables>()
export const waveSignature = (w: Wave) => (w.shape === 'Custom' ? JSON.stringify(w.cycle || []) : w.shape)
// Each successive table contains one additional octave. A reader only uses
// tables whose highest partial is below Nyquist for that note and FM depth.
export function tables(w: Wave) {
  const key = waveSignature(w)
  let result = cache.get(key)
  if (result) return result
  const bins = partials(w)
  result = []
  const sum = new Float32Array(size)
  for (let band = 0, bin = 0; band < bandCount; band++) {
    while (bin < 2 ** band) {
      const { sin, cos } = bins[bin++]
      if (!sin && !cos) continue
      const inc = (tau * bin) / size
      for (let j = 0; j < size; j++) sum[j] += sin * Math.sin(j * inc) + cos * Math.cos(j * inc)
    }
    const data = new Float32Array(size + 1)
    let max = 0.0001
    for (let j = 0; j < size; j++) max = Math.max(max, Math.abs(sum[j]))
    for (let j = 0; j < size; j++) data[j] = sum[j] / max
    data[size] = data[0]
    result.push(data)
  }
  cache.set(key, result)
  if (cache.size > 48) cache.delete(cache.keys().next().value!)
  return result
}
export function cycleOf(w: Wave, n = 128) {
  if (n === 128 && w.shape === 'Custom' && w.cycle) return w.cycle
  return synthesize(partials(w, Math.floor(n / 2) - 1), n)
}
export function tableFor(tables: Tables, hz: number, rate: number) {
  const octave = Math.floor(Math.log2((0.47 * rate) / Math.max(1, hz)))
  return tables[Math.max(0, Math.min(bandCount - 1, octave))]
}
export function sample(data: Float32Array, p: number) {
  const index = (p - Math.floor(p)) * size
  const i = Math.min(size - 1, index | 0)
  return data[i] + (data[i + 1] - data[i]) * (index - i)
}
export function preview(a: Wave, b: Wave, mix: number, n = 256) {
  const left = tables(a)[7],
    right = tables(b)[7]
  return Array.from(
    { length: n + 1 },
    (_, i) => sample(left, a.phase + i / n) * (1 - mix) + sample(right, b.phase + i / n) * mix,
  )
}
