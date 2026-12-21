import { waveRanges, waveSize } from './waves'

// The voice engine's sound code. It knows nothing about the page, the project
// or the audio graph: notes arrive as plain data and leave as samples. One
// loop plays every note on a track, so a note costs arithmetic and no nodes.

export const quantum = 128

/** A parameter's timeline in frames from the start of its voice. */
export type Curve = Float64Array // rows of [kind, frame, value, time constant]
export const Step = 0,
  Linear = 1,
  Exponential = 2,
  Approach = 3

export type Tone = {
  kind: 'tone'
  wave: number
  freq: number
  glide: number // starting pitch offset, as a ratio
  glideFrames: number
  gain: number
  decay: number // time constant in frames, or 0 to hold
  pan: number
  vibrato: number // Hz
  frames: number // when the tone has faded out
}
export type Burst = {
  kind: 'burst'
  buffer: number
  offset: number
  speed: number
  gain: number
  decay: number
  delay: number
  frames: number
  filter: Biquad
}
export type Sample = {
  kind: 'sample'
  buffer: number
  offset: number // in source frames
  speed: number // source frames per output frame
  loopStart: number
  loopEnd: number // 0 plays once
  filter?: Biquad
  fade?: Curve
}
export type Part = Tone | Burst | Sample
export type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number]
export type VoiceData = {
  id: number
  bus: number
  at: number
  end: number // frames from `at`
  bend: boolean
  parts: Part[]
  env: Curve
  pad?: { level: Curve; pan: number; choke: number }
}
export type Message =
  | { voices: VoiceData[] }
  | { release: number; bus: number; env: Curve; end: number }
  | { drop: number; from: number }
  | { close: number }
  | { buffer: number; channels: Float32Array[] | null }
  | { tables: Float32Array[] }

/** Follow a recorded timeline exactly as an AudioParam would. */
export class Follower {
  private i = -1
  private base: number
  private from = 0
  private correction = 0
  private correcting = 0
  value: number
  constructor(
    private curve: Curve,
    initial = 1,
  ) {
    this.base = this.value = initial
  }
  /** Swap the timeline mid-note, gliding over any jump that would click. */
  replace(curve: Curve, frame: number) {
    const before = this.at(frame)
    this.curve = curve
    this.i = -1
    this.base = 0
    this.from = 0
    this.correcting = 0
    this.correction = before - this.at(frame)
    this.correcting = quantum
  }
  private at(t: number) {
    const c = this.curve,
      count = c.length / 4
    while (this.i + 1 < count && c[(this.i + 1) * 4 + 1] <= t) {
      const row = ++this.i * 4
      if (c[row] === Approach) this.base = this.settle(row, c[row + 1])
      else this.base = c[row + 2]
      this.from = c[row + 1]
    }
    const next = (this.i + 1) * 4
    if (next < c.length) {
      const span = c[next + 1] - this.from,
        x = span > 0 ? (t - this.from) / span : 1
      if (c[next] === Linear) return this.base + (c[next + 2] - this.base) * x
      if (c[next] === Exponential) return this.base * (c[next + 2] / this.base) ** x
    }
    const row = this.i * 4
    if (this.i >= 0 && c[row] === Approach)
      return c[row + 2] + (this.base - c[row + 2]) * Math.exp((this.from - t) / c[row + 3])
    return this.base
  }
  // The level a new Approach starts from: wherever the previous row had got to.
  private settle(row: number, t: number) {
    const c = this.curve,
      prev = row - 4
    if (prev >= 0 && c[prev] === Approach)
      return c[prev + 2] + (this.base - c[prev + 2]) * Math.exp((this.from - t) / c[prev + 3])
    return this.base
  }
  /** Multiply `out` by the timeline, for output samples `lo` to `hi`. */
  apply(left: Float32Array, right: Float32Array, lo: number, hi: number, frame: number) {
    let n = lo
    while (n < hi) {
      const t = frame + n - lo
      let v = this.at(t)
      const c = this.curve,
        next = (this.i + 1) * 4,
        row = this.i * 4
      const corner = next < c.length ? c[next + 1] : Infinity
      const stop = Math.min(hi, n + Math.max(1, Math.ceil(corner - t)))
      let add = 0,
        mul = 1,
        goal = 0
      if (next < c.length && c[next] === Linear) add = (c[next + 2] - this.base) / (corner - this.from)
      else if (next < c.length && c[next] === Exponential)
        mul = (c[next + 2] / this.base) ** (1 / (corner - this.from))
      else if (row >= 0 && c[row] === Approach) {
        goal = c[row + 2]
        mul = Math.exp(-1 / c[row + 3])
        v -= goal
      }
      if (this.correcting > 0) {
        for (; n < stop; n++) {
          const fix = this.correcting > 0 ? (this.correction * this.correcting--) / quantum : 0
          left[n] *= v + goal + fix
          right[n] *= v + goal + fix
          v = v * mul + add
        }
      } else if (add === 0 && mul === 1) {
        const level = v + goal
        if (level !== 1)
          for (let i = n; i < stop; i++) {
            left[i] *= level
            right[i] *= level
          }
        n = stop
      } else
        for (; n < stop; n++) {
          left[n] *= v + goal
          right[n] *= v + goal
          v = v * mul + add
        }
      this.value = v + goal
    }
  }
}

