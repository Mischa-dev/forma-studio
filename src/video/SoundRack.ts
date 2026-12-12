import type { Doc, SoundShape } from '../suite/model'
import type { ProcessorConfig } from './sound'
const modules = new WeakMap<BaseAudioContext, Promise<void>>()
const loaded = new WeakSet<BaseAudioContext>()
const inUse = (s?: SoundShape) => !!s && !s.bypass && Object.keys(s).some((k) => k !== 'bypass')
export const needsFilmSound = (d: Doc) => d.ceiling != null || d.lanes.some((l) => inUse(l.sound))
async function prepare(ctx: BaseAudioContext) {
  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
    throw Error('Audio processing needs a browser with AudioWorklet support on HTTPS or localhost.')
  let pending = modules.get(ctx)
  if (!pending) {
    pending = import('./sound.worklet.ts?worker&url')
      .then((m) => ctx.audioWorklet.addModule(m.default))
      .then(() => {
        loaded.add(ctx)
      })
    modules.set(ctx, pending)
  }
  try {
    await pending
  } catch (e) {
    modules.delete(ctx)
    throw Error('Cannot load the sound processor. Reload the page to retry.')
  }
}
type Reduction = { reduction: number; ducking: number }
class Strip {
  readonly input: GainNode
  readonly output: GainNode
  readonly gain: GainNode
  private effect?: AudioWorkletNode
  private analyser?: AnalyserNode
  private block?: Float32Array<ArrayBuffer>
  private key?: GainNode
  private cfg = ''
  private pre: boolean
  private previous = 0
  private time = 0
  private fresh = true
  readonly offscreen: boolean
  meter: Reduction = { reduction: 0, ducking: 0 }
  constructor(
    readonly ctx: BaseAudioContext,
    target: AudioNode,
    master = false,
  ) {
    this.offscreen = 'startRendering' in ctx
    this.pre = master
    this.gain = ctx.createGain()
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    if (master) this.gain.connect(this.input)
    else this.output.connect(this.gain)
    this.input.connect(this.output)
    const post = master ? this.output : this.gain
    post.connect(target)
    if (!master && !this.offscreen) {
      this.analyser = ctx.createAnalyser()
      this.analyser.fftSize = 1024
      this.block = new Float32Array(1024)
      post.connect(this.analyser)
    }
  }
  peak() {
    if (!this.analyser || !this.block) return 0
    const now = this.ctx.currentTime
    if (now === this.time) return this.previous
    const decay = Math.exp(-6 * (now - this.time))
    this.time = now
    let n = this.previous * decay
    this.analyser.getFloatTimeDomainData(this.block)
    for (const v of this.block) n = Math.max(n, Math.abs(v))
    return (this.previous = n)
  }
  private disconnectFX() {
    if (this.effect) {
      if (this.key)
        try {
          this.key.disconnect(this.effect, 0, 1)
        } catch {}
      this.key = undefined
      this.input.disconnect(this.effect)
      this.effect.port.postMessage(null)
      this.effect.port.close()
      this.effect.disconnect()
      this.effect = undefined
    }
    this.meter = { reduction: 0, ducking: 0 }
    this.cfg = ''
  }
  sync(volume: number, config?: ProcessorConfig, key?: GainNode) {
    const param = this.gain.gain
    if (this.fresh || this.offscreen) param.value = volume
    else {
      param.cancelScheduledValues(this.ctx.currentTime)
      param.setTargetAtTime(volume, this.ctx.currentTime, 0.005)
    }
    this.fresh = false
    if (!config) {
      if (this.effect) {
        this.disconnectFX()
        this.input.connect(this.output)
      }
      return
    }
    const signature = JSON.stringify(config)
    if (!this.effect) {
      const node = (this.effect = new AudioWorkletNode(this.ctx, 'forma-film-sound', {
        numberOfInputs: 2,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { ...config, meter: !this.offscreen },
      }))
      if (!this.offscreen) node.port.onmessage = (e) => (this.meter = e.data)
      this.input.disconnect(this.output)
      this.input.connect(node).connect(this.output)
    } else if (signature !== this.cfg) this.effect.port.postMessage(config)
    this.cfg = signature
    if (this.key !== key) {
      if (this.key)
        try {
          this.key.disconnect(this.effect, 0, 1)
        } catch {}
      this.key = key
      if (key) key.connect(this.effect, 0, 1)
    }
  }
  dispose() {
    this.disconnectFX()
    this.input.disconnect()
    this.gain.disconnect()
    this.output.disconnect()
    this.analyser?.disconnect()
  }
}

// Clips enter a track at their animated level. Dynamics read other tracks
// before the fader and before processing, so mutual keys cannot form a cycle.
export class SoundRack {
  private readonly master: Strip
  private tracks = new Map<string, Strip>()
  private serial = 0
  private dead = false
  constructor(
    readonly ctx: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.master = new Strip(ctx, destination, true)
  }
  private strip(id: string) {
    let bus = this.tracks.get(id)
    if (!bus) {
      bus = new Strip(this.ctx, this.master.gain)
      this.tracks.set(id, bus)
    }
    return bus
  }
  input(id: string) {
    return this.strip(id).input
  }
  peak(id: string) {
    return this.tracks.get(id)?.peak() || 0
  }
  meter(id?: string) {
    return (id ? this.tracks.get(id) : this.master)?.meter
  }
  async sync(d: Doc) {
    const n = ++this.serial
    if (needsFilmSound(d) && !loaded.has(this.ctx)) await prepare(this.ctx)
    if (n !== this.serial || this.dead) return
    for (const [id, bus] of this.tracks) {
      if (!d.lanes.some((l) => l.id === id)) {
        bus.dispose()
        this.tracks.delete(id)
      }
    }
    const live = new Set(d.lanes.map((l) => l.id))
    for (const l of d.lanes) {
      const config = inUse(l.sound) ? { sound: l.sound } : undefined
      const key = config?.sound?.duckBy
      this.strip(l.id).sync(
        l.volume,
        config,
        key && key !== l.id && live.has(key) ? this.input(key) : undefined,
      )
    }
    this.master.sync(d.master, d.ceiling == null ? undefined : { ceiling: d.ceiling })
  }
  dispose() {
    this.dead = true
    this.master.dispose()
    for (const v of this.tracks.values()) v.dispose()
    this.tracks.clear()
  }
}
