import { type Doc, type Source, allItems, isMatte, lane, mediaOf, nano } from '../suite/model'
import type { ObjectMatte } from '../suite/objectMatte'
import type { Resources } from '../suite/media'

/** Store the outlines that a project now uses, and let go of those it no longer does. */
export function saveMattes(
  d: Doc,
  made: Map<string, ObjectMatte>,
  media: Pick<Resources, 'files' | 'mattes'>,
): Doc {
  const used = new Set(allItems(d.items).flatMap(mediaOf))
  const sources = d.sources.filter((s) => !isMatte(s) || used.has(s.id))
  const known = new Set(sources.map((s) => s.id))
  const fresh: [Source, Blob, ObjectMatte][] = []
  for (const [id, matte] of made) {
    if (!used.has(id) || known.has(id)) continue
    const file = matte.pack(),
      { width, height } = matte
    fresh.push([
      { id, name: 'Object mask', mime: file.type, bytes: file.size, width, height, duration: 0 },
      file,
      matte,
    ])
  }
  if (sources.length + fresh.length > 500) throw Error('Remove an unused file before adding more masks.')
  for (const [src, file, matte] of fresh) {
    media.files.add(src, file)
    media.mattes.set(src.id, matte)
  }
  return { ...d, sources: [...sources, ...fresh.map(([src]) => src)] }
}
/** Cut an object out onto a track above everything, and leave the whole clip where it was. */
export function ownTrack(d: Doc, clip: string, mask: string): Doc {
  const i = d.items.find((q) => q.id === clip)!
  const chosen = i.windows!.find((m) => m.id === mask)!
  if (d.lanes.length >= 64) throw Error('Remove a track first. A project can have up to 64.')
  if (d.items.length >= 3000) throw Error('A sequence can contain up to 3,000 clips.')
  const track = lane('picture', 'Object')
  const rest = i.windows!.filter((m) => m !== chosen)
  const front = {
    ...i,
    id: nano(),
    name: (i.name + ' · Object').slice(0, 240),
    lane: track.id,
    muted: true,
    windows: [
      { ...chosen, id: nano(), effect: 'Cutout' as const, strength: 1, invert: false, disabled: false },
    ],
  }
  return {
    ...d,
    lanes: [track, ...d.lanes],
    items: [...d.items.map((q) => (q === i ? { ...i, windows: rest.length ? rest : undefined } : q)), front],
  }
}
