import { type Doc, type Item, type Point, accents, names, clamp } from '../suite/model'
import { home } from '../home'
import { type Available, type Asset, projects, renderReference } from '../suite/links'
import { localPreview } from '../suite/storage'
import { previewURL } from '../suite/covers'
import type { Ctx } from '../suite/render'
import type { Resources } from '../suite/media'
import { contrast, domainOf } from './cards'
import { wrap } from '../suite/render'
import { label, playMark, barSize } from './media'

// A project card always shows the project as it was last saved. Nothing is
// copied into the board, so it can't go out of date.
type Cover = { version: string; image?: ImageBitmap; bytes?: Uint8Array }
let list: Map<string, Available> | undefined
let reading: Promise<boolean> | undefined
const covers = new Map<string, Cover>()

export const projectOf = (i: Item) => {
  const row = i.opens && list?.get(i.opens.id)
  return row?.kind === i.opens?.kind ? row : undefined
}
const same = (a?: Uint8Array, b?: Uint8Array) =>
  !!a && !!b && a.length === b.length && a.every((v, n) => v === b[n])
async function readCover(id: string) {
  const row = list?.get(id),
    old = covers.get(id)
  if (!row) return covers.delete(id)
  const version = row.version + ':' + (row.cover || '')
  // On this device the preview is written just after the project, without a new version.
  if (home.hosted && old?.version === version) return false
  let file: Blob | undefined
  if (!home.hosted) file = await localPreview(id)
  else if (row.cover) {
    const r = await fetch(previewURL(id, row.cover))
    if (r.ok) file = await r.blob()
  }
  const bytes = file && new Uint8Array(await file.arrayBuffer())
  if (old && (same(old.bytes, bytes) || (!old.bytes && !bytes))) {
    old.version = version
    return false
  }
  const image = file && (await createImageBitmap(file).catch(() => undefined))
  old?.image?.close()
  covers.set(id, { version, bytes, image })
  return true
}
/** Check for newer versions of the projects on a board. True when a card looks different. */
export function refreshProjects(d: Doc): Promise<boolean> {
  const ids = [...new Set(d.items.flatMap((i) => (i.opens && !i.hidden ? [i.opens.id] : [])))]
  if (!ids.length) return Promise.resolve(false)
  return (reading ??= (async () => {
    const before = list
    list = new Map((await projects()).map((p) => [p.id, p]))
    const changed = await Promise.all(ids.map((id) => readCover(id).catch(() => false)))
    return (
      changed.includes(true) || ids.some((id) => before?.get(id)?.name !== list!.get(id)?.name) || !before
    )
  })().finally(() => (reading = undefined)))
}
/** Enough to draw every project card once. */
export async function loadProjects(d: Doc) {
  const missing = d.items.some(
    (i) => i.opens && !i.hidden && (!list || (list.has(i.opens.id) && !covers.has(i.opens.id))),
  )
  if (missing) await refreshProjects(d).catch(() => {})
}

export const canPlay = (i: Item) =>
  i.type === 'audio' ||
  i.type === 'video' ||
  (!!projectOf(i) && (i.opens!.kind === 'studio' || i.opens!.kind === 'video'))
