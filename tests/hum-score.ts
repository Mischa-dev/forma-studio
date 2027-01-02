import type { Sung } from './hum-voices'
/** Pair each written note with one real note, as mir_eval does: start within 50 ms, pitch within half a semitone. */
export function pair(real: Sung[], heard: Sung[], ends = false, slack = 0.05, octaves = false) {
  const fits = (a: Sung, b: Sung) => {
    let off = Math.abs(a.pitch - b.pitch)
    if (octaves) off = Math.abs(off - 12 * Math.round(off / 12))
    return (
      Math.abs(a.start - b.start) <= slack + 1e-9 &&
      off <= 0.5 + 1e-9 &&
      (!ends || Math.abs(a.end - b.end) <= Math.max(slack, 0.2 * (a.end - a.start)) + 1e-9)
    )
  }
  const by = new Array<number>(real.length).fill(-1)
  const seek = (h: number, seen: Set<number>): boolean => {
    for (let r = 0; r < real.length; r++) {
      if (seen.has(r) || !fits(real[r], heard[h])) continue
      seen.add(r)
      if (by[r] < 0 || seek(by[r], seen)) {
        by[r] = h
        return true
      }
    }
    return false
  }
  heard.forEach((_, h) => seek(h, new Set()))
  return by
}
export const score = (right: number, heard: number, real: number) =>
  heard + real ? (2 * right) / (heard + real) : 0
