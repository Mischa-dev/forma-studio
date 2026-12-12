import { type MaskWindow, type WindowKey } from '../suite/model'
import { type Match, type Gray, type Motion, trackStep, pyramid } from './tracker'
export type Request = {
  pixels: Uint8ClampedArray
  width: number
  height: number
  at: number
  key: WindowKey
  mask: MaskWindow
  motion: Motion
}
export type Result = { match?: Match; error?: string }
let previous: Gray[] | undefined
const self = globalThis as unknown as {
  postMessage: (q: Result) => void
  onmessage: (e: MessageEvent<Request>) => void
}
self.onmessage = ({ data: q }) => {
  try {
    const next = pyramid(q.pixels, q.width, q.height)
    const match = previous && trackStep(previous, next, q.mask, q.key, q.at, q.motion)
    previous = next
    self.postMessage({ match })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not track this area.' })
  }
}
