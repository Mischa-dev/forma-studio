// The same code gives the same ids every time, which is how a new run finds
// what the last one made, even after people moved or changed it by hand.
import { isObject, isRows } from './merge'

type Obj = Record<string, unknown>
type Row = Obj & { id: string }

/** 128 bits of a text, as 32 hex characters. Not a secure hash. */
export function digest(text: string) {
  const h = [0x811c9dc5, 0x9747b28c, 0x38b34ae5, 0xc6ef3720]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h[0] = Math.imul(h[0] ^ c, 0x01000193)
    h[1] = Math.imul(h[1] ^ c, 0x5bd1e995) ^ (h[0] >>> 15)
    h[2] = Math.imul(h[2] ^ c, 0x2545f491) ^ (h[1] >>> 13)
    h[3] = Math.imul(h[3] ^ c, 0x27d4eb2f) ^ (h[2] >>> 16)
  }
  return h
    .map((v, i) => {
      v ^= h[(i + 1) % 4] >>> 16
      v = Math.imul(v ^ (v >>> 16), 0x45d9f3b)
      return ((v ^ (v >>> 15)) >>> 0).toString(16).padStart(8, '0')
    })
    .join('')
}
/** The name a script gave a row with `id:`. It holds on to that row whatever else changes. */
export type Labels = WeakMap<object, string>
export type Renames = Map<string, string>

// These hold the id of something else, or a fixed number, so they are never renamed.
const fixed = new Set(['sends', 'slots', 'stack', 'pads', 'notes', 'head', 'peaks'])

const placed = (r: Row) => r.start !== undefined || r.beat !== undefined || r.at !== undefined || r.x !== undefined
const spot = (r: Row) =>
  JSON.stringify([r.start ?? r.beat ?? r.at ?? r.pos, r.lane, r.x, r.y, r.w, r.h].map((v) => (typeof v === 'number' ? Math.round(v * 100) : v)))
const type = (r: Row) => String(r.type ?? r.kind ?? r.source ?? (r.audio ? 'audio' : ''))
const name = (r: Row) => String(r.name ?? r.text ?? r.root ?? '')

/** Decide which new row stands for which old one. */
function pairs(from: Row[], to: Row[], labels: Labels): [Row, Row][] {
  const out: [Row, Row][] = []
  let a = from,
    b = to
  const pass = (key: (r: Row, i: number) => string | undefined, places = false) => {
    if (!a.length || !b.length) return
    const waiting = new Map<string, Row[]>()
    for (const r of b) {
      const k = key(r, places ? to.indexOf(r) : 0)
      if (k !== undefined) waiting.set(k, [...(waiting.get(k) || []), r])
    }
    const found = new Set<Row>()
    a = a.filter((r) => {
      const k = key(r, places ? from.indexOf(r) : 0)
      const match = k === undefined ? undefined : waiting.get(k)?.shift()
      if (!match) return true
      found.add(match)
      out.push([r, match])
      return false
    })
    if (found.size) b = b.filter((r) => !found.has(r))
  }
  pass((r) => labels.get(r))
  a = a.filter((r) => !labels.has(r))
  b = b.filter((r) => !labels.has(r))
  pass((r) => type(r) + '|' + name(r) + '|' + spot(r))
  pass((r) => type(r) + '|' + name(r))
  pass((r) => (placed(r) ? type(r) + '|' + spot(r) : undefined))
  pass((r, i) => type(r) + '|' + i, true)
  return out
}

export type Aligned = { ids: Renames; groups: Renames }
/**
 * Give the rows in `value` the ids of the rows they stand for in `goal`.
 * With `inOrder` both hold the same rows in the same order.
 */
export function align(value: Obj, goal: Obj, labels: Labels, inOrder = false): Aligned {
  const out: Aligned = { ids: new Map(), groups: new Map() }
  const visit = (a: unknown, b: unknown, key: string) => {
    if (fixed.has(key) || a === b) return
    if (isRows(a) && isRows(b)) {
      const list: [Row, Row][] = inOrder
        ? a.slice(0, b.length).map((r, i) => [r, b[i]])
        : pairs(a, b, labels)
      for (const [r, s] of list) {
        for (const [g, h] of [[r.group, s.group], ...nested(r, s)])
          if (typeof g === 'string' && typeof h === 'string' && !out.groups.has(g)) out.groups.set(g, h)
        if (r.id !== s.id) out.ids.set(r.id, s.id)
        visitFields(r, s)
      }
    } else if (isObject(a) && isObject(b)) visitFields(a, b)
  }
  const visitFields = (a: Obj, b: Obj) => {
    for (const k in a) if (a[k] !== null && typeof a[k] === 'object') visit(a[k], b[k], k)
  }
  visitFields(value, goal)
  return out
}
function nested(a: Row, b: Row): [unknown, unknown][] {
  if (!isRows(a.nest) || !isRows(b.nest)) return []
  return a.nest.map((g, i) => [g.id, (b.nest as Row[])[i]?.id])
}

/** Every key that names another row, wherever it is in a song or a document. */
const refs = new Set(['output', 'folder', 'bus', 'clip', 'target', 'lane', 'duckBy', 'maskSource', 'negative', 'matte', 'from', 'to', 'frame', 'item'])
/** Write new ids over old ones, in rows and in everything that points to them. */
export function rename<T>(value: T, { ids, groups }: Aligned, labels?: Labels): T {
  if (!ids.size && !groups.size) return value
  const id = (v: string) => ids.get(v) ?? v
  const visit = (v: unknown, key: string): unknown => {
    if (v === null || typeof v !== 'object' || key === 'notes' || key === 'head' || key === 'peaks') return v
    if (Array.isArray(v)) {
      let changed = false
      const next = v.map((x) => {
        const y = visit(x, key + '[]')
        if (y !== x) changed = true
        return y
      })
      return changed ? next : v
    }
    let next: Obj | undefined
    for (const [k, x] of Object.entries(v)) {
      let y: unknown = x
      if (typeof x === 'string') {
        if (k === 'group' || (k === 'id' && key === 'nest[]')) y = groups.get(x) ?? x
        else if (k === 'id' && key === 'pads[]') y = x
        else if (k === 'id' || refs.has(k) || k === 'source') y = id(x)
      } else y = visit(x, k)
      if (y !== x) (next ??= { ...(v as Obj) })[k] = y
    }
    const label = next && labels?.get(v)
    if (label) labels!.set(next!, label)
    return next ?? v
  }
  return visit(value, '') as T
}
/** Every id in use, so that something new never takes one of them. */
export function idsIn(value: unknown, out = new Set<string>(), key = '') {
  if (value === null || typeof value !== 'object' || key === 'notes' || key === 'head' || key === 'peaks') return out
  if (Array.isArray(value)) for (const v of value) idsIn(v, out, key)
  else
    for (const [k, v] of Object.entries(value))
      if (k === 'id' && typeof v === 'string') out.add(v)
      else idsIn(v, out, k)
  return out
}
