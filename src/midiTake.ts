import { recorded, type Performance } from './controller'
import { uid, type Clip, type Note, type Project, type Track } from './model'
import { lastBeat } from './regions'
import { takeName } from './recorder/take'
import { takeSizeError } from './songLimits'
import { takeDestination } from './takePlacement'
import { sliceClip } from './utils'

type Lane = {
  track: Track
  laneId: string
  notes: Note[]
  released: Note[]
  moves: Performance
  bent: boolean
}

export function recordingLane(track: Track, laneId = track.id): Lane {
  return { track, laneId, notes: [], released: [], moves: new Map(), bent: false }
}

export class MidiTake {
  readonly lanes = new Map<string, Lane>()
  readonly down = new Map<number, { lane: Lane; note: Note }>()
  constructor(
    public lane: Lane,
    readonly from: number,
    readonly to?: number,
  ) {
    this.lanes.set(lane.track.id, lane)
  }

  select(track: Track) {
    this.lane = this.lanes.get(track.id) ?? recordingLane(track)
    this.lanes.set(track.id, this.lane)
  }

  preview() {
    // All parts use the same take clock. Omit abandoned empty lanes.
    const notes = new Map<string, Note[]>()
    for (const lane of this.lanes.values())
      if (lane === this.lane || lane.notes.length) notes.set(lane.laneId, lane.released)
    return { from: this.from, notes }
  }

  press(pitch: number, velocity: number, start: number) {
    const note = { id: uid(), pitch, velocity, start, duration: 0.25 }
    this.lane.notes.push(note)
    this.down.set(pitch, { lane: this.lane, note })
  }

  release(pitch: number, end: number) {
    const held = this.down.get(pitch)
    if (!held) return false
    this.down.delete(pitch)
    const { lane, note } = held
    note.duration = Math.max(0.06, end - note.start)
    lane.released = [...lane.released.slice(-999), note]
    return true
  }

  finish(p: Project, duration: number) {
    for (const { note } of this.down.values()) note.duration = Math.max(0.06, duration - note.start)
    const parts: MidiPart[] = []
    for (const { track, laneId, notes, moves } of this.lanes.values()) {
      if (!notes.length && (!moves.size || duration <= 0.001)) continue
      const live = p.tracks.find((t) => t.id === track.id) ?? track
      let clip: Clip = {
        id: uid(),
        name: notes.length ? takeName(live, p.tracks) : 'Controller pass',
        start: this.from,
        duration: notes.length ? Math.ceil(Math.max(0.25, duration) * 4) / 4 : duration,
        notes,
      }
      if (this.to !== undefined && clip.duration > this.to - this.from)
        clip = sliceClip(clip, 0, this.to - this.from, p.bpm)
      parts.push({ source: track, clip, moves, temporary: track.id !== laneId })
    }
    return parts
  }
}

export type MidiPart = { source: Track; clip: Clip; moves: Performance; temporary?: boolean }

export function recoverable({ clip, moves }: MidiPart) {
  return (
    clip.notes.length ||
    (['bend', 'volume'] as const).some((key) =>
      moves.get(key)?.some(({ beat }) => beat >= clip.start - 0.001 && beat < lastBeat(clip)),
    )
  )
}

// Resolve every destination against the latest song plus earlier parts.
// No edit reaches history or peers until the entire pass fits.
export function placeMidiParts(p: Project, parts: MidiPart[], selectedId: string) {
  const tracks = [...p.tracks]
  let focus: { track: Track; clip: Clip } | undefined
  for (const { source, clip, moves, temporary } of parts) {
    const end = lastBeat(clip)
    if (!clip.notes.length) {
      const index = tracks.findIndex((t) => t.id === source.id)
      if (index < 0 && !temporary) throw Error('The recording track is no longer available.')
      const track = tracks[index] ?? source
      const next = recorded(track, moves, clip.start, end)
      if (index >= 0) tracks[index] = next
      else if (next !== source) tracks.push(next)
      continue
    }
    const limit = takeSizeError(tracks, clip.notes.length)
    if (limit) throw Error(limit)
    if (end > 32768) throw Error('This take extends past the end of the timeline.')
    const destination = takeDestination({ ...p, tracks }, source, clip, 'record')
    const track = {
      ...recorded(destination, moves, clip.start, end),
      clips: [...destination.clips, clip],
    }
    const index = tracks.findIndex((t) => t.id === track.id)
    if (index < 0) tracks.push(track)
    else tracks[index] = track
    if (!focus || source.id === selectedId) focus = { track, clip }
  }
  return { tracks, focus }
}
