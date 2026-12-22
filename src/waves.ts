import { sourceBuffer } from './audioBuffers'
import type { Project } from './model'
import { extentOf } from './sourceExtent'

/** Songs made outside of the browser can't have waveforms yet. Draw them from the sound. */
export async function drawWaves(p: Project): Promise<Project> {
  const plain = (c: { audio?: string; peaks?: number[] }) => !!c.audio && c.peaks?.length === 1
  if (!p.tracks.some((t) => t.clips.some(plain))) return p
  const decoder = new OfflineAudioContext(2, 1, 44100)
  const tracks = []
  for (const t of p.tracks) {
    const clips = []
    for (const c of t.clips) {
      const buffer = plain(c) ? await sourceBuffer(decoder, c.audio!).catch(() => undefined) : undefined
      clips.push(buffer ? { ...c, peaks: extentOf(p, c, buffer).grow(c.loop ?? c.duration).peaks } : c)
    }
    tracks.push({ ...t, clips })
  }
  return { ...p, tracks }
}
