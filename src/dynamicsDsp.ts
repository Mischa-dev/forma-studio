// The sums behind the compressor and limiter, free of Web Audio so tests can
// run them directly. Gain changes are worked out in decibels and shared by both
// channels, so a loud sound on one side never moves the stereo picture.

const toDb = 20 / Math.LN10
const fromDb = Math.LN10 / 20
/** Gain changes smaller than this become none at all, so untouched sound stays exactly as it was. */
const settled = 1e-4

/** A broken sample would otherwise silence everything after it. */
const sane = (v: number) => (v - v === 0 ? v : 0)

/** The largest of the last few values, without looking through them all each time. */
class Highest {
  private readonly at: Float64Array
  private readonly value: Float64Array
  private readonly mask: number
  private head = 0
  private tail = 0
  constructor(most: number) {
    const size = 2 ** Math.ceil(Math.log2(most + 2))
    this.mask = size - 1
    this.at = new Float64Array(size)
    this.value = new Float64Array(size)
  }
  push(v: number, n: number, span: number) {
    const { at, value, mask } = this
    while (this.tail > this.head && value[(this.tail - 1) & mask] <= v) this.tail--
    at[this.tail & mask] = n
    value[this.tail++ & mask] = v
    while (at[this.head & mask] <= n - span) this.head++
    return value[this.head & mask]
  }
}

export type Squeeze = {
  /** dB */
  threshold: number
  ratio: number
  /** Seconds to get 63% of the way to a new amount. */
  attack: number
  release: number
}
/** How far the curve rounds off around the threshold, in dB. */
export const knee = 4
/** Decibels taken off a steady sound this loud. */
export function reduction(level: number, threshold: number, ratio: number) {
  const over = level - threshold,
    slope = 1 - 1 / ratio
  if (over <= -knee / 2) return 0
  return slope * (over >= knee / 2 ? over : (over + knee / 2) ** 2 / (2 * knee))
}

export class Compressor {
  private readonly loudest: Highest
  private readonly longest: number
  private n = 0
  /** Decibels being taken off right now. */
  amount = 0
  constructor(private readonly rate: number) {
    this.longest = Math.round(rate * 0.0125)
    this.loudest = new Highest(this.longest)
  }
  process(input: Float32Array[], output: Float32Array[], set: Squeeze) {
    const { threshold, ratio } = set
    const a = input[0],
      b = input[1] ?? a
    const up = 1 - Math.exp(-1 / (Math.max(1e-5, set.attack) * this.rate)),
      down = 1 - Math.exp(-1 / (Math.max(1e-5, set.release) * this.rate))
    // A wave passes through zero twice a cycle without getting any quieter. Hold
    // its peak across half a low note, but never long enough to slow the release.
    const hold = Math.max(1, Math.min(this.longest, Math.round((set.release * this.rate) / 8)))
    const quiet = Math.exp((threshold - knee / 2) * fromDb)
    const left = output[0],
      right = output[1]
    let amount = this.amount
    for (let i = 0; i < left.length; i++) {
      const l = a ? sane(a[i]) : 0,
        r = b ? sane(b[i]) : 0
      const peak = this.loudest.push(Math.max(Math.abs(l), Math.abs(r)), this.n++, hold)
      const target = peak > quiet ? reduction(Math.log(peak) * toDb, threshold, ratio) : 0
      if (amount || target) {
        amount += (target - amount) * (target > amount ? up : down)
        if (!target && amount < settled) amount = 0
      }
      const gain = amount ? Math.exp(-amount * fromDb) : 1
      left[i] = l * gain
      if (right) right[i] = r * gain
    }
    this.amount = amount
  }
}

// Sound between two samples can rise above both. Eight points per sample find
// that peak to within a fifth of a decibel, right up to the top of hearing.
const phases = 8,
  reach = 24,
  taps = reach * 2
const between = Array.from({ length: phases - 1 }, (_, p) => {
  const shift = (p + 1) / phases
  const row = Float64Array.from({ length: taps }, (_, i) => {
    // Taps run from the oldest sample to the newest, around a point just after the middle one.
    const x = i - (reach - 1) - shift
    const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / reach)
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * window
  })
  const sum = row.reduce((s, v) => s + v, 0)
  return row.map((v) => v / sum)
})
const halfway = between[phases / 2 - 1]
/** The most a wave can rise between samples, whatever it is. */
const rise = Math.max(...between.map((row) => row.reduce((s, v) => s + Math.abs(v), 0)))
/** Gain that moves between samples can lift a peak by a hair, and no measurement finds every peak. */
const margin = 0.22

