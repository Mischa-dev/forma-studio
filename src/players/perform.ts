import type { Note, Project, Track } from '../model'
import { editAt, isKept, type Player } from './model'
import { loopCore } from '../regionLoops'
import { Song, type Part } from './song'
import { stage, type Hit } from './stage'
import { fillIn, playDrums } from './drummer'
import { playBass } from './bass'
import { playKeys } from './keys'
import { playGuitar } from './guitar'

/** A note played slightly early still belongs to the bar it was written for. */
const early = 0.08
const byStart = (a: Note, b: Note) => a.start - b.start || a.pitch - b.pitch

function playBar(song: Song, player: Player, index: number, take: number, before: number) {
  const s = stage(song, player, index, take)
  if (player.role === 'drums') playDrums(s, (take << 8) | before)
  else if (player.role === 'bass') playBass(s)
  else if (player.role === 'keys') playKeys(s)
  else playGuitar(s)
  return s.hits
}
/** Of the notes hidden by a trimmed start, only those edited by hand need saving.
 * The player writes the rest again when the start is dragged back out. */
export function keptHead({ head, player }: Part) {
  const kept = head?.filter((n) => isKept(editAt(player, early - n.start)))
  return kept?.length === head?.length ? head : kept!.length ? kept : undefined
}
/** Write the notes for one region, or for one pass of it when it loops. Bars edited by hand are passed through untouched. */
export function perform(song: Song, region: Part): Note[] {
  const clip = loopCore(region) as Part
  const { player } = clip,
    { grid } = song
  const from = clip.start,
    to = clip.start + clip.duration
  const kept = player.edits?.length ? clip.notes.filter((n) => isKept(editAt(player, n.start + early))) : []
  const used = new Set(kept.map((n) => n.id))
  const notes: Note[] = []
  const takeOf = (bar: number) => editAt(player, Math.max(0, grid.start(bar) - from))?.take ?? 0
  for (let index = grid.bar(from + 1e-6); grid.start(index) < to - 1e-6; index++) {
    const before =
      player.role === 'drums' && index > 0 ? fillIn(song, player, index - 1, takeOf(index - 1)) : 0
    const hits: Hit[] = playBar(song, player, index, takeOf(index), before)
    let n = 0
    const taken = new Set<string>()
    for (const hit of hits) {
      const offset = hit.grid - from
      n++
      if (offset < -1e-6 || hit.grid >= to - 1e-6 || isKept(editAt(player, offset))) continue
      const key = hit.pitch + '/' + hit.grid
      if (taken.has(key)) continue
      taken.add(key)
      const start = Math.min(clip.duration - 0.02, Math.max(0, round(hit.at - from)))
      let id = 'p' + index + '-' + n
      while (used.has(id)) id += 'x'
      used.add(id)
      notes.push({
        id,
        pitch: hit.pitch,
        start,
        duration: round(Math.max(0.02, Math.min(hit.length, clip.duration - start))),
        velocity: Math.round(hit.velocity * 127) / 127,
      })
    }
  }
  return [...kept, ...untangle(notes)].sort(byStart)
}
const round = (n: number) => Math.round(n * 1e5) / 1e5
/** One string or key can't start again while it is still held. */
function untangle(notes: Note[]) {
  const last = new Map<number, Note>()
  for (const n of notes.sort(byStart)) {
    const old = last.get(n.pitch)
    if (old && old.start + old.duration > n.start)
      old.duration = Math.max(0.02, round(n.start - old.start - 0.005))
    last.set(n.pitch, n)
  }
  return notes
}
export const isPart = (c: Track['clips'][number]): c is Part => !!c.player
export const hasPlayers = (p: Project) => p.tracks.some((t) => t.clips.some(isPart))
