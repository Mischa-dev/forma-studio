import { type Doc, type Item, type Source, nano, clamp } from '../suite/model'
import { timeOf } from './speed'
import { active, end, trim, frame, unlocked, tween, canHear } from './timeline'

export type RangeEdit = 'Lift' | 'Extract' | 'Repeat' | 'Keep'
const epsilon = 0.000001
function segment(d: Doc, i: Item, a: number, b: number, id = i.id): Item {
  const src = d.sources.find((s) => s.id === i.source)
  const first = Math.max(i.start, a),
    last = Math.min(end(i), b)
  const q = trim(i, first, last, d.fps, src)
  return {
    ...q,
    id,
    ...(first - i.start > epsilon ? { transitionIn: 'none', fadeIn: 0, audioIn: 0 } : {}),
    ...(end(i) - last > epsilon ? { transitionOut: 'none', fadeOut: 0, audioOut: 0 } : {}),
  }
}
const before = (t: number, a: number) => t < a - epsilon
function shift(i: Item, n: number) {
  return { ...i, start: Math.max(0, i.start + n) }
}
function guard(d: Doc) {
  if (d.items.length > 3000 || d.markers.length > 2000)
    throw Error('This edit would exceed 3,000 clips or 2,000 markers.')
  if (d.items.some((i) => end(i) > 86400 + epsilon) || d.markers.some((m) => m.at > 86400))
    throw Error('This edit would make the sequence longer than 24 hours.')
  return d
}
// Lift leaves a hole, extract closes it. Locking a track protects both its
// contents and its absolute time. Sequence markers follow the edit globally.
export function editRange(d: Doc, a: number, b: number, op: RangeEdit, track?: string, only?: string) {
  const span = b - a
  if (a < 0 || span < 0.98 / d.fps) throw Error('Set an In and Out at least one frame apart.')
  const items: Item[] = [],
    selected: string[] = []
  const repeats = new Map<string, string>()
  const markers = d.markers
    .filter((m) =>
      op === 'Keep'
        ? !before(m.at, a) && before(m.at, b)
        : op !== 'Extract' || before(m.at, a) || !before(m.at, b),
    )
    .map((m) => {
      if (op === 'Keep') return { ...m, at: Math.max(0, m.at - a) }
      if (before(m.at, b) || op === 'Lift') return m
      return { ...m, at: Math.max(0, m.at + (op === 'Extract' ? -span : span)) }
    })
  if (op === 'Repeat') {
    markers.push(
      ...d.markers
        .filter((m) => !before(m.at, a) && before(m.at, b))
        .map((m) => ({ ...m, id: nano(), at: m.at + span })),
    )
    markers.sort((x, y) => x.at - y.at)
  }
  for (const i of d.items) {
    if ((track && track !== i.lane) || (only && i.id !== only) || !unlocked(d, i)) {
      items.push(i)
      continue
    }
    const min = Math.min(1 / d.fps, i.duration) - epsilon
    const inside = Math.min(end(i), b) - Math.max(i.start, a)
    if (op === 'Keep') {
      if (inside >= min) items.push(shift(segment(d, i, a, b), -a))
    } else if (op === 'Repeat') {
      if (end(i) <= b + epsilon) items.push(i)
      else if (!before(i.start, b)) items.push(shift(i, span))
      else {
        if (b - i.start >= min) items.push(segment(d, i, i.start, b))
        if (end(i) - b >= min) items.push(shift(segment(d, i, b, end(i), nano()), span))
      }
      if (inside >= min) {
        const q = shift(segment(d, i, a, b, nano()), span)
        if (q.sequence)
          q.sequence = q.sequence.map((node) => {
            if (!repeats.has(node.id)) repeats.set(node.id, nano())
            return { ...node, id: repeats.get(node.id)! }
          })
        items.push(q)
        selected.push(q.id)
      }
    } else {
      const delta = op === 'Extract' ? -span : 0
      if (end(i) <= a + epsilon) items.push(i)
      else if (!before(i.start, b)) items.push(delta ? shift(i, delta) : i)
      else {
        const left = a - i.start >= min
        if (left) items.push(segment(d, i, i.start, a))
        if (end(i) - b >= min) items.push(shift(segment(d, i, b, end(i), left ? nano() : i.id), delta))
      }
    }
  }
  return { doc: guard({ ...d, items, markers: track ? d.markers : markers }), selected }
}
export function insertTime(d: Doc, at: number, seconds: number, track?: string) {
  if (seconds < 0.001 || at < 0) throw Error('Choose a positive insertion length.')
  const markers = track
    ? d.markers
    : d.markers.map((m) => (before(m.at, at) ? m : { ...m, at: m.at + seconds }))
  const items: Item[] = []
  for (const i of d.items) {
    if (!unlocked(d, i) || (track && i.lane !== track) || end(i) <= at + epsilon) {
      items.push(i)
      continue
    }
    if (!before(i.start, at)) {
      items.push(shift(i, seconds))
      continue
    }
    const left = at - i.start >= 0.98 / d.fps
    if (left) items.push(segment(d, i, i.start, at))
    if (end(i) - at >= 0.98 / d.fps)
      items.push(shift(segment(d, i, at, end(i), left ? nano() : i.id), seconds))
  }
  return guard({ ...d, items, markers })
}
export function rollPair(d: Doc, i: Item, left: boolean) {
  const at = left ? i.start : end(i)
  const candidates = d.items.filter(
    (q) => q.id !== i.id && q.lane === i.lane && Math.abs((left ? end(q) : q.start) - at) < 0.05 / d.fps,
  )
  if (!unlocked(d, i) || candidates.length !== 1 || !unlocked(d, candidates[0])) return
  return (left ? [candidates[0], i] : [i, candidates[0]]) as [Item, Item]
}
export function roll(d: Doc, pair: [Item, Item], t: number) {
  const [a, b] = pair
  const first = d.sources.find((s) => s.id === a.source),
    last = d.sources.find((s) => s.id === b.source)
  const low = Math.max(
    a.start + Math.min(a.duration, 1 / d.fps),
    canHear(b) && last ? timeOf(b, 0) : 0,
  )
  const high = Math.min(
    end(b) - Math.min(b.duration, 1 / d.fps),
    canHear(a) && first ? timeOf(a, first.duration) : 86400,
  )
  if (low > high) return pair
  const next = clamp(frame(t, d.fps), low, high)
  if (Math.abs(end(a) - next) < epsilon) return pair
  return [trim(a, a.start, next, d.fps, first), trim(b, next, end(b), d.fps, last)]
}
import { stillWindows } from '../suite/windows'
export function freeze(d: Doc, i: Item, src: Source, at: number, duration: number, insert: boolean) {
  if (!active(i, at) || !unlocked(d, i) || i.type !== 'video')
    throw Error('Move the playhead inside an unlocked video clip.')
  const length = insert ? duration : Math.min(duration, end(i) - at)
  if (length < 0.98 / d.fps) throw Error('A freeze needs at least one frame.')
  const changed = insert ? insertTime(d, at, length) : editRange(d, at, at + length, 'Lift', i.lane, i.id).doc
  const q: Item = {
    ...tween(i, at),
    name: ('Freeze · ' + i.name).slice(0, 256),
    id: nano(),
    type: 'image',
    source: src.id,
    start: at,
    duration: length,
    windows: stillWindows(i, at - i.start),
    keys: undefined,
    offset: 0,
    speed: 1,
    ramp: undefined,
    audioIn: 0,
    audioOut: 0,
    fadeIn: 0,
    fadeOut: 0,
    transitionIn: 'none',
    transitionOut: 'none',
  }
  const doc = guard({ ...changed, sources: [...d.sources, src], items: [...changed.items, q] })
  return { doc, item: q }
}
