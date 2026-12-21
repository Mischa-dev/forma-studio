import { bendSignal, peekBend } from '../bend'
import { waveNames, waveTable, type WaveName } from './waves'
import {
  Approach,
  Exponential,
  Linear,
  Step,
  type Biquad,
  type Curve,
  type Message,
  type Part,
  type VoiceData,
} from './dsp'

// The page's side of the voice engine. Notes are described here and played on
// the audio thread, which keeps going whatever the screen is doing. Exports,
// auditions and browsers without AudioWorklet keep using Web Audio's nodes.

/** The part of AudioParam that note envelopes use. */
export type Ramp = Pick<
  AudioParam,
  | 'setValueAtTime'
  | 'linearRampToValueAtTime'
  | 'exponentialRampToValueAtTime'
  | 'setTargetAtTime'
  | 'cancelScheduledValues'
>
/** Records an envelope instead of performing it. */
export class Recorder {
  private rows: number[][] = []
  private put(kind: number, value: number, time: number, constant = 0) {
    let i = this.rows.length
    while (i && this.rows[i - 1][1] > time) i--
    this.rows.splice(i, 0, [kind, time, value, constant])
    return this as unknown as AudioParam
  }
  setValueAtTime(v: number, t: number) {
    return this.put(Step, v, t)
  }
  linearRampToValueAtTime(v: number, t: number) {
    return this.put(Linear, v, t)
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    return this.put(Exponential, v, t)
  }
  setTargetAtTime(v: number, t: number, constant: number) {
    return this.put(Approach, v, t, constant)
  }
  cancelScheduledValues(t: number) {
    this.rows = this.rows.filter((row) => row[1] < t)
    return this as unknown as AudioParam
  }
  curve(at: number, rate: number): Curve {
    return Float64Array.from(
      this.rows.flatMap(([kind, time, value, constant]) => [
        kind,
        Math.max(0, (time - at) * rate),
        value,
        constant * rate,
      ]),
    )
  }
}

/** The same coefficients a BiquadFilterNode computes for these settings. */
export function biquad(
  type: 'lowpass' | 'highpass' | 'bandpass',
  freq: number,
  q: number,
  rate: number,
): Biquad {
  const w = (2 * Math.PI * freq) / rate,
    cos = Math.cos(w)
  const alpha = Math.sin(w) / (2 * (type === 'bandpass' ? q : 10 ** (q / 20)))
  const a0 = 1 + alpha
  const [b0, b1, b2] =
    type === 'bandpass'
      ? [alpha, 0, -alpha]
      : type === 'lowpass'
        ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
        : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0]
}
export const waveId = (name: WaveName) => waveNames.indexOf(name)

// A longer recording costs less as an ordinary buffer than as a second copy.
const longest = 48 * 1024 * 1024
let tables: Float32Array[] | undefined

class Desk {
  private serial = 0
  private node: AudioWorkletNode
  /** A silent two-channel signal. A track plays in stereo while it's plugged in. */
  readonly stereo: GainNode
  private queue: VoiceData[] = []
  private held = new WeakMap<AudioBuffer, Map<number, number>>()
  private dropped = new FinalizationRegistry<number>((buffer) => this.send({ buffer, channels: null }))
  working = true
  constructor(readonly ctx: BaseAudioContext) {
    this.node = new AudioWorkletNode(ctx, 'forma-voice-desk', { numberOfInputs: 0 })
    this.node.addEventListener('processorerror', () => (this.working = false))
    this.stereo = ctx.createGain()
    this.stereo.channelCount = 2
    this.stereo.channelCountMode = 'explicit'
    tables ??= waveNames.map(waveTable)
    this.send({ tables })
  }
  private stereos = new Set<number>()
  isStereo(buffer: number) {
    return this.stereos.has(buffer)
  }
  next() {
    return ++this.serial
  }
  send(m: Message, transfer: Transferable[] = []) {
    // Notes wait in a queue until the end of the task. Nothing may overtake them.
    this.flush()
    this.node.port.postMessage(m, transfer)
  }
  private flush() {
    if (!this.queue.length) return
    const voices = this.queue
    this.queue = []
    this.node.port.postMessage({ voices } satisfies Message)
  }
  play(v: VoiceData) {
    if (!this.queue.length) queueMicrotask(() => this.flush())
    this.queue.push(v)
  }
  /** Share a sound, or one stretch of a bank of them, with the audio thread the
   * first time it's needed. */
  buffer(b: AudioBuffer, start = 0, length = b.length) {
    const parts = this.held.get(b) ?? new Map<number, number>()
    const known = parts.get(start)
    if (known) return known
    if (length * b.numberOfChannels * 4 > longest || b.numberOfChannels > 2) return
    const id = this.next()
    const channels = Array.from({ length: b.numberOfChannels }, (_, ch) =>
      b.getChannelData(ch).slice(start, start + length),
    )
    this.send(
      { buffer: id, channels },
      channels.map((c) => c.buffer),
    )
    this.held.set(b, parts.set(start, id))
    if (channels.length > 1) this.stereos.add(id)
    this.dropped.register(b, id)
    return id
  }
}
const desks = new WeakMap<BaseAudioContext, Desk>()
const starting = new WeakMap<BaseAudioContext, Promise<void>>()

