import type { Duck, Project } from './model'
const modules = new WeakMap<BaseAudioContext, Promise<void>>()
const ready = new WeakSet<BaseAudioContext>()
export async function prepareSidechain(ctx: BaseAudioContext, p: Project) {
  if (!p.tracks.some((t) => t.duck && !t.duck.off)) return
  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
    throw Error('Sidechain compression needs an AudioWorklet browser on HTTPS or localhost.')
  let pending = modules.get(ctx)
  if (!pending) {
    pending = import('./duck.worklet.ts?worker&url')
      .then((m) => ctx.audioWorklet.addModule(m.default))
      .then(() => {
        ready.add(ctx)
      })
    modules.set(ctx, pending)
  }
  try {
    await pending
  } catch (e) {
    modules.delete(ctx)
    throw Error('Unable to prepare the sidechain processor. Reload the page and try again.')
  }
}
export class Detector {
  private node?: AudioWorkletNode
  private source?: AudioNode
  private config?: Duck
  reduction = 0
  constructor(private target: GainNode) {}
  set(source?: AudioNode, config?: Duck) {
    const ctx = this.target.context
    if (!source || !config || config.off || !ready.has(ctx)) {
      if (this.node) this.dispose()
      return
    }
    if (source === this.source && this.node) {
      if (this.config !== config) {
        this.node.port.postMessage(config)
        this.config = config
      }
      return
    }
    this.dispose()
    this.config = config
    this.source = source
    const node = (this.node = new AudioWorkletNode(ctx, 'forma-sidechain', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: config,
    }))
    if (!('startRendering' in ctx)) node.port.onmessage = (e) => (this.reduction = e.data)
    source.connect(node)
    node.connect(this.target.gain)
  }
  dispose() {
    if (this.node) {
      this.node.port.postMessage(null)
      this.node.port.close()
      try {
        this.source?.disconnect(this.node)
      } catch {}
      this.node.disconnect()
    }
    this.reduction = 0
    this.node = undefined
    this.source = undefined
    this.config = undefined
  }
}
