import { uid, type Clip, type Project, type Track } from './model'
import { makeTrack } from './music'
import { available, lastBeat } from './regions'

// Decoding or stopping a microphone is asynchronous. A collaborator may have
// changed, moved or removed clips on the original track while we were waiting.
export function takeDestination(p: Project, source: Track, c: Clip, mode: 'record' | 'import'): Track {
  if (p.tracks.reduce((count, t) => count + t.clips.length, 0) >= 16384)
    throw Error('This song is full. Free up a region before adding another take.')
  const live = p.tracks.find((t) => t.id === source.id && available(c, t))
  if (
    live &&
    live.clips.length < 2048 &&
    !live.clips.some((other) => other.start < lastBeat(c) && lastBeat(other) > c.start)
  )
    return live
  if (p.tracks.length >= 128)
    throw Error('This take needs its own track. Free up a track or choose an empty range.')
  if (mode === 'import') return { ...makeTrack('audio', p.tracks.length), name: c.name.slice(0, 24) }

  // A second pass inherits the latest mix, not the other player's events.
  return {
    ...(live || source),
    name: live ? (live.name + ' take').slice(0, 128) : source.name,
    id: uid(),
    clips: [],
    automation: undefined,
    curves: undefined,
  }
}
