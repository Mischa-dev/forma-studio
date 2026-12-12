import { analyzePitch, retune, type PitchAnalysis, type Tuning } from './tuning'

export type Job = { id: number; rate: number } & (
  | { kind: 'analyze'; signal: Float32Array }
  | { kind: 'render'; channels: Float32Array[]; analysis: PitchAnalysis; settings: Tuning }
)

self.onmessage = ({ data }: MessageEvent<Job>) => {
  const { id, rate } = data
  try {
    if (data.kind === 'analyze') {
      const result = analyzePitch(data.signal, rate)
      self.postMessage({ id, result }, { transfer: [result.pitch.buffer, result.confidence.buffer] })
    } else {
      const result = retune(data.channels, rate, data.analysis, data.settings)
      self.postMessage({ id, result }, { transfer: result.map((ch) => ch.buffer) })
    }
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : 'Pitch correction failed' })
  }
}
