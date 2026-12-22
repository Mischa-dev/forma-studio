import { FFT } from '../parts/fft'
import { listenRate } from './pitches'

// Follow the beat with Ellis's method: measure how suddenly sound starts, find
// the pulse that repeats, then choose the run of beats that lands on the most
// starts while keeping even steps.
const size = 512,
  hop = 110
const second = listenRate / hop
export type Onsets = { all: Float32Array; low: Float32Array }

export function onsets(x: Float32Array): Onsets {
  const fft = new FFT(size),
    re = new Float64Array(size),
    im = new Float64Array(size)
  const count = Math.ceil(x.length / hop)
  const all = new Float32Array(count),
    low = new Float32Array(count)
  const edges = [1, 3, 5, 7, 10, 14, 19, 26, 35, 47, 63, 84, 112, 150, 200, 256]
  let before = new Float32Array(edges.length - 1)
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < size; i++) {
      re[i] = (x[f * hop + i - size / 2] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
      im[i] = 0
    }
    fft.run(re, im)
    const now = new Float32Array(before.length)
    for (let b = 0; b < now.length; b++) {
      let sum = 0
      for (let k = edges[b]; k < edges[b + 1]; k++) sum += re[k] ** 2 + im[k] ** 2
      now[b] = Math.log10(1e-3 + sum / (edges[b + 1] - edges[b]))
      const rise = f ? Math.max(0, now[b] - before[b]) : 0
      all[f] += rise
      if (b < 3) low[f] += rise
    }
    before = now
  }
  // Compare each start with its surroundings, so quiet passages count too.
  const mean = all.reduce((a, b) => a + b, 0) / Math.max(1, count)
  const local = new Float32Array(count)
  const reach = Math.round(second * 1.5)
  let sum = 0
  for (let i = -reach; i < count; i++) {
    sum += (all[i + reach] ?? 0) - (all[i - reach - 1] ?? 0)
    if (i >= 0) local[i] = sum / (2 * reach + 1)
  }
  return { all: all.map((v, i) => Math.max(0, v - local[i]) / (local[i] + 0.3 * mean + 1e-6)), low }
}

export type Pulse = { bpm: number; clear: number }
/** The speed people would tap along at. */
export function pulse({ all }: Onsets): Pulse {
  const longest = Math.min(all.length - 1, Math.ceil(second * 6))
  const match = new Float32Array(longest + 1)
  let power = 1e-9
  for (const v of all) power += v * v
  for (let lag = 1; lag <= longest; lag++) {
    let sum = 0
    for (let i = lag; i < all.length; i++) sum += all[i] * all[i - lag]
    match[lag] = (sum / power) * (all.length / (all.length - lag))
  }
  const at = (lag: number) => {
    const k = Math.round(lag)
    return Math.max(match[k - 1] ?? 0, match[k] ?? 0, match[k + 1] ?? 0)
  }
  let best = 0,
    score = 0
  for (let bpm = 50; bpm <= 210; bpm += 0.25) {
    const lag = (60 * second) / bpm
    // Going one and a half times too slow is the easy mistake. It gives itself
    // away by a pulse at two thirds of the step.
    const strength =
      at(lag) + 0.4 * at(2 * lag) + 0.7 * at(4 * lag) - 0.6 * at((lag * 2) / 3) - 0.3 * at((lag * 4) / 3)
    const value = strength * Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.6) ** 2)
    if (value > score) {
      score = value
      best = bpm
    }
  }
  // With nothing to go on, any ordinary speed will do.
  return { bpm: best || 120, clear: best ? at((60 * second) / best) : 0 }
}