const tau = 2 * Math.PI
class Oscillator {
  private phase = 0
  private lfo = 0
  private amp: number
  private readonly left: number
  private readonly right: number
  private readonly fall: number
  constructor(
    private p: Tone,
    private table: Float32Array,
    private rate: number,
  ) {
    this.amp = p.gain
    this.fall = p.decay ? Math.exp(-1 / p.decay) : 1
    const angle = ((p.pan + 1) * Math.PI) / 4
    this.left = p.pan ? Math.cos(angle) : 1
    this.right = p.pan ? Math.sin(angle) : 1
  }
  add(l: Float32Array, r: Float32Array, lo: number, hi: number, frame: number, bend: number) {
    const { p, table, rate } = this
    if (frame >= p.frames) return
    hi = Math.min(hi, lo + p.frames - frame)
    let cents = bend
    if (p.vibrato) {
      cents += 4 * Math.sin(tau * this.lfo)
      this.lfo = (this.lfo + (p.vibrato * (hi - lo)) / rate) % 1
    }
    const tune = cents ? 2 ** (cents / 1200) : 1
    let step = (p.freq * tune) / rate,
      turn = 1
    if (p.glide && frame < p.glideFrames) {
      const whole = 1 + p.glide
      step *= whole * whole ** (-frame / p.glideFrames)
      turn = whole ** (-1 / p.glideFrames)
    }
    // Mix the two neighbouring band-limited rows so a sweep never jumps.
    const row = waveSize + 1
    let near = 0,
      far = 0,
      blend = 0
    if (table.length > row) {
      const pitch = Math.min(waveRanges - 1, Math.max(0, 1 + 3 * Math.log2(Math.max(1e-9, step * waveSize))))
      const range = Math.floor(pitch)
      near = range * row
      far = Math.min(waveRanges - 1, range + 1) * row
      blend = pitch - range
    }
    let phase = this.phase,
      amp = this.amp
    const { left, right, fall } = this
    for (let n = lo; n < hi; n++) {
      const x = phase * waveSize,
        i = x | 0,
        f = x - i
      let v = table[near + i] + (table[near + i + 1] - table[near + i]) * f
      if (blend) {
        const w = table[far + i] + (table[far + i + 1] - table[far + i]) * f
        v += (w - v) * blend
      }
      v *= amp
      l[n] += v * left
      r[n] += v * right
      amp *= fall
      phase += step
      if (phase >= 1) phase -= phase | 0
      step *= turn
    }
    this.phase = phase
    this.amp = amp
  }
}

