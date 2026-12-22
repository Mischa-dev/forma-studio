import { type Doc, type Item } from '../suite/model'
import { timeOf } from './speed'
import { canHear, end, hasAudio, trim, unlocked } from './timeline'
import { type Transition, kindOf } from './transitions'

const eps = 1e-4
const visual = (i: Item) => i.type !== 'audio' && i.type !== 'adjust' && !i.hidden
/**
 * Whether b follows a without a gap. They may overlap for as long as their
 * transition lasts. Clips that overlap for longer are layers, not a cut.
 */
const meet = (a: Item, b: Item, fps: number) => {
  const shared = end(a) - b.start,
    entrance = b.transitionIn && b.transitionIn !== 'none' ? b.fadeIn || 0 : 0
  return (
    a.start < b.start - eps && shared >= -0.5 / fps && shared < entrance + 1 / fps && end(a) < end(b) + eps
  )
}
export function neighbours(d: Doc, i: Item): { before?: Item; after?: Item } {
  if (!visual(i)) return {}
  const row = d.items.filter((q) => q !== i && q.lane === i.lane && visual(q) && unlocked(d, q))
  return {
    before: row.filter((q) => meet(q, i, d.fps)).sort((a, b) => b.start - a.start)[0],
    after: row.filter((q) => meet(i, q, d.fps)).sort((a, b) => a.start - b.start)[0],
  }
}
/** Every place on a track where one clip leads into the next. */
export function cuts(d: Doc, lane: string) {
  const row = d.items
    .filter((i) => i.lane === lane && visual(i) && unlocked(d, i))
    .sort((a, b) => a.start - b.start)
  return row.slice(1).flatMap((b, n) => (meet(row[n], b, d.fps) ? [[row[n], b] as [Item, Item]] : []))
}
/** How long the transition between two clips lasts. */
export const joinLength = (a: Item, b: Item) =>
  end(a) - b.start > eps ? end(a) - b.start : (a.fadeOut || 0) + (b.fadeIn || 0)
/**
 * Put a transition on a cut. Clips use their spare footage to overlap. When
 * there is none, the later clips on the track move earlier by `moved` seconds.
 */
export function join(d: Doc, first: string, second: string, name: Transition, seconds: number) {
  let a = d.items.find((i) => i.id === first)!,
    b = d.items.find((i) => i.id === second)!
  if (!a || !b || a.lane !== b.lane || !unlocked(d, a) || !unlocked(d, b) || !meet(a, b, d.fps))
    throw Error('Choose two unlocked clips that follow each other on a track.')
  const file = (i: Item) => d.sources.find((s) => s.id === i.source)
  const cross = !!a.audioOut && a.audioOut === a.fadeOut
  // Start from a clean cut in the middle of the old overlap.
  if (end(a) - b.start > eps) {
    const middle = Math.round(((b.start + end(a)) / 2) * d.fps) / d.fps
    a = trim(a, a.start, middle, d.fps, file(a))
    b = trim(b, middle, end(b), d.fps, file(b))
  }
  a = { ...a, transitionOut: 'none', fadeOut: 0, ...(cross ? { audioOut: 0 } : {}) }
  b = { ...b, transitionIn: 'none', fadeIn: 0, ...(cross ? { audioIn: 0 } : {}) }
  let moved = 0
  const from = b.start
  if (name !== 'none') {
    const kind = kindOf(name),
      most = Math.floor(Math.min(a.duration, b.duration) * 0.8 * d.fps),
      frames = Math.min(most, Math.max(2, Math.round(seconds * d.fps)))
    if (frames < 2) throw Error('These clips are too short for a transition.')
    const length = frames / d.fps
    if (kind === 'cut') {
      const half = Math.floor(frames / 2)
      a = { ...a, transitionOut: name, fadeOut: half / d.fps }
      b = { ...b, transitionIn: name, fadeIn: (frames - half) / d.fps }
    } else {
      const endless = (i: Item) => !canHear(i) || !file(i)?.duration
      const spareA = endless(a) ? frames : Math.floor((timeOf(a, file(a)!.duration) - end(a)) * d.fps + eps),
        spareB = Math.min(
          Math.floor(b.start * d.fps + eps),
          endless(b) ? frames : Math.floor((b.start - timeOf(b, 0)) * d.fps + eps),
        )
      const tail = Math.min(
          Math.max(0, spareA),
          Math.max(Math.ceil(frames / 2), frames - Math.max(0, spareB)),
        ),
        head = Math.min(Math.max(0, spareB), frames - tail)
      if (tail) a = trim(a, a.start, end(a) + tail / d.fps, d.fps, file(a))
      if (head) b = trim(b, b.start - head / d.fps, end(b), d.fps, file(b))
      moved = (frames - tail - head) / d.fps
      const sound = [a, b].every((i) => hasAudio(d, i) && !i.muted)
      a = {
        ...a,
        ...(kind === 'both' ? { transitionOut: name, fadeOut: length } : {}),
        ...(sound ? { audioOut: length, ...(kind === 'over' ? { fadeOut: length } : {}) } : {}),
      }
      b = { ...b, transitionIn: name, fadeIn: length, ...(sound ? { audioIn: length } : {}) }
    }
  }
  const items = d.items.map((i) => {
    if (i.id === first) return a
    const q = i.id === second ? b : i
    const later = i.id === second || (i.lane === b.lane && i.start >= from - eps && unlocked(d, i))
    return moved && later ? { ...q, start: Math.max(0, q.start - moved) } : q
  })
  return { doc: { ...d, items }, moved }
}
