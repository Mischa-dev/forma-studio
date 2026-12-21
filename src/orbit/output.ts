import type { Track, Project } from '../model'
import type { TempoMap } from '../conductor'
import { processNote } from '../performanceMap'
import { scheduleCurve } from '../automation'
import { bendSignal } from '../bend'
import { sounding } from '../activity'
import { active, inputs, outputs, divisions, settings } from './schema'
import { tables, waveSignature } from './tables'
import type { Program, Note } from './dsp'
import { singing, settings as voiceSettings } from '../monk/schema'
import type { Program as VoiceProgram } from '../monk/dsp'

// Orbit and MonkSynth are both played by an audio worklet that owns a track's
// notes, macro lanes and pitch bend. Only the processor and its patch differ.
const engines = {
  orbit: { name: 'Orbit', processor: 'forma-orbit', url: () => import('./orbit.worklet.ts?worker&url') },
  monk: {
    name: 'MonkSynth',
    processor: 'forma-monk',
    url: () => import('../monk/monk.worklet.ts?worker&url'),
  },
}
type Engine = keyof typeof engines
type Message = { configure: Program | VoiceProgram } | { note: Note } | { id: number; at: number } | null
export const engineFor = (t: Track): Engine | undefined =>
  singing(t) ? 'monk' : active(t) ? 'orbit' : undefined
