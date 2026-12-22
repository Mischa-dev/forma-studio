// Puts what changed between two runs of the code into the project, and leaves
// everything else alone. `base` is what the code made last time, `next` is what it
// makes now, and `now` is the project with whatever people did by hand since.
import { uid, type Note } from '../model'

type Obj = Record<string, unknown>
type Row = Obj & { id: string }

export const isObject = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
export const isRows = (v: unknown): v is Row[] =>
  Array.isArray(v) && v.every((x) => isObject(x) && typeof x.id === 'string')

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  for (const k in a) if (!same(a[k], b[k])) return false
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false
  return true
}

/** Something a person changed by hand that the code changed too, or that the code let go of. */
export type Clash = { path: string[]; what: 'replaced' | 'removed' | 'gone' }

const noteKey = (n: Note) => n.pitch + ':' + n.start + ':' + n.duration + ':' + n.velocity
const sameNotes = (a: Note[], b: Note[]) =>
  a === b || (a.length === b.length && a.every((n, i) => noteKey(n) === noteKey(b[i])))
const near = (a: Note, b: Note) =>
  a.pitch === b.pitch &&
  Math.abs(a.start - b.start) < 0.0002 &&
  Math.abs(a.duration - b.duration) < 0.0002 &&
  Math.abs(a.velocity - b.velocity) < 0.002

/** Notes have no names, so they are compared by what they play. */
function mergeNotes(base: Note[], next: Note[], now: Note[]) {
  if (sameNotes(base, next)) return now
  const left = new Map<string, number>()
  for (const n of base) left.set(noteKey(n), (left.get(noteKey(n)) || 0) + 1)
  const added: Note[] = []
  for (const n of next) {
    const count = left.get(noteKey(n))
    if (count) left.set(noteKey(n), count - 1)
    else added.push(n)
  }
  const gone = base.filter((n) => {
    const count = left.get(noteKey(n))
    if (count) left.set(noteKey(n), count - 1)
    return !!count
  })
  // The code holds rounded numbers, so look for the note that is all but equal.
  const byPitch = new Map<number, Note[]>()
  for (const n of now) byPitch.set(n.pitch, [...(byPitch.get(n.pitch) || []), n])
  const drop = new Set<Note>()
  for (const n of gone) {
    const match = byPitch.get(n.pitch)?.find((m) => !drop.has(m) && near(n, m))
    if (match) drop.add(match)
  }
  return [...now.filter((n) => !drop.has(n)), ...added.map((n) => ({ ...n, id: uid() }))].sort(
    (a, b) => a.start - b.start || a.pitch - b.pitch,
  )
}

function mergeRows(base: Row[], next: Row[], now: Row[], path: string[], clashes: Clash[]): Row[] {
  const old = new Map(base.map((r) => [r.id, r]))
  const mine = new Map(now.map((r) => [r.id, r]))
  const wanted = new Map(next.map((r) => [r.id, r]))
  const label = (r: Row) => String(r.name || r.type || r.id)
  const kept = new Map<string, Row>()
  for (const r of now) {
    const n = wanted.get(r.id),
      b = old.get(r.id)
    if (n) kept.set(r.id, merge(b, n, r, [...path, label(r)], clashes) as Row)
    else if (!b) kept.set(r.id, r)
    else if (!close(b, r)) clashes.push({ path: [...path, label(r)], what: 'removed' })
  }
  for (const r of next) {
    if (mine.has(r.id)) continue
    if (!old.has(r.id)) kept.set(r.id, r)
    else if (!same(old.get(r.id), r)) clashes.push({ path: [...path, label(r)], what: 'gone' })
  }
  const inBoth = (list: Row[], other: Map<string, Row>) =>
    list.filter((r) => other.has(r.id) && mine.has(r.id)).map((r) => r.id)
  const moved = inBoth(base, wanted).join('/') !== inBoth(next, old).join('/')
  // Whichever side set the order leads. Rows only the other side has go after the row they followed there,
  // or else before the one they came ahead of. With neither, they go last: on top, in a picture.
  const lead = (moved ? next : now).filter((r) => kept.has(r.id)).map((r) => r.id)
  const placed = new Set(lead)
  let before = ''
  const other = moved ? now : next
  const first = other.find((r) => placed.has(r.id))?.id
  for (const r of other) {
    if (kept.has(r.id) && !placed.has(r.id)) {
      lead.splice(before ? lead.indexOf(before) + 1 : first ? lead.indexOf(first) : lead.length, 0, r.id)
      placed.add(r.id)
    }
    if (placed.has(r.id)) before = r.id
  }
  const result = lead.map((id) => kept.get(id)!)
  return result.length === now.length && result.every((r, i) => r === now[i]) ? now : result
}

/** Equal but for rounding: the code holds four decimals. */
export function close(code: unknown, real: unknown): boolean {
  if (code === real) return true
  if (typeof code === 'number' && typeof real === 'number') return Math.abs(code - real) <= 0.00011
  if (Array.isArray(code))
    return Array.isArray(real) && code.length === real.length && code.every((v, i) => close(v, real[i]))
  if (!isObject(code) || !isObject(real)) return false
  const keys = new Set([...Object.keys(code), ...Object.keys(real)])
  for (const k of keys) if (k !== 'id' && !close(code[k], real[k])) return false
  return true
}

export function merge(base: unknown, next: unknown, now: unknown, path: string[], clashes: Clash[]): unknown {
  if (same(base, next)) return now
  const key = path.at(-1)
  if ((key === 'notes' || key === 'head') && Array.isArray(next))
    return mergeNotes((base as Note[]) || [], next as Note[], (now as Note[]) || [])
  // A layer that turned into another kind of thing starts over.
  if (isObject(next) && isObject(now)) {
    const from = isObject(base) ? base : {}
    let changed = false
    const out: Obj = { ...now }
    for (const k of new Set([...Object.keys(from), ...Object.keys(next)])) {
      const value = merge(from[k], next[k], now[k], [...path, k], clashes)
      if (value === now[k]) continue
      changed = true
      if (value === undefined) delete out[k]
      else out[k] = value
    }
    return changed ? out : now
  }
  if (isRows(next) && (now === undefined || isRows(now)) && (base === undefined || isRows(base))) {
    if (next.length || (now as Row[] | undefined)?.length)
      return mergeRows((base as Row[]) || [], next, (now as Row[]) || [], path, clashes)
  }
  if (next === undefined && isRows(base) && isRows(now) && base.length) {
    const rest = mergeRows(base, [], now, path, clashes)
    return rest.length ? rest : undefined
  }
  if (base !== undefined && !close(base, now) && !close(next, now)) clashes.push({ path, what: 'replaced' })
  return next
}
