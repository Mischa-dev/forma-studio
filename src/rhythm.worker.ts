import { analyzeRhythm } from './warp'

self.onmessage = ({ data }: MessageEvent<{ channels: Float32Array[]; rate: number; preferred?: number }>) => {
  const { channels, rate, preferred } = data
  self.postMessage(analyzeRhythm(channels, rate, preferred))
}
