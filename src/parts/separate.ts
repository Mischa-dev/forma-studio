import { FFT } from './fft'

// The spectrogram and segment layout SCNet was trained with. The network sees
// 11 seconds at a time, so a song is cut into overlapping segments that are
// faded back together.
export const rate = 44100
export const partNames = ['vocals', 'drums', 'bass', 'rest'] as const
export type Part = (typeof partNames)[number]
const size = 4096,
  hop = 1024,
  bins = size / 2 + 1,
  frames = 476
const segment = 485100,
  padded = (frames - 1) * hop
const overlap = segment / 4,
  step = segment - overlap
export const inputShape = [1, 4, bins, frames]
const plane = bins * frames
// The order the network returns its parts in. The third is everything else.
const heard = { drums: 0, bass: 1, vocals: 3 } as const

const fft = new FFT(size)
const re = new Float64Array(size),
  im = new Float64Array(size)
const scale = 1 / Math.sqrt(size)

/** Both channels travel through one transform, left as real and right as imaginary. */
export function spectrum(left: Float32Array, right: Float32Array) {
  const out = new Float32Array(4 * plane)
  const last = padded - 1
  for (let f = 0; f < frames; f++) {
    const from = f * hop - size / 2
    for (let i = 0; i < size; i++) {
      let at = from + i
      if (at < 0) at = -at
      else if (at > last) at = 2 * last - at
      re[i] = left[at] ?? 0
      im[i] = right[at] ?? 0
    }
    fft.run(re, im)
    for (let k = 0; k < bins; k++) {
      const m = (size - k) % size,
        at = k * frames + f,
        half = scale / 2
      out[at] = (re[k] + re[m]) * half
      out[plane + at] = (im[k] - im[m]) * half
      out[2 * plane + at] = (im[k] + im[m]) * half
      out[3 * plane + at] = (re[m] - re[k]) * half
    }
  }
  return out
}

/** Back to sound. `base` is where this part's four planes start. */
export function sound(spec: Float32Array, base: number): [Float32Array, Float32Array] {
  const left = new Float32Array(padded),
    right = new Float32Array(padded)
  const cover = new Uint8Array(padded)
  for (let f = 0; f < frames; f++) {
    for (let k = 0; k < bins; k++) {
      const at = base + k * frames + f
      const lr = spec[at],
        li = spec[at + plane],
        rr = spec[at + 2 * plane],
        ri = spec[at + 3 * plane]
      // Conjugated, so that the forward transform runs backwards.
      re[k] = lr - ri
      im[k] = -(li + rr)
      if (k && k < size / 2) {
        re[size - k] = lr + ri
        im[size - k] = li - rr
      }
    }
    fft.run(re, im)
    const from = f * hop - size / 2
    for (let i = Math.max(0, -from); i < size && from + i < padded; i++) {
      left[from + i] += re[i] * scale
      right[from + i] -= im[i] * scale
      cover[from + i]++
    }
  }
  for (let i = 0; i < padded; i++) {
    left[i] /= cover[i]
    right[i] /= cover[i]
  }
  return [left, right]
}

export type Parts = Record<Part, [Float32Array, Float32Array]>
export type Network = (spec: Float32Array) => Promise<Float32Array>

/** Split a recording. Added together, the parts are exactly the recording again. */
export async function separate(
  [left, right]: [Float32Array, Float32Array],
  network: Network,
  progress: (done: number) => void = () => {},
): Promise<Parts> {
  const length = left.length
  const pair = (): [Float32Array, Float32Array] => [new Float32Array(length), new Float32Array(length)]
  const parts: Parts = { vocals: pair(), drums: pair(), bass: pair(), rest: pair() }
  let sum = 0,
    power = 0
  for (let i = 0; i < length; i++) {
    const x = (left[i] + right[i]) / 2
    sum += x
    power += x * x
  }
  const mean = sum / length
  // Nearly opposite channels leave a silent middle, so never boost past reason.
  const level = Math.max(Math.sqrt(Math.max(0, power / length - mean * mean)), 1e-3)
  const count = Math.max(1, Math.ceil((length - overlap) / step))
  for (let n = 0; n < count; n++) {
    const start = n * step
    const cut = (x: Float32Array) => {
      const out = new Float32Array(padded)
      out.set(x.subarray(start, start + segment))
      return out
    }
    const a = cut(left),
      b = cut(right)
    if (a.some((x) => Math.abs(x) > 1e-4) || b.some((x) => Math.abs(x) > 1e-4)) {
      const size = Math.min(segment, length - start)
      for (let i = 0; i < size; i++) {
        a[i] = (a[i] - mean) / level
        b[i] = (b[i] - mean) / level
      }
      const spec = await network(spectrum(a, b))
      for (const [part, index] of Object.entries(heard) as [keyof typeof heard, number][]) {
        const made = sound(spec, index * 4 * plane)
        for (const side of [0, 1])
          for (let i = 0; i < size; i++) {
            const fade =
              (n ? Math.min(1, (i + 0.5) / overlap) : 1) *
              (n < count - 1 ? Math.min(1, (segment - i - 0.5) / overlap) : 1)
            parts[part][side][start + i] += made[side][i] * level * fade
          }
      }
    }
    progress((n + 1) / count)
  }
  for (const [side, whole] of [left, right].entries()) {
    const { vocals, drums, bass, rest } = parts
    for (let i = 0; i < length; i++)
      rest[side][i] = whole[i] - vocals[side][i] - drums[side][i] - bass[side][i]
  }
  return parts
}
