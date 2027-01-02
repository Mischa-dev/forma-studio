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
export const tune = { step: 0.25, slack: 0.1, cap: 1.8, turn: 8.6, again: 5.6, pull: 0.92, gap: 0.05, least: 0.055, rise: 7, pass: 0.07, home: 0.16 }
type Piece = { from: number; to: number; edge: number; onset: number; slid?: boolean }

/** How strongly each moment sounds like a fresh start: a dip in loudness, a missing moment or a change of colour. */
function freshness({ pitch, level, change }: Voiced) {
  const fresh = new Float32Array(pitch.length)
  for (let f = 2; f < fresh.length - 2; f++) {
    const now = Math.min(level[f], level[f - 1])
    let before = -200,
      after = -200
    for (let j = 2; j <= 9; j++) {
      before = Math.max(before, level[f - j] ?? -200)
      after = Math.max(after, level[f + j] ?? -200)
    }
    const dip = Math.max(0, Math.min(before, after) - now - 1)
    fresh[f] = Math.min(18, 1.15 * dip + 0.8 * Math.max(0, change[f] - 1.2) + (pitch[f] ? 0 : 5))
  }
  return fresh
}

/** Divide the voice into held notes: as few as explain the pitch, splitting where the sound restarts. */
function pieces(v: Voiced, starts: Float32Array, k: typeof tune): Piece[] {
  const { pitch, hop } = v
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
    const fresh = starts.subarray(from, to)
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
        // The same note again shows only in the sound, never in the pitch.
        const again = i && peak ? cost[s] + k.again - k.pull * fresh[i] : c
        if (again < c) {
          c = again
          back[i * states + s] = s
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
  const lean = notes.map((n) => {
    let { off } = at((n.start + n.end) / 2, 6)
    off += Math.round(last - off)
    return (last = off)
  })
  // Half a semitone flat and half a semitone sharp sound alike, so stay near where the tune began.
  const first = lean.slice(0, 5)
  const whole = Math.round(first.reduce((a, b) => a + b, 0) / Math.max(1, first.length))
  return lean.map((n) => n - whole)
}

/** A slide passes through the keys between two notes without stopping. Give it to the note it leads to. */
function joinSlides(v: Voiced, list: Piece[], k: typeof tune) {
  const out = list.map((p) => ({ ...p }))
  const middle = (p: Piece) => settled(v, p).heard
  for (let i = 1; i < out.length - 1; i++) {
    const p = out[i],
      before = out[i - 1],
      after = out[i + 1]
    if ((p.to - p.from) * v.hop > k.pass || before.to !== p.from || after.from !== p.to) continue
    const now = middle(p),
      a = middle(before),
      b = middle(after)
    if ((now - a) * (b - now) <= 0) continue
    // It must still be moving, by most of the way from one note to the other.
    const ends = (f: number, n: number) => {
      let sum = 0,
        count = 0
      for (let j = f; j < f + n; j++)
        if (v.pitch[j]) {
          sum += v.pitch[j]
          count++
        }
      return count ? sum / count : now
    }
    const moved = (ends(p.to - 3, 3) - ends(p.from, 3)) * Math.sign(b - a)
    if (moved < 0.35 * Math.abs(b - a) || moved / (p.to - p.from) < 0.05) continue
    after.from = p.from
    after.edge = Math.abs(b - a)
    after.onset = Math.max(after.onset, p.onset)
    after.slid = true
    out.splice(i--, 1)
  }
  return out
}

/** Move each start to where the voice comes back, rather than the middle of the dip before it. */
function tighten(v: Voiced, list: Piece[], k: typeof tune) {
  for (const [i, p] of list.entries()) {
    let loud = -200
    const near = Math.min(p.to, p.from + 15)
    for (let f = p.from; f < near; f++) loud = Math.max(loud, v.level[f])
    let f = p.from
    while (f < near - 3 && f < p.from + 9 && (v.level[f] < loud - k.rise || !v.pitch[f])) f++
    const before = list[i - 1]
    if (before && before.to === p.from && f > p.from) {
      let end = p.from
      while (end > before.from + 3 && end > p.from - 6 && v.level[end - 1] < loud - k.rise) end--
      before.to = end
    }
    p.from = f
  }
  return list
}

/** The seven notes the tune mostly uses, as the major key that has them, if it clearly has one. */
function scaleOf(notes: { exact: number; start: number; end: number }[]) {
  const steps = [0, 2, 4, 5, 7, 9, 11]
  const totals = Array.from({ length: 12 }, (_, root) =>
    notes.reduce((sum, n) => {
      let off = 1
      for (const s of steps) {
        const d = n.exact - root - s
        off = Math.min(off, Math.abs(d - 12 * Math.round(d / 12)))
      }
      return sum + Math.min(0.5, n.end - n.start) * Math.min(off, 1)
    }, 0),
  )
  const root = totals.indexOf(Math.min(...totals))
  const time = notes.reduce((sum, n) => sum + Math.min(0.5, n.end - n.start), 0)
  if (notes.length < 8 || totals[root] > time * 0.34) return
  return new Set(steps.map((s) => (root + s) % 12))
}

export function readNotes(v: Voiced, k = tune): Hummed[] {
  const fresh = freshness(v)
  const all = tighten(v, joinSlides(v, pieces(v, fresh, k), k), k)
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
      // The strongest restart inside the note that was not taken for a new one.
      let inside = 0
      for (let i = p.from + 7; i < p.to - 7; i++) inside = Math.max(inside, fresh[i])
      return { ...p, inside, heard, spread, clear: clear / Math.max(1, voiced), loud, start: p.from * v.hop, end: p.to * v.hop }
    })
    .filter((n) => n.heard && n.end - n.start >= k.least)
  const top = Math.max(...all.map((n) => n.loud))
  const lean = leaning(all)
  const scale = scaleOf(all.map((n, i) => ({ ...n, exact: n.heard - lean[i] })))
  return all.map((n, i) => {
    const exact = n.heard - lean[i]
    // A note sung between two keys is likelier the one the rest of the tune uses.
    const far = (key: number) => Math.abs(exact - key) + (scale && !scale.has(((key % 12) + 12) % 12) ? k.home : 0)
    const low = Math.floor(exact),
      pitch = far(low) <= far(low + 1) ? low : low + 1
    return {
      start: n.start,
      end: n.end,
      heard: n.heard,
      pitch,
      other: exact > pitch ? pitch + 1 : pitch - 1,
      velocity: Math.min(1, Math.max(0.35, 0.92 + (n.loud - top) / 40)),
      risk: 0,
      raw: { off: Math.abs(exact - pitch), lean: lean[i], len: n.end - n.start, spread: n.spread, clear: n.clear, under: top - n.loud, edge: n.edge, onset: n.onset, next: all[i + 1] && all[i + 1].from === n.to ? all[i + 1].onset + 6 * all[i + 1].edge : 30, inside: n.inside, slid: n.slid ? 1 : 0, leap: Math.min(...[all[i - 1], all[i + 1]].filter(Boolean).map((o) => Math.abs(o.heard - n.heard)), 24) },
    }
  })
}
