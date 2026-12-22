import { notesSharp, rootOf, type Quality, type Symbol } from '../chords'
import { follow, lowAt, onsets, pulse, speeds, type Onsets, type Run } from './beats'
import { listenRate, notesBetween, pitchOf, slower, spectra, tuningOf, type Spectra } from './pitches'

export type Heard = Symbol & { from: number; to: number } // counted in beats
export type Listening = {
  /** Every beat, in seconds from the start of the recording. */
  beats: number[]
  runs: Run[]
  bpm: number
  /** Whether the pulse is plain enough to trust. */
  steady: boolean
  clear: number
  /** How many beats come before the first full bar. */
  pickup: number
  chords: Heard[]
  key: string
}
export type Ask = {
  /** Beats in a bar, in quarter notes. */
  bar: number
  /** Known beat times. Leave out to find the beat by ear. */
  grid?: number[]
  pickup?: number
  /** The speed to look near, when someone corrects it. */
  near?: number
}

const pc = (n: number) => ((n % 12) + 12) % 12
const kinds: [Quality, number[], number][] = [
  ['', [0, 4, 7], 0],
  ['m', [0, 3, 7], 0],
  ['7', [0, 4, 7, 10], 0.035],
  ['maj7', [0, 4, 7, 11], 0.035],
  ['m7', [0, 3, 7, 10], 0.03],
  ['maj9', [0, 4, 7, 11, 14], 0.06],
  ['m9', [0, 3, 7, 10, 14], 0.06],
  ['9', [0, 4, 7, 10, 14], 0.07],
  ['sus4', [0, 5, 7], 0.07],
  ['dim', [0, 3, 6], 0.06],
  ['m7b5', [0, 3, 6, 10], 0.07],
]
type State = { root: number; quality: Quality; tones: number[]; less: number; shape: Float32Array }
const states: State[] = Array.from({ length: 12 }, (_, root) =>
  kinds.map(([quality, tones, less]) => {
    const shape = new Float32Array(12)
    tones.forEach((t, i) => (shape[pc(root + t)] = i > 2 ? 0.75 : 1))
    const size = Math.hypot(...shape)
    return { root, quality, less, tones: tones.map((t) => pc(root + t)), shape: shape.map((v) => v / size) }
  }),
).flat()

const majorKey = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const minorKey = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
const like = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let ma = 0,
    mb = 0
  for (let i = 0; i < 12; i++) {
    ma += a[i] / 12
    mb += b[i] / 12
  }
  let ab = 0,
    aa = 1e-9,
    bb = 1e-9
  for (let i = 0; i < 12; i++) {
    ab += (a[i] - ma) * (b[i] - mb)
    aa += (a[i] - ma) ** 2
    bb += (b[i] - mb) ** 2
  }
  return ab / Math.sqrt(aa * bb)
}
/** The key whose scale and home note fit best. Chords count for more than passing notes. */
export function keyOf(chroma: Float32Array[], chords: Heard[]) {
  const sum = new Float32Array(12)
  for (const c of chroma) for (let i = 0; i < 12; i++) sum[i] += c[i]
  const most = Math.max(...sum, 1e-9)
  const total = Math.max(
    1,
    chords.reduce((n, c) => n + c.to - c.from, 0),
  )
  let best = { root: 0, minor: false },
    score = -Infinity
  for (let root = 0; root < 12; root++)
    for (const minor of [false, true]) {
      const profile = minor ? minorKey : majorKey
      let value = like(
        sum.map((v) => v / most),
        Array.from({ length: 12 }, (_, i) => profile[pc(i - root)]),
      )
      const home = (c?: Heard) => !!c && c.root === root && /^m(?!aj)/.test(c.quality) === minor
      value += 0.5 * (chords.filter(home).reduce((n, c) => n + c.to - c.from, 0) / total)
      value += (home(chords[0]) ? 0.08 : 0) + (home(chords.at(-1)) ? 0.1 : 0)
      if (value > score) {
        score = value
        best = { root, minor }
      }
    }
  const { root, minor } = best
  return notesSharp[root] + (minor ? ' minor' : ' major')
}

