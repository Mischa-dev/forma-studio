import type { Duck } from './model'
declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: Duck }) => AudioWorkletProcessor,
): void

/** A pre-fader stereo peak detector produces an additive offset for a GainNode.
 * Processing only the detector means the programme path has no extra latency. */
class Envelope extends AudioWorkletProcessor {
  private envelope = 0
  private gain = 1
  private config: Duck
  private elapsed = 0
  private previous = 0
  private live = true
  constructor(options: { processorOptions: Duck }) {
    super()
    this.config = options.processorOptions
    this.port.onmessage = (e) => {
      if (e.data) this.config = e.data
      else this.live = false
    }
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (!this.live) return false
    const x = inputs[0],
      y = outputs[0][0]
    const { attack, release, depth, threshold, ratio } = this.config
    const up = Math.exp(-1000 / (attack * sampleRate)),
      down = Math.exp(-1000 / (release * sampleRate))
    const knee = 4,
      slope = 1 - 1 / ratio
    let gain = this.gain,
      env = this.envelope
    for (let n = 0; n < y.length; n++) {
      let v = 0
      for (let k = 0; k < x.length; k++) v = Math.max(v, Math.abs(x[k][n]))
      const a = v > env ? up : down
      env = env * a + v * (1 - a)
      const above = 20 * Math.log10(Math.max(env, 1e-8)) - threshold
      const delta = above < -knee / 2 ? 0 : above > knee / 2 ? above : (above + knee / 2) ** 2 / (2 * knee)
      const target = 1 - depth * (1 - 10 ** ((-delta * slope) / 20))
      gain += (target - gain) * 0.03
      y[n] = gain - 1
    }
    this.gain = gain
    this.envelope = env
    this.elapsed += y.length
    if (this.elapsed >= sampleRate / 25) {
      this.elapsed = 0
      const db = Math.round(-200 * Math.log10(Math.max(gain, 1e-6))) / 10
      if (db !== this.previous) {
        this.previous = db
        this.port.postMessage(db)
      }
    }
    return true
  }
}
registerProcessor('forma-sidechain', Envelope)
