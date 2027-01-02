import type { Fx } from './fx'
import type { Project } from './model'

// Web Audio's own compressor rounds its settings off and adds gain of its own.
// Effects marked `exact` run here instead. Ones without the mark were made
// before this existed, and keep the sound they were mixed with.
const modules = new WeakMap<BaseAudioContext, Promise<void>>()
const ready = new WeakSet<BaseAudioContext>()

export const dynamicsReady = (ctx: BaseAudioContext) => ready.has(ctx)

/** Start the processors for a context. Rejects where the browser can't run them. */
export function prepareDynamics(ctx: BaseAudioContext) {
  let pending = modules.get(ctx)
  if (!pending) {
    pending = (async () => {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
        throw Error(
          'The compressor and limiter need an AudioWorklet browser on HTTPS or localhost. Bypass them to export without.',
        )
      const m = await import('./dynamics.worklet.ts?worker&url')
      await ctx.audioWorklet.addModule(m.default)
      ready.add(ctx)
    })()
    modules.set(ctx, pending)
    pending.catch(() => modules.delete(ctx))
  }
  return pending
}
const wants = (list?: Fx[]) => !!list?.some((f) => f.exact && !f.bypass && f.mix > 0)
/** Whether anything in a song plays through these processors. */
export const usesDynamics = (p: Pick<Project, 'tracks' | 'buses' | 'fx'>) =>
  wants(p.fx) || p.tracks.some((t) => wants(t.fx)) || !!p.buses?.some((b) => wants(b.fx))

export function dynamicsNode(ctx: BaseAudioContext, kind: 'compressor' | 'limiter') {
  const node = new AudioWorkletNode(ctx, 'forma-' + kind, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    // One side in, one side out. A pan control treats mono and stereo differently.
    channelCount: 2,
    channelCountMode: 'clamped-max',
  })
  return {
    node,
    param: (name: string) => node.parameters.get(name)!,
    stop: () => {
      node.port.postMessage(0)
      node.port.close()
    },
  }
}
