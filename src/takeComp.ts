import { loopCore } from './regionLoops'
import { clamp, uid, type Clip, type Project, type Track } from './model'
import { sliceClip } from './utils'

export type Take = { key: string; track: Track; clip: Clip }
export type Lane = Take & { start: number; end: number }
export type Swipe = { key: string; from: number; to: number }
export type Section = { lane: Lane; start: number; end: number }

export function projectTakes(project: Project): Take[] {
  return project.tracks.flatMap((track) =>
    track.clips
      .filter((clip) => clip.audio)
      .map((clip) => ({
        key: track.id + '/' + clip.id,
        track,
        clip: loopCore(clip),
      })),
  )
}

export function positionTakes(takes: Take[], align: boolean): Lane[] {
  return takes.map((take) => {
    const start = align ? takes[0].clip.start : take.clip.start
    return { ...take, start, end: start + take.clip.duration }
  })
}

// Swipes are relative to their source clip, so a change of alignment keeps
// the selected syllables. A later swipe replaces only the covered interval.
export function compSections(lanes: Lane[], swipes: Swipe[]): Section[] {
  if (!lanes.length) return []
  const first = lanes[0]
  let result: Section[] = [{ lane: first, start: first.start, end: first.end }]
  for (const swipe of swipes) {
    const lane = lanes.find((candidate) => candidate.key === swipe.key)
    if (!lane) continue
    const start = lane.start + clamp(Math.min(swipe.from, swipe.to), 0, lane.clip.duration)
    const end = lane.start + clamp(Math.max(swipe.from, swipe.to), 0, lane.clip.duration)
    if (end <= start) continue
    const next: Section[] = []
    for (const current of result) {
      if (current.end <= start || current.start >= end) next.push(current)
      else {
        if (current.start < start) next.push({ ...current, end: start })
        if (current.end > end) next.push({ ...current, start: end })
      }
    }
    next.push({ lane, start, end })
    next.sort((a, b) => a.start - b.start)
    result = []
    for (const piece of next) {
      const previous = result.at(-1)
      if (previous && previous.end === piece.start && previous.lane.key === piece.lane.key)
        previous.end = piece.end
      else result.push(piece)
    }
  }
  return result
}

export function compTrack(project: Project, lanes: Lane[], sections: Section[]): Track {
  if (!lanes.length || !sections.length) throw new Error('Choose an audio take first.')
  if (sections.length > 2048) throw new Error('A track can hold up to 2,048 sections. Undo some swipes.')
  const track = lanes[0].track
  const clips = sections.map(({ lane, start, end }) => {
    if (start > 32768) throw new Error('This selection starts beyond the timeline.')
    const c = lane.clip
    const local = Math.max(0, start - lane.start)
    const length = end - start
    const piece = sliceClip(c, local, length, project.bpm)
    // Preserve original edge fades only at the corresponding source edges.
    // New edit boundaries have a short anti-click ramp at any project tempo.
    const edge = Math.min(length / 2, (project.bpm * 0.004) / 60)
    return {
      ...piece,
      id: uid(),
      start,
      muted: false,
      fadeIn: local < 1e-7 ? Math.min(c.fadeIn || 0, length) : edge,
      fadeOut: Math.abs(end - lane.end) < 1e-7 ? Math.min(c.fadeOut || 0, length) : edge,
    }
  })
  return {
    ...track,
    id: uid(),
    name: track.name.slice(0, 250) + ' comp',
    color: '#bbeb79',
    clips,
    mute: false,
    solo: lanes.some((l) => l.track.solo),
  }
}

export function commitComp(project: Project, lanes: Lane[], sections: Section[], muteSources: boolean) {
  if (project.tracks.length >= 128) throw new Error('The project is at the 128-track limit.')
  const clipCount = project.tracks.reduce((n, t) => n + t.clips.length, 0)
  if (clipCount + sections.length > 16384) throw new Error('The project has too many clips for this comp.')
  const track = compTrack(project, lanes, sections)
  const selected = new Set(lanes.map((l) => l.key))
  const tracks = project.tracks.flatMap((t) => {
    let next = t
    if (muteSources && lanes.some((l) => l.track.id === t.id)) {
      const includes = (c: Clip) => selected.has(t.id + '/' + c.id)
      // Preserve any unrelated material on partially used source tracks.
      next = t.clips.every(includes)
        ? { ...t, mute: true, solo: false }
        : { ...t, clips: t.clips.map((c) => (includes(c) ? { ...c, muted: true } : c)) }
    }
    return t.id === lanes[0].track.id ? [next, track] : [next]
  })
  return { project: { ...project, tracks }, track }
}
