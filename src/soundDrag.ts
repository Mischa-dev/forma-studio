import type { Studio } from './studio'
import type { Track } from './model'
let transfer: ((s: Studio, lane: Track, pos: number) => void) | undefined
export function setDrag(fn?: typeof transfer) {
  transfer = fn
}
export function dropSound(s: Studio, t: Track, pos: number) {
  transfer?.(s, t, pos)
  transfer = undefined
}