class Reader {
  private pos: number
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0
  private u1 = 0
  private u2 = 0
  private w1 = 0
  private w2 = 0
  private amp = 1
  private fade?: Follower
  done = false
  private readonly l = new Float32Array(quantum)
  private readonly r = new Float32Array(quantum)
  constructor(
    private p: Sample | Burst,
    private source: Float32Array[],
  ) {
    this.pos = p.offset
    if (p.kind === 'burst') this.amp = p.gain
    else if (p.fade) this.fade = new Follower(p.fade)
  }
  add(l: Float32Array, r: Float32Array, lo: number, hi: number, frame: number, bend: number) {
    if (this.done) return
    const { p, source } = this
    const burst = p.kind === 'burst' ? p : undefined
    if (burst) {
      if (frame >= burst.frames) {
        this.done = true
        return
      }
      hi = Math.min(hi, lo + burst.frames - frame)
      if (frame < burst.delay) lo += Math.min(hi - lo, burst.delay - frame)
    }
    const a = source[0],
      b = source.length > 1 ? source[1] : a,
      stereo = b !== a
    const loop = p.kind === 'sample' && p.loopEnd > 0 ? p.loopEnd : 0
    const start = p.kind === 'sample' ? p.loopStart : 0
    const step = p.speed * (bend ? 2 ** (bend / 1200) : 1)
    const last = a.length - 1
    const { l: x, r: y } = this
    let pos = this.pos,
      n = lo
    for (; n < hi; n++) {
      if (loop) while (pos >= loop) pos -= loop - start
      else if (pos > last) {
        this.done = true
        break
      }
      const i = pos | 0,
        f = pos - i
      // The sample after a loop's final one is its first.
      const j = loop && i + 1 >= loop ? start | 0 : i < last ? i + 1 : i
      x[n] = a[i] + (a[j] - a[i]) * f
      if (stereo) y[n] = b[i] + (b[j] - b[i]) * f
      pos += step
    }
    this.pos = pos
    hi = n
    if (p.filter) {
      const [b0, b1, b2, a1, a2] = p.filter
      let { x1, x2, y1, y2 } = this
      for (n = lo; n < hi; n++) {
        const v = x[n],
          o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2 = x1
        x1 = v
        y2 = y1
        y1 = o
        x[n] = o
      }
      this.x1 = x1
      this.x2 = x2
      this.y1 = y1
      this.y2 = y2
      if (stereo) {
        let { u1, u2, w1, w2 } = this
        for (n = lo; n < hi; n++) {
          const v = y[n],
            o = b0 * v + b1 * u1 + b2 * u2 - a1 * w1 - a2 * w2
          u2 = u1
          u1 = v
          w2 = w1
          w1 = o
          y[n] = o
        }
        this.u1 = u1
        this.u2 = u2
        this.w1 = w1
        this.w2 = w2
      }
    }
    const right = stereo ? y : x
    if (this.fade) this.fade.apply(x, stereo ? y : silent, lo, hi, frame)
    if (burst) {
      const fall = Math.exp(-1 / burst.decay)
      let amp = this.amp
      for (n = lo; n < hi; n++) {
        l[n] += x[n] * amp
        r[n] += x[n] * amp
        amp *= fall
      }
      this.amp = amp
    } else
      for (n = lo; n < hi; n++) {
        l[n] += x[n]
        r[n] += right[n]
      }
  }
}
const silent = new Float32Array(quantum)

class Voice {
  readonly env: Follower
  private level?: Follower
  private tones: Oscillator[] = []
  private readers: Reader[] = []
  private wide = false
  end: number
  private cut = Infinity
  private readonly fall: number
  private left = new Float32Array(quantum)
  private right = new Float32Array(quantum)
  constructor(
    readonly data: VoiceData,
    bank: Bank,
    rate: number,
  ) {
    this.end = data.end
    this.env = new Follower(data.env, 0)
    this.fall = Math.exp(-1 / (0.0015 * rate))
    if (data.pad) this.level = new Follower(data.pad.level)
    for (const p of data.parts) {
      if (p.kind === 'tone') {
        this.wide ||= p.pan !== 0
        this.tones.push(new Oscillator(p, bank.tables[p.wave], rate))
      } else {
        const source = bank.buffers.get(p.buffer)
        if (!source) continue
        this.wide ||= source.length > 1
        this.readers.push(new Reader(p, source))
      }
    }
  }
  choke(frame: number, fade: number) {
    if (this.cut <= frame) return
    this.cut = frame
    this.end = Math.min(this.end, frame - this.data.at + fade)
  }
  get choked() {
    return this.cut < Infinity
  }
  render(outL: Float32Array, outR: Float32Array | undefined, start: number, frame: number, bend: number) {
    const { data, left, right } = this
    const lo = Math.max(0, data.at - start)
    const hi = Math.min(quantum, data.at + this.end - start)
    if (hi <= lo) return
    left.fill(0, lo, hi)
    right.fill(0, lo, hi)
    if (!data.bend) bend = 0
    for (const tone of this.tones) tone.add(left, right, lo, hi, frame, bend)
    for (const reader of this.readers) reader.add(left, right, lo, hi, frame, bend)
    this.env.apply(left, right, lo, hi, frame)
    if (this.level) {
      this.level.apply(left, right, lo, hi, frame)
      const { pan } = data.pad!
      // Equal-power panning, with Web Audio's separate laws for one and two channels.
      if (!this.wide) {
        const l = Math.cos(((pan + 1) * Math.PI) / 4),
          r = Math.sin(((pan + 1) * Math.PI) / 4)
        for (let n = lo; n < hi; n++) {
          left[n] *= l
          right[n] *= r
        }
      } else if (pan) {
        const x = ((pan < 0 ? pan + 1 : pan) * Math.PI) / 2,
          c = Math.cos(x),
          s = Math.sin(x)
        for (let n = lo; n < hi; n++) {
          const l = left[n],
            r = right[n]
          left[n] = pan < 0 ? l + r * c : l * c
          right[n] = pan < 0 ? r * s : r + l * s
        }
      }
    }
    if (this.cut < start + hi) {
      let level = this.fall ** Math.max(0, start + lo - this.cut)
      for (let n = Math.max(lo, this.cut - start); n < hi; n++) {
        left[n] *= level
        right[n] *= level
        level *= this.fall
      }
    }
    if (outR)
      for (let n = lo; n < hi; n++) {
        outL[n] += left[n]
        outR[n] += right[n]
      }
    else if (this.wide || this.level) for (let n = lo; n < hi; n++) outL[n] += (left[n] + right[n]) / 2
    else for (let n = lo; n < hi; n++) outL[n] += left[n]
  }
}

