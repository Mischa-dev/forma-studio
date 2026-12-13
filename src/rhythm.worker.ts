import { analyzeRhythm } from './warp'

self.onmessage = ({
  data,
}: MessageEvent<{ channels: Float32Array[]; rate: number; preferred?: number; lead: number }>) => {
  const { channels, rate, preferred, lead } = data
  self.postMessage(analyzeRhythm(channels, rate, preferred, lead))
}
