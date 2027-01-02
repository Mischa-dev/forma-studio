import type { Voiced } from './follow'

/** Why a note may be wrong, most useful first. */
export type Doubt = 'between' | 'octave' | 'two' | 'same' | 'short' | 'faint' | 'sliding'
export type Hummed = {
  start: number // seconds
  end: number
  pitch: number // the nearest key on a piano, after allowing for a voice that sits between keys
  heard: number // what was really sung, with fractions
  other?: number // the next best key, when it is close
  velocity: number
  /** 0 when sure, 1 when guessing. */
  risk: number
  doubt?: Doubt
}
export const tune = { step: 0.25, slack: 0.12, cap: 1.6, turn: 5.2, pull: 0.55, gap: 0.05, least: 0.07 }
type Piece = { from: number; to: number; edge: number; onset: number }

/** Divide the voice into held notes: as few as explain the pitch, splitting where the sound restarts. */
export function pieces(v: Voiced, k = tune): Piece[] {
  const { pitch, hop, change, level } = v
  const found: Piece[] = []
  const bridge = Math.round(k.gap / hop)
  for (let from = 0; from < pitch.length;) {
    if (!pitch[from]) {
      from++
      continue
    }
    let to = from + 1
    for (let i = from; i < pitch.length && i - to <= bridge; i++) if (pitch[i]) to = i + 1
    found.push(...divide(from, to))
    from = to
  }
  return found

  function divide(from: number, to: number): Piece[] {
    let low = Infinity,
      high = -Infinity
    for (let i = from; i < to; i++)
      if (pitch[i]) {
        low = Math.min(low, pitch[i])
        high = Math.max(high, pitch[i])
      }
    const states = Math.round((high - low) / k.step) + 1
    let cost = new Float64Array(states)
    const count = to - from
    const back = new Int32Array(count * states).fill(-1)
    // A fresh start shows as a dip in loudness, a missing moment, or a change of colour.
    const fresh = new Float32Array(count)
    for (let i = 2; i < count - 2; i++) {
      const f = from + i
      let dip = 0
      const now = Math.min(level[f], level[f - 1])
      let before = -200,
        after = -200
      for (let j = 2; j <= 9; j++) {
        if (f - j >= from) before = Math.max(before, level[f - j])
        if (f + j < to) after = Math.max(after, level[f + j])
      }
      dip = Math.max(0, Math.min(before, after) - now - 1)
      const missing = pitch[f] ? 0 : 5
      fresh[i] = Math.min(18, 1.15 * dip + 0.8 * Math.max(0, change[f] - 1.2) + missing)
    }
    for (let i = 0; i < count; i++) {
      const f = from + i
      const p = pitch[f]
      const next = new Float64Array(states)
      let best = 0
      for (let s = 1; s < states; s++) if (cost[s] < cost[best]) best = s
      let peak = i > 3 && i < count - 4
      for (let j = -4; peak && j <= 4; j++)
        if (fresh[i + j] > fresh[i] || (j < 0 && fresh[i + j] === fresh[i])) peak = false
      const turn = i ? cost[best] + k.turn - (peak ? k.pull * fresh[i] : 0) : 0
      for (let s = 0; s < states; s++) {
        let c = cost[s]
        if (i && turn < c) {
          c = turn
          back[i * states + s] = best
        }
        next[s] = c + (p ? Math.min(k.cap, Math.max(0, Math.abs(p - low - s * k.step) - k.slack)) : 0)
      }
      cost = next
    }
    let s = 0
    for (let i = 1; i < states; i++) if (cost[i] < cost[s]) s = i
    const out: Piece[] = []
    let end = to
    for (let i = count - 1; i > 0; i--) {
      const was = back[i * states + s]
      if (was < 0) continue
      out.unshift({ from: from + i, to: end, edge: Math.abs(was - s) * k.step, onset: fresh[i] })
      end = from + i
      s = was
    }
    out.unshift({ from, to: end, edge: 99, onset: 18 })
    return out
  }
}

/** The pitch someone would name for a held note, ignoring the slide in and the fall at the end. */
function settled(v: Voiced, { from, to }: Piece) {
  const skip = Math.min(8, Math.floor((to - from) * 0.25)),
    drop = Math.min(5, Math.floor((to - from) * 0.15))
  const held: number[] = []
  for (let i = from + skip; i < to - drop; i++) if (v.pitch[i]) held.push(v.pitch[i])
  if (!held.length) for (let i = from; i < to; i++) if (v.pitch[i]) held.push(v.pitch[i])
  held.sort((a, b) => a - b)
  const part = (x: number) => held[Math.min(held.length - 1, Math.floor(held.length * x))] ?? 0
  const middle = held.slice(Math.floor(held.length * 0.25), Math.max(1, Math.ceil(held.length * 0.75)))
  return { heard: middle.reduce((a, b) => a + b, 0) / middle.length, spread: part(0.85) - part(0.15) }
}

/** How far the whole voice sits from the piano around each moment, allowing it to sink slowly. */
function leaning(notes: { heard: number; start: number; end: number }[]) {
  // Weigh long notes more. Angles make a quarter tone up and a quarter tone down the same.
  const at = (t: number, reach: number) => {
    let x = 0,
      y = 0
    for (const n of notes) {
      const w = Math.min(0.6, n.end - n.start) * Math.exp(-0.5 * (((n.start + n.end) / 2 - t) / reach) ** 2)
      x += w * Math.cos(2 * Math.PI * n.heard)
      y += w * Math.sin(2 * Math.PI * n.heard)
    }
    return { off: Math.atan2(y, x) / (2 * Math.PI), x, y }
  }
  let last = at(0, 1e6).off
  return notes.map((n) => {
    let { off } = at((n.start + n.end) / 2, 6)
    off += Math.round(last - off)
    return (last = off)
  })
}

export function readNotes(v: Voiced, k = tune): Hummed[] {
  const all = pieces(v, k)
    .map((p) => {
      const { heard, spread } = settled(v, p)
      let clear = 0,
        loud = -200,
        voiced = 0
      for (let i = p.from; i < p.to; i++) {
        if (v.pitch[i]) {
          clear += v.clear[i]
          voiced++
        }
        loud = Math.max(loud, v.level[i])
      }
      return { ...p, heard, spread, clear: clear / Math.max(1, voiced), loud, start: p.from * v.hop, end: p.to * v.hop }
    })
    .filter((n) => n.heard && n.end - n.start >= k.least)
  const top = Math.max(...all.map((n) => n.loud))
  const lean = leaning(all)
  return all.map((n, i) => {
    const exact = n.heard - lean[i],
      pitch = Math.round(exact)
    return {
      start: n.start,
      end: n.end,
      heard: n.heard,
      pitch,
      other: exact > pitch ? pitch + 1 : pitch - 1,
      velocity: Math.min(1, Math.max(0.35, 0.92 + (n.loud - top) / 40)),
      risk: 0,
    }
  })
}
