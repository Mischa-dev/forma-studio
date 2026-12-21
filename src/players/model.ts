import { clamp } from '../model'

export const roles = ['drums', 'bass', 'keys', 'guitar'] as const
export type Role = (typeof roles)[number]

/** A stretch of a player's region that was changed on its own. Beats are
 * counted from the start of the region. With `take`, the player performs those
 * bars again. Without it, the notes were edited by hand and are left alone. */
export type BarEdit = { at: number; length: number; take?: number }

/** Everything a session player needs besides the song. The notes in the region
 * are ordinary notes, written by `perform` whenever the song or these change. */
export interface Player {
  role: Role
  style: string
  groove: number // 0…3, a variation of the style
  energy: number // soft to loud
  busy: number // simple to complex
  fills: number
  swing: number
  feel: number // -1 laid back, 1 pushing ahead
  human: number
  color: number // plain triads to rich chords
  sections: boolean // follow the song's markers
  listen: boolean // follow the other musicians
  seed: number
  edits?: BarEdit[]
}
export const maxBarEdits = 512
const eps = 1e-6

export const editAt = (p: Player, offset: number) =>
  p.edits?.findLast((e) => offset >= e.at - eps && offset < e.at + e.length - eps)
export const isKept = (e?: BarEdit) => !!e && e.take === undefined

/** Replace whatever was said about one stretch. Leave out `edit` to forget it. */
export function setEdit(player: Player, at: number, length: number, edit?: Pick<BarEdit, 'take'>): Player {
  const edits: BarEdit[] = []
  for (const e of player.edits || []) {
    const end = e.at + e.length
    if (end <= at + eps || e.at >= at + length - eps) {
      edits.push(e)
      continue
    }
    if (e.at < at - eps) edits.push({ ...e, length: at - e.at })
    if (end > at + length + eps) edits.push({ ...e, at: at + length, length: end - at - length })
  }
  if (edit) edits.push({ at, length, ...edit })
  edits.sort((a, b) => a.at - b.at)
  return {
    ...player,
    edits: edits.length ? edits.slice(-maxBarEdits) : undefined,
  }
}

/** Move the start of a region under its bar edits. Edits before the new start
 * stay, counted backwards, so they return when the start is dragged out again. */
export const shiftEdits = (player: Player, by: number): Player =>
  player.edits ? { ...player, edits: player.edits.map((e) => ({ ...e, at: e.at - by })) } : player

/** Keep bar edits on their bars when a region is cut. */
export function sliceEdits(player: Player, offset: number, duration: number): Player {
  if (!player.edits) return player
  const edits = player.edits.flatMap((e) => {
    const a = offset > eps ? Math.max(0, e.at - offset) : e.at,
      b = Math.min(duration, e.at + e.length - offset)
    return b - a > eps ? [{ ...e, at: a, length: b - a }] : []
  })
  return { ...player, edits: edits.length ? edits : undefined }
}

export const unit = (n: number) => clamp(n, 0, 1)
