import { clamp, uid, type Clip, type Project, type Track } from './model'
import { songLimits } from './songLimits'
import { sliceClip } from './utils'

// A looped region stores its material once. `loop` is the length of one pass
// in beats and `duration` is the whole region, so moving, copying and song
// length need no special case. Anything that reads the notes or the recording
// either asks for one pass (loopCore) or for every pass (unroll).
const epsilon = 1e-6
export const maxPasses = 1024
export const passLength = (c: Clip) => c.loop ?? c.duration
export const passLimit = (c: Clip) =>
  Math.min(maxPasses, Math.max(1, Math.floor(songLimits.notes / Math.max(1, c.notes.length))))

const cores = new WeakMap<Clip, Clip>()
/** The editable pass: what an editor shows. Its id still names the region. */
export function loopCore(c: Clip): Clip {
  if (!c.loop) return c
  let core = cores.get(c)
  if (!core) cores.set(c, (core = { ...c, duration: c.loop, loop: undefined }))
  return core
}

/** Playback reads the fades of the whole region here. A fade can be longer than
 * one pass, which no single pass can store. */
export const fadeRegion = new WeakMap<Clip, Clip>()
/** Fades belong to the whole region, not to each pass. Regions that are saved
 * on their own keep as much of a long fade as fits. */
function withFades(pieces: Clip[], c: Clip, before = 0, after = 0) {
  const first = pieces[0],
    last = pieces.at(-1)!
  const fadeIn = Math.min(first.duration, Math.max(0, (c.fadeIn || 0) - before))
  const fadeOut = Math.min(last.duration, Math.max(0, (c.fadeOut || 0) - after))
  if (fadeIn) pieces[0] = { ...first, fadeIn }
  if (fadeOut) pieces[pieces.length - 1] = { ...pieces.at(-1)!, fadeOut }
  return pieces
}
// A session player only writes the first pass. Later passes repeat those notes,
// so on their own they stay as notes instead of becoming a new performance.
const repeated = (c: Clip): Clip => (c.player ? { ...c, player: undefined } : c)
const plain = (c: Clip): Clip => ({ ...loopCore(c), fadeIn: undefined, fadeOut: undefined })

const passes = new WeakMap<Clip, { bpm: number; clips: Clip[] }>()
/** Every pass as an ordinary region. Regions that do not loop are returned as they are. */
export function unroll(c: Clip, bpm: number): Clip[] {
  if (!c.loop) return [c]
  const saved = passes.get(c)
  if (saved?.bpm === bpm) return saved.clips
  const base = plain(c),
    clips: Clip[] = []
  for (let i = 0; i < maxPasses; i++) {
    const at = i * c.loop,
      left = c.duration - at
    if (left <= epsilon) break
    const piece = left < c.loop - epsilon ? sliceClip(base, 0, left, bpm) : base
    clips.push({ ...(i ? repeated(piece) : piece), id: i ? c.id + '~' + i : c.id, start: c.start + at })
  }
  withFades(clips, c)
  if (c.audio) for (const piece of clips) fadeRegion.set(piece, c)
  passes.set(c, { bpm, clips })
  return clips
}
/** The same passes as independent regions that can be saved in a song. */
export const separateLoops = (c: Clip, bpm: number) =>
  unroll(c, bpm).map((piece, i) => (i ? { ...piece, id: uid() } : piece))

const lanes = new WeakMap<Track['clips'], { bpm: number; clips: Clip[] }>()
const songs = new WeakMap<Project, Project>()
/** A stable result per project, so playback can compare songs by identity. */
export function unrolled(p: Project): Project {
  if (!p.tracks.some((t) => t.clips.some((c) => c.loop))) return p
  const saved = songs.get(p)
  if (saved) return saved
  const tracks = p.tracks.map((t) => {
    if (!t.clips.some((c) => c.loop)) return t
    let lane = lanes.get(t.clips)
    if (lane?.bpm !== p.bpm)
      lanes.set(t.clips, (lane = { bpm: p.bpm, clips: t.clips.flatMap((c) => unroll(c, p.bpm)) }))
    return { ...t, clips: lane!.clips }
  })
  const song = { ...p, tracks }
  songs.set(p, song)
  return song
}

/** Cut out part of a region. A cut inside a pass leaves the rest of that pass
 * as its own region, followed by the passes that are still whole. */
export function slices(c: Clip, offset: number, duration: number, bpm: number): Clip[] {
  if (!c.loop) return [sliceClip(c, offset, duration, bpm)]
  const base = plain(c),
    end = offset + duration,
    pieces: Clip[] = []
  const pass = Math.floor(offset / c.loop + epsilon)
  let at = offset
  if (offset - pass * c.loop > epsilon) {
    const from = offset - pass * c.loop
    const length = Math.min(c.loop - from, duration)
    const piece = sliceClip(base, from, length, bpm)
    pieces.push({ ...(pass ? repeated(piece) : piece), start: c.start + at })
    at += length
  }
  if (end - at > epsilon) {
    const rest = { ...(at > epsilon ? repeated(base) : base), start: c.start + at }
    const left = end - at
    pieces.push({
      ...(left > c.loop + epsilon
        ? { ...rest, loop: c.loop, duration: left }
        : left < c.loop - epsilon
          ? sliceClip(rest, 0, left, bpm)
          : rest),
      id: pieces.length ? uid() : c.id,
    })
  }
  return withFades(pieces, c, offset, c.duration - end)
}

/** Drag the end of the loops. Pulling back to one pass stops looping. */
export function loopTo(c: Clip, duration: number): Clip {
  const pass = passLength(c)
  const total = Math.min(duration, pass * passLimit(c))
  return total <= pass + epsilon
    ? { ...c, duration: pass, loop: undefined }
    : { ...c, duration: total, loop: pass }
}
/** Change the length of one pass. Loops keep filling the same space. */
export function resizePass(c: Clip, length: number, bpm: number): Clip {
  if (c.loop) length = Math.max(length, c.duration / passLimit(c))
  const core = loopCore(c)
  // MIDI keeps the notes past the edge, so a longer drag can bring them back.
  const next = c.audio && length < core.duration ? sliceClip(core, 0, length, bpm) : core
  if (!c.loop) return { ...next, duration: length }
  const looped = c.duration > length + epsilon
  return {
    ...next,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    duration: looped ? c.duration : length,
    loop: looped ? length : undefined,
  }
}
/** Move the start later. Each pass then starts at the new point. */
export function trimStart(c: Clip, offset: number, bpm: number): Clip {
  if (!c.loop) return sliceClip(c, offset, c.duration - offset, bpm)
  // A shorter pass repeats more often. Stay within the pass limit.
  const most = passLimit(c)
  if (most > 1) offset = Math.min(offset, (c.loop * most - c.duration) / (most - 1))
  offset = clamp(offset, 0, c.loop)
  const piece = sliceClip(plain(c), offset, c.loop - offset, bpm)
  return {
    ...piece,
    loop: piece.duration,
    duration: c.duration - offset,
    fadeIn: c.fadeIn && Math.max(0, c.fadeIn - offset),
    fadeOut: c.fadeOut,
  }
}
