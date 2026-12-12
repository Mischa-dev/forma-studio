import { clamp } from '../suite/model'
export type Span = { a: number; b: number }
export type Section = { a: number; b: number; words: number[] }

export function activity(samples: Float32Array, rate: number, gate = 0) {
  const size = Math.round(0.02 * rate)
  const energy: number[] = []
  for (let k = 0; k < samples.length; k += size) {
    const end = Math.min(k + size, samples.length)
    let power = 0,
      center = 0
    for (let n = k; n < end; n++) {
      const x = samples[n]
      center += x
      power += x * x
    }
    const count = end - k
    energy.push(10 * Math.log10(1e-10 + Math.max(0, power / count - (center / count) ** 2)))
  }
  const sorted = energy.slice().sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.15)] ?? -100
  const peak = sorted[Math.floor(sorted.length * 0.94)] ?? -100
  if (peak < -74) return []
  const threshold = gate || Math.max(-72, Math.min(peak - 5, Math.max(floor + 6, peak - 25)))
  const ranges: { a: number; b: number }[] = []
  for (const [n, value] of energy.entries()) {
    if (value < threshold) continue
    const a = (n * size) / rate,
      b = Math.min(samples.length, (n + 1) * size) / rate,
      prior = ranges.at(-1)
    if (prior && a - prior.b < 0.11) prior.b = b
    else ranges.push({ a, b })
  }
  return ranges.filter((v) => v.b - v.a >= 0.061)
}

export function fromPauses(blocks: Span[], groups: number[][]): Section[] {
  if (!blocks.length || !groups.length) return []
  // Count only voiced time for the rough map. A short extra cost for each
  // break draws cue boundaries toward pauses instead of across them.
  const spans = blocks.filter((q) => q.b > q.a).map((q) => ({ ...q, from: 0, to: 0 }))
  if (!spans.length) return []
  let length = 0
  for (const v of spans) {
    v.from = length
    length += v.b - v.a
    v.to = length
  }
  const frames = groups.map((g) => g.reduce((s, v) => s + Math.max(0.05, v), 0) || 1)
  const units = frames.reduce((a, b) => a + b, 0)
  const cuts = [0]
  let target = 0
  // Search local low-energy gaps around each target, scoring the two neighboring
  // line lengths and gap size. The strictly increasing map prevents crossing cues.
  for (let j = 0; j < groups.length - 1; j++) {
    const after = (frames[j + 1] * length) / units
    const before = (frames[j] * length) / units
    target += before
    const window = Math.min(0.6 * Math.min(before, after), 0.89)
    let best = target,
      bestScore = 0
    for (let k = 1; k < spans.length; k++) {
      const v = spans[k],
        gap = v.a - spans[k - 1].b
      const drift = Math.abs(v.from - target)
      if (drift > window || v.from <= cuts.at(-1)! + 0.05 || v.from >= target + after - 0.05) continue
      const score = 1.25 * Math.min(1, gap / 0.45) - Math.pow(drift / window, 1.3)
      if (score > bestScore) {
        bestScore = score
        best = v.from
      }
    }
    cuts.push(best)
  }
  cuts.push(length)
  const absolute = (n: number, last = false) => {
    let lo = 0,
      hi = spans.length - 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (spans[m].to < n + (last ? -1 : 1) * 1e-7) lo = m + 1
      else hi = m
    }
    const s = spans[lo]
    return clamp(n - s.from + s.a, s.a, s.b)
  }
  return groups.map((g, k) => {
    const from = cuts[k],
      to = cuts[k + 1],
      a = absolute(from),
      b = absolute(to, true)
    let point = 0
    const words = g.map((val) => {
      const u = absolute(from + (point * (to - from)) / frames[k])
      point += Math.max(0.05, val)
      return u
    })
    return { a, b, words }
  })
}
export function alignPCM(samples: Float32Array, rate: number, groups: number[][], gate = 0) {
  return fromPauses(activity(samples, rate, gate), groups)
}
