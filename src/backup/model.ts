import { z } from 'zod'

// How several devices share one folder without ever writing the same file.
//
// Each device describes its copy of a project in a small file of its own, the
// "head". Everything heavy (the project itself, recordings, pictures) is in
// files that never change once written. So a cloud drive that copies the folder
// between computers has nothing to merge, in whatever order files arrive.

/** How many times each device has changed a project, as far as this copy knows. */
export type Clock = Record<string, number>
export type Order = 'same' | 'newer' | 'older' | 'apart'
/** Compare two copies. "apart" means both hold changes the other hasn't seen. */
export function compare(a: Clock, b: Clock): Order {
  let ahead = false,
    behind = false
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id] ?? 0,
      y = b[id] ?? 0
    ahead ||= x > y
    behind ||= x < y
  }
  return ahead && behind ? 'apart' : ahead ? 'newer' : behind ? 'older' : 'same'
}
export function join(...clocks: Clock[]) {
  const out: Clock = {}
  for (const c of clocks) for (const [id, n] of Object.entries(c)) out[id] = Math.max(out[id] ?? 0, n)
  return out
}

const id = z.string().regex(/^[a-f0-9]{32}$/)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const fileName = z.string().regex(/^[a-f0-9]{32,64}$/)
const moment = z.number().nonnegative()
const mediaSchema = z.object({
  /** What the project calls this file. */
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  /** What the backup folder calls it, when that differs. */
  file: fileName.optional(),
  bytes: z.int().nonnegative(),
  mime: z.string().max(200).optional(),
  /** The start of an embedded recording, such as "data:audio/wav;base64,". */
  head: z.string().max(400).optional(),
  /** The device that wrote this couldn't read the file either. */
  lost: z.boolean().optional(),
})
export type Media = z.infer<typeof mediaSchema>
export const fileOf = (m: Media) => m.file ?? m.id
const versionSchema = z.object({
  checkpointId: z.string().max(64),
  title: z.string().max(400),
  author: z.string().max(200),
  created: moment,
  seq: moment,
  content: hash,
  media: z.array(mediaSchema),
})
export type SavedVersion = z.infer<typeof versionSchema>
const pastSchema = z.object({
  content: hash,
  media: z.array(mediaSchema),
  name: z.string().max(1000),
  updated: moment,
  /** When it was replaced. */
  at: moment,
})
export type Past = z.infer<typeof pastSchema>
export const headSchema = z.object({
  format: z.literal(1),
  id,
  device: id,
  from: z.string().max(80),
  clock: z.record(z.string().max(40), z.int().nonnegative()),
  mark: z.string().max(64),
  kind: z.enum(['studio', 'photo', 'video', 'board']),
  name: z.string().max(1000),
  updated: moment,
  width: z.number().optional(),
  height: z.number().optional(),
  /** Missing once a deleted project is past its time. */
  content: hash.optional(),
  media: z.array(mediaSchema),
  cover: hash.optional(),
  versions: z.array(versionSchema),
  past: z.array(pastSchema),
  deleted: moment.optional(),
})
export type Head = z.infer<typeof headSchema>

/**
 * Of two copies changed apart, the one that keeps the project's place. Every
 * device must choose the same one, so it depends only on the copies.
 */
export function first(a: Head, b: Head) {
  if (!a.deleted !== !b.deleted) return a.deleted ? b : a
  if (a.updated !== b.updated) return a.updated > b.updated ? a : b
  return (a.content ?? '') + a.device > (b.content ?? '') + b.device ? a : b
}
/** Copies that no other copy already includes. */
export function latest(heads: Head[]) {
  return heads.filter(
    (h, i) =>
      !heads.some((o, j) => {
        const order = compare(o.clock, h.clock)
        return order === 'newer' || (order === 'same' && j < i)
      }),
  )
}

const hour = 3600000
/** Older copies to keep: hourly for a day, daily for a month, then weekly. */
export function thin(list: Past[], now: number) {
  const seen = new Set<string>(),
    texts = new Set<string>()
  return [...list]
    .sort((a, b) => b.at - a.at)
    .filter((p) => {
      const age = now - p.at
      const slot = age < 24 * hour ? hour : age < 30 * 24 * hour ? 24 * hour : 168 * hour
      const key = slot + ':' + Math.floor(p.at / slot)
      if (seen.has(key) || texts.has(p.content)) return false
      seen.add(key)
      texts.add(p.content)
      return true
    })
    .slice(0, 50)
}
export function filesIn(h: Head) {
  const out = new Set<string>()
  const add = (media: Media[]) => media.forEach((m) => m.lost || out.add(fileOf(m)))
  if (h.content) out.add(h.content)
  if (h.cover) out.add(h.cover)
  add(h.media)
  for (const v of [...h.versions, ...h.past]) {
    out.add(v.content)
    add(v.media)
  }
  return out
}

// Favorites, brushes, folders and other small things. Each is a row of its own
// that the latest change wins, so two devices adding things keep both.
export type Item = [at: number, value: unknown]
export type Items = Record<string, Item>
const wins = (a: Item, b: Item) =>
  a[0] !== b[0] ? a[0] > b[0] : JSON.stringify(a[1] ?? null) >= JSON.stringify(b[1] ?? null)
export function mergeItems(...lists: Items[]) {
  const out: Items = {}
  for (const list of lists)
    for (const [key, item] of Object.entries(list)) if (!out[key] || wins(item, out[key])) out[key] = item
  return out
}
/** Compare what is here now with what was known, and date the differences. A null value is a removal. */
export function noticed(known: Items, here: Map<string, unknown>, now: number) {
  const out: Items = { ...known }
  const at = (key: string) => Math.max(now, (known[key]?.[0] ?? 0) + 1)
  for (const [key, value] of here)
    if (!known[key] || JSON.stringify(known[key][1]) !== JSON.stringify(value)) out[key] = [at(key), value]
  for (const key of Object.keys(known))
    if (known[key][1] !== null && !here.has(key)) out[key] = [at(key), null]
  return out
}
export const itemsSchema = z.record(z.string().max(300), z.tuple([moment, z.unknown()]))

export async function sha(data: string | Uint8Array<ArrayBuffer> | ArrayBuffer) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const sum = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function squeeze(text: string) {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}
export async function expand(file: Blob) {
  return new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}
