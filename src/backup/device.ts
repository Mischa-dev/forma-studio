import type { Project } from '../model'
import { localKey } from '../home'
import { listVersions, putVersion, deleteVersion, versionParts, type Snapshot, type VersionParts } from '../library'
import type { Note } from '../review/model'
import { mediaIn, mediaKey, writeSong, type StoredMedia } from '../songMedia'
import {
  autoKey,
  changeFolders,
  changeFonts,
  changeLook,
  fileProjects,
  fontFile,
  fontRow,
  localFolders,
  savedLooks,
  useDB,
  type LibraryFont,
  type LocalEntry,
  type LocalVersion,
  type Saved,
  type ShelfItem,
  type SongRecord,
} from '../suite/storage'
import { docSchema, filesOf, nano, type Doc } from '../suite/model'
import type { Device, Incoming, Piece, Row } from './engine'
import { editorLock, openLock, syncKey } from './local'
import { expand, fileOf, sha, squeeze, type Items, type Media } from './model'

const keyOf = (e: LocalEntry) => e.updated + '/' + (e.stamp ?? '')
const newer = () => Error('Made with a newer Forma. Update Forma on this device to get it.')
export const storedBlob = (row: StoredMedia) => ('text' in row ? new Blob([row.text]) : row.data)
export const describeMedia = (id: string, row?: StoredMedia): Media => {
  if (!row) return { id, bytes: 0, lost: true }
  return { id, bytes: storedBlob(row).size, ...('text' in row ? {} : { head: row.head }) }
}
export async function stored(m: Media, file: Blob): Promise<StoredMedia> {
  return m.head === undefined ? { text: await file.text() } : { head: m.head, data: file }
}
export const docMedia = (doc: Pick<Doc, 'sources' | 'fonts'>): Media[] =>
  filesOf(doc)
    .filter((s) => !s.builtin)
    .map((s) => ({ id: s.id, bytes: s.bytes, mime: s.mime }))

/** Songs from before recordings had their own rows convert first, without counting as an edit. */
async function convert(id: string, row: SongRecord) {
  await writeSong(row.music!, (song, _, storeMedia) =>
    useDB<void>(['docs', 'files'], true, (tx, done) => {
      const docs = tx.objectStore('docs')
      const check = docs.get(id)
      check.onsuccess = () => {
        const now = check.result as SongRecord | undefined
        if (!now?.music || now.revision !== row.revision) return done()
        storeMedia(tx.objectStore('files'), id, new Set(), () => {
          docs.put({ song, revision: row.revision } satisfies SongRecord, id)
          done()
        })
      }
    }),
  )
}

async function read(id: string): Promise<Piece | undefined> {
  type Found = {
    entry?: LocalEntry
    row?: SongRecord & Saved
    versions: LocalVersion[]
    cover?: Blob
    media: Map<string, StoredMedia | Blob | undefined>
  }
  const found = await useDB<Found>(['index', 'docs', 'versions', 'files'], false, (tx, done) => {
    const out: Found = { versions: [], media: new Map() }
    done(out)
    const files = tx.objectStore('files')
    tx.objectStore('index').get(id).onsuccess = (e) => (out.entry = (e.target as IDBRequest).result)
    files.get(id + ':cover').onsuccess = (e) => (out.cover = (e.target as IDBRequest).result)
    tx.objectStore('versions').get(id).onsuccess = (e) => (out.versions = (e.target as IDBRequest).result ?? [])
    tx.objectStore('docs').get(id).onsuccess = (e) => {
      const row = (out.row = (e.target as IDBRequest).result)
      if (!row?.song) return
      for (const m of mediaIn(row.song))
        files.get(mediaKey(id, m)).onsuccess = (e) => out.media.set(m, (e.target as IDBRequest).result)
    }
  })
  const { entry, row, cover } = found
  if (!entry || !row) return
  if (row.music) {
    await convert(id, row)
    return read(id)
  }
  const { kind, name, updated, width, height } = entry
  const base = { key: keyOf(entry), kind, name, updated, width, height, cover }
  if (row.song)
    return {
      ...base,
      content: JSON.stringify(row.song),
      media: mediaIn(row.song).map((m) => describeMedia(m, found.media.get(m) as StoredMedia | undefined)),
      versions: [],
    }
  return {
    ...base,
    content: JSON.stringify(row.doc),
    media: docMedia(row.doc),
    versions: found.versions.flatMap(({ doc, checkpointId, title, author, created, seq }) =>
      checkpointId
        ? [{ checkpointId, title, author, created, seq, content: JSON.stringify(doc), media: docMedia(doc) }]
        : [],
    ),
  }
}
async function file(id: string, m: Media) {
  const row = await useDB<StoredMedia | Blob | undefined>(['files'], false, (tx, done) => {
    const files = tx.objectStore('files')
    const visual = files.get(id + ':' + m.id)
    const song = files.get(mediaKey(id, m.id))
    song.onsuccess = () => done(visual.result ?? song.result)
  })
  return row instanceof Blob ? row : row && storedBlob(row)
}

