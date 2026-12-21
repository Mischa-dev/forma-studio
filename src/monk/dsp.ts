// The singing engine is a TypeScript port of the dsp/ layer of MonkSynth
// (https://github.com/JonET/monksynth), Copyright (c) 2026 Jonathan Taylor,
// MIT license. The full notice is in third-party/monksynth/LICENSE.
//
// It produces a stream of short grains, each a sum of three decaying formant
// sines and some breath, at the rate of the sung pitch (FOF synthesis, after
// Xavier Rodet). tests/monk.test.ts compares it with the original C output.
// Forma adds note velocity, stereo width, sample-accurate note scheduling and
// joined phrases. Scalars that decide when a grain starts stay in 32-bit
// precision, like the original, so both place their grains together.
import type { Config } from './schema'

export type Program = { config: Config }
export type Note = { id: number; pitch: number; velocity: number; at: number; elapsed: number; gate: number }
export type Control = { macroX: Float32Array; macroY: Float32Array; bend: Float32Array }

const f32 = Math.fround
const tau = 2 * Math.PI
const ringSize = 16384
const ringMask = ringSize - 1
const sineSize = 1024
const splineSize = 320
export const maxVoices = 10
// Formant centres in Hz from a closed "oo" to a wide "ee".
const formants = [
  [280, 450, 800, 350, 270],
  [600, 800, 1150, 2000, 2140],
  [2240, 2830, 2900, 2800, 2950],
]
const bandwidths = [32.5, 47.5, 62.5]
const antiClick = 0.003
const clamp = (n: number, min = 0, max = 1) => (n > min ? (n < max ? n : max) : min)
const at = (a: Float32Array, i: number) => (a.length === 1 ? a[0] : a[i])

