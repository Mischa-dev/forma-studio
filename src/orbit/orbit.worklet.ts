import { Synth, type Program, type Note, type Message, type Control } from './dsp'
declare const sampleRate: number, currentFrame: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][], params: Control): boolean
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: Program & { notes?: Note[] } }) => AudioWorkletProcessor,
): void

class Orbit extends AudioWorkletProcessor {
  private engine?: Synth
  static get parameterDescriptors() {
    return [
      { name: 'macroX', defaultValue: 0, minValue: 0, maxValue: 1 },
      { name: 'macroY', defaultValue: 0, minValue: 0, maxValue: 1 },
      { name: 'bend', defaultValue: 0, minValue: -4800, maxValue: 4800 },
      { name: 'tempo', defaultValue: 120, minValue: 20, maxValue: 400 },
    ]
  }
  constructor(options: { processorOptions: Program & { notes?: Note[] } }) {
    super()
    const engine = (this.engine = new Synth(
      sampleRate,
      options.processorOptions,
      options.processorOptions.notes,
    ))
    this.port.onmessage = ({ data: m }: MessageEvent<Message>) => {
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
registerProcessor('forma-orbit', Orbit)
