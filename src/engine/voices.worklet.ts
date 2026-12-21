import { Bank, Bus, type Message } from './dsp'
declare const sampleRate: number, currentFrame: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    params: { bend: Float32Array },
  ): boolean
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: { bus: number } }) => AudioWorkletProcessor,
): void

// Every track shares this scope, so sounds and wave tables arrive only once.
const bank = new Bank()
const fleet = new Set<Bus>()
const buses = new Map<number, Bus>()
const closed = new Set<number>()
function find(id: number) {
  let bus = buses.get(id)
  if (!bus) buses.set(id, (bus = new Bus(bank, sampleRate, fleet)))
  return bus
}

/** Receives all messages in order, so a sound always precedes its first note. */
class Desk extends AudioWorkletProcessor {
  constructor() {
    super()
    this.port.onmessage = ({ data: m }: MessageEvent<Message>) => {
      if ('voices' in m) {
        for (const v of m.voices) if (!closed.has(v.bus)) find(v.bus).add(v)
      } else if ('release' in m) buses.get(m.bus)?.release(m.release, m.env, m.end, currentFrame)
      else if ('drop' in m) buses.get(m.drop)?.drop(m.from)
      else if ('close' in m) {
        buses.get(m.close)?.close()
        buses.delete(m.close)
        closed.add(m.close)
      } else if ('tables' in m) bank.tables = m.tables
      else if (m.channels) bank.buffers.set(m.buffer, m.channels)
      else bank.buffers.delete(m.buffer)
    }
  }
  process() {
    return true
  }
}
class Voices extends AudioWorkletProcessor {
  private id: number
  constructor(options: { processorOptions: { bus: number } }) {
    super()
    this.id = options.processorOptions.bus
    if (!closed.has(this.id)) find(this.id)
  }
  static get parameterDescriptors() {
    return [{ name: 'bend', defaultValue: 0, minValue: -4800, maxValue: 4800, automationRate: 'k-rate' }]
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][], params: { bend: Float32Array }) {
    const bus = buses.get(this.id)
    // While the page sets a new output up, or after a track is gone.
    if (!bus) return !closed.has(this.id)
    bus.render(outputs[0], currentFrame, params.bend[0])
    return true
  }
}
registerProcessor('forma-voice-desk', Desk)
registerProcessor('forma-voices', Voices)
