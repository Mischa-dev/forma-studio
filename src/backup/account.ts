import { home, request } from '../home'
import { detach, pack } from '../songMedia'
import { previewURL } from '../suite/covers'
import type { Available } from '../suite/projectFolders'
import { projects } from '../suite/projectFolders'
import { load, readVersion, songSource, versions } from '../suite/storage'
import type { Doc } from '../suite/model'
import { describeMedia, docMedia, readLists, storedBlob, withoutEditors, writeLists, recall, remember } from './device'
import type { Device, Engine, LocalVersion, Piece } from './engine'
import { mergeItems, noticed, sha, type Items, type Media } from './model'

// Projects on an account already follow it to every device. Here the folder is
// a second copy on this computer, in case something happens to the server.

/** Recordings of the song being copied. The server names none, so they go by what they hold. */
let recordings = new Map<string, Blob>()
export const accountFiles: Pick<Device, 'file'> = {
  file: async (id, m) => {
    const held = recordings.get(m.id)
    if (held) return held
    if (m.head !== undefined) return
    const response = await fetch('/api/files/' + id + '/' + m.id)
    return response.ok ? response.blob() : undefined
  },
}
async function song(id: string): Promise<{ content: string; media: Media[] }> {
  const { music } = await songSource(id)
  const { song, media } = detach(music)
  let content = JSON.stringify(song)
  const list: Media[] = []
  recordings = new Map()
  for (const [temporary, audio] of media) {
    const row = await pack(audio)
    const name = (await sha(audio)).slice(0, 32)
    content = content.replaceAll('"media:' + temporary + '"', '"media:' + name + '"')
    recordings.set(name, storedBlob(row))
    list.push(describeMedia(name, row))
  }
  return { content, media: list }
}
async function piece(p: Available, kept: LocalVersion[]): Promise<{ piece: Piece; version: number }> {
  const cover = p.cover
    ? await fetch(previewURL(p.id, p.cover)).then((r) => (r.ok ? r.blob() : undefined))
    : undefined
  const base = { key: '', kind: p.kind, name: p.name, updated: p.updated, cover, versions: kept }
  if (p.kind === 'studio') return { piece: { ...base, ...(await song(p.id)) }, version: p.version }
  const { doc, revision } = await load(p.id)
  if (!doc) throw Error('It can’t be opened any more.')
  for (const v of await versions(p.id)) {
    const saved = (await readVersion(p.id, v)) as Doc | undefined
    if (saved)
      kept.push({
        ...v,
        checkpointId: String(v.seq),
        content: JSON.stringify(saved),
        media: docMedia(saved),
      })
  }
  const { width, height } = doc
  return { piece: { ...base, width, height, content: JSON.stringify(doc), media: docMedia(doc) }, version: revision }
}
export async function copyAccount(engine: Engine) {
  engine.report = { open: [], arriving: [], copies: [], problems: [], sent: 0, received: 0 }
  await engine.look()
  const { device } = engine
  for (const p of await projects()) {
    const heads = await engine.known(p.id)
    if (heads.some((h) => (h.clock.server ?? 0) >= p.version)) continue
    engine.say('Backing up “' + p.name + '”')
    try {
      const { piece: next, version } = await piece(p, [])
      const own = heads.find((h) => h.device === device.id)
      const packed = await engine.pack(p.id, next)
      await engine.publish({
        format: 1,
        id: p.id,
        device: device.id,
        from: device.name,
        clock: { server: version },
        mark: 'server',
        ...packed,
        past: engine.past(own, packed.content),
      })
    } catch (e) {
      engine.report.problems.push('“' + p.name + '”: ' + (e as Error).message)
    } finally {
      recordings = new Map()
    }
  }
  return engine.report
}

/** Favorites, brushes, looks and other small lists follow the account. */
export async function shareLists() {
  // Accounts that share one browser would otherwise mix their lists.
  const claim = 'forma-lists-account'
  const holder = localStorage.getItem(claim)
  if (holder && holder !== home.user) return
  localStorage.setItem(claim, home.user)
  const known = (await recall<Items>('lists')) ?? {}
  const mine = noticed(holder ? known : {}, await readLists(), Date.now())
  const changed = Object.fromEntries(
    Object.entries(mine).filter(([key, item]) => JSON.stringify(item) !== JSON.stringify(known[key])),
  )
  const { items } = (await request('lists', { items: changed })) as { items: Items }
  const all = mergeItems(mine, items)
  const incoming = Object.fromEntries(
    Object.entries(all).filter(([key, item]) => JSON.stringify(item) !== JSON.stringify(mine[key])),
  )
  const applied = !Object.keys(incoming).length || (await withoutEditors(async () => (await writeLists(incoming), true)))
  await remember('lists', applied ? all : mine)
}
