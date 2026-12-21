import { unroll } from '../regionLoops'
import { type Track, type Clip, type Project, type Note, clamp } from '../model'
import { meter, type MeterMap } from '../conductor'
import { spell, rootOf } from '../chords'

const major = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']
const minor = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#']
export const divisions = 960
export const tick = (beat: number) => Math.round(beat * divisions)
export const beat = (n: number) => n / divisions
export const letters = 'CDEFGAB'
export const natural = [0, 2, 4, 5, 7, 9, 11]
export type Clef = 'Treble' | 'Bass' | 'Grand'
export const gridSteps = {
  Auto: -1,
  '1/8': 0.5,
  '1/16': 0.25,
  '1/32': 0.125,
  '1/8 T': 1 / 3,
  '1/16 T': 1 / 6,
}
export type Quant = keyof typeof gridSteps
export type Pitch = { step: string; octave: number; alter: number; line: number }
export function keySignature(key: string) {
  const min = /minor|^[A-G][#b]?m$/i.test(key)
  const scale = min ? minor : major
  const token =
    key
      .trim()
      .replaceAll('♭', 'b')
      .replaceAll('♯', '#')
      .match(/^[A-G][#b]?/i)?.[0] || 'C'
  let index = scale.indexOf(token)
  if (index < 0) index = scale.findIndex((x) => rootOf(x) === rootOf(token))
  const fifths = index < 0 ? 0 : index - 7
  const signs = new Int8Array(7)
  for (let n = 0; n < Math.abs(fifths); n++)
    signs[(fifths > 0 ? 3 + 4 * n : 6 + 3 * n) % 7] = Math.sign(fifths)
  return { fifths, signs, min }
}
export function keyName(fifths: number, min: boolean) {
  return (min ? minor : major)[clamp(Math.round(fifths) + 7, 0, 14)] + (min ? ' minor' : ' major')
}
export type Signature = ReturnType<typeof keySignature>
export function spellPitch(pitch: number, key: Signature): Pitch {
  const oct = Math.floor(pitch / 12) - 1
  const pc = pitch % 12
  // Prefer scale spellings, including E sharp and C flat, before chromatic ones.
  for (let j = 0; j < 7; j++) {
    const alter = key.signs[j]
    const diff = pc - (natural[j] + alter)
    if (diff % 12 === 0) {
      const octave = oct + diff / 12
      return { step: letters[j], alter, octave, line: octave * 7 + j }
    }
  }
  let j = natural.indexOf(pc),
    alter = 0
  if (j < 0) {
    alter = key.fifths < 0 ? -1 : 1
    j = natural.indexOf(pc - alter)
  }
  return { step: letters[j], alter, octave: oct, line: oct * 7 + j }
}
export function pitchAt(line: number, key: Signature, offset = 0) {
  const step = ((line % 7) + 7) % 7
  return clamp((Math.floor(line / 7) + 1) * 12 + natural[step] + key.signs[step] + offset, 0, 127)
}
export function clefFor(notes: Note[]): Clef {
  if (!notes.length) return 'Treble'
  let low = 0,
    high = 0,
    total = 0
  for (const n of notes) {
    if (n.pitch < 55) low++
    if (n.pitch >= 62) high++
    total += n.pitch
  }
  if (Math.min(low, high) > notes.length * 0.09) return 'Grand'
  return total / notes.length < 57 ? 'Bass' : 'Treble'
}
export type NoteTime = { note: Note; start: number; end: number }
export function notesFor(clips: Clip[], step = 0, grid?: MeterMap) {
  const list: NoteTime[] = []
  // Score each quarter independently to allow a run of triplets next to
  // straight eighths. Penalize smaller subdivisions for loose performances.
  const inferred = new Map<number, number>()
  const keyFor = (v: number) => {
    const at = grid?.floor(v) || 0
    return tick(at + Math.floor(v - at + 1e-8))
  }
  if (step < 0) {
    const choices = [0.25, 1 / 3, 0.125, 1 / 6]
    const costs = new Map<number, number[]>()
    for (const clip of clips)
      for (const note of clip.notes) {
        const onset = clip.start + note.start
        for (const v of [onset, onset + note.duration]) {
          const id = keyFor(v),
            position = v - beat(id)
          const values = costs.get(id) || [0, 0.012, 0.032, 0.033]
          for (let i = 0; i < 4; i++)
            values[i] += Math.abs(position - Math.round(position / choices[i]) * choices[i])
          costs.set(id, values)
        }
      }
    for (const [id, scores] of costs) inferred.set(id, choices[scores.indexOf(Math.min(...scores))])
  }
  const stepAt = (v: number) => (step >= 0 ? step : inferred.get(keyFor(v)) || 0.25)
  function quant(v: number) {
    if (!step) return tick(v)
    const at = grid?.floor(v) || 0
    const unit = stepAt(v)
    const q = at + Math.round((v - at) / unit) * unit
    return tick(grid ? Math.min(q, grid.ceil(v)) : q)
  }
  for (const c of clips) {
    if (c.audio || (c.muted && clips.length > 1)) continue
    for (const note of c.notes) {
      if (note.start >= c.duration) continue
      let start = quant(c.start + note.start)
      const limit = tick(c.start + c.duration)
      const unit = Math.max(1, tick(stepAt(c.start + note.start)))
      if (start >= limit) start = Math.max(tick(c.start), limit - unit)
      const end = Math.min(limit, Math.max(start + unit, quant(c.start + note.start + note.duration)))
      if (end > start) list.push({ note, start, end })
    }
  }
  return list.sort((a, b) => a.start - b.start || b.end - a.end || a.note.pitch - b.note.pitch)
}
/** Notation spells out every pass of a looped region. */
export const writtenClips = (t: Track) =>
  t.clips.filter((c) => !c.muted && !c.audio).flatMap((c) => unroll(c, 120))
export function trackNotes(t: Track) {
  return notesFor(writtenClips(t))
}
export type Timed = { at: number; length: number; notes: NoteTime[] }
export type Bar = {
  index: number
  start: number
  end: number
  beats: number
  unit: number
  notes: NoteTime[]
}
export function bars(p: Project, list: NoteTime[], start: number, count: number) {
  const m = meter(p),
    out: Bar[] = []
  const from = tick(m.start(start)),
    to = tick(m.start(start + count))
  for (let i = start; i < start + count; i++) {
    const pos = m.start(i),
      { beats, unit } = m.at(pos)
    out.push({ index: i, start: tick(pos), end: tick(m.start(i + 1)), beats, unit, notes: [] })
  }
  let cells = 0
  for (const q of list) {
    if (q.end <= from || q.start >= to) continue
    let j = Math.max(start, m.bar(beat(q.start))) - start
    while (j < count && q.start < out[j].end && q.end > out[j].start) {
      if (++cells > 1000000) throw Error('Select a smaller range to prepare the score.')
      out[j++].notes.push(q)
    }
  }
  return out
}
// Split a chord only where its set of sounding notes changes. Tied heads
// carry their original MIDI id, so editing any segment edits the same note.
export function slices(bar: Bar, notes: NoteTime[]) {
  const ends = new Set<number>([bar.start, bar.end])
  const begin = new Map<number, NoteTime[]>()
  for (const q of notes) {
    const onset = Math.max(q.start, bar.start)
    const group = begin.get(onset) || []
    group.push(q)
    begin.set(onset, group)
    ends.add(onset)
    ends.add(Math.min(q.end, bar.end))
  }
  const boundaries = [...ends].sort((a, b) => a - b)
  const items: Timed[] = []
  let active: NoteTime[] = []
  for (let k = 1; k < boundaries.length; k++) {
    const at = boundaries[k - 1]
    active = active.filter((n) => n.end > at).concat(begin.get(at) || [])
    items.push({ at, length: boundaries[k] - at, notes: active })
  }
  return items
}
const kinds = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'] as const
type Value = { type: (typeof kinds)[number]; ticks: number; flags: number; dotted: boolean; triplet: boolean }
const values = kinds
  .flatMap((type, n) => {
    const base = {
      type,
      ticks: (divisions * 4) / 2 ** n,
      flags: Math.max(0, n - 2),
      dotted: false,
      triplet: false,
    }
    const list = [base, { ...base, dotted: true, ticks: base.ticks * 1.5 }]
    if (n >= 2) list.push({ ...base, triplet: true, ticks: (base.ticks * 2) / 3 })
    return list
  })
  .sort((a, b) => b.ticks - a.ticks)
export function valueFor(ticks: number) {
  return values.find((v) => v.ticks === ticks)
}
export function symbols(bar: Bar, event: Timed, useTriplets: boolean) {
  const out: (Timed & { value: Value })[] = []
  let at = event.at,
    remaining = event.length
  // Full measure rests are centered in the bar regardless of time signature.
  if (!event.notes.length && remaining === bar.end - bar.start)
    return [{ ...event, value: valueFor(4 * divisions)! }]
  const group = tick(bar.unit === 8 && bar.beats >= 6 && bar.beats % 3 === 0 ? 1.5 : 4 / bar.unit)
  while (remaining > 0) {
    const ternary = useTriplets && remaining % (divisions / 6) === 0 && remaining % (divisions / 8) !== 0
    const offset = (at - bar.start) % (ternary ? divisions : group)
    let limit = remaining
    if (offset && remaining > (ternary ? divisions : group) - offset)
      limit = (ternary ? divisions : group) - offset
    if (ternary && ((at - bar.start) % divisions || remaining < divisions)) {
      const size = remaining % (divisions / 3) === 0 ? divisions / 3 : divisions / 6
      if (limit >= size && remaining % divisions !== 0) limit = size
    }
    const v =
      values.find((q) => q.ticks <= limit && (ternary || !q.triplet) && q.ticks >= 30) || values.at(-1)!
    const length = Math.min(limit, v.ticks)
    out.push({ ...event, at, length, value: v })
    remaining -= length
    at += length
    if (out.length >= 192) break
  }
  return out
}
export function chordRoot(n: number, key: string) {
  const name = spell(key)[n]
  return { step: name[0], alter: name[1] === 'b' ? -1 : name[1] === '#' ? 1 : 0 }
}
