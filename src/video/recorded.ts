import { type Doc, type Item, type Source, lane } from '../suite/model'
import { sourceItem } from '../suite/media'
import { end, frame } from './timeline'
import type { Part } from './capture'

export type Taken = { part: Part; at: number; source: Source }
/**
 * Lay a recording on the timeline from `start`. Parts recorded together stay
 * in time with each other, on tracks where nothing is in the way. A camera
 * recorded with the screen sits in its corner.
 */
export function placeRecording(d: Doc, taken: Taken[], start: number) {
  const begin = Math.max(0, frame(start, d.fps))
  const corner = taken.some((t) => t.part === 'screen')
  const placed: Item[] = []
  let doc: Doc = {
    ...d,
    sources: [...d.sources, ...taken.map((t) => t.source)],
  }
  if (doc.sources.length > 500) throw Error('A project can hold up to 500 media files.')
  let under: string | undefined
  for (const part of ['screen', 'camera', 'voice'] as const) {
    let next = begin
    const clips: Item[] = []
    for (const t of taken.filter((t) => t.part === part)) {
      const at = Number.isFinite(t.at) ? frame(begin + t.at, d.fps) : next
      const q = sourceItem(t.source, doc, {
        start: at,
        duration: t.source.duration,
      })
      // Two files of one long recording can share a moment. The second one takes over.
      const last = clips.at(-1)
      if (last && end(last) > at) last.duration = Math.max(1 / d.fps, at - last.start)
      if (part === 'camera' && corner) {
        const w = d.width * 0.24,
          h = (w * t.source.height) / Math.max(1, t.source.width),
          gap = Math.min(d.width, d.height) * 0.035
        Object.assign(q, {
          w,
          h,
          x: d.width - gap - w / 2,
          y: d.height - gap - h / 2,
          radius: Math.min(w, h) * 0.09,
        })
      }
      clips.push(q)
      next = end(q)
    }
    if (!clips.length) continue
    const type = part === 'voice' ? 'audio' : 'picture'
    const free = (id: string) =>
      !doc.items.some((i) => i.lane === id && i.start < next - 1e-6 && end(i) > begin + 1e-6)
    const above = under ? doc.lanes.findIndex((l) => l.id === under) : Infinity
    let index = doc.lanes.findLastIndex(
      (l, k) => l.type === type && !l.locked && free(l.id) && (part !== 'camera' || k < above),
    )
    if (type === 'audio') index = doc.lanes.findIndex((l) => l.type === type && !l.locked && free(l.id))
    let track = doc.lanes[index]
    if (!track) {
      if (doc.lanes.length >= 64) throw Error('Unlock a track or remove one first.')
      track = lane(type, part === 'voice' ? 'Voice' : part === 'camera' ? 'Camera' : 'Screen')
      const lanes = doc.lanes.slice()
      // New pictures go above the clips they would share time with, and below the titles.
      const top = part === 'camera' && under ? above : lanes.findIndex((l) => l.type === 'picture')
      if (type === 'audio') lanes.push(track)
      else lanes.splice(top < 0 ? lanes.findLastIndex((l) => l.type === 'title') + 1 : top, 0, track)
      doc = { ...doc, lanes }
    }
    if (part === 'screen') under = track.id
    for (const q of clips) q.lane = track.id
    placed.push(...clips)
    doc = { ...doc, items: [...doc.items, ...clips] }
  }
  if (doc.items.length > 3000) throw Error('A sequence can contain up to 3,000 clips.')
  return { doc, placed }
}
