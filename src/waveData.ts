import { sourceBuffer } from './audioBuffers'

/** A recording prepared for drawing at any scale. */
export type WaveData = {
  rate: number
  length: number
  /** The louder channel, for drawing the wave itself. */
  main: Float32Array
  channels: Float32Array[]
  /** Lowest and highest value of all channels, for each block of samples. */
  low: Float32Array
  high: Float32Array
  peak: number
}
export const blockSize = 128
const made = new WeakMap<AudioBuffer, WaveData>()
export function waveData(buffer: AudioBuffer): WaveData {
  const saved = made.get(buffer)
  if (saved) return saved
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  const count = Math.ceil(buffer.length / blockSize)
  const low = new Float32Array(count),
    high = new Float32Array(count)
  let peak = 0,
    main = channels[0]
  for (const data of channels) {
    let loudest = 0
    for (let b = 0; b < count; b++) {
      let a = low[b],
        z = high[b]
      for (let i = b * blockSize, end = Math.min(data.length, i + blockSize); i < end; i++) {
        const v = data[i]
        if (v < a) a = v
        if (v > z) z = v
      }
      low[b] = a
      high[b] = z
      loudest = Math.max(loudest, -a, z)
    }
    if (loudest > peak) {
      peak = loudest
      main = data
    }
  }
  const data = { rate: buffer.sampleRate, length: buffer.length, main, channels, low, high, peak }
  made.set(buffer, data)
  return data
}
export const loadWave = async (url: string) =>
  waveData(await sourceBuffer(new OfflineAudioContext(2, 1, 44100), url))

/** The lowest and highest value between two points in the recording. */
export function range(w: WaveData, from: number, to: number): [number, number] {
  let a = 0,
    z = 0,
    first = true
  const add = (low: number, high: number) => {
    a = first ? low : Math.min(a, low)
    z = first ? high : Math.max(z, high)
    first = false
  }
  from = Math.max(0, Math.floor(from))
  to = Math.min(w.length, Math.ceil(to))
  if (to - from > blockSize * 2) {
    const end = Math.ceil(to / blockSize)
    for (let b = Math.floor(from / blockSize); b < end; b++) add(w.low[b], w.high[b])
  } else for (const data of w.channels) for (let i = from; i < to; i++) add(data[i], data[i])
  return [a, z]
}
