import type { Project } from './model'
import { fxLatency } from './fx'

/** Whole samples each stage of the mixer waits for its slowest member. */
export function mixLatency(p: Pick<Project, 'tracks' | 'buses' | 'fx'>, rate: number) {
  return {
    tracks: Math.max(0, ...p.tracks.map((t) => fxLatency(t.fx, rate))),
    buses: Math.max(0, ...(p.buses || []).map((b) => fxLatency(b.fx, rate))),
    master: fxLatency(p.fx, rate),
  }
}

/** Holds a signal back by whole samples, so it stays level with slower ones beside it. */
export class Hold {
  private node?: DelayNode
  private samples = 0
  constructor(
    private from: AudioNode,
    private to: AudioNode,
  ) {
    from.connect(to)
  }
  /** The held signal. It changes the first time anything is held. */
  get output() {
    return this.node ?? this.from
  }
  set(samples: number, now: boolean) {
    if (samples === this.samples) return
    const ctx = this.from.context
    this.samples = samples
    if (!this.node) {
      // Most songs need none of these, so they cost nothing until one does.
      this.node = ctx.createDelay(1)
      this.from.disconnect(this.to)
      this.from.connect(this.node).connect(this.to)
    }
    const time = this.node.delayTime,
      value = Math.min(1, samples / ctx.sampleRate)
    if (now) time.value = value
    else {
      // Land exactly on a whole sample. Between two, treble is lost.
      time.cancelScheduledValues(ctx.currentTime)
      time.setValueAtTime(time.value, ctx.currentTime)
      time.linearRampToValueAtTime(value, ctx.currentTime + 0.02)
    }
  }
  close() {
    this.node?.disconnect()
  }
}
