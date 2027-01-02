import { slower } from '../listen/pitches'

/** Everything is compared and listened to at this rate, in mono. */
export const earRate = 22050

export function toEar(x: Float32Array<ArrayBuffer>, rate: number): Float32Array<ArrayBuffer> {
  const halves = Math.max(0, Math.floor(Math.log2(rate / earRate) + 1e-6))
  const low = halves ? (slower(x, halves) as Float32Array<ArrayBuffer>) : x
  const now = rate / 2 ** halves
  if (now === earRate) return low
  const out = new Float32Array(Math.floor((low.length * earRate) / now))
  for (let i = 0; i < out.length; i++) {
    const at = (i * now) / earRate,
      k = Math.floor(at)
    out[i] = (low[k] ?? 0) * (1 - at + k) + (low[k + 1] ?? 0) * (at - k)
  }
  return out
}
export function sum(parts: Float32Array[]) {
  const out = new Float32Array(Math.max(0, ...parts.map((p) => p.length)))
  for (const p of parts) for (let i = 0; i < p.length; i++) out[i] += p[i]
  return out
}
function likeness(a: Float32Array, b: Float32Array) {
  let ab = 0,
    aa = 1e-12,
    bb = 1e-12
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0,
      y = b[i] ?? 0
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return ab / Math.sqrt(aa * bb)
}
/** People often download the finished song with its stems. It is the one that
 *  sounds like all of the others together, and playing it too doubles everything. */
export function findMix(parts: Float32Array[], named: boolean[]) {
  const loud = parts.filter((p) => p.some((v) => Math.abs(v) > 1e-4)).length
  if (loud < 3) return -1
  const all = sum(parts)
  let best = -1,
    most = 0
  parts.forEach((p, i) => {
    const others = all.slice()
    for (let k = 0; k < p.length; k++) others[k] -= p[k]
    const value = likeness(p, others) + (named[i] ? 0.1 : 0)
    if (value > most) {
      most = value
      best = i
    }
  })
  // A part that fills most of a song resembles it too, so be strict.
  if (best < 0 || most <= (named[best] ? 0.8 : 0.95)) return -1
  // The same part twice sounds nearly like the song, but only a real mix holds
  // the other parts as well.
  const mix = parts[best]
  const others = parts.filter((p, i) => i !== best && p.some((v) => Math.abs(v) > 1e-4))
  const shares = others.map((p) => shareOf(mix, p))
  const loudest = Math.max(...shares)
  return shares.filter((v) => v > loudest * 0.3).length > others.length * 0.6 ? best : -1
}
/** How loudly one recording is heard inside another, where 1 is as loud as it is alone. */
function shareOf(mix: Float32Array, part: Float32Array) {
  let both = 0,
    own = 1e-12
  for (let i = 0; i < part.length; i++) {
    both += (mix[i] ?? 0) * part[i]
    own += part[i] * part[i]
  }
  return both / own
}
/** A copy of the song with a tick on every beat, higher on the first of each bar. */
export function clickTrack(song: Float32Array, bpm: number, beats: number) {
  const out = Float32Array.from(song, (v) => v * 0.6)
  const tick = Math.round(earRate * 0.03)
  for (let n = 0; ; n++) {
    const from = Math.round((n * 60 * earRate) / bpm)
    if (from >= out.length) return out
    const pitch = n % beats ? 1000 : 1600
    for (let i = 0; i < tick && from + i < out.length; i++)
      out[from + i] += 0.35 * Math.sin((2 * Math.PI * pitch * i) / earRate) * (1 - i / tick) ** 2
  }
}
