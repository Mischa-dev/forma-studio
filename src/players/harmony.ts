import { qualities, type Chord, type Symbol } from '../chords'
import type { Song } from './song'
import { sameChord } from './song'

const pc = (n: number) => ((n % 12) + 12) % 12
/** Add the sevenths and ninths that belong to the key. Never remove what was written. */
export function enrich(c: Symbol, scale: number[], color: number): number[] {
  const base: number[] = [...qualities[c.quality]]
  if (color < 0.35 || ['5', 'dim', 'aug', 'dim7', 'm7b5', 'sus2', 'sus4'].includes(c.quality)) return base
  const fits = (n: number) => scale.includes(pc(c.root + n))
  if (!base.some((n) => n >= 9 && n <= 11)) {
    const seventh = fits(10) ? 10 : fits(11) ? 11 : undefined
    if (seventh !== undefined) base.push(seventh)
  }
  if (color > 0.7 && !base.some((n) => n > 12) && fits(14)) base.push(14)
  return base
}

export type Voicing = { chord: Symbol; pitches: number[] }
/** Move each finger as little as possible between chords. */
function lead(
  intervals: number[],
  root: number,
  previous: number[] | undefined,
  center: number,
  top: number,
) {
  const pcs = [...new Set(intervals.map((n) => pc(n + root)))]
  let best: number[] = [],
    score = Infinity
  for (let low = 46; low <= 67; low++) {
    if (!pcs.includes(pc(low))) continue
    // Stack upwards from this note, in close and in open position.
    const close = [low]
    for (let n = low + 1; close.length < pcs.length; n++) if (pcs.includes(pc(n))) close.push(n)
    const open =
      close.length > 3
        ? [...close.slice(0, -2), close.at(-1)!, close.at(-2)! + 12].sort((a, b) => a - b)
        : close
    for (const [k, v] of [close, open].entries()) {
      if (v.at(-1)! > top || (k && open === close)) continue
      let cost = Math.abs(v.reduce((a, b) => a + b, 0) / v.length - center) * 0.8 + k * 1.5
      // Two notes a semitone apart low down sound like mud.
      for (let i = 1; i < v.length; i++) {
        const gap = v[i] - v[i - 1]
        if (gap === 1) cost += v[i] < 60 ? 6 : i === v.length - 1 ? 5 : 1.5
        if (gap < 3 && v[i] < 54) cost += 4
      }
      if (previous?.length)
        cost +=
          v.reduce((sum, n) => sum + Math.min(...previous.map((p) => Math.abs(p - n))), 0) * 1.1 +
          Math.abs(v.at(-1)! - previous.at(-1)!) * 0.7
      if (cost < score) {
        score = cost
        best = v
      }
    }
  }
  return best
}

const cache = new WeakMap<Chord[], Map<string, Map<Symbol, number[]>>>()
const loose = new Map<string, number[]>()
/** Every voicing is chosen in song order, so cutting a region never changes its chords. */
export function voicing(song: Song, chord: Symbol, color: number, rootless: boolean) {
  const center = song.hasLead ? 60 : 63,
    top = song.hasLead ? 72 : 77
  const key = [song.scale.join(), Math.floor(color * 20), rootless, center].join('/')
  const notes = (c: Symbol) => {
    const all = enrich(c, song.scale, color)
    return rootless && all.length > 3 ? all.slice(1) : all
  }
  const list = song.project.chords
  if (list?.includes(chord as Chord)) {
    let sets = cache.get(list)
    if (!sets) cache.set(list, (sets = new Map()))
    let set = sets.get(key)
    if (!set) {
      sets.set(key, (set = new Map()))
      let previous: Voicing | undefined
      for (const c of song.chords) {
        const pitches =
          previous && sameChord(previous.chord, c)
            ? previous.pitches
            : lead(notes(c), c.root, previous?.pitches, center, top)
        set.set(c, pitches)
        previous = { chord: c, pitches }
      }
    }
    const found = set.get(chord)
    if (found) return found
  }
  const id = key + '/' + chord.root + chord.quality
  let pitches = loose.get(id)
  if (!pitches) {
    if (loose.size > 500) loose.clear()
    loose.set(id, (pitches = lead(notes(chord), chord.root, undefined, center, top)))
  }
  return pitches
}

