import { analyzeRhythm } from '../warp'
self.onmessage = (event: MessageEvent<{ mono: Float32Array; rate: number; preferred: number }>) => {
  const { mono, rate, preferred } = event.data
  const result = analyzeRhythm([mono], rate, preferred)
  self.postMessage(result)
}