/** Sounds and tables that every track's voices share. */
export class Bank {
  tables: Float32Array[] = []
  buffers = new Map<number, Float32Array[]>()
}

// More sounding notes than any arrangement needs. Past this the quietest one
// makes room, which is masked by everything louder.
export const maxVoices = 256

/** The notes of one track, waiting and playing. */
export class Bus {
  private waiting: VoiceData[] = []
  private cursor = 0
  voices: Voice[] = []
  constructor(
    private bank: Bank,
    private rate: number,
    private fleet: Set<Bus> = new Set(),
  ) {
    fleet.add(this)
  }
  add(v: VoiceData) {
    if (this.cursor > 256 && this.cursor * 2 > this.waiting.length) {
      this.waiting = this.waiting.slice(this.cursor)
      this.cursor = 0
    }
    let i = this.waiting.length
    while (i > this.cursor && this.waiting[i - 1].at > v.at) i--
    if (i === this.waiting.length) this.waiting.push(v)
    else this.waiting.splice(i, 0, v)
  }
  release(id: number, env: Curve, end: number, now: number) {
    for (const v of this.voices)
      if (v.data.id === id) {
        const frame = Math.max(0, now - v.data.at)
        v.env.replace(env, frame)
        v.end = Math.max(end, frame + quantum)
      }
    for (let i = this.cursor; i < this.waiting.length; i++)
      if (this.waiting[i].id === id) Object.assign(this.waiting[i], { env, end })
  }
  /** Forget notes that have not started by `from`, so edited ones replace them. */
  drop(from: number) {
    this.waiting = this.waiting.slice(this.cursor).filter((v) => v.at < from)
    this.cursor = 0
  }
  close() {
    this.waiting = []
    this.voices = []
    this.cursor = 0
    this.fleet.delete(this)
  }
  get idle() {
    return !this.voices.length && this.cursor === this.waiting.length
  }
  private makeRoom(start: number) {
    let total = 0
    for (const bus of this.fleet) total += bus.voices.length
    if (total < maxVoices) return
    let quietest: Voice | undefined
    const settled = start - this.rate * 0.05 // A new note is still fading in.
    for (const bus of this.fleet)
      for (const v of bus.voices)
        if (!v.choked && v.data.at < settled && (!quietest || v.env.value < quietest.env.value)) quietest = v
    quietest?.choke(start, Math.round(this.rate * 0.008))
  }
  /** Add one block to `out`. Returns whether it made any sound. */
  render(out: Float32Array[], start: number, bend: number) {
    while (this.cursor < this.waiting.length && this.waiting[this.cursor].at < start + quantum) {
      const data = this.waiting[this.cursor++]
      if (data.at < start) {
        // Arrived late, as every live key does. Start at the first moment possible.
        data.at = start
      }
      this.makeRoom(start)
      const group = data.pad?.choke
      if (group)
        for (const v of this.voices)
          if (v.data.pad?.choke === group) v.choke(data.at, Math.round(this.rate * 0.03))
      this.voices.push(new Voice(data, this.bank, this.rate))
    }
    if (!this.voices.length) return false
    let kept = 0
    for (const v of this.voices) {
      v.render(out[0], out[1], start, Math.max(0, start - v.data.at), bend)
      if (v.data.at + v.end > start + quantum) this.voices[kept++] = v
    }
    this.voices.length = kept
    return true
  }
}