/** Start the engine for a live context. Playback works without it. */
export function prepareVoices(ctx: BaseAudioContext, offline = false) {
  if ('startRendering' in ctx !== offline || !ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
    return
  let job = starting.get(ctx)
  if (!job) {
    job = import('./voices.worklet.ts?worker&url')
      .then((m) => ctx.audioWorklet.addModule(m.default))
      .then(() => {
        if (ctx.state !== 'closed') desks.set(ctx, new Desk(ctx))
      })
      .catch(() => {})
    starting.set(ctx, job)
  }
  return job
}

export type PadShape = { level: Recorder; pan: number; choke: number }
type NewVoice = {
  at: number
  end: number // seconds
  bend: boolean
  parts: Part[]
  env: Recorder
  pad?: PadShape
}
export class VoiceOutput {
  private node?: AudioWorkletNode
  private bent = false
  private wideUntil = 0
  private wide = false
  readonly id: number
  readonly rate: number
  constructor(
    private out: AudioNode,
    readonly desk: Desk,
  ) {
    this.id = desk.next()
    this.rate = out.context.sampleRate
  }
  private start() {
    if (this.node) return this.node
    const node = (this.node = new AudioWorkletNode(this.out.context, 'forma-voices', {
      processorOptions: { bus: this.id },
    }))
    node.addEventListener('processorerror', () => (this.desk.working = false))
    node.connect(this.out)
    return node
  }
  play({ at, end, bend, parts, env, pad }: NewVoice) {
    const { desk, rate } = this,
      id = desk.next()
    at = Math.max(at, desk.ctx.currentTime)
    const node = this.start()
    if (bend && !this.bent && peekBend(this.out)) {
      this.bent = true
      bendSignal(this.out).connect(node.parameters.get('bend')!)
    }
    // A mono strip pans by a different law from a stereo one. Like Web Audio,
    // widen the track only while it has something in stereo to play.
    if (
      pad ||
      parts.some((p) => (p.kind === 'tone' ? p.pan !== 0 : p.kind === 'sample' && desk.isStereo(p.buffer)))
    )
      this.widen(end)
    desk.play({
      id,
      bus: this.id,
      at: Math.round(at * rate),
      end: Math.ceil((end - at) * rate),
      bend,
      parts,
      env: env.curve(at, rate),
      pad: pad && { ...pad, level: pad.level.curve(at, rate) },
    })
    return (end: number) =>
      desk.send({ release: id, bus: this.id, env: env.curve(at, rate), end: Math.ceil((end - at) * rate) })
  }
  private widen(until: number) {
    this.wideUntil = Math.max(this.wideUntil, until)
    if (this.wide) return
    this.wide = true
    this.desk.stereo.connect(this.node!)
    const narrow = () => {
      const left = this.wideUntil - this.desk.ctx.currentTime
      if (left > 0 && this.node) {
        setTimeout(narrow, Math.min(60000, left * 1000 + 20))
        return
      }
      if (this.node) this.desk.stereo.disconnect(this.node)
      this.wide = false
    }
    setTimeout(narrow, Math.min(60000, (until - this.desk.ctx.currentTime) * 1000 + 20))
  }
  drop(from: number) {
    this.desk.send({ drop: this.id, from: Math.round(from * this.rate) })
  }
  close() {
    this.desk.send({ close: this.id })
    if (this.bent && peekBend(this.out)) bendSignal(this.out).disconnect(this.node!.parameters.get('bend')!)
    if (this.wide && this.node) this.desk.stereo.disconnect(this.node)
    this.node?.disconnect()
    this.node = undefined
  }
}

const outputs = new WeakMap<AudioNode, VoiceOutput | null>()
/** Let the voice engine play notes sent to a track's input. */
export function openVoices(out: AudioNode) {
  outputs.set(out, null)
}
export function voicesFor(out: AudioNode) {
  let output = outputs.get(out)
  if (output === undefined) return
  const desk = desks.get(out.context)
  if (!desk?.working) return
  if (!output) outputs.set(out, (output = new VoiceOutput(out, desk)))
  return output
}
/** Release a track's voices once its gate has faded out. */
export function closeVoices(out: AudioNode) {
  const output = outputs.get(out)
  outputs.delete(out)
  if (output) setTimeout(() => output.close(), 24)
}
/** Withdraw notes that haven't begun, or report that this track can't. */
export function dropVoices(out: AudioNode, from: number) {
  const output = outputs.get(out)
  output?.drop(from)
  return !!output
}
