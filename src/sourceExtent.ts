import { sourceBuffer } from './audioBuffers'
import { sourceClock } from './drumHits'
import { getPeaks } from './media'
import type { Clip, Project } from './model'
import { loopCore } from './regionLoops'

const peaksOf = new WeakMap<AudioBuffer, number[]>()
export type Extent = {
  /** Beats of sound that can come back at the end and at the start. */
  room: number
  lead: number
  grow: (length: number) => Partial<Clip>
  growStart: (beats: number) => Partial<Clip>
}

/** How much recorded sound is left past a region's edges, and how to bring it
 * back. A reversed region ends at an earlier point in the recording. */
export function extentOf(p: Project, region: Clip, buffer: AudioBuffer): Extent {
  const c = loopCore(region)
  const clock = sourceClock(p, c)
  const length = clock.seconds(c.duration),
    offset = c.offset || 0
  const before = offset,
    after = buffer.duration - offset - length
  const beats = (spare: number) => {
    // Tempo changes stored with a take only describe the part that was kept.
    if (c.sourceTempos?.length || spare <= 0) return 0
    const room = clock.beat(length + spare) - c.duration
    return room < 0.01 ? 0 : room
  }
  function show(from: number, seconds: number) {
    let peaks = peaksOf.get(buffer)
    if (!peaks) peaksOf.set(buffer, (peaks = getPeaks(buffer)))
    const at = (t: number) => (t / buffer.duration) * peaks.length
    return { offset: from, peaks: peaks.slice(Math.floor(at(from)), Math.ceil(at(from + seconds))) }
  }
  // `early` adds sound from earlier in the recording, otherwise from later.
  const longer = (total: number, early: boolean) => {
    const seconds = clock.seconds(total)
    return show(early ? Math.max(0, offset - (seconds - length)) : offset, seconds)
  }
  return {
    room: beats(c.reverse ? before : after),
    lead: beats(c.reverse ? after : before),
    grow: (total) => longer(total, !!c.reverse),
    growStart: (extra) => longer(c.duration + extra, !c.reverse),
  }
}
export async function sourceExtent(p: Project, c: Clip) {
  return extentOf(p, c, await sourceBuffer(new OfflineAudioContext(2, 1, 44100), c.audio!))
}
