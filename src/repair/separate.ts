import { Transform } from './fft'

// A horizontal ridge persists across frames; a vertical attack spans bins.
// Use one rolling neighborhood rather than retaining a whole spectrogram.
// Power medians give complementary soft masks, not instrument recognition.
export function separate(
  raw: Float32Array,
  rate: number,
  from: number,
  to: number,
  tonal: boolean,
  strength: number,
) {
  const size = rate <= 32000 ? 1024 : rate <= 64000 ? 2048 : 4096,
    hop = size / 4
  const transform = new Transform(size),
    scan = new Transform(size)
  const bins = size / 2 + 1,
    radius = 5
  const first = Math.floor((from - size / 2) / hop) * hop
  const frames = Array.from({ length: 2 * radius + 1 }, (_, k) =>
    scan.read(raw, first + (k - radius) * hop).slice(),
  )
  const out = new Float32Array(to - from)
  const scratch = new Float64Array(frames.length)
  function median() {
    for (let n = 1; n < scratch.length; n++) {
      const v = scratch[n]
      let k = n
      while (k > 0 && scratch[k - 1] > v) {
        scratch[k] = scratch[k - 1]
        k--
      }
      scratch[k] = v
    }
    return scratch[radius]
  }
  for (let center = first; center < to + size / 2; center += hop) {
    const power = transform.read(raw, center)
    for (let bin = 0; bin < bins; bin++) {
      for (let k = 0; k < frames.length; k++) scratch[k] = frames[k][bin]
      const held = median()
      for (let k = 0; k < frames.length; k++)
        scratch[k] = power[Math.min(bins - 1, Math.max(0, bin + k - radius))]
      const hit = median()
      transform.gain(bin, held / (held + hit + 1e-18))
    }
    transform.fft(true)
    const start = center - size / 2
    // At quarter-window hops the four squared Hann windows sum to 1.5.
    for (let i = Math.max(from, start); i < Math.min(to, start + size); i++) {
      const k = i - start
      out[i - from] += (transform.real[k] * transform.hann[k]) / 1.5
    }
    const next = frames.shift()!
    next.set(scan.read(raw, center + (radius + 1) * hop))
    frames.push(next)
  }
  const mix = Math.min(100, Math.max(0, strength)) / 100
  for (let i = 0; i < out.length; i++) {
    const dry = raw[from + i],
      wet = tonal ? out[i] : dry - out[i]
    out[i] = dry + mix * (wet - dry)
  }
  return out
}
