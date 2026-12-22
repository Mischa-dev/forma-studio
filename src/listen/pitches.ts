import { FFT } from '../parts/fft'

// What notes are sounding, in the manner of Mauch and Dixon's approximate
// transcription: a spectrum with three slots per semitone, evened out so loud
// and quiet instruments count alike, then explained as a mix of notes that each
// carry their overtones.
export const listenRate = 11025
const size = 8192,
  hop = 1024
const lowest = 21,
  octaves = 7,
  slots = octaves * 36 + 36
const noteCount = octaves * 12 + 1

/** Halve the rate twice, keeping what's below the new limit. */
export function slower(x: Float32Array, times = 2): Float32Array {
  const taps = 31,
    middle = (taps - 1) / 2
  const filter = Float32Array.from({ length: taps }, (_, i) => {
    const t = i - middle
    const ideal = t ? Math.sin((Math.PI * t) / 2.2) / (Math.PI * t) : 1 / 2.2
    return ideal * (0.54 + 0.46 * Math.cos((Math.PI * t) / middle))
  })
  for (let n = 0; n < times; n++) {
    const out = new Float32Array(Math.floor(x.length / 2))
    for (let i = 0; i < out.length; i++) {
      let sum = 0
      for (let j = Math.max(0, middle - 2 * i); j < taps && 2 * i + j - middle < x.length; j++)
        sum += x[2 * i + j - middle] * filter[j]
      out[i] = sum
    }
    x = out
  }
  return x
}

export type Spectra = { frames: Float32Array[]; seconds: number }
export function spectra(x: Float32Array): Spectra {
  const fft = new FFT(size),
    re = new Float64Array(size),
    im = new Float64Array(size)
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  const frames: Float32Array[] = []
  for (let at = 0; at < x.length; at += hop) {
    for (let i = 0; i < size; i++) {
      re[i] = (x[at + i - size / 2] ?? 0) * window[i]
      im[i] = 0
    }
    fft.run(re, im)
    const mags = new Float32Array(slots)
    for (let s = 0; s < slots; s++) {
      const bin = ((440 * 2 ** ((lowest - 1 / 3 + s / 3 - 69) / 12)) / listenRate) * size
      const k = Math.floor(bin),
        part = bin - k
      if (k + 1 >= size / 2) break
      mags[s] = Math.hypot(re[k], im[k]) * (1 - part) + Math.hypot(re[k + 1], im[k + 1]) * part
    }
    frames.push(mags)
  }
  return { frames, seconds: hop / listenRate }
}

/** How far the recording sits from concert pitch, in thirds of a semitone. */
export function tuningOf({ frames }: Spectra) {
  let x = 0,
    y = 0
  for (const f of frames)
    for (let s = 0; s < slots; s++) {
      const angle = (2 * Math.PI * (s - 1)) / 3
      x += f[s] * Math.cos(angle)
      y += f[s] * Math.sin(angle)
    }
  return (Math.atan2(y, x) * 3) / (2 * Math.PI)
}

const overtones = 8
// What each note looks like: its own pitch and fainter overtones above it.
const profiles = Array.from({ length: noteCount }, (_, n) => {
  const shape = new Float32Array(slots)
  for (let h = 1; h <= overtones; h++) {
    const center = 1 + 3 * (n + 12 * Math.log2(h)),
      level = 0.7 ** (h - 1)
    for (let s = Math.max(0, Math.floor(center) - 1); s <= center + 2 && s < slots; s++)
      shape[s] += level * Math.max(0, 1 - Math.abs(s - center) / 1.5)
  }
  return shape
})

/** The notes heard between two times, by pitch, starting from the lowest A. */
export function notesBetween(all: Spectra, from: number, to: number, tuning: number): Float32Array {
  const first = Math.max(0, Math.round(from / all.seconds)),
    last = Math.max(first + 1, Math.min(all.frames.length, Math.round(to / all.seconds)))
  const picked = all.frames.slice(first, last)
  const line = new Float32Array(slots)
  const column = new Float32Array(picked.length)
  if (!picked.length) return new Float32Array(noteCount)
  for (let s = 0; s < slots; s++) {
    // The middle value over time ignores drum hits, which come and go.
    picked.forEach((f, i) => {
      const at = s + tuning,
        k = Math.floor(at)
      column[i] = (f[k] ?? 0) * (1 - at + k) + (f[k + 1] ?? 0) * (at - k)
    })
    line[s] = column.sort()[picked.length >> 1]
  }
  const even = new Float32Array(slots)
  const reach = 27
  for (let s = 0; s < slots; s++) {
    let sum = 0,
      power = 0,
      n = 0
    for (let j = Math.max(0, s - reach); j <= Math.min(slots - 1, s + reach); j++, n++) {
      sum += line[j]
      power += line[j] ** 2
    }
    const mean = sum / n,
      spread = Math.sqrt(Math.max(0, power / n - mean * mean))
    if (line[s] > mean && spread > 1e-9) even[s] = ((line[s] - mean) / spread) * Math.sqrt(spread)
  }
  // Find the mix of notes that best explains it, never less than nothing of each.
  const notes = new Float32Array(noteCount).fill(1),
    target = profiles.map((p) => p.reduce((sum, v, s) => sum + v * even[s], 0))
  const made = new Float32Array(slots)
  for (let round = 0; round < 40; round++) {
    made.fill(0)
    for (let n = 0; n < noteCount; n++)
      if (notes[n] > 1e-6) for (let s = 3 * n; s < slots; s++) made[s] += notes[n] * profiles[n][s]
    for (let n = 0; n < noteCount; n++) {
      if (notes[n] <= 1e-6) continue
      let sum = 1e-6
      for (let s = 3 * n; s < slots; s++) sum += made[s] * profiles[n][s]
      notes[n] *= Math.max(0, target[n]) / sum
    }
  }
  // A kick drum is a low note with nothing above it. A real bass note has overtones.
  for (let n = 0; lowest + n < 46; n++) {
    const own = even[3 * n + 1],
      above =
        Math.max(...even.subarray(3 * n + 36, 3 * n + 39)) +
        Math.max(...even.subarray(3 * n + 57, 3 * n + 60))
    if (own > 0) notes[n] *= Math.min(1, 0.2 + above / own)
  }
  return notes
}
export const pitchOf = (note: number) => lowest + note