function scaleOf(key: string) {
  const root = rootOf(key)
  const steps = key.endsWith('minor') ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  return new Set(steps.map((n) => pc(root + n)))
}

export class Recording {
  private all: Spectra
  private low: Spectra
  private tuning: number
  private starts: Onsets
  readonly seconds: number
  /** `chords` and `bass` can be separate parts of a song. Drums, if any, only help find the beat. */
  constructor(rate: number, whole: Float32Array, chords = whole, bass = whole) {
    const slow = (x: Float32Array) =>
      rate === listenRate ? x : slower(x, Math.round(Math.log2(rate / listenRate)))
    const a = slow(whole),
      b = chords === whole ? a : slow(chords)
    this.seconds = whole.length / rate
    this.starts = onsets(a)
    this.all = spectra(b)
    this.low = bass === chords ? this.all : spectra(slow(bass))
    this.tuning = tuningOf(this.all)
  }
  private chroma(from: number, to: number) {
    const high = new Float32Array(12),
      low = new Float32Array(12)
    const notes = notesBetween(this.all, from, to, this.tuning)
    const under = this.low === this.all ? notes : notesBetween(this.low, from, to, this.tuning)
    for (let n = 0; n < notes.length; n++) {
      const p = pitchOf(n),
        // The middle of the piano holds the chord, the bottom holds the bass.
        upper = Math.min(1, Math.max(0, (p - 40) / 12)) * Math.min(1, Math.max(0, (97 - p) / 24)),
        lower = Math.min(1, Math.max(0, (57 - p) / 9)) * Math.min(1, Math.max(0, (p - 24) / 3))
      high[p % 12] += notes[n] * upper
      low[p % 12] += under[n] * lower
    }
    return { high, low }
  }
  listen(ask: Ask): Listening {
    const { starts } = this
    const heard = pulse(starts)
    const bpm = ask.near ?? heard.bpm
    const beats = ask.grid ?? follow(starts, bpm)
    const count = beats.length - 1
    const slices = Array.from({ length: Math.max(0, count) }, (_, i) => this.chroma(beats[i], beats[i + 1]))
    const loud = slices.map(({ high }) => Math.hypot(...high))
    const usual = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.7)] || 1
    const unit = slices.map(({ high }) => {
      // Quiet notes of a chord matter nearly as much as loud ones.
      const eased = high.map(Math.sqrt),
        size = Math.hypot(...eased) || 1
      return eased.map((v) => v / size)
    })
    const bar = Math.round(ask.bar),
      whole = Math.abs(bar - ask.bar) < 1e-6 && bar > 1
    let pickup = ask.pickup ?? 0
    if (ask.pickup === undefined && whole && count >= bar * 2) {
      // Bars usually start where the chord changes and the kick or bass lands.
      const score = new Float32Array(bar)
      const lows = beats.map((t) => lowAt(starts, t)),
        high = Math.max(...lows, 1e-9)
      const deep = slices.map(({ low }) => Math.hypot(...low)),
        usualLow = [...deep].sort((a, b) => a - b)[Math.floor(deep.length * 0.7)] || 1
      // Finished songs are usually cut to start on the bar.
      if (beats[0] < 0.1) score[0] += 0.25
      for (let i = 1; i < count; i++) {
        const now = unit[i].map((v, k) => v + (unit[i + 1]?.[k] ?? 0)),
          was = unit[i - 1].map((v, k) => v + (unit[i - 2]?.[k] ?? 0))
        const change = 1 - like(now, was)
        // With no bass playing there is nothing to compare but noise.
        const firm = Math.min(1, Math.max(deep[i], deep[i - 1]) / (usualLow * 0.3))
        const under = firm * (1 - like(slices[i].low, slices[i - 1].low))
        score[i % bar] += (change + 0.5 * under + 0.35 * (lows[i] / high)) / Math.ceil((count - 1) / bar)
      }
      pickup = score.indexOf(Math.max(...score))
    }
    const highs = slices.map((s) => s.high)
    const first = this.name(slices, unit, loud, usual, pickup, whole ? bar : 0)
    // Listen again knowing the key, which settles the close calls.
    const key = keyOf(highs, first)
    const chords = this.name(slices, unit, loud, usual, pickup, whole ? bar : 0, scaleOf(key))
    const runs = ask.grid ? [] : speeds(beats)
    const lengths = beats.slice(1).map((b, i) => b - beats[i])
    const middle = [...lengths].sort((a, b) => a - b)[lengths.length >> 1] || 0.5
    return {
      beats,
      runs,
      bpm: runs.length === 1 ? runs[0].bpm : 60 / middle,
      steady: runs.length === 1,
      clear: heard.clear,
      pickup,
      chords,
      key: keyOf(highs, chords),
    }
  }
  /** Choose the likeliest run of chords, knowing that they seldom change off the bar. */
  private name(
    slices: { high: Float32Array; low: Float32Array }[],
    unit: Float32Array[],
    loud: number[],
    usual: number,
    pickup: number,
    bar: number,
    scale?: Set<number>,
  ): Heard[] {
    const extra = states.map((s) => (scale && s.tones.every((t) => scale.has(t)) ? 0.1 : 0) - s.less)
    if (!slices.length) return []
    // A bass player leans on the root. The lowest note of one instrument often isn't it.
    const trust = this.low === this.all ? 0.2 : 0.35
    const fit = slices.map(({ low }, i) => {
      const under = Math.hypot(...low) || 1
      // The first bass note of a bar names the chord. Later ones may be passing by.
      const down = bar && (((i - pickup) % bar) + bar) % bar === 0 ? 3 : 1
      return states.map((s, n) => {
        let sum = extra[n]
        for (let k = 0; k < 12; k++) sum += unit[i][k] * s.shape[k]
        return (
          sum + trust * down * (low[s.root] / under) + 0.15 * ((low[s.tones[1]] + low[s.tones[2]]) / under)
        )
      })
    })
    const sharpness = 9
    let total = fit[0].map((v) => v * sharpness)
    const back: Uint16Array[] = []
    for (let i = 1; i < slices.length; i++) {
      const place = bar ? (((i - pickup) % bar) + bar) % bar : 0
      const change = !bar ? 3 : place === 0 ? 1.6 : bar % 2 === 0 && place === bar / 2 ? 2.6 : 4.6
      const top = total.indexOf(Math.max(...total)),
        from = new Uint16Array(states.length)
      total = total.map((v, s) => {
        const stay = v >= total[top] - change
        from[s] = stay ? s : top
        return (stay ? v : total[top] - change) + fit[i][s] * sharpness
      })
      back.push(from)
    }
    let s = total.indexOf(Math.max(...total))
    const path = [s]
    for (let i = back.length - 1; i >= 0; i--) path.unshift((s = back[i][s]))
    const chords: Heard[] = []
    for (let i = 0; i < path.length; i++) {
      // Leave silence unnamed.
      if (loud[i] < usual * 0.06) continue
      const last = chords.at(-1),
        { root, quality } = states[path[i]]
      if (last && last.to === i && last.root === root && last.quality === quality) last.to = i + 1
      else chords.push({ root, quality, from: i, to: i + 1 })
    }
    for (const c of chords) {
      const low = new Float32Array(12)
      for (let i = c.from; i < c.to; i++) for (let k = 0; k < 12; k++) low[k] += slices[i].low[k]
      const sum = low.reduce((a, b) => a + b, 0) || 1,
        bass = low.indexOf(Math.max(...low))
      const tones = states.find((x) => x.root === c.root && x.quality === c.quality)!.tones
      // Only when another chord note clearly holds up the bottom throughout.
      if (
        bass !== c.root &&
        tones.slice(1, 3).includes(bass) &&
        low[bass] > sum * 0.45 &&
        low[bass] > 2.5 * low[c.root]
      )
        c.bass = bass
    }
    return chords
  }
}
