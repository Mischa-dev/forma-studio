import { sourceClock } from '../drumHits'
import type { Clip, Project } from '../model'
import { loopCore } from '../regionLoops'
import type { Hearing } from './split'

const rate = 11025
/** Parts split in this session, by region, so the chord finder can listen to them separately. */
const kept = new Map<string, { hearing: Hearing; audio?: string }>()
export const keepHearing = (clip: Clip, hearing: Hearing) => kept.set(clip.id, { hearing, audio: clip.audio })
export const wasSplit = (clip: Clip) => kept.has(clip.id)

/** The separate parts under a region as it is now, or nothing if it plays something else. */
export function hearingOf(p: Project, region: Clip): (Hearing & { rate: number }) | undefined {
  const found = kept.get(region.id)
  if (!found || found.audio !== region.audio || region.repair || region.tuning) return
  const clip = loopCore(region)
  const from = Math.max(0, Math.round((clip.offset || 0) * rate)),
    to = from + Math.round(sourceClock(p, clip).seconds(clip.duration) * rate)
  const cut = (x: Float32Array) => x.slice(from, to)
  const { whole, chords, bass } = found.hearing
  return { whole: cut(whole), chords: cut(chords), bass: cut(bass), rate }
}
