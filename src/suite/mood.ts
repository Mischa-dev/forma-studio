import type { Doc, Item } from './model'
import { webURL } from '../board/cards'

const unique = <T>(rows: T[], key: (v: T) => string) => [...new Map(rows.map((r) => [key(r), r])).values()]
/** Everything reusable on a board, in the order it was added. */
export function collect(doc: Doc) {
  const items = doc.items.filter((i) => !i.hidden),
    sources = new Map(doc.sources.map((s) => [s.id, s]))
  const media = unique(
    items.flatMap((i) => {
      const src = i.source && sources.get(i.source)
      return src ? [{ name: i.name, src }] : []
    }),
    (m) => m.src.id,
  )
  return {
    pictures: media.filter((m) => m.src.mime.startsWith('image/')),
    videos: media.filter((m) => m.src.mime.startsWith('video/')),
    sounds: media.filter((m) => m.src.mime.startsWith('audio/')),
    palettes: items.filter((i) => i.type === 'palette' && i.colors?.length),
    fonts: unique(
      items.filter((i): i is Item & { font: string } => !!i.font && (i.type === 'text' || !!i.specimen)),
      (i) => i.font,
    ),
    links: items.filter((i) => i.type === 'link' && webURL(i.url || '')),
  }
}
