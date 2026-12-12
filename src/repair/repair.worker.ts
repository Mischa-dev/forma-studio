import type { Repair } from './model'
import { repairInPlace } from './processor'
import { spectrum } from './spectrum'

type Job = { samples: Float32Array[]; rate: number; steps?: Repair[]; size?: number; width?: number }
self.onmessage = ({ data }: MessageEvent<Job>) => {
  const { samples, steps, rate, size, width } = data
  try {
    if (steps) {
      repairInPlace(samples, rate, steps, (progress) => self.postMessage({ progress }))
      self.postMessage({ samples }, { transfer: samples.map((s) => s.buffer) })
    } else {
      const image = spectrum(samples, rate, width, 388, size)
      self.postMessage({ image }, { transfer: [image.power.buffer, image.peaks.buffer] })
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Audio processing failed.' })
  }
}
