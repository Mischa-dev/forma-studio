import { demo } from '../demo/flag'
import { type Item, type Workspace, colorHexOf, item, names, validID } from '../suite/model'
import { request } from '../home'
import type { Workbench } from '../suite/workbench'
import { bounds, overlap } from '../suite/geometry'
import { fontLabel } from '../suite/fonts'
import type { Preview } from '../../server/linkPreview'

/** What text from the clipboard, or dragged from another page, becomes on a board. */
export type Dropped =
  { kind: 'links'; links: string[] } | { kind: 'colors'; colors: string[] } | { kind: 'note'; text: string }
export const swatchLimit = 12
export function readText(value: string): Dropped | undefined {
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (!text) return
  const parts = text.split(/\s+/)
  if (parts.length <= 20 && parts.every((p) => /^https?:\/\/[^\s/]+\S*$/i.test(p) && URL.canParse(p)))
    return { kind: 'links', links: [...new Set(parts)].filter((p) => p.length <= 2048) }
  const codes = text.match(/rgba?\([^)]{5,40}\)|[^\s,;]+/gi) || []
  const colors = codes.map(colorHexOf)
  if (colors.every((c) => c !== undefined))
    return { kind: 'colors', colors: [...new Set(colors)].slice(0, swatchLimit) }
  return { kind: 'note', text: text.slice(0, 12000) }
}
/** Which project a Forma address opens, if it is one of this studio's. */
export function projectAt(link: string, origin = location.origin): Item['opens'] {
  const url = URL.parse(link)
  if (!url || url.origin !== origin) return
  const hash = new URLSearchParams(url.hash.slice(1))
  for (const [key, kind] of [
    ['photo', 'photo'],
    ['video', 'video'],
    ['board', 'board'],
    ['song', 'studio'],
    ['room', 'studio'],
  ] as const) {
    const id = hash.get(key)
    if (validID(id)) return { id, kind }
  }
}
export const projectCard = (
  opens: NonNullable<Item['opens']>,
  name = names[opens.kind] + ' project',
  at = {},
) => item('link', name, { w: 480, h: 370, color: '#1b1d22', size: 22, radius: 14, opens, ...at })
export const fontCard = (font: string, at = {}) =>
  item('note', fontLabel(font), {
    w: 460,
    h: 300,
    color: '#f3efe6',
    size: 26,
    weight: 500,
    specimen: true,
    font,
    text: 'The quick brown fox jumps over the lazy dog 0123456789',
    ...at,
  })
export const linkCard = (url: string, at = {}) =>
  item('link', new URL(url).hostname.replace(/^www\./, ''), {
    w: 460,
    h: 200,
    color: '#333745',
    size: 21,
    radius: 14,
    text: '',
    url,
    ...at,
  })
/** Put cards in rows that don't cover what is already there. */
export function spread(cards: Item[], center: { x: number; y: number }, others: Item[], explicit = false) {
  const gap = 40,
    cols = Math.max(1, Math.round(Math.sqrt(cards.length)))
  const wide = Math.max(...cards.map((c) => c.w)) + gap,
    tall = Math.max(...cards.map((c) => c.h)) + gap
  const place = (y: number) =>
    cards.map((c, n) => ({
      ...c,
      x: center.x + ((n % cols) - (Math.min(cols, cards.length) - 1) / 2) * wide,
      y: y + Math.floor(n / cols) * tall,
    }))
  const taken = others.filter((i) => !i.hidden && !i.from).map(bounds)
  let rows = place(center.y)
  if (explicit) return rows
  for (let n = 1; n < 40 && rows.some((r) => taken.some((b) => overlap(b, bounds(r)))); n++)
    rows = place(center.y + n * 90)
  return rows
}

const extensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}
export type Seen = Omit<Preview, 'image'> & { file?: File }
/** The studio's server reads the page, because a browser isn't allowed to. */
export async function lookUp(url: string): Promise<Seen> {
  const { image, ...info } = (await request('link', { url })) as Preview
  const ext = image && extensions[image.mime]
  if (!image || !ext) return info
  const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0))
  const name = (info.title || new URL(url).hostname)
    .replace(/\.(png|jpe?g|webp|gif|avif)$/i, '')
    .slice(0, 120)
  return { ...info, file: new File([bytes], name + '.' + ext, { type: image.mime }) }
}
/** Fill a link card in with the page's title and picture. */
export async function fillLink(w: Workbench, id: string, url: string) {
  if (demo) throw Error('Titles and pictures from web pages aren’t in the demo. The link itself works.')
  const seen = await lookUp(url)
  const src = seen.file && (await w.media.add(seen.file).catch(() => undefined))
  const card = w.d.items.find((i) => i.id === id)
  // The card may have been deleted, locked or pointed elsewhere while the page loaded.
  if (!card || card.locked || card.url !== url) {
    if (src) w.media.discard(src.id)
    return false
  }
  if (src && w.d.sources.length >= 500) throw Error('This board already holds 500 files.')
  let next: Item = {
    ...card,
    name: seen.title || card.name,
    text: seen.text
      ? seen.text.slice(0, seen.text.length > 180 ? 179 : 180) + (seen.text.length > 180 ? '…' : '')
      : card.text,
  }
  if (src) {
    const ratio = Math.min(1.2, Math.max(0.4, src.height / src.width))
    next = seen.direct
      ? {
          ...next,
          type: 'image',
          source: src.id,
          url: undefined,
          h: (card.w * src.height) / src.width,
          fit: 'cover',
        }
      : { ...next, source: src.id, h: Math.round(card.w * ratio + (card.size || 21) * 5.6) }
    // Grow downward, so the card stays where it was put.
    next.y = card.y + ((next.h - card.h) * card.scale) / 2
  } else if (!seen.title && !seen.text) return false
  w.s.edit(
    {
      ...w.d,
      sources: src ? [...w.d.sources, src] : w.d.sources,
      items: w.d.items.map((i) => (i.id === id ? next : i)),
    },
    'Read link',
  )
  return true
}
