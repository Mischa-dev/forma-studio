/** Repeatable randomness. The same song and settings always give the same
 * performance, on every computer, so undo, export and sharing agree. */
export function random(...parts: (number | string)[]) {
  let h = 2166136261
  for (const part of parts) {
    const text = String(part) + '|'
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export type Random = ReturnType<typeof random>
/** Mostly near zero, rarely beyond one. Closer to how people drift than an even spread. */
export const drift = (r: Random) => (r() + r() + r() - 1.5) / 0.9
export const pick = <T>(r: Random, list: readonly T[]) => list[Math.floor(r() * list.length)]
