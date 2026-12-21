import { strFromU8, unzipSync } from 'fflate'
import {
  type BeatUnit,
  type Marker,
  type MeterPoint,
  type Note,
  type TempoPoint,
  type Track,
  uid,
  clamp,
} from '../model'
import { type Quality, type Chord, qualities } from '../chords'
import { makeTrack } from '../music'
import { programFamily } from '../media'
import { natural, letters, keyName } from './events'
import { kinds } from './musicxml'

const named = (parent: Element | undefined, name: string) =>
  parent && Array.from(parent.children).find((e) => e.localName === name)
const many = (parent: Element | undefined, name: string) =>
  parent ? Array.from(parent.children).filter((e) => e.localName === name) : []
const text = (el: Element | undefined, tag: string) => named(el, tag)?.textContent?.trim() || ''
const num = (p: Element | undefined, t: string, fallback = 0) => {
  const s = text(p, t)
  return s && Number.isFinite(+s) ? +s : fallback
}
const fixed = (n: number) => Math.round(n * 1e8) / 1e8
const limit = 32 * 1024 * 1024
function xml(source: string) {
  if (/<!ENTITY/i.test(source)) throw Error('This score has extra content Forma won’t open. Export it again as MusicXML.')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('This score couldn’t be read. Export it again as MusicXML, then try that copy.')
  return doc.documentElement
}
async function songFile(file: Blob) {
  if (file.size > limit) throw Error('Choose MusicXML files up to 32 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] !== 80 || bytes[1] !== 75) return xml(strFromU8(bytes))
  let size = 0,
    count = 0
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (++count > 1024) throw Error('Unexpected number of files in this score.')
      if (!/\.(musicxml|xml)$/i.test(entry.name)) return false
      size += entry.originalSize
      if (size > limit) throw Error('This compressed score exceeds 32 MB.')
      return true
    },
  })
  const container = entries['META-INF/container.xml']
  const path = container
    ? xml(strFromU8(container)).querySelector('rootfile')?.getAttribute('full-path')
    : Object.keys(entries).find((k) => !k.startsWith('META-INF/'))
  if (!path || !entries[path]) throw Error('No MusicXML score in this archive.')
  return xml(strFromU8(entries[path]))
}
const pc = (n: number) => ((n % 12) + 12) % 12
function tone(el: Element | undefined, name: string) {
  const n = letters.indexOf(text(el, name + '-step') || '?')
  if (n < 0) return
  return pc(natural[n] + Math.round(num(el, name + '-alter')))
}
function chord(value: Element, beat: number): Chord | undefined {
  const root = tone(named(value, 'root'), 'root'),
    bass = tone(named(value, 'bass'), 'bass')
  if (root === undefined) return
  const kind = text(value, 'kind')
  const custom = named(value, 'kind')?.getAttribute('text')
  const quality = (
    custom != null && Object.hasOwn(qualities, custom) && (custom || kind === 'major')
      ? custom
      : Object.keys(kinds).find((q) => kinds[q as Quality] === kind)
  ) as Quality | undefined
  if (quality !== undefined) return { root, bass, quality, beat, duration: 1, id: uid() }
}
function pitch(note: Element, transpose: number, percussion: Map<string, number>) {
  const pitched = named(note, 'pitch'),
    melody = pitched || named(note, 'unpitched')
  if (!melody) return
  if (!pitched) {
    const known = percussion.get(named(note, 'instrument')?.getAttribute('id') || '')
    if (known != null) return known
  }
  const step = letters.indexOf(text(melody, pitched ? 'step' : 'display-step') || '?')
  const octave = num(melody, pitched ? 'octave' : 'display-octave', 4)
  if (step < 0) return
  return clamp(
    Math.round(natural[step] + (octave + 1) * 12 + num(melody, 'alter') + (pitched ? transpose : 0)),
    0,
    127,
  )
}
function tied(note: Element, kind: string) {
  return (
    many(note, 'tie').some((e) => e.getAttribute('type') === kind) ||
    many(named(note, 'notations'), 'tied').some((e) => e.getAttribute('type') === kind)
  )
}
const values: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
}
function direction(el: Element) {
  const sound = el.localName === 'sound' ? el : named(el, 'sound')
  let tempo = Number(sound?.getAttribute('tempo') || 0)
  const type = named(el, 'direction-type')
  if (!tempo) {
    const m = named(type, 'metronome')
    const value = values[text(m, 'beat-unit')] || 1
    tempo = num(m, 'per-minute') * value * (named(m, 'beat-unit-dot') ? 1.5 : 1)
  }
  return { tempo, mark: text(type, 'rehearsal'), velocity: Number(sound?.getAttribute('dynamics') || 0) }
}
type Meter = { beat: number; beats: number; unit: BeatUnit }
type Import = {
  tracks: Track[]
  name: string
  key?: string
  bpm?: number
  beats?: number
  beatUnit?: BeatUnit
  tempos?: TempoPoint[]
  meters?: MeterPoint[]
  markers?: Marker[]
  chords?: Chord[]
}
export async function importScore(file: Blob): Promise<Import> {
  const root = await songFile(file)
  if (root.localName !== 'score-partwise') throw Error('Use a partwise MusicXML score (.musicxml or .mxl).')
  const tracks: Track[] = [],
    markers: Marker[] = [],
    chords: Chord[] = []
  const tempo = new Map<number, number>(),
    meters = new Map<number, Meter>()
  const parts = many(root, 'part')
  if (!parts.length || parts.length > 128) throw Error('Choose a score with 1 to 128 parts.')
  const defs = new Map(many(named(root, 'part-list'), 'score-part').map((p) => [p.getAttribute('id'), p]))
  const name = (text(named(root, 'work'), 'work-title') || text(root, 'movement-title')).slice(0, 256)
  let key: string | undefined,
    total = 0,
    longest = 0
  for (const [partNumber, part] of parts.entries()) {
    const def = defs.get(part.getAttribute('id'))
    const midi = many(def, 'midi-instrument')
    const percussion = new Map<string, number>()
    for (const node of midi) {
      const pitch = num(node, 'midi-unpitched') - 1
      if (pitch >= 0 && pitch <= 127) percussion.set(node.getAttribute('id') || '', Math.round(pitch))
    }
    const isDrum = percussion.size > 0 || num(midi[0], 'midi-channel') === 10
    const program = clamp(Math.round(num(midi[0], 'midi-program', 1) - 1), 0, 127)
    const track = makeTrack(isDrum ? 'drums' : programFamily(program), tracks.length)
    if (!isDrum) track.program = program
    track.name = text(def, 'part-name').slice(0, 128) || track.name
    const notes: Note[] = [],
      ties = new Map<string, Note>()
    let start = 0,
      beats = 4,
      unit: BeatUnit = 4,
      resolution = 1,
      transpose = 0,
      dynamic = 0.74
    const measures = many(part, 'measure')
    if (measures.length > 8192) throw Error('Split long scores into movements of up to 8,192 bars.')
    for (const [barNumber, measure] of measures.entries()) {
      let cursor = 0,
        at = 0,
        extent = 0
      for (const el of Array.from(measure.children)) {
        if (el.localName === 'attributes') {
          resolution = num(el, 'divisions', resolution)
          if (resolution < 0.001 || resolution > 1e9) throw Error('Unsupported score time resolution.')
          const time = named(el, 'time')
          if (time) {
            const n = text(time, 'beats')
                .split('+')
                .reduce((acc, v) => acc + Number(v), 0),
              d = num(time, 'beat-type')
            if (!Number.isInteger(n) || n < 1 || n > 16 || ![2, 4, 8, 16].includes(d))
              throw Error('Use 1–16 beats per bar in half, quarter, eighth or sixteenth notes.')
            beats = n
            unit = d as BeatUnit
            if (!partNumber) meters.set(start, { beat: start, beats, unit })
          }
          const trans = named(el, 'transpose')
          if (trans) transpose = num(trans, 'chromatic') + num(trans, 'octave-change') * 12
          const signature = named(el, 'key')
          if (signature && !start && !key)
            key = keyName(num(signature, 'fifths'), text(signature, 'mode') === 'minor')
        } else if (el.localName === 'backup' || el.localName === 'forward') {
          cursor = Math.max(
            0,
            cursor + (num(el, 'duration') * (el.localName === 'backup' ? -1 : 1)) / resolution,
          )
          extent = Math.max(extent, cursor)
        } else if (el.localName === 'direction' || el.localName === 'sound') {
          const { tempo: rate, mark, velocity } = direction(el)
          const beat = fixed(Math.max(0, start + cursor + num(el, 'offset') / resolution))
          if (rate > 0 && Number.isFinite(rate) && (!tempo.has(beat) || !partNumber))
            tempo.set(beat, clamp(rate, 20, 400))
          if (mark && !partNumber && markers.length < 1024)
            markers.push({ id: uid(), name: mark.slice(0, 256), beat, color: '#aeddf5' })
          if (velocity > 0) dynamic = clamp((velocity * 90) / 12700, 0, 1)
        } else if (el.localName === 'harmony' && !partNumber && chords.length < 2048) {
          const event = chord(el, fixed(Math.max(0, start + cursor + num(el, 'offset') / resolution)))
          if (event) chords.push(event)
        } else if (el.localName === 'note') {
          if (named(el, 'grace')) continue
          const length = num(el, 'duration') / resolution
          if (!named(el, 'chord')) {
            at = cursor
            cursor += length
          }
          extent = Math.max(extent, cursor, at + length)
          if (length <= 0 || named(el, 'rest')) continue
          const n = pitch(el, transpose, percussion)
          if (n === undefined) continue
          const onset = fixed(start + at),
            end = fixed(onset + length)
          const voice = text(el, 'voice') || '1'
          const id = n + '-' + voice + '-' + text(el, 'staff')
          const value = el.getAttribute('dynamics')
          const velocity =
            value != null && Number.isFinite(+value) ? clamp((+value * 90) / 12700, 0, 1) : dynamic
          let held: Note | undefined
          if (tied(el, 'stop')) {
            // A continuation may change voice number in the next bar.
            held = ties.get(id)
            if (!held || Math.abs(held.start + held.duration - onset) > 0.0001)
              held = [...ties.values()].find(
                (q) => q.pitch === n && Math.abs(q.start + q.duration - onset) < 0.0001,
              )
            if (held) for (const [k, q] of ties) if (q === held) ties.delete(k)
          }
          if (held) held.duration = fixed(end - held.start)
          else {
            held = { id: uid(), pitch: n, start: onset, duration: fixed(end - onset), velocity }
            if (held.duration <= 0) continue
            notes.push(held)
            if (notes.length > 32768 || ++total > 250000)
              throw Error('Split this score into smaller parts before importing.')
          }
          if (tied(el, 'start')) ties.set(id, held)
        }
      }
      const length = (4 * beats) / unit
      const short =
        measure.getAttribute('implicit') === 'yes' ||
        (!barNumber && extent > 0 && extent < length && measure.getAttribute('number') === '0')
      start = fixed(start + (short && extent ? extent : Math.max(extent, length)))
      if (!Number.isFinite(start) || start > 32768)
        throw Error('Scores may be up to 32,768 quarter notes long.')
      if (short && !partNumber && start < 32768) meters.set(start, { beat: start, beats, unit })
    }
    if (!notes.length) continue
    track.clips = [
      {
        id: uid(),
        name: track.name,
        start: 0,
        duration: start,
        notes: notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch),
      },
    ]
    longest = Math.max(longest, start)
    tracks.push(track)
  }
  if (!tracks.length) throw Error('No playable notes found in the score.')
  const clock = [...tempo]
    .filter(([at]) => at > 0)
    .sort(([a], [b]) => a - b)
    .map(([beat, bpm]) => ({ id: uid(), beat, bpm }))
  const grid = [...meters.values()].filter((m) => m.beat > 0).map((m) => ({ ...m, id: uid() }))
  if (clock.length > 8192 || grid.length > 1024)
    throw Error('Reduce the number of tempo or time signature changes.')
  chords.sort((a, b) => a.beat - b.beat)
  chords.forEach((c, n) => (c.duration = Math.max(1 / 960, (chords[n + 1]?.beat ?? longest) - c.beat)))
  return {
    tracks,
    name,
    key,
    bpm: tempo.get(0),
    beats: meters.get(0)?.beats,
    beatUnit: meters.get(0)?.unit,
    tempos: clock.length ? clock : undefined,
    meters: grid.length ? grid : undefined,
    markers: markers.length ? markers : undefined,
    chords: chords.length ? chords : undefined,
  }
}
