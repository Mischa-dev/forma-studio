import { resonances } from './dsp'

/** Two pitch periods of the current mouth shape, for a small display. */
export function mouthTrace(vowel: number, size: number, count = 128) {
  const hz = resonances(vowel).map((f) => f * (0.75 + size * 0.5))
  const wave = Array.from({ length: count }, (_, i) => {
    const t = ((i % (count / 2)) / (count / 2)) * 0.0075
    return hz.reduce((sum, f, k) => sum + Math.sin(2 * Math.PI * f * t) * Math.exp(-t * (260 + 130 * k)), 0)
  })
  const peak = Math.max(...wave.map(Math.abs))
  return wave.map((v) => v / peak)
}