const sine = Float32Array.from({ length: sineSize }, (_, i) => Math.sin((tau * i) / sineSize))
const spline = formants.map((p) => {
  const table = new Float32Array(4 * splineSize)
  const knots = [p[0], ...p, p[4]]
  for (let seg = 0; seg < 4; seg++) {
    const [a, b, c, d] = knots.slice(seg, seg + 4)
    for (let i = 0; i < splineSize; i++) {
      const t = i / splineSize
      table[seg * splineSize + i] =
        0.5 *
        (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
    }
  }
  return table
})
/** The three resonances of a mouth shape, before the size of the singer. */
export function resonances(vowel: number) {
  const pos = clamp(vowel) * (4 * splineSize - 1)
  const i = Math.min(4 * splineSize - 2, Math.floor(pos))
  return spline.map((t) => t[i] + (t[i + 1] - t[i]) * (pos - i))
}

/** Grain window, decay and breath curves shared by every voice in a choir. */
class Grains {
  readonly length: number
  private window: Float32Array
  private decay: Float32Array
  private breath: Float32Array
  constructor(readonly rate: number) {
    const n = (this.length = Math.min(3840, Math.floor(rate * 0.02)))
    const attack = Math.floor(rate * 0.0018),
      start = Math.floor(rate * 0.013),
      fall = Math.floor(rate * 0.007)
    this.window = Float32Array.from({ length: n }, (_, i) =>
      i >= start
        ? 0.5 * (1 - Math.cos((Math.PI * (fall + i)) / fall))
        : i < attack
          ? 0.5 * (1 - Math.cos((Math.PI * i) / attack))
          : 1,
    )
    this.decay = Float32Array.from({ length: n * 4 }, (_, i) => Math.exp((-50 * Math.PI * i) / rate))
    this.breath = Float32Array.from(
      { length: n },
      (_, i) =>
        Math.sin((tau * i) / (rate * 0.000202)) * (this.decay[i * 3] ?? 0) +
        Math.sin((tau * i) / (rate * 0.000263)) * (this.decay[Math.floor(i * 3.5)] ?? 0),
    )
  }
  fill(out: Float32Array, vowel: number, size: number, breath: number) {
    const n = this.length,
      scale = size * 0.5 + 0.75,
      hz = resonances(vowel)
    for (let i = 0; i < n; i++) out[i] = this.breath[i] * breath
    for (let f = 0; f < 3; f++) {
      const step = (hz[f] * scale * sineSize) / this.rate,
        fade = bandwidths[f] / 50
      for (let i = 0; i < n; i++)
        out[i] += sine[Math.floor(i * step) & (sineSize - 1)] * (this.decay[Math.floor(i * fade)] ?? 0)
    }
    for (let i = 0; i < n; i++) out[i] *= this.window[i]
  }
}

type Stage = 'idle' | 'attack' | 'decay' | 'sustain' | 'release'
class Voice {
  pitch = 57
  target = 57
  size = 0.5
  stage: Stage = 'idle'
  private level = 0
  private ring = new Float32Array(ringSize)
  private read = 0
  private write = 0
  private since = 0
  private draining = 0
  private grain: Float32Array
  private fresh = true
  private made = [NaN, NaN, NaN]
  private jitter = 4
  private jitterAge = 0
  private step = NaN
  private period = 1
  constructor(
    private rate: number,
    private grains: Grains,
    private phase: number,
    private seed: number,
  ) {
    this.grain = new Float32Array(grains.length)
  }
  get sounding() {
    return this.stage !== 'idle'
  }
  get silent() {
    return this.stage === 'idle' && this.draining <= 0
  }
  start(pitch: number, env: Config, elapsed: number) {
    this.target = f32(pitch)
    if (this.stage === 'idle') {
      this.pitch = this.target
      this.fresh = true
      // Residual grains drain on their own. Line new ones up with the reader.
      this.write = this.read
      this.since = 0
    }
    this.stage = 'attack'
    if (elapsed <= 0) return
    // Resume a held note where its envelope would have been.
    const attack = Math.max(antiClick, env.attack),
      fall = (elapsed - attack) / Math.max(1e-6, env.decay)
    this.stage = fall < 0 ? 'attack' : fall < 1 ? 'decay' : 'sustain'
    this.level = fall < 0 ? elapsed / attack : 1 - (1 - env.sustain) * Math.min(1, fall)
  }
  stop() {
    if (this.stage !== 'idle') this.stage = 'release'
  }
  private envelope(env: Config) {
    switch (this.stage) {
      case 'attack':
        this.level += 1 / (Math.max(env.attack, antiClick) * this.rate)
        if (this.level >= 1) {
          this.level = 1
          this.stage = env.decay > 0 ? 'decay' : 'sustain'
        }
        break
      case 'decay':
        this.level -= (1 - env.sustain) / (env.decay * this.rate || 1)
        if (this.level <= env.sustain) {
          this.level = env.sustain
          this.stage = 'sustain'
        }
        break
      case 'sustain':
        // Follow the control without a step while a note is held.
        this.level += clamp(env.sustain - this.level, -0.001, 0.001)
        break
      case 'release':
        this.level -= 1 / (Math.max(env.release, antiClick) * this.rate)
        if (this.level <= 0) {
          this.level = 0
          this.stage = 'idle'
          this.draining = this.grains.length
        }
    }
    return this.level
  }
  private random() {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0
    return ((this.seed >>> 16) & 0x7fff) / 32768
  }
  render(out: Float32Array, lo: number, hi: number, c: Control, env: Config) {
    const p = env.monk,
      rate = this.rate,
      glide = p.glide > 0.001 ? f32(12 / f32(f32(f32(p.glide) + f32(0.01)) * rate)) : 0,
      speed = f32(4 ** f32(p.vibratoRate * 2 - 1)),
      cycle = f32(rate / sineSize),
      fifth = f32(0.2),
      jitterPeriod = Math.floor((rate * 4586) / 44100)
    for (let i = lo; i < hi; i++) {
      if (this.stage !== 'idle') {
        const gap = f32(this.target - this.pitch)
        if (!glide || Math.abs(gap) <= 0.2) this.pitch = this.target
        else this.pitch = f32(this.pitch + (gap > 0 ? glide : -glide))
        const depth = at(c.macroY, i)
        const drift = f32(f32(f32(f32(depth * fifth) + 1) * this.jitter) * speed)
        this.phase = f32(this.phase + f32(drift / cycle))
        if (this.phase >= sineSize) this.phase %= sineSize
        if (++this.jitterAge >= jitterPeriod) {
          this.jitterAge = 0
          this.jitter = this.random() * 2 + 5
        }
        const note =
          this.pitch +
          env.detune / 100 +
          at(c.bend, i) / 100 +
          f32(f32(depth + fifth) * sine[Math.floor(this.phase)])
        // The stepped pitch, 32 to the semitone, is part of the character.
        const step = Math.trunc((clamp(note, 0, 150) - 12) * 32)
        if (step !== this.step) {
          this.step = step
          this.period = Math.max(1, Math.floor(rate / (2 ** (step / 384) * 8.175799)))
        }
        if (this.since >= this.period || this.fresh) {
          const vowel = at(c.macroX, i),
            m = this.made
          // A held vowel repeats one grain, so only build it when it changes.
          if (vowel !== m[0] || this.size !== m[1] || p.breath !== m[2]) {
            this.grains.fill(this.grain, vowel, this.size, p.breath)
            m[0] = vowel
            m[1] = this.size
            m[2] = p.breath
          }
          this.write = (this.write + this.since) & ringMask
          for (let k = 0; k < this.grain.length; k++) this.ring[(this.write + k) & ringMask] += this.grain[k]
          this.since = 0
          this.fresh = false
        }
      }
      this.since++
      const x = this.ring[this.read]
      this.ring[this.read] = 0
      this.read = (this.read + 1) & ringMask
      if (this.stage === 'idle') this.draining--
      out[i] = x * this.envelope(env)
    }
  }
}

/** Two echoes at different times, each feeding back into its own side. */
class Echo {
  private lines: Float32Array[]
  private delay: number[]
  private pos = 0
  constructor(
    private rate: number,
    time: number,
  ) {
    const size = Math.ceil(rate * 0.8) + 4
    this.lines = [new Float32Array(size), new Float32Array(size)]
    this.delay = this.times(time)
  }
  private times(time: number) {
    return [13653, 17570].map((n) => (n / 44100) * this.rate * (0.1 + time * 1.9))
  }
  clear() {
    for (const line of this.lines) line.fill(0)
  }
  render(io: Float32Array[], lo: number, hi: number, mix: number, time: number) {
    const smooth = 1 / (0.05 * this.rate),
      target = this.times(time),
      start = this.pos
    for (let side = 0; side < 2; side++) {
      const line = this.lines[side],
        size = line.length,
        x = io[side]
      let pos = start,
        delay = this.delay[side]
      for (let i = lo; i < hi; i++) {
        delay += smooth * (target[side] - delay)
        let from = pos - delay
        if (from < 0) from += size
        const k = Math.floor(from),
          frac = from - k
        const tap = line[k % size] * (1 - frac) + line[(k + 1) % size] * frac
        line[pos] = (tap * 0.5 + x[i]) * mix
        x[i] += tap
        if (++pos === size) pos = 0
      }
      this.delay[side] = delay
      this.pos = pos
    }
  }
}

export class Singer {
  private voices: Voice[]
  private echo: Echo
  private config!: Config
  private count = 1
  private pending: Note[] = []
  private cursor = 0
  // Sung notes, oldest first. The newest one is heard, and releasing it
  // returns to the one below, like a hardware mono synth.
  private held: Note[] = []
  private top?: Note
  private strike = 0
  private blend = 1
  private out = -1
  private quiet = 0
  private asleep = true
  private scratch = new Float32Array(0)
  constructor(
    private rate: number,
    program: Program,
    initial: Note[] = [],
  ) {
    const grains = new Grains(rate)
    this.voices = Array.from(
      { length: maxVoices },
      (_, i) => new Voice(rate, grains, (sineSize * i) / maxVoices, 12345 + i * 7919),
    )
    this.echo = new Echo(rate, program.config.monk.echoTime)
    this.set(program)
    this.blend = 1 / Math.sqrt(this.count)
    this.pending = initial.slice().sort((a, b) => a.at - b.at || a.pitch - b.pitch)
  }
  set({ config }: Program) {
    this.config = config
    const p = config.monk,
      before = this.count,
      n = (this.count = p.voices)
    this.voices.forEach((v, i) => {
      const pos = this.position(i)
      v.size = clamp(p.size + pos * p.variety * 0.5)
      if (!this.top) return
      if (i >= n) v.stop()
      else {
        const pitch = this.tuned(this.top.pitch, i)
        if (i < before) v.target = pitch
        else v.start(pitch, config, 0)
      }
    })
  }
  private position(i: number) {
    return this.count < 2 ? 0 : (i / (this.count - 1)) * 2 - 1
  }
  private tuned(pitch: number, i: number) {
    return f32(pitch + this.config.monk.octave * 12 + (this.config.monk.detune / 100) * this.position(i))
  }
  note(n: Note) {
    // Reclaim played entries in batches, so an endless live loop stays bounded.
    if (this.cursor >= 64 && this.cursor * 2 >= this.pending.length) {
      this.pending.splice(0, this.cursor)
      this.cursor = 0
    }
    let i = this.pending.length
    while (i > this.cursor) {
      const q = this.pending[i - 1]
      if (q.at < n.at || (q.at === n.at && q.pitch <= n.pitch)) break
      i--
    }
    this.pending.splice(i, 0, n)
  }
  release(id: number, frame: number) {
    for (let i = this.cursor; i < this.pending.length; i++) {
      const n = this.pending[i]
      if (n.id === id) n.gate = Math.max(1, Math.min(n.gate, frame - n.at))
    }
    for (const n of this.held) if (n.id === id) n.gate = Math.min(n.gate, frame - n.at)
  }
  get playing() {
    return this.held.length
  }
  get queued() {
    return this.pending.length
  }
  /** Notes drawn end to end form one phrase and glide. A repeated pitch takes
   * a short breath instead, otherwise it would sound like one long note. */
  private off(n: Note) {
    const end = n.at + n.gate
    for (let i = this.cursor; i < this.pending.length; i++) {
      const next = this.pending[i]
      if (next.at > end + this.rate * 0.003) break
      if (next.at < end - this.rate * 0.003 || next.velocity <= 0) continue
      return next.pitch === n.pitch
        ? Math.max(n.at + n.gate * 0.5, Math.min(end, next.at) - this.rate * 0.035)
        : Math.max(end, next.at)
    }
    return end
  }
  private sing(n: Note, slide = true) {
    const idle = !this.voices[0].sounding
    this.top = n
    this.strike = clamp(n.velocity, 0, 3.5)
    if (idle && this.quiet > this.rate * 0.05) this.out = -1
    for (let i = 0; i < this.count; i++) {
      const pitch = this.tuned(n.pitch, i)
      if (slide) this.voices[i].start(pitch, this.config, n.elapsed / this.rate)
      else this.voices[i].target = pitch
    }
    this.asleep = false
    this.quiet = 0
  }
  private advance(now: number) {
    // Start notes before ending others, so touching notes stay connected.
    let next: Note | undefined
    while (this.cursor < this.pending.length && this.pending[this.cursor].at <= now) {
      const n = this.pending[this.cursor++]
      if (n.velocity <= 0) continue
      const missed = now - n.at
      if (missed >= n.gate) continue
      n.at = now
      n.elapsed += missed
      n.gate -= missed
      this.held.push(n)
      next = n
    }
    if (this.cursor === this.pending.length && this.cursor) {
      this.pending.length = 0
      this.cursor = 0
    }
    if (next) this.sing(next)
    this.held = this.held.filter((n) => this.off(n) > now)
    const last = this.held.at(-1)
    if (last === this.top) return
    if (last) this.sing(last, false)
    else {
      this.top = undefined
      for (const v of this.voices) v.stop()
    }
  }
  render(out: Float32Array[], frame: number, c: Control) {
    const size = out[0].length
    for (let lo = 0; lo < size;) {
      const now = frame + lo
      this.advance(now)
      let hi = size
      if (this.cursor < this.pending.length) hi = Math.min(hi, this.pending[this.cursor].at - frame)
      for (const n of this.held) hi = Math.min(hi, Math.ceil(this.off(n)) - frame)
      hi = Math.max(lo + 1, hi)
      this.segment(out, lo, hi, c)
      lo = hi
    }
  }
  private segment(out: Float32Array[], lo: number, hi: number, c: Control) {
    const [left, right] = out
    left.fill(0, lo, hi)
    right.fill(0, lo, hi)
    if (this.asleep) return
    if (this.scratch.length < hi) this.scratch = new Float32Array(hi)
    const p = this.config.monk,
      x = this.scratch
    for (let i = 0; i < maxVoices; i++) {
      const v = this.voices[i]
      if (v.silent) continue
      v.render(x, lo, hi, c, this.config)
      const pan = this.position(Math.min(i, this.count - 1)) * p.width
      const l = Math.sqrt(1 - pan),
        r = Math.sqrt(1 + pan)
      for (let j = lo; j < hi; j++) {
        left[j] += x[j] * l
        right[j] += x[j] * r
      }
    }
    const smooth = 1 - Math.exp(-1 / (0.005 * this.rate)),
      blend = 1 / Math.sqrt(this.count)
    for (let j = lo; j < hi; j++) {
      this.blend += smooth * (blend - this.blend)
      left[j] *= this.blend
      right[j] *= this.blend
    }
    this.echo.render(out, lo, hi, p.echo, p.echoTime)
    // Low notes overlap fewer grains, so the original lifts them to match.
    const gain = clamp(2 - (this.voices[0].pitch - 12) / 72, 0.1, 3) * 0.1 * p.level * this.strike
    if (this.out < 0) this.out = gain
    let peak = 0
    for (let j = lo; j < hi; j++) {
      this.out += smooth * (gain - this.out)
      left[j] *= this.out
      right[j] *= this.out
      peak = Math.max(peak, Math.abs(left[j]), Math.abs(right[j]))
    }
    // Stop computing once the last echo has faded.
    this.quiet = peak < 0.00002 && this.voices.every((v) => v.silent) ? this.quiet + hi - lo : 0
    if (this.quiet > this.rate) {
      this.asleep = true
      this.echo.clear()
    }
  }
}
