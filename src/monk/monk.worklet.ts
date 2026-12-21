import { Singer, type Program, type Note, type Control } from './dsp'
declare const sampleRate: number, currentFrame: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], params: Control): boolean
}
type Options = { processorOptions: Program & { notes?: Note[] } }
declare function registerProcessor(
  name: string,
  processor: new (options: Options) => AudioWorkletProcessor,
): void

class Monk extends AudioWorkletProcessor {
  private engine?: Singer
  static get parameterDescriptors() {
    return [
      { name: 'macroX', defaultValue: 0.5, minValue: 0, maxValue: 1 },
      { name: 'macroY', defaultValue: 0, minValue: 0, maxValue: 1 },
      { name: 'bend', defaultValue: 0, minValue: -4800, maxValue: 4800 },
      { name: 'tempo', defaultValue: 120, minValue: 20, maxValue: 400 },
    ]
  }
  constructor({ processorOptions }: Options) {
    super()
    const engine = (this.engine = new Singer(sampleRate, processorOptions, processorOptions.notes))
    this.port.onmessage = ({ data: m }) => {
      if (!m) {
        this.engine = undefined
        this.port.close()
      } else if ('configure' in m) engine.set(m.configure)
      else if ('note' in m) engine.note(m.note)
      else engine.release(m.id, m.at)
    }
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][], params: Control) {
    if (!this.engine) return false
    this.engine.render(outputs[0], currentFrame, params)
    return true
  }
}
registerProcessor('forma-monk', Monk)
