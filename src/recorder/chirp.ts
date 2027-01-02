export const chirpLength = 0.03

/** A short rising chirp, easy to find again in a noisy room. */
export function chirp(rate: number) {
  const out = new Float32Array(Math.round(rate * chirpLength))
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    out[i] = Math.sin(2 * Math.PI * (900 * t + ((5000 - 900) / (2 * chirpLength)) * t * t)) * Math.sin((Math.PI * i) / out.length) ** 2
  }
  return out
}
/** Where the chirp is in a recording, in samples, and how far it stands out. */
export function find(sound: Float32Array, mark: Float32Array) {
  let at = 0,
    most = 0,
    total = 0
  const spots = Math.max(1, sound.length - mark.length)
  for (let i = 0; i < spots; i++) {
    let v = 0
    for (let k = 0; k < mark.length; k++) v += sound[i + k] * mark[k]
    v = Math.abs(v)
    total += v
    if (v > most) {
      most = v
      at = i
    }
  }
  return { at, clear: total ? (most * spots) / total : 0 }
}
/** The middle of the delays that were heard clearly, if they agree with each other. */
export function agree(heard: { at: number; clear: number }[], rate: number) {
  const good = heard
    .filter((h) => h.clear > 8)
    .map((h) => h.at / rate)
    .sort((a, b) => a - b)
  if (good.length < 4) return undefined
  const middle = good[good.length >> 1]
  return good.filter((v) => Math.abs(v - middle) < 0.003).length >= 4 ? middle : undefined
}
