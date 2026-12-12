import { SoundKernel, type ProcessorConfig } from './sound'
declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: ProcessorConfig }) => AudioWorkletProcessor,
): void

class FilmSound extends AudioWorkletProcessor {
  private kernel: SoundKernel
  private live = true
  private frames = 0
  private meter = false
  private reduction = 0
  private ducking = 0
  constructor(options: { processorOptions: ProcessorConfig }) {
    super()
    this.kernel = new SoundKernel(sampleRate, options.processorOptions)
    this.meter = !!options.processorOptions.meter
    this.port.onmessage = (event) => {
      if (event.data === null) this.live = false
      else this.kernel.configure(event.data)
    }
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (!this.live) return false
    this.kernel.run(inputs[0], inputs[1] || [], outputs[0])
    if (this.meter) {
      this.reduction = Math.max(this.reduction, this.kernel.reduction)
      this.ducking = Math.max(this.ducking, this.kernel.ducking)
      this.frames += outputs[0][0].length
      if (this.frames >= sampleRate / 25) {
        this.frames = 0
        this.port.postMessage({ reduction: this.reduction, ducking: this.ducking })
        this.reduction = this.ducking = 0
      }
    }
    return true
  }
}
registerProcessor('forma-film-sound', FilmSound)
