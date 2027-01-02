import { Compressor, Limiter } from './dynamicsDsp'
declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

const param = (name: string, minValue: number, maxValue: number, defaultValue: number) => ({
  name,
  minValue,
  maxValue,
  defaultValue,
  automationRate: 'k-rate',
})
type Values = Record<string, Float32Array>

abstract class Dynamics extends AudioWorkletProcessor {
  protected live = true
  constructor() {
    super()
    // The page says when it's finished. Silence alone isn't the end.
    this.port.onmessage = () => (this.live = false)
  }
}
registerProcessor(
  'forma-compressor',
  class extends Dynamics {
    static parameterDescriptors = [
      param('threshold', -100, 0, -18),
      param('ratio', 1, 100, 4),
      param('attack', 0, 1, 0.012),
      param('release', 0, 5, 0.17),
    ]
    private unit = new Compressor(sampleRate)
    process(inputs: Float32Array[][], outputs: Float32Array[][], p: Values) {
      this.unit.process(inputs[0], outputs[0], {
        threshold: p.threshold[0],
        ratio: p.ratio[0],
        attack: p.attack[0],
        release: p.release[0],
      })
      return this.live
    }
  },
)
registerProcessor(
  'forma-limiter',
  class extends Dynamics {
    static parameterDescriptors = [param('ceiling', -60, 0, -1), param('release', 0, 5, 0.17)]
    private unit = new Limiter(sampleRate)
    process(inputs: Float32Array[][], outputs: Float32Array[][], p: Values) {
      this.unit.process(inputs[0], outputs[0], { ceiling: p.ceiling[0], release: p.release[0] })
      return this.live
    }
  },
)
