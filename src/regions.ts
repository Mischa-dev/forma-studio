import { clamp, uid, type Project, type Track, type Clip, type Note, type Selection } from './model'
import { sliceClip } from './utils'
import { freshNotes, mapPitches, passLength, slices, unroll } from './regionLoops'
import { songLimits } from './songLimits'
import { timing } from './conductor'

/** Region ids are unique within a track. Keep the track id with every reference. */
export type Ref = { trackId: string; clipId: string }
export type Region = { track: Track; clip: Clip }
export type Edits = { project: Project; selection: Ref[] }
export const refOf = ({ track, clip }: Region): Ref => ({ trackId: track.id, clipId: clip.id })
export const keyOf = (t: string, c: string) => t + ':' + c
export const regionKey = ({ track, clip }: Region) => keyOf(track.id, clip.id)
export const lastBeat = (c: Clip) => c.start + c.duration
export const available = (c: Clip, t: Track) => !!c.audio === (t.instrument === 'audio')
export function bounds(rows: Region[]) {
  const start = Math.min(...rows.map(({ clip: c }) => c.start))
  const end = Math.max(...rows.map(({ clip: c }) => lastBeat(c)))
  return { start, end, span: end - start }
}
export function regions(p: Project) {
  return p.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip })))
}
export function resolve(p: Project, selection: Selection) {
  if (!selection.clipId) return []
  const refs: Ref[] = [{ trackId: selection.trackId, clipId: selection.clipId }, ...(selection.also || [])]
  if (refs.length === 1) {
    const track = p.tracks.find((t) => t.id === selection.trackId)
    const clip = track?.clips.find((c) => c.id === selection.clipId)
    return track && clip ? [{ track, clip }] : []
  }
  const found = new Map(regions(p).map((r) => [regionKey(r), r]))
  return refs.map(({ trackId, clipId }) => found.get(keyOf(trackId, clipId))).filter((r) => !!r)
}
export function selectionOf(items: Ref[], fallback: string): Selection {
  if (!items.length) return { trackId: fallback }
  return { ...items[0], also: items.length > 1 ? items.slice(1) : undefined }
}
export function updateRegions(
  p: Project,
  rows: Region[],
  fn: (clip: Clip, track: Track) => Clip | Clip[] | null,
): Project {
  if (!rows.length) return p
  const keys = new Set(rows.map(regionKey))
  let changed = false
  const tracks = p.tracks.map((t) => {
    let edited = false
    const clips = t.clips.flatMap((c) => {
      if (!keys.has(keyOf(t.id, c.id))) return c
      const r = fn(c, t)
      if (r !== c) changed = edited = true
      return r || []
    })
    return edited ? { ...t, clips } : t
  })
  return changed ? { ...p, tracks } : p
}
export function cutAt(p: Project, rows: Region[], beat: number) {
  return updateRegions(p, rows, (c) => {
    if (beat <= c.start + 0.000001 || beat >= lastBeat(c) - 0.000001) return c
    const left = sliceClip(c, 0, beat - c.start, p.bpm)
    const right = slices(c, beat - c.start, lastBeat(c) - beat, p.bpm)
    return [left, ...right.map((r) => ({ ...r, id: uid() }))]
  })
}
export function transpose(p: Project, rows: Region[], amount: number) {
  const melodic = rows.some((r) => r.track.instrument !== 'drums')
  return updateRegions(p, rows, (c, t) =>
    melodic && t.instrument === 'drums'
      ? c
      : c.audio
        ? { ...c, pitch: clamp((c.pitch || 0) + amount, -48, 48) }
        : { ...c, ...mapPitches(c, (pitch) => clamp(pitch + amount, 0, 127)) },
  )
}
// Trimming can hide a note or part of its tail. Only move visible onsets;
// playback and export already clip the sound at the region boundary.
export function quantizedStart(start: number, duration: number, step: number, strength = 1) {
  if (start >= duration) return start
  const last = Math.max(0, Math.ceil(duration / step - 1e-9) - 1)
  const target = Math.min(Math.round(start / step), last) * step
  return Math.abs(start - target) < 1e-9 ? start : start + (target - start) * strength
}