/** Work out the rows for a project from the folder. Files already here are left alone. */
async function rowsFor(id: string, piece: Incoming) {
  const present = new Set(
    await useDB<string[]>(['files'], false, (tx, done) => {
      const keys = tx.objectStore('files').getAllKeys(IDBKeyRange.bound(id + ':', id + ':\uffff'))
      keys.onsuccess = () => done(keys.result as string[])
    }),
  )
  const files = new Map<string, unknown>()
  const song = piece.kind === 'studio'
  for (const m of [...piece.media, ...piece.versions.flatMap((v) => v.media)]) {
    const key = song ? mediaKey(id, m.id) : id + ':' + m.id
    if (present.has(key) || files.has(key)) continue
    const blob = await piece.file(m)
    if (blob) files.set(key, song ? await stored(m, blob) : new Blob([blob], { type: m.mime }))
  }
  if (piece.cover) files.set(id + ':cover', new Blob([piece.cover], { type: 'image/jpeg' }))
  const content = JSON.parse(piece.content) as Doc & Project
  if (song ? !Array.isArray(content.tracks) : !docSchema.safeParse(content).success) throw newer()
  const versions = piece.versions.map(
    ({ content, media, ...v }): LocalVersion => ({ ...v, doc: JSON.parse(content) as Doc }),
  )
  return { files, content, versions }
}
async function store(id: string, piece: Incoming, row: Row, expected?: string) {
  const { files, content, versions } = await rowsFor(id, piece)
  const { kind, name, updated, width, height } = piece
  return useDB<boolean>(['docs', 'index', 'files', 'versions', 'handoffs'], true, (tx, done) => {
    const at = (name: string) => tx.objectStore(name)
    const entry = at('index').get(id)
    const sync = at('handoffs').get(syncKey(id))
    const doc = at('docs').get(id)
    const kept = at('versions').get(id)
    // Requests finish in order, so everything above is ready here.
    kept.onsuccess = () => {
      const deleting = sync.result?.deleted && !sync.result.told
      if (deleting || (entry.result && keyOf(entry.result)) !== expected) return done(false)
      const revision = (doc.result?.revision ?? 0) + 1
      const next: LocalEntry = { id, kind, name, updated, width, height, stamp: nano() }
      for (const [key, value] of files) at('files').put(value, key)
      at('docs').put(kind === 'studio' ? { song: content, revision } : { doc: content, id, revision, updated }, id)
      at('index').put(next, id)
      if (versions.length) {
        const mine = (kept.result ?? []) as LocalVersion[]
        const fresh = versions.filter((v) => !mine.some((x) => x.checkpointId === v.checkpointId))
        at('versions').put([...mine, ...fresh].sort((a, b) => b.seq - a.seq).slice(0, 20), id)
      }
      at('handoffs').put({ ...row, key: keyOf(next) }, syncKey(id))
      done(true)
    }
  })
}
function erase(id: string, row: Row, expected?: string) {
  return useDB<boolean>(['docs', 'index', 'files', 'versions', 'handoffs'], true, (tx, done) => {
    const entry = tx.objectStore('index').get(id)
    entry.onsuccess = () => {
      if ((entry.result && keyOf(entry.result)) !== expected) return done(false)
      tx.objectStore('files').delete(IDBKeyRange.bound(id + ':', id + ':\uffff'))
      for (const key of ['docs', 'versions', 'index']) tx.objectStore(key).delete(id)
      tx.objectStore('versions').delete(autoKey(id))
      tx.objectStore('handoffs').put(row, syncKey(id))
      done(true)
    }
  })
}

