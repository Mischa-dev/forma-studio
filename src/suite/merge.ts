import { rows as jobs, fields as taskFields } from '../board/planner/jobs'
import { addedFonts, mediaOf, type Doc, type WindowKey, type Item } from './model'

// Apply a user's changes on top of the newest snapshot. Independent layer
// properties, brush strokes, timeline keys and layer insertions can coexist.
// A deletion beats a simultaneous change to the same item. Same-field edits
// follow commit order. Reuse references so undo history stays inexpensive.
type Row = { id: string }
const collections = new Set([
  'items',
  'sources',
  'fonts',
  'lanes',
  'markers',
  'strokes',
  'keys',
  'windows',
  'repair',
  'artboards',
  'stack',
])
function equal(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}
function mergeRows<T extends Row>(base: T[], mine: T[], theirs: T[]): T[] {
  const old = new Map(base.map((x) => [x.id, x])),
    incoming = new Map(theirs.map((x) => [x.id, x])),
    local = new Map(mine.map((x) => [x.id, x]))
  const shared = (x: T) => old.has(x.id) && incoming.has(x.id) && local.has(x.id)
  const moved =
    base
      .filter(shared)
      .map((x) => x.id)
      .join('/') !==
    mine
      .filter(shared)
      .map((x) => x.id)
      .join('/')
  const order: T[] = (moved ? mine : theirs).filter((x) => !old.has(x.id) || shared(x))
  const placed = new Set(order.map((x) => x.id))
  let previous = ''
  for (const x of moved ? theirs : mine) {
    if (!placed.has(x.id) && !old.has(x.id)) {
      const index = previous ? order.findIndex((y) => y.id === previous) : -1
      order.splice(index + 1, 0, x)
      placed.add(x.id)
    }
    if (placed.has(x.id)) previous = x.id
  }
  return order.map((x) => {
    const a = old.get(x.id),
      b = local.get(x.id),
      c = incoming.get(x.id)
    return a && b && c ? mergeObject(a, b, c) : x
  })
}
function isChecklist(a: object): a is Item {
  return 'type' in a && a.type === 'tasks'
}
const sameContents = (a: unknown, b: unknown) =>
  !!a && !!b && (a as NonNullable<Item['smart']>).id === (b as NonNullable<Item['smart']>).id
function mergeObject<T extends object>(base: T, mine: T, theirs: T): T {
  if (equal(base, mine)) return theirs
  if (equal(base, theirs)) return mine
  const out = { ...theirs }
  const tasks = isChecklist(base) && isChecklist(mine) && isChecklist(theirs)
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)]) as Set<keyof T>) {
    const a = base[key],
      b = mine[key],
      c = theirs[key]
    if (equal(a, b) || (tasks && ['jobs', 'text', 'checks'].includes(String(key)))) continue
    // A remote detach wins over local timing edits, including undo snapshots.
    if (key === 'section' && a && b && !c) continue
    if (key === 'keys' && 'effect' in mine && Array.isArray(a) && Array.isArray(b) && Array.isArray(c)) {
      // Tracker positions are identified by clip time, unlike motion keys.
      const rows = (keys: WindowKey[]) => keys.map((k) => ({ ...k, id: String(k.at) }))
      const keys = mergeRows(rows(a), rows(b), rows(c))
        .map(({ id, ...k }) => k)
        .sort((x, y) => x.at - y.at)
      out[key] = (keys.length && keys.length <= 4096 ? keys : b) as T[keyof T]
    } else if (collections.has(String(key)) && Array.isArray(b) && Array.isArray(c))
      out[key] = mergeRows(Array.isArray(a) ? a : [], b, c) as T[keyof T]
    else if (
      key === 'curves' ||
      key === 'shot' ||
      (key === 'section' && a && b && c) ||
      key === 'grade' ||
      key === 'effects' ||
      (key === 'smart' && sameContents(a, b) && sameContents(b, c)) ||
      key === 'sound' ||
      key === 'values' ||
      key === 'hues'
    )
      out[key] = mergeObject(a || {}, b || {}, c || {}) as T[keyof T]
    else if (key in mine) out[key] = b
    else delete out[key]
  }
  if (tasks) {
    const merged = mergeRows(jobs(base), jobs(mine), jobs(theirs))
    Object.assign(out, taskFields(merged))
  }
  return out
}
export function mergeDoc(base: Doc, mine: Doc, theirs: Doc): Doc {
  const merged = mergeObject(base, mine, theirs)
  const lanes = new Set(merged.lanes.map((x) => x.id))
  const items = merged.items.filter((x) => !x.lane || lanes.has(x.lane))
  // A collaborator can duplicate or split a clip at the same time as a media
  // replacement. Preserve the file used by any surviving edit, even on undo.
  const expected = new Set(items.flatMap(mediaOf))
  const present = new Set(merged.sources.map((q) => q.id))
  const restored: Doc['sources'] = []
  for (const row of [theirs, mine, base])
    for (const q of row.sources) {
      if (expected.has(q.id) && !present.has(q.id)) {
        restored.push(q)
        present.add(q.id)
      }
    }
  // The same applies to a font that one person stopped using as another picked it.
  const families = addedFonts({ ...merged, items })
  const held = new Set(merged.fonts?.map((f) => f.family))
  const faces = new Map<string, NonNullable<Doc['fonts']>[number]>()
  for (const row of [theirs, mine, base])
    for (const f of row.fonts ?? [])
      if (families.has(f.family) && !held.has(f.family)) faces.set(f.id, f)
  if (!restored.length && !faces.size && items.length === merged.items.length) return merged
  return {
    ...merged,
    items,
    sources: [...merged.sources, ...restored],
    ...(faces.size ? { fonts: [...(merged.fonts ?? []), ...faces.values()] } : {}),
  }
}
