import type { Band } from './model'
import { dbQ } from './routing'
export function configureBand(
  node: BiquadFilterNode,
  b: Band,
  instant: boolean,
  rate = node.context.sampleRate,
) {
  node.type = b.type
  const t = node.context.currentTime
  function set(p: AudioParam, n: number) {
    if (instant) p.value = n
    else p.setTargetAtTime(n, t, 0.009)
  }
  set(node.frequency, Math.min(b.freq, rate * 0.48))
  set(node.gain, b.gain)
  set(node.Q, dbQ(b))
}
export class Equalizer {
  input: GainNode
  output: GainNode
  private filters: BiquadFilterNode[] = []
  private key = ''
  private last?: Band[]
  constructor(private ctx: BaseAudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.input.connect(this.output)
  }
  set(bands?: Band[]) {
    if (this.last === bands) return
    this.last = bands
    const enabled = bands?.filter((b) => !b.off) || []
    const key = enabled.map((b) => b.id + ':' + b.type).join('|')
    if (key === this.key) {
      enabled.forEach((b, i) => configureBand(this.filters[i], b, false))
      return
    }
    this.key = key
    this.input.disconnect()
    this.filters.forEach((f) => f.disconnect())
    let node: AudioNode = this.input
    this.filters = enabled.map((b) => {
      const filter = this.ctx.createBiquadFilter()
      configureBand(filter, b, true)
      node.connect(filter)
      node = filter
      return filter
    })
    node.connect(this.output)
  }
  close() {
    this.input.disconnect()
    this.output.disconnect()
    this.filters.forEach((f) => f.disconnect())
    this.filters = []
  }
}