/** Small values that belong to the backup, beside the projects. */
export const recall = <T>(key: string) =>
  useDB<T | undefined>(['handoffs'], false, (tx, done) => {
    const request = tx.objectStore('handoffs').get('backup:' + key)
    request.onsuccess = () => done(request.result)
  })
export const remember = (key: string, value: unknown) =>
  useDB<void>(['handoffs'], true, (tx, done) => {
    if (value === undefined) tx.objectStore('handoffs').delete('backup:' + key)
    else tx.objectStore('handoffs').put(value, 'backup:' + key)
    done()
  })
const syncRows = IDBKeyRange.bound(syncKey(''), syncKey('\uffff'))
/** Start again with a different folder. */
export const forgetRows = () =>
  useDB<void>(['handoffs'], true, (tx, done) => {
    tx.objectStore('handoffs').delete(syncRows)
    done()
  })

// ---- Favorites, brushes and other small lists ----

type Rows = Map<string, unknown>
function saved(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}
const write = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value))
  // Open panels listen for changes from other tabs. This is one.
  window.dispatchEvent(new StorageEvent('storage', { key }))
}
type List = { prefix: string; key: () => string; id: (value: any) => string | undefined }
const lists: List[] = [
  { prefix: 'heart', key: () => 'forma-hearts', id: (v) => (typeof v === 'string' ? v : undefined) },
  { prefix: 'star', key: () => 'forma-favorites', id: (v) => (typeof v === 'string' ? v : undefined) },
  { prefix: 'palette', key: () => 'forma-palettes', id: (v) => v?.id },
  { prefix: 'brush', key: () => 'forma-brushes', id: (v) => v?.id },
  { prefix: 'chain', key: () => 'forma:insert-presets', id: (v) => v?.id },
  // Synth sounds are told apart by name, as they are when saving one.
  { prefix: 'synth', key: () => localKey() + '-orbit-bank-v1', id: (v) => v?.orbit?.name?.trim().toLowerCase() },
]
const tones = () => localKey() + '-profiles-1'
const clean = (key: string) => key.slice(0, 300)
/** Present for as long as this browser's lists are. If they were cleared, nothing counts as removed. */
const present = 'forma-backup-lists'
export const listsCleared = () => !localStorage.getItem(present)

export async function readLists(): Promise<Rows> {
  const out: Rows = new Map()
  for (const { prefix, key, id } of lists) {
    const list = saved(key())
    if (Array.isArray(list))
      for (const value of list) {
        const name = id(value)
        if (name) out.set(clean(prefix + '/' + name), value)
      }
  }
  for (const [name, tone] of Object.entries((saved(tones()) as object | null) ?? {}))
    out.set(clean('tone/' + name), tone)
  for (const look of await savedLooks()) out.set(clean('look/' + look.id), look)
  return out
}
const under = (changes: Items, prefix: string) =>
  Object.entries(changes).flatMap(([key, [, value]]) =>
    key.startsWith(prefix + '/') ? [[key.slice(prefix.length + 1), value] as const] : [],
  )
export async function writeLists(changes: Items) {
  for (const { prefix, key, id } of lists) {
    const rows = under(changes, prefix)
    if (!rows.length) continue
    const now = saved(key())
    const next = new Map((Array.isArray(now) ? now : []).map((v) => [id(v) ?? {}, v]))
    for (const [name, value] of rows) value === null ? next.delete(name) : next.set(name, value)
    write(key(), [...next.values()])
  }
  const tone = under(changes, 'tone')
  if (tone.length) {
    const next = { ...(saved(tones()) as object | null) } as Record<string, unknown>
    for (const [name, value] of tone) value === null ? delete next[name] : (next[name] = value)
    write(tones(), next)
  }
  for (const [id, value] of under(changes, 'look')) await changeLook(id, (value as never) ?? undefined)
  localStorage.setItem(present, '1')
}
/** Run while no editor is open in any tab. */
export async function withoutEditors<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (!navigator.locks) return
  return navigator.locks.request(editorLock, { ifAvailable: true }, (lock) => (lock ? run() : undefined))
}

