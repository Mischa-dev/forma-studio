// Reads Forma's own project rules, so that names, limits and ids in the code
// follow them without a second list to keep up to date.
import { z } from 'zod'
import { isObject } from './merge'

export type Problem = { where: string; message: string }
type Any = z.core.$ZodType
type Def = z.core.$ZodTypeDef & Record<string, unknown>
const defOf = (s: Any) => s._zod.def as Def

/** The rule underneath “optional” and other wrappers. */
export function inner(s: Any): Any {
  for (;;) {
    const d = defOf(s)
    if (d.innerType) s = d.innerType as Any
    else if (d.type === 'pipe') s = d.in as Any
    else return s
  }
}
export const shapeOf = (s: Any) => {
  const d = defOf(inner(s))
  return d.type === 'object' ? (d.shape as Record<string, Any>) : undefined
}
export const elementOf = (s: Any) => {
  const d = defOf(inner(s))
  return d.type === 'array' ? (d.element as Any) : undefined
}

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let left = i - 1
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(above + 1, row[j - 1] + 1, left + (a[i - 1] === b[j - 1] ? 0 : 1))
      left = above
    }
  }
  return row[b.length]
}
/** The name somebody probably meant. */
export function nearest(word: string, list: Iterable<string>) {
  const w = word.toLowerCase()
  let best: string | undefined,
    score = Math.max(2, Math.ceil(w.length * 0.4)) + 0.5
  for (const name of list) {
    const n = name.toLowerCase()
    const d = n === w ? 0 : w.length > 2 && (n.includes(w) || w.includes(n)) ? 1 : distance(w, n)
    if (d < score) [best, score] = [name, d]
  }
  return best
}
export const hint = (word: string, list: Iterable<string>) => {
  const near = nearest(word, list)
  return near === undefined ? '' : ' Did you mean ' + JSON.stringify(near) + '?'
}

const label = (key: string, row: unknown, i: number) =>
  isObject(row) && typeof row.name === 'string' && row.name
    ? key.replace(/([^s])s$/, '$1') + ' “' + row.name.slice(0, 60) + '”'
    : key + ' ' + (i + 1)

/** Follow a path of keys and indexes, naming the things on the way. */
export function place(value: unknown, path: PropertyKey[]) {
  const words: string[] = []
  let at: unknown = value,
    key = ''
  for (const p of path) {
    const next = (at as Record<PropertyKey, unknown> | undefined)?.[p]
    if (typeof p === 'number') words[words.length - 1] = label(key, next, p)
    else words.push((key = String(p)))
    at = next
  }
  return { where: words.join(' › ') || 'project', value: at }
}

/** Names that Forma doesn't have, which it would otherwise drop without a word. */
export function unknownNames(schema: Any, value: unknown, path: PropertyKey[] = [], root = value): Problem[] {
  if (value === undefined || value === null || typeof value !== 'object') return []
  const element = elementOf(schema)
  if (element && Array.isArray(value)) {
    if (value.length > 400 && !isObject(value[0])) return []
    return value.flatMap((v, i) => unknownNames(element, v, [...path, i], root))
  }
  const shape = shapeOf(schema)
  if (!shape || !isObject(value)) return []
  const out: Problem[] = []
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue
    if (!shape[k])
      out.push({
        where: place(root, path).where,
        message: 'There is no setting called ' + JSON.stringify(k) + ' here.' + hint(k, Object.keys(shape)),
      })
    else if (k !== 'notes' && k !== 'peaks') out.push(...unknownNames(shape[k], v, [...path, k], root))
  }
  return out
}

/** Give every row an id where the rules want one and the code didn't say. */
export function fillIds(schema: Any, value: unknown, make: (seed: string) => string, seed = ''): void {
  if (value === null || typeof value !== 'object') return
  const element = elementOf(schema)
  if (element && Array.isArray(value)) {
    const shape = shapeOf(element)
    if (!shape) return
    const seen = new Map<string, number>()
    for (const row of value) {
      if (!isObject(row)) continue
      const name = rowKey(row)
      const n = seen.get(name) || 0
      seen.set(name, n + 1)
      const key = seed + '/' + name + '#' + n
      if (shape.id && row.id === undefined) row.id = make(key)
      fillIds(element, row, make, key)
    }
    return
  }
  const shape = shapeOf(schema)
  if (!shape || !isObject(value)) return
  for (const k in value)
    if (shape[k] && k !== 'notes' && k !== 'head') fillIds(shape[k], value[k], make, seed + '.' + k)
}
/** What tells a row from its neighbors when it has no id yet. */
export const rowKey = (r: Record<string, unknown>) =>
  String(r.type ?? r.kind ?? r.instrument ?? r.source ?? '') + ':' + String(r.name ?? '')

const words = (n: unknown) => (typeof n === 'number' ? String(Math.round(n * 10000) / 10000) : String(n))
/** Zod's findings, in plain words that name the track or layer. */
export function explainIssues(error: z.core.$ZodError, value: unknown): Problem[] {
  return error.issues.slice(0, 12).map((issue) => {
    const { where, value: v } = place(value, issue.path)
    const shown = v === undefined ? 'missing' : (JSON.stringify(v) ?? String(v)).slice(0, 60)
    let message = 'is ' + shown + ', which isn’t allowed here.'
    if (v === undefined) message = 'is missing.'
    else if (issue.code === 'too_big')
      message = issue.origin === 'number' || issue.origin === 'int'
        ? 'is ' + shown + ', but can be at most ' + words(issue.maximum) + '.'
        : 'can hold at most ' + words(issue.maximum) + '.'
    else if (issue.code === 'too_small')
      message = issue.origin === 'number' || issue.origin === 'int'
        ? 'is ' + shown + ', but must be ' + (issue.inclusive === false ? 'more than ' : 'at least ') + words(issue.minimum) + '.'
        : 'needs at least ' + words(issue.minimum) + '.'
    else if (issue.code === 'invalid_value')
      message = 'is ' + shown + '. Choose ' + issue.values.slice(0, 60).map((x) => JSON.stringify(x)).join(', ') + '.' + (typeof v === 'string' ? hint(v, issue.values.map(String)) : '')
    else if (issue.code === 'invalid_type') message = 'is ' + shown + ', but should be ' + (/^[aeio]/.test(issue.expected) ? 'an ' : 'a ') + issue.expected + '.'
    else if (issue.code === 'custom' && issue.message !== 'Invalid input') message = issue.message
    return { where, message }
  })
}
