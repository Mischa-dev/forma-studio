import { clamp, uid, type Clip, type Note, type Project, type Track } from './model'
import { shiftEdits } from './players/model'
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
const plain = (c: Clip): Clip => ({
  ...loopCore(c),
  head: undefined,
  fadeIn: undefined,
  fadeOut: undefined,
})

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
  if (c.head) clips[0] = { ...clips[0], head: c.head }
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
  if (c.head && offset <= epsilon) pieces[0] = { ...pieces[0], head: c.head }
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
  const looped = !!c.loop && c.duration > length + epsilon
  return {
    ...next,
    // A fade belongs to the edge, so it moves with it.
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    duration: looped ? c.duration : length,
    loop: looped ? length : undefined,
  }
}

/** Notes and their hidden head share ids, so a note cut by the edge can be
 * joined again. Keep that link when copying. */
export function freshNotes(c: Clip): Pick<Clip, 'notes' | 'head'> {
  const ids = new Map<string, string>()
  const copy = (n: Note) => {
    if (!ids.has(n.id)) ids.set(n.id, uid())
    return { ...n, id: ids.get(n.id)! }
  }
  return { notes: c.notes.map(copy), ...(c.head ? { head: c.head.map(copy) } : {}) }
}
export function mapPitches(c: Clip, fn: (pitch: number) => number): Pick<Clip, 'notes' | 'head'> {
  const change = (n: Note) => ({ ...n, pitch: fn(n.pitch) })
  return { notes: c.notes.map(change), ...(c.head ? { head: c.head.map(change) } : {}) }
}

/** Two parts of one note can only be joined while they still sound the same. */
const sameSound = (a: Note, b: Note) => a.id === b.id && a.pitch === b.pitch && a.velocity === b.velocity

/** Hide the notes before a later start. A note under the new edge is cut in two. */
function hideNotes(c: Clip, by: number) {
  const notes: Note[] = [],
    head = (c.head || []).map((n) => ({ ...n, start: n.start + by }))
  // This runs on every pointer move, so do not search the hidden notes.
  const hidden = new Map(head.map((n) => [n.id, n]))
  for (const n of c.notes) {
    if (n.start >= by - epsilon) {
      notes.push({ ...n, start: Math.max(0, n.start - by) })
      continue
    }
    const lead = by - n.start,
      rest = n.duration - lead
    // A piece that an earlier trim already cut: grow the hidden part instead.
    const earlier = hidden.get(n.id)
    const joined = n.start < epsilon && earlier && sameSound(earlier, n)
    // An edited piece is a note of its own now, so it needs its own id.
    const id = earlier && !joined ? uid() : n.id
    if (joined) earlier.duration += Math.min(lead, n.duration)
    else {
      const part = { ...n, id, start: lead, duration: Math.min(lead, n.duration) }
      head.push(part)
      hidden.set(id, part)
    }
    if (rest > epsilon) notes.push({ ...n, id, start: 0, duration: rest })
  }
  return { notes, head }
}
/** Bring hidden notes back in front of an earlier start. */
function showNotes(c: Clip, by: number) {
  const notes = c.notes.map((n) => ({ ...n, start: n.start + by })),
    head: Note[] = []
  const known = new Map(notes.map((n) => [n.id, n]))
  for (const h of c.head || []) {
    const hidden = h.start - by
    if (hidden >= h.duration - epsilon) {
      head.push({ ...h, start: hidden })
      continue
    }
    const start = Math.max(0, -hidden),
      duration = h.duration - Math.max(0, hidden)
    const rest = known.get(h.id)
    const cut = hidden > epsilon
    // Join the two parts if the visible one was not edited since the cut.
    if (
      rest &&
      sameSound(rest, h) &&
      Math.abs(rest.start - by) < epsilon &&
      Math.abs(start + duration - by) < epsilon
    ) {
      rest.start = start
      rest.duration += duration
      if (cut) head.push({ ...h, start: hidden, duration: hidden })
    } else {
      const id = rest ? uid() : h.id
      notes.push({ ...h, id, start, duration })
      if (cut) head.push({ ...h, id, start: hidden, duration: hidden })
    }
  }
  return { notes: notes.sort((a, b) => a.start - b.start), head }
}

/** Move the start and leave the end where it is. A negative distance makes the
 * region longer again; for audio, `grown` then says which sound to show. Each
 * pass of a looped region starts at the new point. */
export function moveStart(c: Clip, by: number, bpm: number, grown?: Partial<Clip>): Clip {
  const pass = passLength(c)
  if (by > 0) {
    // A shorter pass repeats more often. Stay within the pass limit.
    const most = passLimit(c)
    if (c.loop && most > 1) by = Math.min(by, Math.max(0, (c.loop * most - c.duration) / (most - 1)))
    by = clamp(by, 0, pass)
  } else by = Math.max(by, -c.start)
  if (!by) return c
  const { notes, head } = by > 0 ? hideNotes(c, by) : showNotes(c, -by)
  return {
    ...c,
    ...(c.audio ? (by > 0 ? sliceClip(plain(c), by, pass - by, bpm) : grown) : { notes }),
    head: !c.audio && head.length ? head : undefined,
    ...(c.player?.edits ? { player: shiftEdits(c.player, by) } : {}),
    start: Math.max(0, c.start + by),
    duration: c.duration - by,
    loop: c.loop && c.loop - by,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
  }
}