// Standard tuning, low E first.
const strings = [40, 45, 50, 55, 59, 64]
export type Shape = (number | null)[] // a pitch for each string, or null if it isn't played
const shapes = new Map<string, Shape>()
/** Find a chord shape a hand can hold, the way a guitarist would: four frets,
 * the root at the bottom, open strings if they fit and as few gaps as possible. */
export function fretted(c: Symbol, intervals: number[], where: 'open' | 'mid' | 'top' | 'power'): Shape {
  const key = c.root + '/' + (c.bass ?? '') + '/' + intervals.join() + '/' + where
  const known = shapes.get(key)
  if (known) return known
  let best: Shape = [],
    score = Infinity
  if (where === 'power') {
    const root = c.bass ?? c.root
    const low = pc(root - 40) <= 7 ? 40 + pc(root - 40) : 45 + pc(root - 45)
    const fifth = intervals.includes(6) ? 6 : intervals.includes(8) ? 8 : 7
    best =
      low < 48 && pc(root - 40) <= 7
        ? [low, low + fifth, low + 12, null, null, null]
        : [null, low, low + fifth, low + 12, null, null]
  } else {
    const tones = intervals.map((n) => pc(n + c.root))
    const bass = pc(c.bass ?? c.root)
    const wanted = new Set(tones)
    const lowest = where === 'top' ? [2, 3] : where === 'mid' ? [0, 1, 2] : [0, 1, 2]
    const from = where === 'open' ? 0 : where === 'mid' ? 2 : 3
    const to = where === 'open' ? 7 : 10
    for (let position = from; position <= to; position++)
      for (const first of lowest) {
        const choices = strings.map((open, i) => {
          if (i < first) return [null]
          const list: (number | null)[] = []
          for (let fret = position; fret <= position + 3; fret++) {
            const tone = pc(open + fret)
            if (i === first && where !== 'top' ? tone === bass : wanted.has(tone)) list.push(open + fret)
          }
          if (where === 'open' && position > 0 && (i === first ? pc(open) === bass : wanted.has(pc(open))))
            list.push(open)
          if (i === 5 && first < 2) list.push(null)
          return list
        })
        if (choices.some((x) => !x.length)) continue
        const walk = (i: number, shape: Shape) => {
          if (i === 6) {
            const cost = judge(shape)
            if (cost < score) {
              score = cost
              best = [...shape]
            }
            return
          }
          for (const n of choices[i]) walk(i + 1, [...shape, n])
        }
        walk(0, [])
      }
    function judge(shape: Shape) {
      const frets = shape.map((n, i) => (n === null ? null : n - strings[i]))
      const held = frets.filter((f): f is number => !!f)
      const low = held.length ? Math.min(...held) : 0
      const barre = held.filter((f) => f === low).length
      const open = frets.some((f) => f === 0)
      const fingers = held.length - (barre > 1 && !open ? barre - 1 : 0)
      let cost =
        Math.max(0, fingers - 4) * 20 + fingers * 0.35 + (held.length ? Math.max(...held) - low : 0) * 0.7
      cost += low * (where === 'open' ? 1.1 : 0.12)
      if (where === 'open') cost -= frets.filter((f) => f === 0).length * 0.5
      // An open string between two fretted ones up the neck rings out of place.
      for (let i = 1; i < 5; i++) if (frets[i] === 0 && frets[i - 1] && (frets[i + 1] ?? 0) > 2) cost += 3.5
      const heard = new Set(shape.filter((n): n is number => n !== null).map(pc))
      for (const [i, n] of intervals.entries())
        if (!heard.has(pc(n + c.root))) cost += i === 0 ? 5 : n === 7 ? 1.5 : 9
      cost += shape.filter((n) => n === null).length * 0.9
      const played = shape.filter((n): n is number => n !== null)
      for (let i = 1; i < played.length; i++) if (played[i] <= played[i - 1]) cost += 4
      return cost
    }
  }
  if (!best.length) {
    // No comfortable shape, as with some slash chords. Spread it over the top strings.
    const base = intervals.slice(0, 4).map((n) => 52 + pc(c.root + n - 52))
    best = [null, null, ...base.sort((a, b) => a - b), null, null, null].slice(0, 6)
  }
  if (shapes.size > 2000) shapes.clear()
  shapes.set(key, best)
  return best
}
