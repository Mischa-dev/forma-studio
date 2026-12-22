import { sized } from './suite/geometry'
import type { Doc, Item } from './suite/model'
import type { Project, Track } from './model'

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  return (
    Object.keys(left).every((k) => equal(left[k], right[k])) &&
    Object.keys(right).every((k) => k in left || right[k] === undefined)
  )
}
export function describeHistory<T extends { id: string }>(current: T[], saved: T[]) {
  const ids = new Set(current.map((x) => x.id))
  const before = new Map(saved.map((x) => [x.id, x]))
  let added = 0,
    changed = 0
  for (const x of current) {
    const row = before.get(x.id)
    if (!row) added++
    // Only compare project definitions; do not serialize audio or image buffers.
    else if (
      Object.keys({ ...x, ...row }).some((k) => {
        const a = x[k as keyof T],
          b = row[k as keyof T]
        return !equal(a, b)
      })
    )
      changed++
  }
  const deleted = saved.filter((x) => !ids.has(x.id)).length
  const shared = saved.filter((x) => ids.has(x.id))
  const reordered = current.filter((x) => before.has(x.id)).some((x, i) => x.id !== shared[i]?.id)
  return [
    added + ' added',
    changed + ' changed',
    deleted + ' removed',
    ...(reordered ? ['reordered'] : []),
  ].join(' · ')
}

const visual = {
  Position: ['x', 'y'],
  Dimensions: ['w', 'h', 'scale', 'rotation'],
  Opacity: ['opacity'],
  Text: ['text', 'styles'],
  'Type style': ['font', 'weight', 'italic', 'align', 'size', 'tracking', 'leading', 'underline', 'textBox'],
  Fill: ['color', 'fill', 'ink', 'fillAlpha'],
  Grade: ['grade'],
  'Clip level': ['volume', 'pan'],
} as const
const music = {
  Level: ['volume'],
  Pan: ['pan'],
  'Reverb and delay': ['reverb', 'delay'],
  Equalizer: ['eq', 'eqOff', 'eqLow', 'eqMid', 'eqHigh', 'eqFreq'],
} as const

function fields<T extends object>(latest: T, saved: T, groups: Record<string, readonly (keyof T)[]>) {
  return Object.entries(groups).flatMap(([title, keys]) => {
    const revised = { ...latest }
    const changed = keys.filter((key) => JSON.stringify(latest[key]) !== JSON.stringify(saved[key]))
    if (!changed.length) return []
    for (const key of changed) {
      if (saved[key] === undefined) delete revised[key]
      else revised[key] = saved[key]
    }
    const format = (v: unknown) =>
      typeof v === 'number'
        ? Number(v.toFixed(3)).toString()
        : typeof v === 'string'
          ? v.slice(0, 32)
          : v == null
            ? 'default'
            : typeof v === 'boolean'
              ? String(v)
              : 'custom'
    const detail = changed
      .map((key) => String(key) + ': ' + format(latest[key]) + ' → ' + format(saved[key]))
      .join(', ')
    return [{ title, detail, revised }]
  })
}

export function layerChoices(doc: Doc, old: Item) {
  const current = doc.items.find((x) => x.id === old.id)
  if (
    !current ||
    current.type !== old.type ||
    current.locked ||
    current.component ||
    current.sequence ||
    current.section ||
    doc.lanes.some((l) => l.id === current.lane && l.locked)
  )
    return []
  const textName = (i: Item) => (i.text?.trim().split('\n')[0] || 'Text').slice(0, 90)
  const choices = fields<Item>(current, old, visual)
  const dimensions = choices.find((x) => x.title === 'Dimensions')
  if (dimensions && (old.w !== current.w || old.h !== current.h))
    dimensions.revised = { ...sized(current, old.w, old.h, false), scale: old.scale, rotation: old.rotation }
  // Follow automatically derived text labels without overwriting custom names.
  const text = choices.find((x) => x.title === 'Text')
  if (text && ['text', 'caption'].includes(current.type) && current.name === textName(current))
    text.revised.name = textName(old)
  return choices.filter(({ title }) => {
    if (title === 'Text' || title === 'Type style')
      return ['text', 'note', 'caption'].includes(current.type) && !current.lyrics
    if (title === 'Clip level') return ['audio', 'video'].includes(current.type)
    if (title === 'Grade') return current.source === old.source
    if (['Position', 'Dimensions', 'Opacity'].includes(title))
      return !current.keys?.length && current.type !== 'frame'
    return true
  })
}

export function trackChoices(project: Project, old: Track) {
  const current = project.tracks.find((x) => x.id === old.id && x.instrument === old.instrument)
  return current ? fields<Track>(current, old, music) : []
}
