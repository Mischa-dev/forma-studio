// Band-limited single-cycle tables for the voice engine. The harmonic recipes,
// peak normalization and three tables per octave follow the Web Audio
// specification, so a note keeps its tone whichever engine plays it.
export const waveSize = 4096
export const waveRanges = 36
const partials = waveSize / 2

export type WaveName = 'sine' | 'sawtooth' | 'square' | 'triangle' | 'piano' | 'guitar'
export const waveNames: WaveName[] = ['sine', 'sawtooth', 'square', 'triangle', 'piano', 'guitar']

/** Sine partials of the two modelled string timbres. Index 0 is unused. */
export const strings = {
  guitar: [0, 1, 0.63, 0.21, -0.15, -0.28, -0.1, 0.033, 0.091, 0.042, 0.005, -0.03, -0.014],
  piano: [0, 1, 0.44, 0.21, 0.061, 0.12, 0.034, 0.016, 0.011, 0.004, 0.002],
}

function harmonic(name: WaveName, n: number) {
  const odd = n % 2 === 1
  switch (name) {
    case 'sine':
      return n === 1 ? 1 : 0
    case 'sawtooth':
      return ((odd ? 1 : -1) * 2) / (Math.PI * n)
    case 'square':
      return odd ? 4 / (Math.PI * n) : 0
    case 'triangle':
      return odd ? ((n % 4 === 1 ? 1 : -1) * 8) / (Math.PI * n) ** 2 : 0
    default:
      return strings[name][n] ?? 0
  }
}

// An in-place radix-2 transform. Real sine partials enter as a conjugate pair
// in the imaginary part, leaving the finished cycle in the real part.
function transform(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i >= j) continue
    ;[re[i], re[j]] = [re[j], re[i]]
    ;[im[i], im[j]] = [im[j], im[i]]
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2,
      angle = (2 * Math.PI) / size
    for (let k = 0; k < half; k++) {
      const c = Math.cos(angle * k),
        s = Math.sin(angle * k)
      for (let i = k; i < n; i += size) {
        const j = i + half
        const x = re[j] * c - im[j] * s,
          y = re[j] * s + im[j] * c
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  }
}

/** Every range of one wave, back to back. Each row repeats its first sample at
 * the end so interpolation never has to wrap. */
export function waveTable(name: WaveName) {
  // A lone fundamental never aliases, and so needs only one row.
  const rows = name === 'sine' ? 1 : waveRanges
  const table = new Float32Array(rows * (waveSize + 1))
  let scale = 1
  for (let row = 0; row < rows; row++) {
    const count = Math.floor(partials * 2 ** (-row / 3))
    const re = new Float64Array(waveSize),
      im = new Float64Array(waveSize)
    for (let n = 1; n <= Math.min(count, partials - 1); n++) {
      const b = harmonic(name, n)
      im[n] = -b / 2
      im[waveSize - n] = b / 2
    }
    transform(re, im)
    if (row === 0) scale = 1 / re.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0)
    const start = row * (waveSize + 1)
    for (let i = 0; i <= waveSize; i++) table[start + i] = re[i % waveSize] * scale
  }
  return table
}
