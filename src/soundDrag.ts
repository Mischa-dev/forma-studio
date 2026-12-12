import type { Studio } from './studio'
import type { Track } from './model'
import type { Entry } from './browse'
let picked: Entry | undefined
export function draggedEntry() {
  return picked
}
let transfer: ((s: Studio, lane: Track, pos: number) => void) | undefined
export function setDrag(fn?: typeof transfer, entry?: Entry) {
  picked = entry
  transfer = fn
}
export function dropSound(s: Studio, t: Track, pos: number) {
  transfer?.(s, t, pos)
  setDrag()
}
