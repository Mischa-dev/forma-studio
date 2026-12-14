import type { Config, Envelope, LFO } from './schema'
import { type Tables, tableFor, sample } from './tables'

// Keep the DSP independent of React, the project schema and the audio graph.
// The worklet has one bounded voice pool for each playing or monitored strip.
export type Program = {
  config: Config
  routes: number[][]
  periods: [number, number]
  a?: Tables
  b?: Tables
}
export type Note = { id: number; pitch: number; velocity: number; at: number; elapsed: number; gate: number }
export type Control = { macroX: Float32Array; macroY: Float32Array; bend: Float32Array; tempo: Float32Array }
export type Message = { configure: Program } | { note: Note } | { id: number; at: number } | null
const clamp = (n: number, min = 0, max = 1) => (n < min ? min : n > max ? max : n)
const tau = 2 * Math.PI
const random = (n: number) => {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
const pitchHz = (note: number) => 440 * 2 ** ((note - 69) / 12)
export function level(env: Envelope, age: number, gate: number) {
  const attack = Math.max(0.0015, env.attack),
    release = Math.max(0.006, env.release),
    t = Math.min(age, gate)
  if (age < 0 || age >= gate + release) return 0
  const value =
    t < attack
      ? t / attack
      : env.sustain + (1 - env.sustain) * Math.max(0, 1 - (t - attack) / Math.max(0.001, env.decay)) ** 2
  if (age <= gate) return value
  const progress = 1 - (age - gate) / release
  return value * progress * progress
}
export function lfoAt(lfo: LFO, p: number, age: number, seed: number) {
  const pos = p + lfo.phase,
    x = pos - Math.floor(pos)
  let v = 0
  switch (lfo.shape) {
    case 'Sine':
      v = Math.sin(tau * x)
      break
    case 'Ramp up':
      v = x * 2 - 1
      break
    case 'Ramp down':
      v = 1 - 2 * x
      break
    case 'Triangle':
      v = 1 - 4 * Math.abs(x - 0.5)
      break
    case 'Square':
      v = x < 0.5 ? 1 : -1
      break
    case 'Random':
      v = random(Math.floor(pos) + seed) * 2 - 1
      break
    case 'Steps':
      v = lfo.steps[Math.min(15, Math.floor(x * 16))]
      break
  }
  return v * (lfo.delay ? Math.min(1, age / lfo.delay) : 1)
}
function control(a: Float32Array, at: number) {
  return a.length === 1 ? a[0] : a[at]
}
function drive(n: number, d: number) {
  if (d <= 0) return n
  const x = n * (1 + d * 5)
  return (x * (1 + d * 0.07)) / (1 + Math.abs(x))
}
class Voice {
  readonly seed: number
  private noise: number
  private a = new Float64Array(7)
  private b = new Float64Array(7)
  private rateA = new Float64Array(7)
  private rateB = new Float64Array(7)
  private left = new Float32Array(7)
  private right = new Float32Array(7)
  private src = new Float64Array(8)
  private mod = new Float64Array(13)
  private sub = 0
  private phase = 0
  private lfo1 = 0
  private lfo2 = 0
  private s1l = 0
  private s2l = 0
  private s1r = 0
  private s2r = 0
  private initialized = false
  private amp = 0
  private panL = 1
  private panR = 1
  private mix = 0
  private phaseDepth = 0
  private g = 0
  private q = 0
  stolen = Infinity
  end = Infinity
  constructor(
    readonly n: Note,
    readonly rate: number,
    program: Program,
    bpm: number,
    private slide: number,
  ) {
    const p = program.config.orbit
    this.seed = (1 + ((n.pitch + 1) * 401 + Math.floor(n.velocity * 52))) | 0
    this.noise = (this.seed * 275604541) | 0
    const age = n.elapsed / rate,
      hz = pitchHz(n.pitch + program.config.detune / 100)
    for (let k = 0; k < 7; k++) {
      const jitter = p.random * random(this.seed + 31 * k)
      this.a[k] = jitter + age * hz * 2 ** ((p.a.tune + p.a.fine / 100) / 12)
      this.b[k] = jitter + age * hz * 2 ** ((p.b.tune + p.b.fine / 100) / 12)
    }
    this.sub = age * hz * 0.5
    this.phase = age * hz * p.ratio
    this.lfo1 = (program.periods[0] ? bpm / 60 / program.periods[0] : p.lfo1.hz) * age
    this.lfo2 = (program.periods[1] ? bpm / 60 / program.periods[1] : p.lfo2.hz) * age
    this.src[5] = clamp(n.velocity)
    this.src[6] = clamp((n.pitch - 60) / 48, -1, 1)
    this.src[7] = random(this.seed) * 2 - 1
  }
  get off() {
    return this.n.at + this.n.gate
  }
  finish(frame: number) {
    this.n.gate = Math.max(1, Math.min(this.n.gate, frame - this.n.at))
  }
  steal(frame: number) {
    this.stolen = frame
    this.end = Math.min(this.end, frame + Math.ceil(0.006 * this.rate))
  }
  render(out: Float32Array[], frame: number, c: Control, program: Program, tableA: Tables, tableB: Tables) {
    const a = out[0],
      b = out[1],
      { config, routes, periods } = program,
      p = config.orbit,
      rate = this.rate,
      n = this.n
    const releaseFrames = Math.max(1, Math.ceil(Math.max(0.006, config.release) * rate))
    this.end = Math.min(this.stolen + Math.ceil(0.006 * rate), this.off + releaseFrames)
    const hi = Math.min(a.length, this.end - frame)
    const count = p.unison
    const gain =
      (p.level * 0.51 * (1 - p.velocity + p.velocity * clamp(n.velocity, 0, 3.5))) / Math.sqrt(count)
    const ampGate = (n.elapsed + n.gate) / rate
    const filter = p.filter
    const sign = filter === 'High-pass' ? 1 : filter === 'Band-pass' ? 2 : filter === 'Notch' ? 3 : 0
    for (let lo = Math.max(0, n.at - frame); lo < hi;) {
      const now = lo + frame
      // Envelope corners, note-offs and voice stealing occur on their exact sample.
      const next = Math.min(
        lo + 32,
        hi,
        now < this.off ? this.off - frame : hi,
        now < this.stolen ? this.stolen - frame : hi,
      )
      const length = next - lo,
        secs = length / rate
      const age = (now - n.at + n.elapsed) / rate,
        dt = age + secs
      const bpm = clamp(control(c.tempo, lo), 20, 400)
      this.src[0] = control(c.macroX, lo)
      this.src[1] = control(c.macroY, lo)
      this.src[2] = level(p.env, age, ampGate)
      this.src[3] = lfoAt(p.lfo1, this.lfo1, age, this.seed + 100)
      this.src[4] = lfoAt(p.lfo2, this.lfo2, age, this.seed + 1000)
      this.lfo1 += secs * (periods[0] ? bpm / (60 * periods[0]) : p.lfo1.hz)
      this.lfo2 += secs * (periods[1] ? bpm / (60 * periods[1]) : p.lfo2.hz)
      const v = this.mod
      v.fill(0)
      for (let m = 0; m < routes.length; m++) {
        const row = routes[m]
        v[row[1]] += this.src[row[0]] * row[2]
      }
      const glide = this.slide && p.glide ? this.slide * (1 - clamp(age / p.glide)) ** 2 : 0
      const note = n.pitch + config.detune / 100 + control(c.bend, lo) / 100 + clamp(v[1], -3, 3) * 12 + glide
      const hz = clamp(pitchHz(note), 2, rate * 0.44)
      const baseA = Math.min(rate * 0.46, hz * 2 ** ((p.a.tune + p.a.fine * 0.01) / 12))
      const baseB = Math.min(rate * 0.46, hz * 2 ** ((p.b.tune + p.b.fine * 0.01 + clamp(v[5], -1, 1)) / 12))
      const spread = clamp(p.spread + v[6]),
        width = clamp(p.width + v[7])
      const fm = clamp(p.fm + v[4])
      const pm = fm * fm * 1.65
      const fmHz = Math.min(hz * p.ratio, rate * 0.45)
      const limit = Math.max(0, (rate * 0.45 - Math.max(baseA, baseB)) / (fmHz * tau))
      const targetPM = Math.min(limit, pm)
      const dataA = tableFor(tableA, baseA * (1.06 + targetPM * p.ratio * 3.3), rate)
      const dataB = tableFor(tableB, baseB * (1.06 + targetPM * p.ratio * 3.3), rate)
      const targetMix = clamp(p.morph + v[0])
      const pan = clamp(v[8], -1, 1)
      const targetL = Math.sqrt(1 - pan),
        targetR = Math.sqrt(1 + pan)
      const noise = clamp(p.noise + v[10]) * 0.64
      const sub = clamp(p.sub + v[11]) * 0.96
      const dirt = clamp(p.drive + v[12])
      const vol = gain * clamp(1 + v[9], 0, 1.7)
      const hzFilter = clamp(
        p.hz * 2 ** (((n.pitch - 60) / 12) * p.key + 7 * (p.depth * this.src[2] + v[2])),
        18,
        rate * 0.46,
      )
      const targetG = Math.tan((Math.PI * hzFilter) / rate),
        targetQ = 1.58 - 1.46 * Math.sqrt(clamp(p.resonance + v[3]))
      if (!this.initialized) {
        this.amp = n.elapsed ? 0 : level(config, age, ampGate) * vol
        this.panL = targetL
        this.panR = targetR
        this.mix = targetMix
        this.phaseDepth = targetPM
        this.g = targetG
        this.q = targetQ
        this.initialized = true
      }
      const targetAmp =
        level(config, dt, ampGate) * vol * clamp(1 - (now + length - this.stolen) / (0.006 * rate))
      const mixStep = (targetMix - this.mix) / length,
        pmStep = (targetPM - this.phaseDepth) / length
      const gStep = (targetG - this.g) / length,
        qStep = (targetQ - this.q) / length,
        ampStep = (targetAmp - this.amp) / length
      const stepL = (targetL - this.panL) / length,
        stepR = (targetR - this.panR) / length
      for (let k = 0; k < count; k++) {
        const pos = count < 2 ? 0 : (2 * k) / (count - 1) - 1
        const tune = 2 ** (pos * spread * 0.045)
        this.rateA[k] = (baseA * tune) / rate
        this.rateB[k] = (baseB * tune) / rate
        this.left[k] = Math.sqrt(1 - pos * width)
        this.right[k] = Math.sqrt(1 + pos * width)
      }
      for (let j = lo; j < next; j++) {
        const phase = this.phaseDepth ? Math.sin(tau * this.phase) * this.phaseDepth : 0
        this.phase = (this.phase + fmHz / rate) % 1
        let l = 0,
          r = 0
        for (let k = 0; k < count; k++) {
          const left = sample(dataA, this.a[k] + p.a.phase + phase),
            right = sample(dataB, this.b[k] + p.b.phase + phase)
          const v = left + (right - left) * this.mix
          this.a[k] += this.rateA[k]
          this.b[k] += this.rateB[k]
          l += this.left[k] * v
          r += this.right[k] * v
        }
        this.noise = (Math.imul(1664525, this.noise) + 1013904223) | 0
        const extra = (this.noise / 2147483648) * noise + (sub ? Math.sin(this.sub * tau) * sub : 0)
        this.sub = (this.sub + (hz * 0.5) / rate) % 1
        l = drive(l + extra, dirt)
        r = drive(r + extra, dirt)
        if (filter !== 'Bypass') {
          // Topology-preserving state-variable filter with compensated resonance.
          const g = this.g,
            k = this.q,
            den = 1 / (1 + g * (g + k)),
            blend = g * den
          const bpL = this.s1l * den + blend * (l - this.s2l)
          const bpR = this.s1r * den + blend * (r - this.s2r)
          const lpL = this.s2l + g * bpL,
            lpR = this.s2r + g * bpR
          this.s1l = 2 * bpL - this.s1l
          this.s1r = 2 * bpR - this.s1r
          this.s2l = 2 * lpL - this.s2l
          this.s2r = 2 * lpR - this.s2r
          l = sign === 0 ? lpL : sign === 1 ? l - k * bpL - lpL : sign === 2 ? bpL : l - k * bpL
          r = sign === 0 ? lpR : sign === 1 ? r - k * bpR - lpR : sign === 2 ? bpR : r - k * bpR
        }
        a[j] += l * this.amp * this.panL
        b[j] += r * this.amp * this.panR
        this.amp += ampStep
        this.panL += stepL
        this.panR += stepR
        this.g += gStep
        this.q += qStep
        this.mix += mixStep
        this.phaseDepth += pmStep
      }
      lo = next
    }
  }
}
export class Synth {
  private voices: Voice[] = []
  private pending: Note[] = []
  private cursor = 0
  private a!: Tables
  private b!: Tables
  private program!: Program
  constructor(
    private rate: number,
    program: Program,
    initial: Note[] = [],
  ) {
    this.set(program)
    this.pending = initial
  }
  set(program: Program) {
    this.program = program
    if (program.a) this.a = program.a
    if (program.b) this.b = program.b
  }
  note(n: Note) {
    // Live loops may never drain. Reuse the queue in batches on arrival,
    // moving at most as many future notes as we reclaim. Offline playback
    // supplies its whole queue up front and never needs to move it.
    if (this.cursor >= 64 && this.cursor * 2 >= this.pending.length) {
      this.pending.copyWithin(0, this.cursor)
      this.pending.length -= this.cursor
      this.cursor = 0
    }
    let at = this.pending.length
    while (at > this.cursor && this.pending[at - 1].at > n.at) at--
    this.pending.splice(at, 0, n)
  }
  release(id: number, at: number) {
    const pending = this.pending.find((n) => n.id === id)
    if (pending) pending.gate = Math.max(1, at - pending.at)
    for (const v of this.voices) if (v.n.id === id) v.finish(at)
  }
  get playing() {
    return this.voices.length
  }
  private play(n: Note, bpm: number) {
    // Match MIDI export and the piano roll. A silent note must not claim a
    // voice before the patch's velocity response is applied.
    if (n.velocity <= 0) return
    const cap = this.program.config.orbit.poly
    let living = 0,
      old: Voice | undefined,
      slide = 0
    for (const v of this.voices) {
      if (v.stolen < Infinity || v.end <= n.at) continue
      living++
      if (!old || (old.off > n.at && v.off <= n.at)) old = v
      if (cap === 1 && v.off > n.at) slide = v.n.pitch - n.pitch
    }
    if (living >= cap && old) old.steal(n.at)
    // Stealing tails are short, bounded, and cannot consume unbounded CPU on
    // dense files which trigger hundreds of simultaneous MIDI notes.
    if (this.voices.length >= cap + 8) this.voices.shift()
    this.voices.push(new Voice(n, this.rate, this.program, bpm, slide))
  }
  render(out: Float32Array[], frame: number, c: Control) {
    const end = frame + out[0].length
    while (this.cursor < this.pending.length && this.pending[this.cursor].at < end) {
      const note = this.pending[this.cursor++]!
      if (note.at < frame) {
        const missed = Math.min(note.gate - 1, frame - note.at)
        note.at = frame
        note.elapsed += missed
        note.gate -= missed
      }
      this.play(note, c.tempo[0])
    }
    if (this.cursor > 0 && this.cursor === this.pending.length) {
      this.pending.length = 0
      this.cursor = 0
    }
    let count = 0
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i]
      v.render(out, frame, c, this.program, this.a, this.b)
      if (v.end > end) this.voices[count++] = v
    }
    this.voices.length = count
  }
}
