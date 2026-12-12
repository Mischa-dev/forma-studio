import { Transform } from './fft'
export type Plot = { width: number; height: number; power: Uint8ClampedArray; peaks: Float32Array }
export const lowBin = 28
export const plotFrequency = (v: number, max: number) => (v <= 0 ? 0 : lowBin * (max / lowBin) ** v)
export const plotY = (hz: number, max: number) =>
  Math.min(1, Math.max(0, Math.log(Math.max(hz, lowBin) / lowBin) / Math.log(max / lowBin)))
export function spectrum(
  samples: Float32Array[],
  rate: number,
  width = 1100,
  height = 360,
  size = 4096,
): Plot {
  const n = samples[0].length,
    fft = new Transform(size)
  const power = new Uint8ClampedArray(width * height),
    peaks = new Float32Array(width * 2)
  const step = n / width,
    band = new Float64Array(size / 2 + 1)
  const bins = Uint16Array.from({ length: height + 1 }, (_, j) =>
    Math.min(size / 2, Math.round((plotFrequency(j / height, rate / 2) * size) / rate)),
  )
  for (let k = 0; k < width; k++) {
    band.fill(0)
    let min = 0,
      max = 0
    for (const data of samples) {
      for (let x = Math.floor(k * step); x < Math.min(n, Math.ceil((k + 1) * step)); x++) {
        min = Math.min(min, data[x])
        max = Math.max(max, data[x])
      }
      const p = fft.read(data, Math.floor((k + 0.5) * step))
      for (let j = 0; j < band.length; j++) band[j] = Math.max(band[j], p[j])
    }
    peaks[k * 2] = min
    peaks[k * 2 + 1] = max
    for (let j = 0; j < height; j++) {
      let value = band[bins[j]]
      for (let i = bins[j] + 1; i < bins[j + 1]; i++) value = Math.max(value, band[i])
      power[k + (height - j - 1) * width] = (1 + (10 * Math.log10(Math.max(1e-12, value))) / 108) * 255
    }
  }
  return { width, height, power, peaks }
}
