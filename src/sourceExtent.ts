import { sourceBuffer } from './audioBuffers'
import { sourceClock } from './drumHits'
import { getPeaks } from './media'
import type { Clip, Project } from './model'
import { loopCore } from './regionLoops'

const peaksOf = new WeakMap<AudioBuffer, number[]>()
export type Extent = { room: number; grow: (length: number) => Partial<Clip> }

/** How much recorded sound is left past a region's right edge, and how to
 * bring it back. A reversed region ends at an earlier point in the recording. */
export function extentOf(p: Project, region: Clip, buffer: AudioBuffer): Extent {
  const c = loopCore(region)
  const clock = sourceClock(p, c)
  const length = clock.seconds(c.duration),
    offset = c.offset || 0
  const spare = c.reverse ? offset : buffer.duration - offset - length
  // Tempo changes stored with a take only describe the part that was kept.
  const room = c.sourceTempos?.length || spare <= 0 ? 0 : clock.beat(length + spare) - c.duration
  return {
    room: room < 0.01 ? 0 : room,
    grow(beats) {
      const seconds = clock.seconds(beats)
      const from = c.reverse ? Math.max(0, offset - (seconds - length)) : offset
      let peaks = peaksOf.get(buffer)
      if (!peaks) peaksOf.set(buffer, (peaks = getPeaks(buffer)))
      const at = (t: number) => (t / buffer.duration) * peaks.length
      return { offset: from, peaks: peaks.slice(Math.floor(at(from)), Math.ceil(at(from + seconds))) }
    },
  }
}
export async function sourceExtent(p: Project, c: Clip) {
  return extentOf(p, c, await sourceBuffer(new OfflineAudioContext(2, 1, 44100), c.audio!))
}
