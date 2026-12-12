import { PitchDetector, nearestPitch, frequency, type Tuning } from './tuning'

declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

// A causal, pitch-synchronous dual read head for the headphone feed. The
// detector sees a centered 42 ms window around a delayed copy of the voice.
// The additional 4 ms let the estimate refresh in 8 ms steps. Browser I/O
// buffering adds its own latency. Recording uses an independent dry stream.
class PitchMonitor extends AudioWorkletProcessor {
  private settings?: Tuning
  private detector = new PitchDetector(sampleRate)
  private size = Math.ceil(sampleRate * 0.1)
  private ring = new Float32Array(this.size * 2)
  private lag = Math.round(this.detector.length * 0.5 + 0.004 * sampleRate)
  private hop = Math.round(0.008 * sampleRate)
  private index = 0
  private remaining = this.detector.length
  private count = 0
  private wet = 0
  private voiced = false
  private target = 0
  private delta = 0
  private period = sampleRate / 220
  private increment = 0
  private phase = 0

  constructor(options?: { processorOptions?: Tuning }) {
    super()
    // The first audio block may arrive before the port dispatches a message.
    this.settings = options?.processorOptions
    this.port.onmessage = ({ data }) => {
      this.settings = data
    }
  }

  private detect() {
    const settings = this.settings
    if (!settings) return
    const pitch = this.detector.measure(this.ring, this.index + this.size - this.detector.length)
    const target = pitch ? nearestPitch(pitch, settings, this.target) : 0
    const alpha = settings.speed ? 1 - Math.exp(-8 / settings.speed) : 1
    this.target = target
    this.voiced = !!pitch && settings.enabled && settings.strength > 0
    if (this.voiced) {
      this.delta += alpha * (target - pitch - this.delta)
      this.period = sampleRate / frequency(pitch)
      this.increment = (2 ** ((this.delta * settings.strength) / 12) - 1) / this.period
    } else this.delta = 0
    if (++this.count % 8 === 0) this.port.postMessage({ pitch, target: this.voiced ? target : pitch })
  }

  private read(position: number) {
    const i = Math.floor(position)
    return this.ring[i] + (position - i) * (this.ring[i + 1] - this.ring[i])
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const input = inputs[0]?.[0]
    const output = outputs[0]?.[0]
    if (!output) return true
    const ramp = 1 / (0.004 * sampleRate)
    for (let i = 0; i < output.length; i++) {
      const x = input?.[i] ?? 0
      this.ring[this.index] = this.ring[this.index + this.size] = x
      if (++this.index >= this.size) this.index = 0
      if (--this.remaining === 0) {
        this.detect()
        this.remaining = this.hop
      }
      const at = this.index + this.size - this.lag
      const dry = this.ring[at]
      this.wet = this.voiced ? Math.min(1, this.wet + ramp) : Math.max(0, this.wet - ramp)
      if (!this.wet) {
        this.phase = 0
        output[i] = dry
        continue
      }
      const a = at + this.period * this.phase
      const crossfade = 0.5 - 0.5 * Math.cos(Math.PI * this.phase)
      const tuned = (1 - crossfade) * this.read(a) + crossfade * this.read(a - this.period)
      output[i] = dry + this.wet * (tuned - dry)
      this.phase += this.increment
      this.phase -= Math.floor(this.phase)
    }
    return true
  }
}
registerProcessor('forma-pitch', PitchMonitor)
