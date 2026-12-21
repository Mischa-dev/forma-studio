import { unroll } from './regionLoops'
import { type Project, type Clip, type Note, uid, clamp } from './model'
import { meter, type Signature } from './conductor'

export const qualities = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  '7sus4': [0, 5, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  mMaj7: [0, 3, 7, 11],
  '13': [0, 4, 7, 10, 14, 21],
  m11: [0, 3, 7, 10, 14, 17],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
} as const
export type Quality = keyof typeof qualities
export const shapes = Object.keys(qualities) as Quality[]
export type Symbol = { root: number; quality: Quality; bass?: number }
export type Chord = Symbol & { id: string; beat: number; duration: number }
export const maxChords = 2048
export const notesSharp = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const notesFlat = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const pc = (x: number) => ((x % 12) + 12) % 12
export function rootOf(name: string) {
  const pitch = name[0]?.toUpperCase()
  if (!pitch || !/[A-G]/.test(pitch)) return -1
  return pc(notesSharp.indexOf(pitch) + (name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0))
}
export function spell(key: string) {
  const flats = /^[a-g](b|♭)/i.test(key) || /^f\s*maj|^[dgcf]\s*mi/i.test(key)
  return flats ? notesFlat : notesSharp
}
export function chordName(chord: Symbol, key = 'C major') {
  const names = spell(key)
  return (
    names[chord.root] +
    chord.quality +
    (chord.bass != null && chord.bass !== chord.root ? '/' + names[chord.bass] : '')
  )
}
// A live label must explain every held pitch class. Unlike clip analysis,
// partial matches (including two-note intervals) are deliberately left unnamed.
export function liveChord(held: number[], key: string) {
  const pitches = [...new Set([...held].sort((a, b) => a - b).map(pc))]
  if (!pitches.length) return ''
  if (pitches.length >= 3) {
    const bass = pitches[0]
    // Prefer a root-position reading for equivalent voicings such as C6 / Am7.
    for (const root of pitches) {
      for (const quality of shapes) {
        if (qualities[quality].length !== pitches.length) continue
        if (tones({ root, quality }).every((pitch) => pitches.includes(pitch)))
          return chordName({ root, quality, bass }, key)
      }
    }
  }
  const names = spell(key)
  return pitches.length > 3 ? pitches.length + ' tones' : pitches.map((n) => names[n]).join(' ')
}

