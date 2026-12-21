import type { Clip, Note, Project, Track } from '../model'
import { meter } from '../conductor'
import { passLength } from '../regionLoops'
import { roles, setEdit, isKept, editAt } from './model'
import { Song, type Part } from './song'
import { hasPlayers, isPart, keptHead, perform } from './perform'

const same = (a: Note, b: Note) =>
  a.pitch === b.pitch && a.start === b.start && a.duration === b.duration && a.velocity === b.velocity
export const sameNotes = (a: Note[], b: Note[]) =>
  a === b || (a.length === b.length && a.every((n, i) => n.id === b[i].id && same(n, b[i])))

/** Notes changed by hand stay as they were left. Mark their bars so the player works around them. */
export function noticeEdits(clip: Part, before: Part, grid: ReturnType<typeof meter>): Part {
  const old = new Map(before.notes.map((n) => [n.id, n]))
  const touched: number[] = []
  for (const n of clip.notes) {
    const was = old.get(n.id)
    old.delete(n.id)
    if (was && same(was, n)) continue
    touched.push(n.start)
    if (was) touched.push(was.start)
  }
  for (const n of old.values()) touched.push(n.start)
  const length = passLength(clip)
  let player = clip.player
  for (const start of touched) {
    const offset = Math.max(0, Math.min(start + 0.08, length - 0.001))
    if (isKept(editAt(player, offset))) continue
    const bar = grid.bar(clip.start + offset)
    const at = Math.max(0, grid.start(bar) - clip.start)
    player = setEdit(player, at, Math.min(length, grid.start(bar + 1) - clip.start) - at, {})
  }
  return player === clip.player ? clip : { ...clip, player }
}

/** Session players listen. After any edit, write their parts again wherever the
 * song around them changed. Everything else keeps its identity. */
export function refreshPlayers(p: Project, before?: Project): Project {
  if (!hasPlayers(p)) return p
  if (
    before &&
    before.tracks === p.tracks &&
    before.chords === p.chords &&
    before.markers === p.markers &&
    before.key === p.key &&
    before.bpm === p.bpm &&
    before.tempos === p.tempos &&
    before.beats === p.beats &&
    before.beatUnit === p.beatUnit &&
    before.meters === p.meters
  )
    return p
  const grid = meter(p)
  const old = new Map<string, Clip>()
  if (before)
    for (const t of before.tracks) for (const c of t.clips) if (c.player) old.set(t.id + ':' + c.id, c)
  let tracks = p.tracks.map((t) => {
    if (!t.clips.some(isPart)) return t
    const clips = t.clips.map((c) => {
      const was = old.get(t.id + ':' + c.id)
      if (!isPart(c) || !was || !isPart(was) || was.notes === c.notes || was.player !== c.player) return c
      if (was.start !== c.start || passLength(was) !== passLength(c)) return c
      return noticeEdits(c, was, grid)
    })
    return clips.some((c, i) => c !== t.clips[i]) ? { ...t, clips } : t
  })
  // The drummer goes first, since everyone else listens to the kick.
  const song = new Song({ ...p, tracks })
  for (const role of roles) {
    if (role === 'bass') song.hearDrums(tracks)
    tracks = tracks.map((t): Track => {
      if (!t.clips.some((c) => c.player?.role === role)) return t
      const clips = t.clips.map((c) => {
        if (!isPart(c) || c.player.role !== role) return c
        const notes = perform(song, c)
        const head = keptHead(c)
        return sameNotes(notes, c.notes) && head === c.head ? c : { ...c, notes, head }
      })
      return clips.some((c, i) => c !== t.clips[i]) ? { ...t, clips } : t
    })
  }
  return tracks.every((t, i) => t === p.tracks[i]) ? p : { ...p, tracks }
}