const openWidth = (size: number) => size * 4.6
export function paintProject(g: Ctx, i: Item, screen: boolean) {
  const { w, h } = i,
    { kind, id } = i.opens!
  const row = projectOf(i),
    image = row && covers.get(id)?.image,
    color = accents[kind]
  const { size, info, pad } = barSize(i)
  g.save()
  g.beginPath()
  g.roundRect(0, 0, w, h, Math.min(i.radius ?? 14, h / 8, w / 8))
  g.clip()
  g.fillStyle = '#121418'
  g.fillRect(0, 0, w, h)
  const top = h - info
  if (image) {
    const k = Math.min(w / image.width, top / image.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(
      image,
      (w - k * image.width) / 2,
      (top - k * image.height) / 2,
      k * image.width,
      k * image.height,
    )
  } else {
    g.fillStyle = color + '22'
    g.fillRect(0, 0, w, top)
    const text = row ? names[kind] : 'Not available here'
    g.textAlign = 'center'
    label(g, text, w / 2, top / 2, w - 2 * pad, size, color)
    g.textAlign = 'left'
  }
  const mid = h - info / 2
  g.fillStyle = '#1b1e23'
  g.fillRect(0, top, w, info)
  if (canPlay(i) && screen) playMark(g, i, color)
  else {
    g.fillStyle = color
    g.beginPath()
    g.roundRect(pad + size * 0.3, mid - size * 0.4, size * 0.8, size * 0.8, size * 0.2)
    g.fill()
  }
  const open = row && screen
  const right = open ? openWidth(size) + pad : pad
  label(g, row?.name || i.name, pad + size * 1.98, mid, w - right - pad * 2 - size * 2, size * 0.8, '#f0f0f2')
  if (open) {
    const width = openWidth(size)
    g.fillStyle = color + '2e'
    g.beginPath()
    g.roundRect(w - pad * 0.7 - width, mid - size * 0.8, width, size * 1.6, size * 0.45)
    g.fill()
    label(g, 'Open  ↗', w - pad * 0.7 - width + size * 0.6, mid, width, size * 0.74, color)
  }
  g.restore()
}
/** A web link with the picture its page offers. */
export function paintLink(g: Ctx, i: Item, r: Resources) {
  const image = r.images.get(i.source!)
  const { w, h } = i,
    size = i.size || 21,
    fg = contrast(i.color),
    pad = Math.min(24, w * 0.06)
  g.save()
  g.beginPath()
  g.roundRect(0, 0, w, h, Math.min(i.radius ?? 14, h / 8, w / 8))
  g.clip()
  g.fillStyle = i.color
  g.fillRect(0, 0, w, h)
  const top = Math.max(0, h - size * 5.6)
  if (image && top > 0) {
    const k = Math.max(w / image.naturalWidth, top / image.naturalHeight)
    g.save()
    g.beginPath()
    g.rect(0, 0, w, top)
    g.clip()
    g.drawImage(
      image,
      (w - k * image.naturalWidth) / 2,
      (top - k * image.naturalHeight) / 2,
      k * image.naturalWidth,
      k * image.naturalHeight,
    )
    g.restore()
  }
  g.font = '620 ' + size + 'px "Inter Variable", sans-serif'
  g.textAlign = 'left'
  const lines = wrap(g, i.name, w - 2 * pad)
  lines
    .slice(0, 2)
    .forEach((line, n) =>
      label(
        g,
        n === 1 && lines.length > 2 ? line.trimEnd() + '…' : line,
        pad,
        top + size * (1.35 + n * 1.35),
        w - 2 * pad,
        size,
        fg,
      ),
    )
  label(g, '↗  ' + domainOf(i), pad, h - size * 1.05, w - 2 * pad, size * 0.72, fg + 'cd', true)
  g.restore()
}
/** Whether a point is on the part of a card that opens it. */
export function openButton(i: Item, p: Point) {
  if (p.x < 0 || p.y < 0 || p.x > i.w || p.y > i.h) return false
  if (i.opens) {
    const { size, info, pad } = barSize(i)
    return !!projectOf(i) && p.y > i.h - info && p.x > i.w - openWidth(size) - pad
  }
  return (
    i.type === 'link' && !!i.url && domainOf(i) !== '' && p.y > i.h - (i.size || 24) * 1.9 && p.x < i.w * 0.75
  )
}

// Playing a project means rendering it first. Keep the last few until they change.
const played = new Map<string, { asset: Promise<Asset>; signal: AbortSignal; done?: boolean }>()
export async function performance(i: Item, signal: AbortSignal, tell: (text: string) => void) {
  const row = projectOf(i)
  if (!row) throw Error('This project isn’t available here.')
  const key = row.id + ':' + row.version
  const old = played.get(key)
  // One that was stopped halfway has to start again.
  if (old && (old.done || !old.signal.aborted)) return old.asset
  const asset = renderReference(
    { id: row.id, kind: row.kind, version: row.version, mode: row.kind === 'studio' ? 'mix' : 'movie' },
    signal,
    tell,
    true,
  )
  const entry: { asset: Promise<Asset>; signal: AbortSignal; done?: boolean } = { asset, signal }
  played.delete(key)
  played.set(key, entry)
  asset.then(
    () => (entry.done = true),
    () => played.get(key) === entry && played.delete(key),
  )
  for (const id of played.keys()) {
    if (played.size <= 3) break
    played.delete(id)
  }
  return asset
}
export const portion = (at: number, from: number, to: number) =>
  clamp((at - from) / Math.max(0.001, to - from), 0, 1)