export function degree(key: string, n: number, seventh = false): Symbol {
  const minor = /min|^[a-g][#b]?m$/i.test(key)
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
  const simple: Quality[] = ['', 'm', 'm', '', '', 'm', 'dim']
  const extended: Quality[] = ['maj7', 'm7', 'm7', 'maj7', '7', 'm7', 'm7b5']
  const root = pc(Math.max(0, rootOf(key)) + scale[n])
  return { root, quality: (seventh ? extended : simple)[(n + (minor ? 5 : 0)) % 7] }
}
export const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']
export function parseChord(text: string, key = 'C major'): Symbol | undefined {
  const token = text.trim().replaceAll('♯', '#').replaceAll('♭', 'b').replace(/Δ/g, 'maj').replace('°', 'dim')
  const parts = token.split('/')
  if (parts.length > 2 || (parts.length === 2 && !/^[A-G][#b]?$/i.test(parts[1]))) return
  const bass = parts[1] ? { bass: rootOf(parts[1]) } : {}
  const roman = parts[0].match(/^([#b]?)(vii|vi|iv|iii|ii|v|i)(.*)$/i)
  const named = parts[0].match(/^([a-g][#b]?)(.*)$/i)
  if (!roman && !named) return
  const n = roman ? romans.indexOf(roman[2].toUpperCase() as (typeof romans)[number]) : 0
  const root = roman
    ? pc(degree(key, n).root + (roman[1] === 'b' ? -1 : roman[1] === '#' ? 1 : 0))
    : rootOf(named![1])
  const suffix = roman ? roman[3] : named![2]
  const alt: Record<string, Quality> = {
    maj: '',
    major: '',
    min: 'm',
    minor: 'm',
    M: '',
    M7: 'maj7',
    M9: 'maj9',
    min7: 'm7',
    min9: 'm9',
    sus: 'sus4',
    ø: 'm7b5',
    ø7: 'm7b5',
    '+': 'aug',
    '-': 'm',
    '-7': 'm7',
    mmaj7: 'mMaj7',
  }
  let q = Object.hasOwn(qualities, suffix)
    ? suffix
    : Object.hasOwn(alt, suffix)
      ? alt[suffix]
      : Object.hasOwn(alt, suffix.toLowerCase())
        ? alt[suffix.toLowerCase()]
        : suffix.toLowerCase()
  if (roman && roman[2] === roman[2].toLowerCase() && ['', '7', '9', '6'].includes(q)) q = 'm' + q
  if (!Object.hasOwn(qualities, q)) return
  return { root, quality: q as Quality, ...bass }
}
export const chordEnd = (c: Chord) => c.beat + c.duration
export const songChords = (p: Pick<Project, 'chords'>) =>
  [...(p.chords || [])].sort((a, b) => a.beat - b.beat)
const eps = 1e-7
export function rangeChords(list: Chord[], from: number, to: number, shift = 0, fresh = false) {
  return list.flatMap((c) => {
    const a = Math.max(c.beat, from),
      b = Math.min(chordEnd(c), to)
    if (b - a < eps) return []
    if (!fresh && a === c.beat && b === chordEnd(c) && !shift) return [c]
    return [{ ...c, id: fresh ? uid() : c.id, beat: Math.max(0, a + shift), duration: b - a }]
  })
}
function combine(...parts: Chord[][]) {
  const used = new Set<string>()
  const list = parts.flat().sort((a, b) => a.beat - b.beat)
  if (list.length > maxChords || list.some((c) => chordEnd(c) > 32768 + eps))
    throw Error('Keep the chord track within 2,048 chords and 32,768 beats.')
  return list.map((c) => {
    if (used.has(c.id)) c = { ...c, id: uid() }
    used.add(c.id)
    return c
  })
}
export function changeChords(p: Project, op: 'loop' | 'insert' | 'remove' | 'lift' | 'duplicate' | 'split') {
  if (!p.chords?.length) return {}
  const a = p.loopStart,
    b = p.loopEnd,
    span = b - a
  const part = (x: number, y: number, shift = 0, fresh = false) => rangeChords(p.chords!, x, y, shift, fresh)
  const list =
    op === 'loop'
      ? part(a, b, -a)
      : op === 'insert'
        ? combine(part(0, a), part(a, Infinity, span))
        : op === 'duplicate'
          ? combine(part(0, b), part(a, b, span, true), part(b, Infinity, span))
          : combine(
              part(0, a),
              op === 'split' ? part(a, b) : [],
              part(b, Infinity, op === 'remove' ? -span : 0),
            )
  return { chords: list.length ? list : undefined }
}
export function replaceChords(
  original: Chord[],
  next: Chord[],
  from = next[0]?.beat,
  to = next.length ? chordEnd(next.at(-1)!) : from,
) {
  return combine(rangeChords(original, 0, from), next, rangeChords(original, to, Infinity))
}
export function progression(text: string, p: Signature & { key: string }, start: number, bars = 1) {
  const words = text
    .trim()
    .replace(/\s+[-–—]\s+/g, ' ')
    .split(/[,\s|;]+/)
    .filter(Boolean)
  if (words.length === 1 && /^[A-Za-z0-9#b/]+(-[A-Za-z0-9#b/]+)+$/.test(words[0]))
    words.splice(0, 1, ...words[0].split('-'))
  if (!words.length || words.length > 256) throw Error('Write up to 256 chord names, like Am F C G.')
  const grid = meter(p),
    first = grid.barsAt(start)
  const list = words.map((word, k) => {
    const symbol = parseChord(word, p.key)
    if (!symbol) throw Error('“' + word.slice(0, 40) + '” isn’t a chord I know. Try F#m7, C/E or vi.')
    const beat = grid.beatAt(first + k * bars),
      end = grid.beatAt(first + (k + 1) * bars)
    return { ...symbol, beat, duration: end - beat, id: uid() }
  })
  return combine(list)
}
export function shiftChord(c: Chord, semitones: number): Chord {
  return { ...c, root: pc(c.root + semitones), bass: c.bass != null ? pc(c.bass + semitones) : undefined }
}
export function atChord(chords: Chord[], beat: number) {
  return chords.findLast((c) => c.beat <= beat + eps && chordEnd(c) > beat + eps)
}
export function tones(c: Symbol) {
  return qualities[c.quality].map((v) => pc(v + c.root))
}
export const bassPitch = (c: Symbol) => 31 + pc((c.bass ?? c.root) - 31)
export function voiceChord(
  c: Symbol,
  voicing: 'Close' | 'Smooth' | 'Open' = 'Smooth',
  previous: number[] = [],
) {
  const base = qualities[c.quality].map((v) => 48 + c.root + v)
  if (voicing === 'Close') return base
  const variants: number[][] = []
  for (let inversion = 0; inversion < base.length; inversion++) {
    const pitches = base
      .slice(inversion)
      .concat(base.slice(0, inversion).map((p) => p + 12))
      .sort((a, b) => a - b)
    for (const oct of [-12, 0, 12]) {
      const v = pitches.map((n) => n + oct)
      if (v[0] >= 43 && v.at(-1)! <= 86) variants.push(v)
    }
  }
  const cost = (v: number[]) => {
    const center = v.reduce((s, n) => s + n, 0) / v.length
    const motion = previous.length
      ? v.reduce(
          (s, n, k) => s + Math.abs(n - previous[Math.round((k * (previous.length - 1)) / (v.length - 1))]),
          0,
        )
      : 0
    return motion + Math.abs(center - 61) * 0.68 + (v.at(-1)! - v[0]) * 0.15
  }
  const tones = variants.sort((a, b) => cost(a) - cost(b))[0] || base
  if (voicing === 'Open') return tones.map((n, k) => (k === 1 ? n + 12 : n)).sort((a, b) => a - b)
  return tones
}
export const styles = ['Keys', 'Strum', 'Picked', 'Arpeggio', 'Pulses', 'Bass', 'Strings'] as const
export type Style = (typeof styles)[number]
type PartOptions = {
  voicing?: 'Close' | 'Smooth' | 'Open'
  swing?: number
  velocity?: number
  octave?: number
}
export function playChords(list: Chord[], style: Style, options: PartOptions = {}): Clip {
  if (!list.length) throw Error('Add some chords first.')
  const start = list[0].beat,
    stop = chordEnd(list.at(-1)!)
  const notes: Note[] = []
  let last: number[] = []
  for (const c of list) {
    const rhythm = style === 'Arpeggio' || style === 'Picked'
    const voicing = voiceChord(c, options.voicing, last),
      bass = bassPitch(c)
    last = voicing
    const pitches =
      style === 'Bass'
        ? [bass]
        : style === 'Strum' || style === 'Picked'
          ? [bass + 12, ...voicing.filter((p) => p > bass + 12)]
          : [bass, ...voicing]
    const add = (n: number, at: number, gate: number, level: number) => {
      const length = Math.min(gate, c.duration - at)
      if (length <= eps) return
      if (notes.length >= 32768) throw Error('Choose fewer chords or a slower pattern.')
      notes.push({
        id: uid(),
        start: c.beat - start + at,
        duration: length,
        pitch: clamp(n + 12 * (options.octave || 0), 0, 127),
        velocity: clamp((options.velocity ?? 0.83) * level, 0.01, 1),
      })
    }
    if (style === 'Keys' || style === 'Strings') {
      pitches.forEach((n, k) => add(n, 0, c.duration * (style === 'Strings' ? 1 : 0.93), k ? 0.86 : 0.96))
      continue
    }
    const step = style === 'Arpeggio' ? 0.25 : style === 'Bass' ? 1 : 0.5
    for (let k = 0; k * step < c.duration - eps; k++) {
      const at = step * (k + (k % 2 ? options.swing || 0 : 0))
      const strength = k % 4 === 0 ? 1 : k % 2 ? 0.72 : 0.86
      if (rhythm) {
        const pattern = style === 'Picked' ? [0, 2, 1, 3, 0, 2, 3, 1] : [0, 1, 2, 3, 4, 3, 2, 1]
        add(pitches[pattern[k % 8] % pitches.length], at, step * (style === 'Picked' ? 1.75 : 0.87), strength)
      } else if (style === 'Bass') {
        add(bass + (k % 4 === 3 ? 12 : 0), at, k % 4 === 2 ? 0.45 : 0.86, strength)
      } else if (style === 'Strum') {
        if ([1, 4].includes(k % 8)) continue
        const strings = k % 2 ? [...pitches].reverse() : pitches
        strings.forEach((n, j) =>
          add(n, at + j * 0.022, k % 4 === 0 ? 0.87 : 0.42, strength * (j === 0 ? 1 : 0.87)),
        )
      } else pitches.forEach((n) => add(n, at, step * 0.58, strength * 0.94))
    }
  }
  return { id: uid(), name: 'Chords · ' + style, start, duration: stop - start, notes }
}

// Rank chord templates by how much of the sounding pitch weight they
// explain. Award the root and the low note, and penalise missing tones.
export function recognize(input: { pitch: number; weight: number }[], key: string): Symbol | undefined {
  const weight = new Float64Array(12)
  let bass = 128
  for (const note of input) {
    if (note.weight <= 0) continue
    weight[pc(note.pitch)] += note.weight
    bass = Math.min(bass, note.pitch)
  }
  const sum = weight.reduce((a, b) => a + b, 0)
  if (!sum || weight.filter((w) => w > sum * 0.04).length < 2) return
  const inKey = new Set(romans.map((_, i) => degree(key, i).root))
  let best = -Infinity,
    chosen: Symbol | undefined
  for (let root = 0; root < 12; root++) {
    if (weight[root] < sum * 0.025) continue
    for (const quality of shapes) {
      const list = tones({ root, quality }),
        bassTone = pc(bass)
      let fit = 0,
        missed = 0
      for (const n of list) {
        fit += weight[n]
        if (weight[n] < sum * 0.04) missed++
      }
      const penalty = missed * 0.125 + list.length * 0.028
      const score =
        fit / sum -
        penalty +
        (root === bassTone ? 0.064 : 0) +
        (inKey.has(root) ? 0.021 : 0) +
        (list.includes(bassTone) ? 0.032 : 0) +
        (weight[root] / sum) * 0.038
      if (score > best) {
        chosen = {
          root,
          quality,
          ...(root !== bassTone && list.includes(bassTone) ? { bass: bassTone } : {}),
        }
        best = score
      }
    }
  }
  return best > 0.43 ? chosen : undefined
}
export function recognizeClip(clip: Clip, p: Signature & { key: string }, bars = 1): Chord[] {
  const grid = meter(p),
    first = grid.barsAt(clip.start),
    end = clip.start + clip.duration
  const list: Chord[] = []
  if (clip.audio || !clip.notes.length) throw Error('Select a MIDI clip with notes first.')
  if ((grid.barsAt(end) - first) / bars > maxChords)
    throw Error('Choose a shorter clip or scan longer sections.')
  const notes = unroll(clip, 120)
    .flatMap((part) =>
      part.notes
        .filter((n) => n.start < part.duration)
        .map((n) => ({
          ...n,
          start: n.start + part.start - clip.start,
          duration: Math.min(n.duration, part.duration - n.start),
        })),
    )
    .sort((a, b) => a.start - b.start)
  let cursor = 0,
    active: Note[] = []
  for (let k = 0; k < maxChords; k++) {
    const beat = grid.beatAt(first + k * bars)
    if (beat >= end - eps) break
    const stop = Math.min(end, grid.beatAt(first + (k + 1) * bars))
    const a = beat - clip.start,
      b = stop - clip.start
    while (cursor < notes.length && notes[cursor].start < b) active.push(notes[cursor++])
    active = active.filter((n) => n.start + n.duration > a)
    const name = recognize(
      active.map((n) => ({
        pitch: n.pitch,
        weight: (Math.min(b, n.start + n.duration) - Math.max(a, n.start)) * n.velocity,
      })),
      p.key,
    )
    if (!name) continue
    list.push({ ...name, id: uid(), beat, duration: stop - beat })
  }
  if (!list.length) throw Error('No clear chords found. Try a clip with two or more notes sounding together.')
  return list
}
// Quantise pitches to the active chord while retaining the performed
// start, duration, velocity and note identity. Avoid collapsing intervals.
export function conform(clip: Clip, list: Chord[], bass = false) {
  if (clip.audio) throw Error('Choose a pitched MIDI part.')
  let hits = 0
  const used = new Map<number, Set<number>>()
  const notes = clip.notes.map((note) => {
    const c = atChord(list, clip.start + note.start)
    if (!c) return note
    hits++
    const time = Math.round(note.start * 100),
      played = used.get(time) || new Set<number>()
    const pool = bass ? [c.bass ?? c.root] : tones(c)
    for (let gap = 0; gap <= 127; gap++) {
      for (const pitch of [note.pitch - gap, note.pitch + gap])
        if (pitch >= 0 && pitch < 128 && !played.has(pitch) && pool.includes(pc(pitch))) {
          played.add(pitch)
          used.set(time, played)
          return pitch === note.pitch ? note : { ...note, pitch }
        }
    }
    return note
  })
  if (!hits) throw Error('Put some chords over this MIDI region first.')
  return { ...clip, notes }
}
export function chordDegrees(key: string) {
  return romans.map((roman, n) => {
    const c = degree(key, n)
    return {
      chord: c,
      label:
        c.quality === 'dim' ? roman.toLowerCase() + '°' : c.quality === 'm' ? roman.toLowerCase() : roman,
    }
  })
}