/** Samples the limiter needs to see a peak coming. */
export const lookahead = (rate: number) => Math.floor(rate * 0.006)

export class Limiter {
  private readonly delay: number
  private readonly span: number
  private readonly past: [Float32Array, Float32Array]
  private readonly mask: number
  private readonly deepest: Highest
  private readonly recent: Float64Array
  private sum = 0
  private busy = 0
  private held = 0
  private n = 0
  private lastPeak = 0
  amount = 0
  constructor(private readonly rate: number) {
    this.delay = lookahead(rate)
    // What's left after the samples the search between them needs.
    this.span = this.delay - reach - 1
    const size = 2 ** Math.ceil(Math.log2(this.delay + taps + 256))
    this.mask = size - 1
    // Everything is written twice, a ring apart, so any stretch can be read in one go.
    this.past = [new Float32Array(size * 2), new Float32Array(size * 2)]
    this.deepest = new Highest(this.span + 4)
    this.recent = new Float64Array(this.span)
  }
  private at(ring: Float32Array, first: number, row: Float64Array) {
    // Four running sums at once take less time than one.
    let a = 0,
      b = 0,
      c = 0,
      d = 0
    for (let i = 0; i < taps; i += 4) {
      const j = first + i
      a += row[i] * ring[j]
      b += row[i + 1] * ring[j + 1]
      c += row[i + 2] * ring[j + 2]
      d += row[i + 3] * ring[j + 3]
    }
    return Math.abs(a + b + c + d)
  }
  /** The peak of the wave from one sample to the next, if it might matter. */
  private highest(ring: Float32Array, n: number, limit: number) {
    const first = (n - taps + 1) & this.mask
    const here = first + reach - 1
    let top = Math.max(Math.abs(ring[here]), Math.abs(ring[here + 1]), this.at(ring, first, halfway))
    // No wave these samples can hold climbs more than 3 dB within a quarter of one.
    if (top > limit * 0.7)
      for (const row of between) if (row !== halfway) top = Math.max(top, this.at(ring, first, row))
    return top
  }
  /** Blocks are 128 samples, as Web Audio's are. */
  process(input: Float32Array[], output: Float32Array[], set: { ceiling: number; release: number }) {
    const { mask, span, delay, recent } = this
    const [pl, pr] = this.past
    const a = input[0],
      b = input[1] ?? a
    const left = output[0],
      right = output[1]
    const ceiling = set.ceiling - margin
    const top = Math.exp(ceiling * fromDb)
    const down = 1 - Math.exp(-1 / (Math.max(1e-5, set.release) * this.rate))
    // Most sound is nowhere near the ceiling and needs no closer look.
    let peak = 0
    const size = left.length
    for (let i = 0; i < size; i++) {
      const at = (this.n + i) & mask
      const l = (pl[at] = pl[at + mask + 1] = a ? sane(a[i]) : 0),
        r = (pr[at] = pr[at + mask + 1] = b ? sane(b[i]) : 0)
      peak = Math.max(peak, Math.abs(l), Math.abs(r))
    }
    const loud = Math.max(peak, this.lastPeak) * rise > top
    this.lastPeak = peak
    const mono = a === b
    for (let i = 0; i < size; i++) {
      const n = this.n++
      let over = 0
      if (loud) {
        const level = mono ? this.highest(pl, n, top) : Math.max(this.highest(pl, n, top), this.highest(pr, n, top))
        if (level > top) over = Math.log(level) * toDb - ceiling
      }
      const needed = this.deepest.push(over, n, span + 4)
      if (needed >= this.held) this.held = needed
      else {
        this.held += (needed - this.held) * down
        if (!needed && this.held < settled) this.held = 0
      }
      const slot = n % span
      if (recent[slot]) this.busy--
      if (this.held) this.busy++
      this.sum += this.held - recent[slot]
      recent[slot] = this.held
      if (!this.busy) this.sum = 0
      const gain = this.busy ? Math.exp((-this.sum / span) * fromDb) : 1
      const at = (n - delay) & mask
      // A stereo sound that has just ended leaves its last moments to one channel.
      left[i] = (right ? pl[at] : (pl[at] + pr[at]) / 2) * gain
      if (right) right[i] = pr[at] * gain
    }
    this.amount = this.busy ? this.sum / span : 0
  }
}