type VersionItem = { row: Snapshot; content: string; files: Media[] }
const versionFiles = new Map<string, VersionParts>()
async function deviceLists(known: Items): Promise<Rows> {
  const out = await readLists()
  for (const { id, title, items } of await localFolders()) {
    out.set('folder/' + id, title)
    for (const project of items) out.set('in/' + project, id)
  }
  const { fonts, shelf, notes, projects } = await useDB<{
    fonts: LibraryFont[]
    shelf: ShelfItem[]
    notes: Map<string, Note[]>
    projects: Set<string>
  }>(['handoffs', 'shelf', 'files', 'index'], false, (tx, done) => {
    const found = { fonts: [], shelf: [], notes: new Map<string, Note[]>(), projects: new Set<string>() }
    const out = found as typeof found & { fonts: LibraryFont[]; shelf: ShelfItem[] }
    done(out)
    tx.objectStore('handoffs').get(fontRow).onsuccess = (e) => (out.fonts = (e.target as IDBRequest).result ?? [])
    tx.objectStore('shelf').getAll().onsuccess = (e) => (out.shelf = (e.target as IDBRequest).result)
    tx.objectStore('index').getAllKeys().onsuccess = (e) => {
      const files = tx.objectStore('files')
      for (const id of (e.target as IDBRequest).result as string[]) {
        out.projects.add(id)
        files.get(id + ':review').onsuccess = (e) => {
          const rows = (e.target as IDBRequest).result
          if (rows) out.notes.set(id, rows)
        }
      }
    }
  })
  for (const face of fonts) out.set('font/' + face.id, { face, files: [{ id: face.id, bytes: face.bytes, mime: face.mime }] })
  for (const { thumb, ...item } of shelf)
    out.set('shelf/' + item.id, { item: { ...item, thumb }, files: [{ id: item.id, bytes: item.bytes, mime: item.mime }] })
  for (const [id, rows] of notes) for (const n of rows) out.set('note/' + id + '/' + n.seq, n)
  // Named versions of songs never change, so each is prepared once.
  for (const row of await listVersions()) {
    if (row.automatic || row.title === 'Autosave') continue
    const key = 'version/' + row.id
    const before = known[key]?.[1] as VersionItem | null | undefined
    if (before) {
      out.set(key, before)
      continue
    }
    const parts = await versionParts(row.id)
    if (!parts) continue
    versionFiles.set(row.id, parts)
    const text = JSON.stringify(parts.song)
    const content = await sha(text)
    const files = [...parts.media].map(([id, m]) => describeMedia(id, m)).filter((m) => !m.lost)
    files.push({ id: 'content', file: content, bytes: 0 })
    out.set(key, { row: parts.row, content, files } satisfies VersionItem)
  }
  // What was said about a project isn't withdrawn because the project is gone from here.
  for (const [key, [, value]] of Object.entries(known)) {
    const [kind, project] = key.split('/')
    if ((kind === 'note' || kind === 'in') && value !== null && !projects.has(project)) out.set(key, value)
  }
  return out
}
async function applyDevice(changes: Items, get: (m: Media) => Promise<Blob | undefined>) {
  await writeLists(changes)
  const titles = under(changes, 'folder'),
    places = under(changes, 'in')
  if (titles.length || places.length)
    await changeFolders((list) => {
      for (const [id, title] of titles) {
        const rest = list.filter((f) => f.id !== Number(id))
        const items = list.find((f) => f.id === Number(id))?.items ?? []
        list = title === null ? rest : [...rest, { id: Number(id), title: String(title), items }]
      }
      for (const [project, folder] of places) list = fileProjects(list, [project], Number(folder ?? 0))
      return list
    })
  type Kept<T> = { files: Media[] } & T
  const fonts = under(changes, 'font') as [string, Kept<{ face: LibraryFont }> | null][]
  if (fonts.length) {
    const add = []
    for (const [, value] of fonts) {
      const blob = value && (await get(value.files[0]))
      if (blob) add.push({ face: value.face, blob: new Blob([blob], { type: value.face.mime }) })
    }
    await changeFonts(
      add,
      fonts.map(([id]) => id),
    )
  }
  for (const [id, value] of under(changes, 'shelf') as [string, Kept<{ item: ShelfItem }> | null][]) {
    const blob = value && (await get(value.files[0]))
    if (value && !blob) continue
    await useDB<void>(['files', 'shelf'], true, (tx, done) => {
      if (value) {
        tx.objectStore('files').put(new Blob([blob!], { type: value.item.mime }), id)
        tx.objectStore('shelf').put(value.item, id)
      } else tx.objectStore('shelf').delete(id)
      done()
    })
  }
  const notes = new Map<string, [number, Note | null][]>()
  for (const [key, value] of under(changes, 'note')) {
    const [project, seq] = key.split('/')
    notes.set(project, [...(notes.get(project) ?? []), [Number(seq), value as Note | null]])
  }
  for (const [project, changed] of notes)
    await useDB<void>(['files'], true, (tx, done) => {
      const files = tx.objectStore('files')
      const request = files.get(project + ':review')
      request.onsuccess = () => {
        const next = new Map(((request.result ?? []) as Note[]).map((n) => [n.seq, n]))
        for (const [seq, note] of changed) note ? next.set(seq, note) : next.delete(seq)
        files.put([...next.values()].sort((a, b) => a.seq - b.seq), project + ':review')
        done()
      }
    })
  for (const [id, value] of under(changes, 'version') as [string, VersionItem | null][]) {
    if (!value) {
      await deleteVersion(id)
      continue
    }
    const media = new Map<string, StoredMedia | undefined>()
    let song: Project | undefined
    for (const m of value.files) {
      const blob = await get(m)
      if (!blob) continue
      if (m.id === 'content') song = JSON.parse(await expand(blob)) as Project
      else media.set(m.id, await stored(m, new Blob([blob])))
    }
    if (song) await putVersion({ row: value.row, song, media })
  }
}
async function listFile(key: string, m: Media): Promise<Blob | undefined> {
  const [kind, id] = key.split('/')
  if (kind === 'version') {
    const parts = versionFiles.get(id) ?? (await versionParts(id))
    if (!parts) return
    if (m.id === 'content') return squeeze(JSON.stringify(parts.song))
    const row = parts.media.get(m.id)
    return row && storedBlob(row)
  }
  return useDB<Blob | undefined>(['files'], false, (tx, done) => {
    const request = tx.objectStore('files').get(kind === 'font' ? fontFile(m.id) : fileOf(m))
    request.onsuccess = () => done(request.result)
  })
}

