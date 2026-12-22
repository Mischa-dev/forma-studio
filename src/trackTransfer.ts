import { mixFolders } from './folderMix'
import { unroll } from './regionLoops'
import {
  type Track,
  type Project,
  type Clip,
  type Bus,
  type AutomationPoint,
  type TempoPoint,
  uid,
  clamp,
} from './model'
import { timing, meter } from './conductor'
import { joinTempo, sourceMap } from './tempoEdits'
import { cutCurve, mapCurves } from './automation'
import { sliceClip } from './utils'
import { songChords, atChord, chordEnd, conform, rangeChords, rootOf, shiftChord } from './chords'

export type TrackCopy = {
  ids: string[]
  regions?: string[]
  scope: 'Tracks' | 'Loop' | 'Regions' | 'Instruments'
  at: number
  clock: 'Beat grid' | 'Keep time' | 'Fit loop'
  pitch: number
  pitchAudio: boolean
  harmony: boolean
  mix: boolean
  automation: boolean
  routing: boolean
  markers: boolean
  chords: boolean
}
export const baseCopy: TrackCopy = {
  ids: [],
  scope: 'Tracks',
  at: 0,
  clock: 'Beat grid',
  pitch: 0,
  pitchAudio: false,
  harmony: false,
  mix: true,
  automation: true,
  routing: true,
  markers: false,
  chords: false,
}
export const regionRef = (t: Track, c: Clip) => t.id + ':' + c.id
export function relativeRoot(from: string, to: string) {
  const note = (s: string) => rootOf(s.replace('♯', '#').replace('♭', 'b'))
  const a = note(from),
    b = note(to)
  return a < 0 || b < 0 ? 0 : ((b - a + 18) % 12) - 6
}
export function trackSelection(input: Project, options: TrackCopy) {
  const { scope, ids, regions } = options
  const tracks = new Set(ids),
    chosen = new Set(regions)
  const list = input.tracks.filter((t) =>
    scope === 'Regions' ? t.clips.some((c) => chosen.has(regionRef(t, c))) : tracks.has(t.id),
  )
  const filter = (t: Track, c: Clip) =>
    scope === 'Loop'
      ? c.start < input.loopEnd && c.start + c.duration > input.loopStart
      : scope !== 'Regions' || chosen.has(regionRef(t, c))
  const clips = list.flatMap((t) => t.clips.filter((c) => filter(t, c)))
  const from =
    scope === 'Loop'
      ? input.loopStart
      : scope === 'Regions' && clips.length
        ? Math.min(...clips.map((c) => c.start))
        : 0
  const to = scope === 'Loop' ? input.loopEnd : Math.max(from, ...clips.map((c) => c.start + c.duration))
  return { list, clips, from, to, filter }
}
function legal(bpm: number) {
  if (!Number.isFinite(bpm) || bpm < 19.999999 || bpm > 400.000001)
    throw Error('This stretch is too large for the audio. Choose Beat grid or a closer tempo.')
  return clamp(bpm, 20, 400)
}
// For a uniform beat resize, scaling positions and BPM together keeps every
// sample's source time intact, even across a tempo ramp in the performance.
function scaleSource(c: Clip, base: number, ratio: number) {
  const sourceBpm = legal((c.sourceBpm ?? base) * ratio)
  const sourceTempos = c.sourceTempos?.map((t) => ({
    ...t,
    id: uid(),
    beat: t.beat * ratio,
    bpm: legal(t.bpm * ratio),
    arrival: t.arrival == null ? undefined : legal(t.arrival * ratio),
  }))
  return { sourceBpm, sourceTempos }
}
function sourceInSeconds(c: Clip, input: Project, dest: Project, start: number, duration: number) {
  const a = timing(input),
    b = timing(dest),
    raw = sourceMap(c, input.bpm)
  if (a.steady(c.start, c.start + c.duration) && b.steady(start, start + duration))
    return scaleSource(c, input.bpm, duration / c.duration)
  const source = { bpm: c.sourceBpm || input.bpm, tempos: c.sourceTempos }
  const segment = joinTempo(input, [{ from: c.start, to: c.start + c.duration }])
  if (
    !c.reverse &&
    Math.abs(source.bpm - segment.bpm) < 1e-7 &&
    JSON.stringify((source.tempos || []).map(({ id, ...t }) => t)) ===
      JSON.stringify((segment.tempos || []).map(({ id, ...t }) => t))
  ) {
    const original = joinTempo(dest, [{ from: start, to: start + duration }])
    return { sourceBpm: original.bpm, sourceTempos: original.tempos }
  }
  // A warped take has its own recording clock. Keep its elapsed time with
  // fixed source-time knots at all tempo boundaries and across ramps.
  const newOffset = (old: number) => b.advance(start, a.span(c.start, c.start + old)) - start
  const oldOffset = (next: number) => a.advance(c.start, b.span(start, start + next)) - c.start
  const marks = new Set<number>([0, duration])
  const size = clamp(Math.ceil(duration * 12), 4, 4096)
  for (let j = 1; j < size; j++) marks.add((j * duration) / size)
  const relative = (t: number) => (c.reverse ? duration - t : t)
  for (const q of input.tempos || [])
    if (q.beat > c.start && q.beat < c.start + c.duration) marks.add(relative(newOffset(q.beat - c.start)))
  for (const q of dest.tempos || [])
    if (q.beat > start && q.beat < start + duration) marks.add(relative(q.beat - start))
  for (const q of c.sourceTempos || [])
    if (q.beat < c.duration) marks.add(relative(newOffset(c.reverse ? c.duration - q.beat : q.beat)))
  const rows = [...marks].sort((a, b) => a - b)
  const native = (x: number) => (c.reverse ? c.duration - oldOffset(duration - x) : oldOffset(x))
  let sourceBpm = 0,
    previous = 0,
    at = 0
  const sourceTempos: TempoPoint[] = []
  for (const end of rows) {
    if (end <= at + 1e-8) continue
    const bpm = legal(((end - at) * 60) / raw.span(native(at), native(end)))
    if (!at) sourceBpm = bpm
    else if (Math.abs(bpm - previous) > 0.0000001) sourceTempos.push({ beat: at, id: uid(), bpm })
    previous = bpm
    at = end
  }
  if (sourceTempos.length > 8192) throw Error('The tempo changes are too dense. Copy a shorter region.')
  return { sourceBpm, sourceTempos: sourceTempos.length ? sourceTempos : undefined }
}
const fresh = <T extends { id: string }>(v: T): T => ({ ...v, id: uid() })
function cloneRack(i: Bus | Track) {
  return { fx: i.fx?.map(fresh), eq: i.eq?.map(fresh) }
}
const notesInMidi = (p: number) => {
  if (p < 0 || p > 127)
    throw Error('Some transposed notes are outside the MIDI range. Choose a smaller shift.')
  return p
}
export function copyTracks(input: Project, dest: Project, options: TrackCopy) {
  const { scope, clock, pitch, pitchAudio } = options
  const { list, clips, from, to, filter } = trackSelection(input, options)
  if (!list.length) throw Error('Choose what to copy.')
  if (list.length + dest.tracks.length > 128)
    throw Error('Select fewer tracks. A project can hold up to 128.')
  if (scope !== 'Instruments' && !clips.length)
    throw Error('No regions in that selection. Choose Instruments to copy empty tracks.')
  const strip = scope === 'Instruments'
  const imported = new Map(list.map((t) => [t.id, uid()]))
  const wants = new Set(list.flatMap((t) => [t.output, ...(t.sends || []).map((s) => s.id)]))
  const buses = options.routing && options.mix ? (input.buses || []).filter((b) => wants.has(b.id)) : []
  if (buses.length + (dest.buses?.length || 0) > 16)
    throw Error('This exceeds 16 buses. Turn off groups and sends or choose fewer tracks.')
  const mapped = new Map(buses.map((b) => [b.id, uid()]))
  const newBuses = buses.map((b) => ({ ...b, ...cloneRack(b), id: mapped.get(b.id)!, solo: false }))
  const at = strip ? 0 : clock === 'Fit loop' ? dest.loopStart : Math.max(0, options.at)
  const a = timing(input),
    b = timing(dest)
  const rate = clock === 'Fit loop' && !strip ? (dest.loopEnd - dest.loopStart) / (to - from) : 1
  const beat = (v: number) =>
    Math.max(0, clock === 'Keep time' ? b.advance(at, a.span(from, v)) : at + (v - from) * rate)
  const end = strip ? 0 : beat(to)
  if (!strip && (!Number.isFinite(end) || end > 32768.00000001 || end - at < 1e-6))
    throw Error('This import exceeds the arrangement. Choose a shorter range or an earlier position.')
  const chords = songChords(dest)
  const selectedChords =
    options.chords && !strip
      ? rangeChords(songChords(input), from, to).map((c) => {
          const next = shiftChord(c, pitch)
          return { ...next, id: uid(), beat: beat(c.beat), duration: beat(chordEnd(c)) - beat(c.beat) }
        })
      : []
  let skipped = 0,
    adapted = 0
  for (const c of selectedChords) {
    if (chords.some((q) => q.beat < chordEnd(c) - 1e-7 && chordEnd(q) > c.beat + 1e-7)) {
      skipped++
      continue
    }
    chords.push(c)
  }
  chords.sort((a, b) => a.beat - b.beat)
  const markers =
    options.markers && !strip
      ? input.markers
          ?.filter((m) => m.beat >= from && m.beat < to)
          .map((m) => ({ ...m, id: uid(), beat: beat(m.beat) }))
      : []
  const curves = (p: AutomationPoint[]) =>
    options.automation && !strip
      ? cutCurve(p, from, to)?.map((v) => ({ ...v, beat: beat(from + v.beat) }))
      : undefined
  function adapt(c: Clip, t: Track) {
    if (scope === 'Loop') {
      const x = Math.max(c.start, from),
        y = Math.min(c.start + c.duration, to)
      if (x !== c.start || y !== c.start + c.duration) c = sliceClip(c, x - c.start, y - x, input.bpm)
    }
    const start = beat(c.start),
      finish = beat(c.start + c.duration),
      duration = finish - start
    const transpose = t.instrument === 'drums' ? 0 : pitch
    const copy: Clip = {
      ...c,
      player: undefined, // The other song has its own chords. Bring the notes as played.
      id: uid(),
      head: undefined,
      start,
      duration,
      fadeIn: c.fadeIn ? beat(c.start + Math.min(c.duration, c.fadeIn)) - start : undefined,
      fadeOut: c.fadeOut ? finish - beat(c.start + Math.max(0, c.duration - c.fadeOut)) : undefined,
      notes: c.notes.map((n) => ({
        ...n,
        id: uid(),
        pitch: notesInMidi(n.pitch + transpose),
        start: beat(c.start + n.start) - start,
        duration: beat(c.start + n.start + n.duration) - beat(c.start + n.start),
      })),
    }
    if (c.audio) {
      const offset = (c.pitch || 0) + (pitchAudio ? transpose : 0)
      if (Math.abs(offset) > 48) throw Error('The audio pitch shift would exceed four octaves.')
      return {
        ...copy,
        pitch: offset,
        ...(clock === 'Keep time'
          ? sourceInSeconds(c, input, dest, start, duration)
          : scaleSource(c, input.bpm, rate)),
      }
    }
    if (
      options.harmony &&
      t.instrument !== 'drums' &&
      copy.notes.some((n) => atChord(chords, start + n.start))
    ) {
      adapted++
      return conform(copy, chords, t.instrument === 'bass')
    }
    return copy
  }
  const heard = new Map(mixFolders(input).tracks.map((t) => [t.id, t]))
  const tracks = list.map((t): Track => ({
    ...t,
    id: imported.get(t.id)!,
    folder: undefined,
    solo: false,
    ...(options.mix
      ? // The folder stays behind, so its level and mute go onto the track.
        { ...cloneRack(t), volume: heard.get(t.id)!.volume, mute: heard.get(t.id)!.mute }
      : {
          mute: false,
          volume: 0.8,
          pan: 0,
          reverb: 0,
          delay: 0,
          eq: undefined,
          eqOff: undefined,
          fx: undefined,
          eqLow: 0,
          eqMid: 0,
          eqHigh: 0,
        }),
    ...mapCurves(t, curves),
    output: t.output ? mapped.get(t.output) : undefined,
    sends: t.sends?.flatMap((s) => (mapped.has(s.id) ? [{ ...s, id: mapped.get(s.id)! }] : [])),
    duck:
      options.mix && t.duck && imported.has(t.duck.source)
        ? { ...t.duck, source: imported.get(t.duck.source)! }
        : undefined,
    clips: strip
      ? []
      : t.clips
          .filter((c) => filter(t, c))
          // Each pass can land on different chords or tempos in the new song.
          .flatMap((c) => unroll(c, input.bpm))
          .filter((c) => scope !== 'Loop' || filter(t, c))
          .map((c) => adapt(c, t)),
  }))
  const song = {
    ...dest,
    tracks: [...dest.tracks, ...tracks],
    ...(newBuses.length ? { buses: [...(dest.buses || []), ...newBuses] } : {}),
    ...(markers?.length
      ? { markers: [...(dest.markers || []), ...markers].sort((a, b) => a.beat - b.beat) }
      : {}),
    ...(selectedChords.length ? { chords } : {}),
  }
  return {
    song,
    tracks,
    buses: newBuses,
    at,
    end,
    added: tracks.reduce((n, t) => n + t.clips.length, 0),
    adapted,
    skipped,
    bars: meter(dest).barsAt(end) - meter(dest).barsAt(at),
    seconds: b.span(at, end),
  }
}