export function quantize(p: Project, rows: Region[], snap: number, strength = 1) {
  return updateRegions(p, rows, (c) => {
    if (c.audio) return c
    const notes = c.notes.map((n) => {
      const start = quantizedStart(n.start, passLength(c), snap, strength)
      return start === n.start ? n : { ...n, start }
    })
    return notes.some((n, i) => n !== c.notes[i]) ? { ...c, notes } : c
  })
}
export function mergeMidi(p: Project, input: Region[]): Edits {
  const rows = input.flatMap(({ track, clip }) => unroll(clip, p.bpm).map((c) => ({ track, clip: c })))
  if (input.length < 2 || rows.some((x) => x.track.id !== rows[0].track.id || x.clip.audio))
    throw Error('Choose two or more MIDI regions on one track.')
  const { track, clip } = rows[0],
    { start, end } = bounds(rows)
  if (rows.some((r) => !!r.clip.muted !== !!clip.muted || (r.clip.gain ?? 1) !== (clip.gain ?? 1)))
    throw Error('Match the region gains and mute switches before joining.')
  const notes: Note[] = [],
    head: Note[] = []
  for (const { clip: c } of rows) {
    const fresh = freshNotes(c)
    if (c.start === start) head.push(...(fresh.head || []))
    for (const note of fresh.notes) {
      if (note.start >= c.duration) continue
      notes.push({
        ...note,
        start: note.start + c.start - start,
        duration: Math.min(note.duration, c.duration - note.start),
      })
    }
  }
  if (notes.length > 32768 || head.length > 32768) throw Error('The joined region would be too large.')
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  // Two performances become one set of ordinary notes.
  const joined = {
    ...clip,
    head: head.length ? head : undefined,
    start,
    duration: end - start,
    notes,
    player: undefined,
  }
  const project = updateRegions(p, input, (c) => (c.id === clip.id ? joined : null))
  return { project, selection: [{ trackId: track.id, clipId: clip.id }] }
}

/** A rigid block can only change lanes when every destination is compatible. */
export function placeRegions(
  p: Project,
  rows: Region[],
  delta: number,
  lanes = 0,
  copy = false,
  ids?: string[],
): Edits {
  const { start, end } = bounds(rows)
  if (!rows.length) return { project: p, selection: [] }
  if (end - start > 32768) throw Error('Choose a shorter selection.')
  const move = clamp(delta, -start, 32768 - end)
  const byId = new Map(p.tracks.map((t, j) => [t.id, j]))
  const next = rows.map(({ track }) => byId.get(track.id))
  if (next.some((k) => k === undefined)) throw Error('The original track was removed.')
  const change =
    lanes &&
    rows.every(({ clip }, j) => {
      const t = p.tracks[next[j]! + lanes]
      return t && available(clip, t)
    })
      ? lanes
      : 0
  const selection: Ref[] = []
  const add = new Map<string, Clip[]>(),
    removed = new Set<string>()
  if (!copy) rows.forEach((r) => removed.add(regionKey(r)))
  const taken = new Set<string>()
  for (const t of p.tracks)
    for (const c of t.clips) {
      const key = keyOf(t.id, c.id)
      if (!removed.has(key)) taken.add(key)
    }
  rows.forEach(({ clip }, j) => {
    const trackId = p.tracks[next[j]! + change].id
    let id = copy ? ids?.[j] || uid() : clip.id
    if (taken.has(keyOf(trackId, id))) id = uid()
    taken.add(keyOf(trackId, id))
    if (!add.has(trackId)) add.set(trackId, [])
    add.get(trackId)!.push({ ...clip, start: Math.max(0, clip.start + move), id })
    selection.push({ trackId, clipId: id })
  })
  const tracks = p.tracks.map((track) => {
    const keep = track.clips.filter((c) => !removed.has(keyOf(track.id, c.id)))
    if (keep.length === track.clips.length && !add.has(track.id)) return track
    const clips = [...keep, ...(add.get(track.id) || [])]
    if (clips.length > songLimits.clipsPerTrack) throw Error('One track would exceed the 2,048 region limit.')
    return { ...track, clips }
  })
  return { project: { ...p, tracks }, selection }
}
export function duplicateRegions(p: Project, rows: Region[]) {
  const { start, end } = bounds(rows)
  let delta = end - start
  // Find the first empty placement that preserves every beat and lane offset.
  const blocked = rows.flatMap(({ track, clip }) =>
    track.clips
      .filter((c) => lastBeat(c) > clip.start + delta)
      .map((c) => [c.start - lastBeat(clip), lastBeat(c) - clip.start]),
  )
  for (const [a, b] of blocked.sort((x, y) => x[0] - y[0])) {
    if (a >= delta - 0.0000001) break
    delta = Math.max(delta, b)
  }
  if (end + delta > 32768) throw Error('No space after the selection. Choose an earlier position and paste.')
  return placeRegions(p, rows, delta, 0, true)
}
/** Resolve against current tracks without touching the clipboard snapshots. */
function pasteSource(p: Project, rows: Region[], focus: Track): Region[] {
  if (!rows.length) throw Error('Copy a region first.')
  const one = rows.every((x) => x.track.id === rows[0].track.id)
  const byId = new Map(p.tracks.map((track) => [track.id, track]))
  return rows.map(({ track, clip }) => {
    const dest = byId.get(one ? focus.id : track.id)
    if (!dest) throw Error('The original track was removed. Copy again.')
    if (!available(clip, dest))
      throw Error('Select an ' + (clip.audio ? 'audio' : 'instrument') + ' track first.')
    return { track: dest, clip }
  })
}
const pasteEps = 1e-6
export function pasteRegions(p: Project, rows: Region[], focus: Track, at: number) {
  const source = pasteSource(p, rows, focus)
  const { start, span } = bounds(source)
  if (at + span > 32768) throw Error('Paste closer to the start of the project.')
  for (const { track, clip } of source) {
    const a = clip.start - start + at
    if (track.clips.some((x) => x.start < a + clip.duration - pasteEps && lastBeat(x) > a + pasteEps))
      throw Error('Choose an empty space in the timeline, then paste.')
  }
  return placeRegions(p, source, at - start, 0, true)
}