/** This browser's own projects and lists, for the folder it shares with other devices. */
export function thisDevice(id: string, name: string): Device {
  return {
    id,
    name,
    entries: async () => {
      const list = await useDB<LocalEntry[]>(['index'], false, (tx, done) => {
        const request = tx.objectStore('index').getAll()
        request.onsuccess = () => done(request.result)
      })
      return new Map(list.map((e) => [e.id, { key: keyOf(e), name: e.name }]))
    },
    rows: () =>
      useDB<Map<string, Row>>(['handoffs'], false, (tx, done) => {
        const store = tx.objectStore('handoffs')
        const keys = store.getAllKeys(syncRows),
          rows = store.getAll(syncRows)
        rows.onsuccess = () =>
          done(new Map(keys.result.map((key, i) => [String(key).slice(syncKey('').length), rows.result[i]])))
      }),
    changeRow: (id, change) =>
      useDB<Row>(['handoffs'], true, (tx, done) => {
        const store = tx.objectStore('handoffs')
        const request = store.get(syncKey(id))
        request.onsuccess = () => {
          const row = change(request.result)
          store.put(row, syncKey(id))
          done(row)
        }
      }),
    read,
    file,
    heal: async (project, m, blob) => {
      const visual = m.head === undefined && m.mime !== undefined
      const row = visual ? new Blob([blob], { type: m.mime }) : await stored(m, new Blob([blob]))
      await useDB<void>(['files'], true, (tx, done) => {
        tx.objectStore('files').put(row, visual ? project + ':' + m.id : mediaKey(project, m.id))
        done()
      })
    },
    closed: async (project, run) =>
      navigator.locks.request(openLock(project), { ifAvailable: true }, (lock) => (lock ? run() : undefined)),
    store,
    erase,
    lists: {
      known: async () => {
        const known = (await recall<Items>('lists')) ?? {}
        const cleared = Object.keys(known).length && listsCleared()
        localStorage.setItem(present, '1')
        return cleared ? {} : known
      },
      remember: (items) => remember('lists', items),
      here: deviceLists,
      apply: async (changes, get) => !!(await withoutEditors(async () => (await applyDevice(changes, get), true))),
      file: listFile,
    },
  }
}