/** The time of every beat in seconds, near the given speed. */
export function follow({ all, low }: Onsets, bpm: number): number[] {
  const gap = (60 * second) / bpm
  const smooth = new Float32Array(all.length)
  for (let i = 0; i < all.length; i++)
    for (let j = -4; j <= 4; j++) smooth[i] += (all[i + j] ?? 0) * Math.exp(-0.5 * (j / 1.6) ** 2)
  let power = 0
  for (const v of smooth) power += v * v
  const level = Math.sqrt(power / Math.max(1, smooth.length)) || 1
  const total = new Float32Array(all.length),
    back = new Int32Array(all.length).fill(-1)
  const from = Math.round(gap / 2),
    to = Math.round(gap * 2)
  const cost = Float32Array.from({ length: to + 1 }, (_, i) => (i ? -400 * Math.log(i / gap) ** 2 : 0))
  for (let i = 0; i < all.length; i++) {
    let best = 0
    for (let d = from; d <= to && d <= i; d++) {
      const value = total[i - d] + cost[d]
      if (value > best) {
        best = value
        back[i] = i - d
      }
    }
    total[i] = smooth[i] / level + best
  }
  let end = all.length - 1
  for (let i = Math.max(0, Math.floor(all.length - gap)); i < all.length; i++)
    if (total[i] > total[end]) end = i
  const beats: number[] = []
  for (let i = end; i >= 0; i = back[i]) beats.unshift(i / second)
  // Offbeat hats can be busier than the beat itself. The low drums know better.
  const strength = (shift: number) =>
    beats.reduce((sum, b, i) => {
      const next = beats[i + 1] ?? b + (b - (beats[i - 1] ?? b))
      return sum + lowAt({ low }, b + (next - b) * shift)
    }, 0)
  if (strength(0.5) > 1.5 * strength(0))
    for (let i = 0; i < beats.length; i++) beats[i] += ((beats[i + 1] ?? beats[i] + 60 / bpm) - beats[i]) / 2
  // Fill the quiet at either end, so every moment belongs to a beat.
  const step = 60 / bpm,
    length = all.length / second
  while (beats.length && beats[0] - step > -0.05) beats.unshift(Math.max(0, beats[0] - step))
  while (beats.length && beats.at(-1)! + step < length) beats.push(beats.at(-1)! + step)
  return beats
}

export type Run = { beat: number; at: number; bpm: number }
function fit(beats: number[], from: number, to: number) {
  const n = to - from + 1,
    middle = (from + to) / 2
  let mean = 0,
    xy = 0,
    xx = 0
  for (let i = from; i <= to; i++) mean += beats[i] / n
  for (let i = from; i <= to; i++) {
    xy += (i - middle) * (beats[i] - mean)
    xx += (i - middle) ** 2
  }
  const slope = xy / xx
  return { slope, at: mean - slope * (middle - from) }
}
/** Describe the beats with as few speeds as possible. A steady song has one. */
export function speeds(beats: number[], slack = 0.045): Run[] {
  if (beats.length < 3) return []
  const whole = fit(beats, 0, beats.length - 1)
  const off = beats.filter((b, i) => Math.abs(b - whole.at - whole.slope * i) > slack).length
  if (off < beats.length * 0.06) return [{ beat: 0, at: whole.at, bpm: 60 / whole.slope }]
  const runs: Run[] = []
  for (let first = 0; first < beats.length - 1;) {
    // Grow each run for as long as one straight line passes near every beat.
    let last = first + 1,
      low = -Infinity,
      high = Infinity
    for (let i = last; i < beats.length; i++) {
      const rise = beats[i] - beats[first],
        n = i - first
      low = Math.max(low, (rise - slack) / n)
      high = Math.min(high, (rise + slack) / n)
      if (low > high) break
      last = i
    }
    // End on a real beat, so the next run starts in the right place.
    runs.push({ beat: first, at: beats[first], bpm: (60 * (last - first)) / (beats[last] - beats[first]) })
    first = last
  }
  return runs
}
/** Beat strength in the low notes, where a bar usually begins. */
export function lowAt({ low }: Pick<Onsets, 'low'>, seconds: number) {
  const i = Math.round(seconds * second)
  let best = 0
  for (let k = i - 5; k <= i + 5; k++) best = Math.max(best, low[k] ?? 0)
  return best
}