const loaded = new WeakMap<BaseAudioContext, Set<Engine>>()
const requests = new WeakMap<BaseAudioContext, Map<Engine, Promise<void>>>()
const ready = (ctx: BaseAudioContext, kind: Engine) => !!loaded.get(ctx)?.has(kind)
async function prepareEngine(ctx: BaseAudioContext, kind: Engine) {
  if (ready(ctx, kind)) return
  const { name, url } = engines[kind]
  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
    throw Error(name + ' needs a browser with AudioWorklet on HTTPS or localhost.')
  let pending = requests.get(ctx)
  if (!pending) requests.set(ctx, (pending = new Map()))
  let result = pending.get(kind)
  if (!result) {
    result = url()
      .then((m) => ctx.audioWorklet.addModule(m.default))
      .then(() => {
        loaded.set(ctx, (loaded.get(ctx) ?? new Set()).add(kind))
      })
    pending.set(kind, result)
  }
  try {
    await result
  } catch {
    pending.delete(kind)
    throw Error(name + ' could not start. Reload Music and try again.')
  }
}
export async function prepareOrbit(ctx: BaseAudioContext, p: Pick<Project, 'tracks'>) {
  const kinds = new Set(p.tracks.map(engineFor))
  await Promise.all([...kinds].map((kind) => kind && prepareEngine(ctx, kind)))
}
export function program(t: Track, prior?: Track): Program {
  const p = t.orbit!
  return {
    config: settings(t),
    periods: [divisions[p.lfo1.cycle], divisions[p.lfo2.cycle]],
    routes: p.mods
      .filter((m) => !m.off)
      .map((m) => [inputs.indexOf(m.source), outputs.indexOf(m.target), m.amount]),
    a: prior?.orbit && waveSignature(prior.orbit.a) === waveSignature(p.a) ? undefined : tables(p.a),
    b: prior?.orbit && waveSignature(prior.orbit.b) === waveSignature(p.b) ? undefined : tables(p.b),
  }
}
const configure = (t: Track, prior?: Track) => (singing(t) ? { config: voiceSettings(t) } : program(t, prior))
const macros = ['macroX', 'macroY'] as const
type Macro = (typeof macros)[number]
type Params = Record<Macro | 'tempo' | 'bend', AudioParam>
class PatchOutput {
  private serial = 0
  private node?: AudioWorkletNode
  private parameters?: Params
  private writing = new Set<Macro>()
  private automated = false
  private disposed = false
  private source?: ConstantSourceNode
  private notes?: Note[]
  // Offline worklets can render many seconds in a single event-loop turn.
  // Construct the processor with the complete MIDI list so the audio clock
  // never passes future notes while they wait in another thread's port.
  prequeue(map: TempoMap, initial = 0, boundary = Infinity) {
    const rate = this.out.context.sampleRate,
      notes: Note[] = []
    for (const clip of this.t.clips) {
      if (clip.audio || clip.muted) continue
      for (const raw of clip.notes) {
        const n = processNote(this.t, raw)
        if (!n || n.velocity <= 0 || clip.gain === 0) continue
        const from = clip.start + n.start,
          to = Math.min(clip.start + clip.duration, from + n.duration, boundary)
        const at = Math.max(initial, from)
        if (at >= to) continue
        notes.push({
          id: ++this.serial,
          pitch: n.pitch,
          velocity: n.velocity * (clip.gain ?? 1),
          at: Math.round(rate * map.span(initial, at)),
          elapsed: Math.round(rate * map.span(from, at)),
          gate: Math.max(1, Math.round(rate * map.span(at, to))),
        })
      }
    }
    this.notes = notes.sort((a, b) => a.at - b.at)
  }
  constructor(
    readonly engine: Engine,
    private out: AudioNode,
    private t: Track,
    private bpm: number,
    private sequence: boolean,
  ) {}
  private start() {
    if (this.node || this.disposed || !ready(this.out.context, this.engine)) return
    const context = this.out.context
    const node = (this.node = new AudioWorkletNode(context, engines[this.engine].processor, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { ...configure(this.t), notes: this.notes },
      parameterData: { tempo: this.bpm, macroX: this.t.macroX ?? 0, macroY: this.t.macroY ?? 0 },
    }))
    const p = (this.parameters = Object.fromEntries(node.parameters) as Params)
    this.source = bendSignal(this.out)
    this.source.connect(p.bend)
    node.connect(this.out)
  }
  private send(m: Message) {
    this.node?.port.postMessage(m)
  }
  set(t: Track, bpm: number) {
    const prev = this.t,
      rate = this.bpm
    this.t = t
    this.bpm = bpm
    if (!this.node || !this.parameters) return
    if (
      t.orbit !== prev.orbit ||
      t.monk !== prev.monk ||
      t.detune !== prev.detune ||
      t.attack !== prev.attack ||
      t.decay !== prev.decay ||
      t.sustain !== prev.sustain ||
      t.release !== prev.release
    )
      this.send({ configure: configure(t, prev) })
    const now = this.out.context.currentTime
    if (rate !== bpm && !this.automated) this.parameters.tempo.setTargetAtTime(bpm, now, 0.006)
    for (const key of macros)
      if (!this.writing.has(key) && (!this.sequence || !t.curves?.[key]?.length) && prev[key] !== t[key])
        this.parameters[key].setTargetAtTime(t[key] ?? 0, now, 0.008)
  }
  macroParam(key: Macro) {
    this.start()
    return this.parameters?.[key]
  }
  manual(key: Macro, value: number) {
    this.start()
    if (!this.writing.has(key)) this.parameters?.[key].cancelScheduledValues(this.out.context.currentTime)
    this.writing.add(key)
    this.parameters?.[key].setTargetAtTime(value, this.out.context.currentTime, 0.005)
  }
  clear() {
    for (const key of this.writing)
      this.parameters?.[key].setTargetAtTime(this.t[key] ?? 0, this.out.context.currentTime, 0.008)
    this.writing.clear()
  }
  automate(beat: number, at: number, map: TempoMap, end: number, override?: { has(k: Macro): boolean }) {
    this.start()
    const p = this.parameters
    if (!p) return
    this.automated = true
    const rate = this.out.context.sampleRate
    for (const key of macros) {
      const points = this.t.curves?.[key]
      if (!override?.has(key) && points?.length) scheduleCurve(p[key], points, beat, at, map, end, rate)
    }
    const tempo = p.tempo
    tempo.cancelScheduledValues(at)
    tempo.setValueAtTime(map.tempo(beat), at)
    // Tempo ramps are linear in beats. Sample the conductor in musical time
    // including the left and right value at every discontinuity.
    const points = map.samples(beat, end, 0.35)
    if (Number.isFinite(end) && end > beat && end >= (points.at(-1) ?? beat)) points.push(end)
    for (const pos of points) {
      const segment = map.segments[map.index(Math.max(0, pos - 0.000001))]
      const instant = Math.max(at, at + map.span(beat, pos) - (pos >= end ? 1 / rate : 0))
      if (segment.slope)
        tempo.linearRampToValueAtTime(
          segment.bpm + segment.slope * (pos - segment.beat),
          Math.max(at, instant - 1 / rate),
        )
      tempo.setValueAtTime(map.tempo(pos), instant)
    }
  }
  play(pitch: number, velocity: number, at: number, gate: number | undefined, elapsed: number) {
    if (this.notes) return () => {}
    sounding(this.out, at + (gate ?? 180) + this.t.release + 0.1)
    const ctx = this.out.context,
      rate = ctx.sampleRate,
      id = ++this.serial
    let released = false
    const trigger = () => {
      if (this.disposed || released) return
      this.start()
      this.send({
        note: {
          id,
          pitch,
          velocity,
          at: Math.round(Math.max(ctx.currentTime, at) * rate),
          elapsed: Math.round(elapsed * rate),
          gate: Math.max(1, Math.round((gate ?? 180) * rate)),
        },
      })
    }
    if (ready(ctx, this.engine)) trigger()
    else
      void prepareEngine(ctx, this.engine)
        .then(trigger)
        .catch(() => {})
    return () => {
      released = true
      this.send({ id, at: Math.round(ctx.currentTime * rate) })
    }
  }
  dispose() {
    this.disposed = true
    if (this.source && this.parameters) {
      try {
        this.source.disconnect(this.parameters.bend)
      } catch {
        /* The channel already closed. */
      }
    }
    this.send(null)
    this.node?.disconnect()
    this.node?.port.close()
    this.node = undefined
  }
}
const strips = new WeakMap<AudioNode, PatchOutput>()
export const orbitOutput = (out: AudioNode) => strips.get(out)
export function configureOrbit(out: AudioNode, t: Track, bpm: number, sequence: boolean) {
  const kind = engineFor(t)
  const strip = strips.get(out)
  if (strip && strip.engine === kind) strip.set(t, bpm)
  else {
    discardOrbit(out)
    if (kind) strips.set(out, new PatchOutput(kind, out, t, bpm, sequence))
  }
}
export function discardOrbit(out: AudioNode) {
  strips.get(out)?.dispose()
  strips.delete(out)
}
export function orbitVoice(
  out: AudioNode,
  t: Track,
  pitch: number,
  velocity: number,
  at: number,
  gate: number | undefined,
  elapsed: number,
) {
  if (!strips.has(out)) configureOrbit(out, t, 120, gate !== undefined)
  return strips.get(out)!.play(pitch, velocity, at, gate, elapsed)
}