export type ClipboardPasteMode = 'trim-tails' | 'overlap'

/** Paste a rigid block using the arrangement grid. Only already-playing
 * audio tails under the requested insertion may be trimmed in ordinary
 * paste. MIDI regions and an audio clip at/ahead of the insertion are
 * protected; the whole block moves to a common gap when needed. */
export function smartPasteRegions(
  p: Project,
  rows: Region[],
  focus: Track,
  at: number,
  snap: number,
  mode: ClipboardPasteMode = 'trim-tails',
): Edits & { moved: boolean; trimmed: number } {
  const source = pasteSource(p, rows, focus)
  const { start, span } = bounds(source)
  if (!Number.isFinite(at) || !Number.isFinite(snap) || snap <= 0)
    throw Error('Choose a position on the timeline.')
  const requested = Math.max(0, Math.round(at / snap) * snap)
  let beat = requested
  type Hit = { clip: Clip; offset: number }
  const lanes = new Map<Track, Hit[]>()
  for (const { track, clip } of source) {
    const hits = lanes.get(track) ?? []
    if (track.clips.length + hits.length + 1 > songLimits.clipsPerTrack)
      throw Error('One track would exceed the 2,048 region limit.')
    if (!lanes.has(track)) lanes.set(track, hits)
    hits.push({ clip, offset: clip.start - start })
  }
  // Every obstacle contributes an open interval of forbidden block starts.
  // Sorting once avoids moving rows independently or probing the grid one step at a time.
  const blocked: [number, number][] = []
  const map = timing(p)
  const audible = (clip: Clip) => !!clip.audio && !clip.muted && clip.gain !== 0
  const eligibleTail = (existing: Clip, incoming: Clip, at: number) =>
    audible(incoming) &&
    audible(existing) &&
    existing.start < at - pasteEps &&
    lastBeat(existing) > at + pasteEps &&
    // A shortened slice must not reshape a fade already present in the
    // retained part. Treat a cut inside an authored fade as protected.
    at >= existing.start + (existing.fadeIn || 0) - pasteEps &&
    at <= lastBeat(existing) - (existing.fadeOut || 0) + pasteEps &&
    // The audio engine stretches a clip that crosses tempo changes as a
    // whole. Don't implicitly reprocess the retained sound for a tail cut.
    !existing.sourceTempos?.length &&
    !!map.steady(existing.start, lastBeat(existing))
  const planned: { key: string; clip: Clip; hit: Hit }[] = []
  for (const [track, hits] of lanes) {
    for (const existing of track.clips) {
      const end = lastBeat(existing)
      let cut: Hit | undefined
      if (mode === 'trim-tails' && existing.audio) {
        for (const hit of hits) {
          if ((!cut || hit.offset < cut.offset) && eligibleTail(existing, hit.clip, requested + hit.offset))
            cut = hit
        }
      }
      // A legal cut removes the old material after that hit for the whole
      // pasted group. It cannot clear a hit that falls on the retained
      // prefix, or clear any overlaps once the cut reaches the fade-out.
      if (cut) planned.push({ key: keyOf(track.id, existing.id), clip: existing, hit: cut })
      const cutUntil = cut ? end - (existing.fadeOut || 0) - cut.offset : -Infinity
      for (const { clip, offset } of hits) {
        const last = end - offset
        if (last <= requested + pasteEps || (clip.audio && existing.audio && mode === 'overlap')) continue
        let first = existing.start - offset - clip.duration
        if (cut && offset >= cut.offset) first = Math.max(first, cutUntil)
        if (last > first + pasteEps) blocked.push([first, last])
      }
    }
  }
  for (const [first, last] of blocked.sort((a, b) => a[0] - b[0])) {
    if (beat <= first + pasteEps) break
    if (beat < last - pasteEps) beat = Math.ceil((last - pasteEps) / snap) * snap
  }
  if (beat + span > 32768 + pasteEps) throw Error('No space for this paste. Choose an earlier position.')
  const trim = new Map<string, number>()
  for (const { key, clip, hit } of planned) {
    const insertion = beat + hit.offset
    if (eligibleTail(clip, hit.clip, insertion)) trim.set(key, insertion - clip.start)
  }
  const trimmed = trim.size
    ? updateRegions(p, regions(p), (c, t) => {
        const duration = trim.get(keyOf(t.id, c.id))
        return duration === undefined
          ? c
          : sliceClip(c, 0, duration, map.steady(c.start, lastBeat(c)) ?? p.bpm)
      })
    : p
  return {
    ...placeRegions(trimmed, source, beat - start, 0, true),
    moved: beat !== requested,
    trimmed: trim.size,
  }
}
