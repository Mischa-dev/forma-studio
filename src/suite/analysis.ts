import { clamp } from './model'

export type Spectrum = { samples: Float32Array; bands: Float32Array; energy: number }
// Real input, radix-2 decimation in time. A Hann window keeps leakage down
// when a preview window cuts through a note.
export function analyse(samples: Float32Array, rate: number, bandCount = 96): Spectrum {
  const n = samples.length
  if (n < 2 || n & (n - 1)) throw Error('Analysis size must be a power of two.')
  const re = new Float32Array(n),
    im = new Float32Array(n)
  let rms = 0
  for (let k = 0, j = 0; k < n; k++) {
    const sample = samples[k]
    rms += sample * sample
    re[j] = sample * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (n - 1)))
    let v = n >> 1
    for (; v && j & v; v >>= 1) j ^= v
    j ^= v
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2,
      phase = (-2 * Math.PI) / len
    for (let j = 0; j < half; j++) {
      const c = Math.cos(j * phase),
        s = Math.sin(j * phase)
      for (let k = j; k < n; k += len) {
        const a = k + half,
          x = c * re[a] - s * im[a],
          y = s * re[a] + c * im[a]
        re[a] = re[k] - x
        im[a] = im[k] - y
        re[k] += x
        im[k] += y
      }
    }
  }
  const bands = new Float32Array(bandCount)
  const index = (k: number) =>
    clamp(Math.floor((35 * (Math.min(18000, rate / 2) / 35) ** (k / bandCount) * n) / rate), 1, n / 2 - 1)
  for (let k = 0; k < bandCount; k++) {
    const first = index(k),
      last = Math.max(first + 1, index(k + 1))
    let a = 0
    for (let j = first; j < last; j++) a = Math.max(a, re[j] * re[j] + im[j] * im[j])
    bands[k] = clamp((10 * Math.log10(1e-12 + (a * 16) / (n * n)) + 70) / 70, 0, 1)
  }
  return { samples, bands, energy: clamp(Math.sqrt(rms / n) * 3.5, 0, 1) }
}
export function spectrumAt(buffer: AudioBuffer | undefined, time: number) {
  const samples = new Float32Array(2048)
  if (buffer) {
    const start = Math.round(time * buffer.sampleRate) - 1024
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch)
      for (let j = Math.max(0, -start); j < Math.min(samples.length, data.length - start); j++)
        samples[j] += data[start + j] / buffer.numberOfChannels
    }
  }
  return analyse(samples, buffer?.sampleRate || 48000)
}
