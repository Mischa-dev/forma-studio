import { uid, type Project, type Track, type Clip } from './model'
import { sliceClip } from './utils'

export type Cells = Record<string, { clip: string; at: number; previous?: string; priorAt?: number }>
export const ordered = (t: Track) => [...t.clips].sort((a, b) => a.start - b.start)
export function scene(p: Project, index: number) {
  const cells: Cells = {}
  for (const t of p.tracks) {
    const c = ordered(t)[index]
    if (c) cells[t.id] = { clip: c.id, at: 0 }
  }
  return cells
}
export const barCount = 64
export function queue(p: Project, existing: Cells, chosen: Cells, beat: number, whole: boolean) {
  const when = (Math.floor((beat + 0.12) / p.beats) + 1) * p.beats
  const result: Cells = { ...existing }
  for (const t of p.tracks) {
    const next = chosen[t.id],
      active = existing[t.id]
    if (!whole && !next) continue
    const queued = active && active.at > beat
    const previous = queued ? active.previous : active?.clip
    const priorAt = queued ? active.priorAt : active?.at
    result[t.id] = { clip: next?.clip || '', at: when, previous, priorAt }
  }
  return result
}
export function restart(cells: Cells) {
  const reset: Cells = {}
  for (const [id, c] of Object.entries(cells)) if (c.clip) reset[id] = { clip: c.clip, at: 0 }
  return reset
}

function phrase(p: Project, t: Track, id: string, from: number, end: number, permanent = false) {
  const c = t.clips.find((x) => x.id === id)
  if (!c) return []
  const result: Clip[] = []
  const step = c.duration < 0.5 ? p.beats : c.duration
  for (let pos = from; pos < end - 0.0001; pos += step) {
    const clip = c.duration > end - pos ? sliceClip(c, 0, end - pos, p.bpm) : c
    result.push({ ...clip, id: permanent ? uid() : c.id + '_' + pos, start: pos, muted: false })
  }
  return result
}
// The next bar is already present in the Web Audio scheduler when a cell is
// queued. Only the changed row is rescheduled. The playhead does not drive sound.
const repeatCache = new WeakMap<Track['clips'], { cell: Cells[string]; beats: number; clips: Clip[] }>()
export function performanceProject(p: Project, cells: Cells): Project {
  const loopEnd = barCount * p.beats
  const tracks = p.tracks.map((t) => {
    const a = cells[t.id]
    const cached = repeatCache.get(t.clips)
    if (cached && a === cached.cell && cached.beats === p.beats)
      return { ...t, clips: cached.clips, automation: undefined }
    const clips = a
      ? [...phrase(p, t, a.previous || '', a.priorAt || 0, a.at), ...phrase(p, t, a.clip, a.at, loopEnd)]
      : []
    repeatCache.set(t.clips, { cell: a, beats: p.beats, clips })
    return { ...t, clips, automation: undefined }
  })
  return { ...p, loopStart: 0, loopEnd, tracks }
}
export function appendScene(p: Project, cells: Cells, bars: number) {
  const end = Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
  const start = Math.ceil(end / p.beats) * p.beats,
    stop = start + bars * p.beats
  if (stop > 32768) throw new Error('This scene would exceed the song length limit.')
  let added = 0
  const tracks = p.tracks.map((t) => {
    const c = cells[t.id]?.clip
    if (!c) return t
    const clips = phrase(p, t, c, start, stop, true)
    if (clips.length + t.clips.length > 2048) throw new Error('Too many slices. Try a shorter scene.')
    added += clips.length
    return clips.length ? { ...t, clips: [...t.clips, ...clips] } : t
  })
  if (!added) throw new Error('Launch a clip or scene to capture first.')
  const markers = [...(p.markers || [])]
  if (markers.length < 1024 && !markers.some((m) => m.beat === start))
    markers.push({ id: uid(), name: 'Scene ' + (markers.length + 1), beat: start, color: '#b4f06f' })
  return { ...p, tracks, markers, loopStart: start, loopEnd: stop }
}
