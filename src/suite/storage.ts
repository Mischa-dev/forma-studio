import { attachCredit, creditOf, creditsFile, type Credit } from './credit'
import type { Project } from '../model'
import { home } from '../home'
import { attach, readMedia, unreadable, writeSong, type StoredMedia } from '../songMedia'
import { outOfSpace, savedToDevice, spaceError } from '../space'
import { holdOpen, projectSaved, syncKey } from '../backup/local'
import {
  allItems,
  docSchema,
  filesOf,
  validID,
  nano,
  type Doc,
  type Face,
  type Stored,
  type Workspace,
  builtins,
} from './model'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'

export type Saved = { revision: number; doc: Doc; id: string; updated: number }
export type Version = {
  title: string
  author: string
  created: number
  seq: number
  checkpointId?: string
  automatic?: number
}
export type ShelfItem = {
  credit?: Credit
  id: string
  name: string
  app: Workspace
  mime: string
  bytes: number
  created: number
  thumb?: string
  bpm?: number
}
const stores = ['docs', 'files', 'versions', 'shelf', 'handoffs', 'index']
export type Store = (typeof stores)[number]
let opened: Promise<IDBDatabase> | undefined
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('forma-suite-v1-' + (home.hosted ? 'user-' + home.user : 'local'), 1)
    r.onupgradeneeded = () => stores.forEach((name) => r.result.createObjectStore(name))
    r.onerror = () => reject(r.error)
    r.onsuccess = () => resolve(r.result)
  }))
}
export type Work<T> = (tx: IDBTransaction, done: (value: T) => void) => void
async function transact<T>(stores: Store[], write: boolean, fn: Work<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    // A project counts as saved only once it has reached the disk, not a
    // buffer that a power cut would lose. Other rows can take the fast path.
    const tx = db.transaction(stores, write ? 'readwrite' : 'readonly', {
      durability: write && stores.includes('docs') ? 'strict' : 'default',
    })
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error)
    fn(tx, (value) => (result = value))
  })
}
export async function useDB<T>(stores: Store[], write: boolean, fn: Work<T>) {
  try {
    const result = await transact(stores, write, fn).catch(async (e) => {
      // A full disk should cost a playback cache, never an edit.
      if (!write || !outOfSpace(e) || !(await dropPreviews())) throw e
      return transact(stores, write, fn)
    })
    if (write) savedToDevice()
    return result
  } catch (e) {
    throw spaceError(e as DOMException | null)
  }
}
// Smooth-playback copies of video, rebuilt on request from the original media.
const dropPreviews = () =>
  transact<number>(['files'], true, (tx, done) => {
    const store = tx.objectStore('files')
    const request = store.getAllKeys()
    request.onsuccess = () => {
      const previews = (request.result as string[]).filter((key) => key.includes(':proxy:'))
      previews.forEach((key) => store.delete(key))
      done(previews.length)
    }
  }).catch(() => 0)
function read<T>(store: Store, key?: string) {
  return useDB<T>([store], false, (tx, done) => {
    const obj = tx.objectStore(store),
      r = key === undefined ? obj.getAll() : obj.get(key)
    r.onsuccess = () => done(r.result)
  })
}
async function put(store: Store, key: string, value: unknown) {
  return useDB<void>([store], true, (tx, done) => {
    tx.objectStore(store).put(value, key)
    done()
  })
}
// Playback caches share the device namespace and deletion scope of a project,
// but are not sources. Archives and project saves enumerate only doc.sources.
export const previewFile = (id: string, source: string) =>
  rebuildable<import('../video/proxyData').PreviewVideo>(id + ':proxy:' + source)
/** What footage search found in a file. It stays on this device. */
export const footageFile = (id: string, source: string) =>
  rebuildable<import('../search/footage').Found>(id + ':found:' + source)
function rebuildable<T>(key: string) {
  return {
    get: () => read<T | undefined>('files', key),
    // Without useDB's retry, which would drop every other preview to fit this one.
    set: (value: T) =>
      transact<void>(['files'], true, (tx, done) => {
        tx.objectStore('files').put(value, key)
        done()
      }),
    remove: () =>
      useDB<void>(['files'], true, (tx, done) => {
        tx.objectStore('files').delete(key)
        done()
      }),
  }
}
export type LocalEntry = {
  id: string
  kind: Workspace
  name: string
  width?: number
  height?: number
  updated: number
  // Device-only write identity. Older entries have only a time and title.
  stamp?: string
}
export async function localList() {
  await migrateDraft()
  return (await read<LocalEntry[]>('index')).sort((a, b) => b.updated - a.updated)
}
// Project folders on this device. They share the row that holds other small
// lists, so an older tab keeps working and simply doesn't show them.
export type LocalFolder = { id: number; title: string; items: string[] }
export const folderList = 'projects:folders'
export const localFolders = async () => (await read<LocalFolder[] | undefined>('handoffs', folderList)) ?? []
/** Change the folders in one step, so two tabs can't undo each other. */
export function changeFolders(change: (list: LocalFolder[]) => LocalFolder[]) {
  return useDB<LocalFolder[]>(['handoffs'], true, (tx, done) => editFolders(tx, change, done))
}
export function editFolders(
  tx: IDBTransaction,
  change: (list: LocalFolder[]) => LocalFolder[],
  done?: (list: LocalFolder[]) => void,
) {
  const store = tx.objectStore('handoffs')
  const request = store.get(folderList)
  request.onsuccess = () => {
    const list = (request.result as LocalFolder[] | undefined) ?? []
    const next = change(list)
    if (next !== list) store.put(next, folderList)
    done?.(next)
  }
}
/** A project is in one folder at most. Folder 0 means none. */
export const fileProjects = (list: LocalFolder[], ids: string[], folder: number) =>
  list.map((f) => {
    const items = f.items.filter((id) => !ids.includes(id))
    return { ...f, items: f.id === folder ? [...items, ...ids] : items }
  })

// Songs saved before recordings had their own rows hold everything in `music`.
// They open as they are and convert on their next save. The new field name
// makes an older build report the song missing, not open it without its audio.
export type SongRecord = { music?: Project; song?: Project; revision: number }
async function readSong(id: string) {
  type Row = { row?: SongRecord; media?: Map<string, StoredMedia | undefined> }
  const { row, media } = await useDB<Row>(['docs', 'files'], false, (tx, done) => {
    const request = tx.objectStore('docs').get(id)
    request.onsuccess = () => {
      const row = request.result as SongRecord | undefined
      done({ row, media: row?.song && readMedia(tx.objectStore('files'), id, row.song) })
    }
  })
  const music = row?.song ? await attach(row.song, media!) : row?.music
  return music && { music, revision: row!.revision }
}
export async function songSource(id: string) {
  if (!validID(id)) throw Error('Choose an available song.')
  if (home.hosted) {
    const response = await fetch('/api/song', {
      method: 'POST',
      headers: { 'X-Forma': 'studio', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    if (!response.ok) throw Error('Song unavailable. Check your access or open the original.')
    const { decodePacket } = await import('../syncPacket')
    return decodePacket(await response.text()) as { updated: number; music: Project }
  }
  const [entry, row] = await Promise.all([read<LocalEntry>('index', id), readSong(id)])
  if (!row || entry?.kind !== 'studio') throw Error('Song not found on this device.')
  if (unreadable(row.music))
    throw Error('Some recordings in this song are unreadable. Open the song to check it.')
  return { updated: entry.updated, music: row.music }
}
export const deviceURL = (id: string) => '/?studio#song=' + id

// The original single-song slot is imported at most once. Retain the old
// database for users who still use an older build in another tab.
async function migrateDraft() {
  if (home.hosted || (await read('handoffs', 'music-migrated'))) return
  const { persist } = await import('../utils')
  const music = await persist<Project>('local')
  await useDB<void>(['handoffs', 'index', 'docs'], true, (tx, done) => {
    const flags = tx.objectStore('handoffs')
    const check = flags.get('music-migrated')
    check.onsuccess = () => {
      if (!check.result) {
        if (music?.tracks?.length) {
          const id = nano()
          tx.objectStore('index').put({ id, name: music.name, kind: 'studio', updated: Date.now() }, id)
          tx.objectStore('docs').put({ music, revision: 1 }, id)
        }
        flags.put(true, 'music-migrated')
      }
      done()
    }
  })
}
export class DeviceSong {
  id = nano()
  private revision = 0
  private queue = Promise.resolve()
  private stored?: Project
  forked = false
  /**
   * The folder a new song joins when it is first saved, and whether an editor
   * has it open, which keeps a backup from replacing it meanwhile.
   */
  constructor(
    private readonly folder = 0,
    private readonly editing = false,
  ) {}
  private held?: { id: string; release: Promise<() => void> }
  private async hold() {
    if (!this.editing || this.held?.id === this.id) return
    this.close()
    this.held = { id: this.id, release: holdOpen(this.id) }
    await this.held.release
  }
  /** The editor has moved on to another song. */
  close() {
    void this.held?.release.then((release) => release())
    this.held = undefined
  }
  async open(id?: string | null) {
    if (home.hosted) return
    await migrateDraft()
    if (!id) id = (await localList()).find((a) => a.kind === 'studio')?.id
    if (!id) return
    if (!validID(id)) throw Error('The local song link is incomplete.')
    this.id = id
    await this.hold()
    const row = await readSong(id)
    if (!row) throw Error('Song missing. Open the song on the device where you saved it.')
    this.revision = row.revision
    this.stored = row.music
    return row.music
  }
  save(music: Project) {
    const result = this.queue.then(async () => {
      if (home.hosted || this.stored === music) return
      const saved = await writeSong(music, (song, _, storeMedia) =>
        useDB<{ id: string; revision: number }>(['docs', 'index', 'files', 'handoffs'], true, (tx, done) => {
          const docs = tx.objectStore('docs')
          const check = docs.get(this.id)
          check.onsuccess = () => {
            const same = ((check.result as SongRecord)?.revision || 0) === this.revision
            // Another tab edited or deleted this song. Keep its work and save this
            // editor's competing changes as a separate project.
            const id = same ? this.id : nano()
            const revision = same ? this.revision + 1 : 1
            storeMedia(tx.objectStore('files'), id, new Set(), () => {
              docs.put({ song, revision } satisfies SongRecord, id)
              tx.objectStore('index').put(
                { id, name: music.name, kind: 'studio', updated: Date.now(), stamp: nano() },
                id,
              )
              if (!same)
                // The second copy stays beside the first.
                editFolders(tx, (list) => {
                  const home = list.find((f) => f.items.includes(this.id))
                  return home ? fileProjects(list, [id], home.id) : list
                })
              else if (this.folder && revision === 1)
                editFolders(tx, (list) => fileProjects(list, [id], this.folder))
              done({ revision, id })
            })
          }
        }),
      )
      this.forked ||= this.id !== saved.id
      this.id = saved.id
      this.revision = saved.revision
      this.stored = music
      void this.hold()
      projectSaved()
    })
    this.queue = result.catch(() => {})
    return result
  }
}
export const savePreview = (id: string, file: Blob) => put('files', id + ':cover', file)
export const localPreview = (id: string) => read<Blob | undefined>('files', id + ':cover')
export async function localDelete(expected: LocalEntry) {
  const { id } = expected
  if (!validID(id)) throw Error('This project id is incomplete.')
  const result = await useDB<'deleted' | 'changed' | 'missing'>(
    ['docs', 'versions', 'index', 'files', 'handoffs'],
    true,
    (tx, done) => {
      // The library may have been open for hours. Recheck the exact entry the
      // user confirmed in the same write transaction that removes its files.
      const check = tx.objectStore('index').get(id)
      check.onsuccess = () => {
        const row = check.result as LocalEntry | undefined
        if (!row) return done('missing')
        if (
          row.stamp !== expected.stamp ||
          row.updated !== expected.updated ||
          row.name !== expected.name ||
          row.kind !== expected.kind
        )
          return done('changed')
        tx.objectStore('files').delete(IDBKeyRange.bound(id + ':', id + ':\uffff'))
        for (const key of ['docs', 'versions', 'index']) tx.objectStore(key).delete(id)
        tx.objectStore('versions').delete(autoKey(id))
        editFolders(tx, (list) =>
          list.some((f) => f.items.includes(id)) ? fileProjects(list, [id], 0) : list,
        )
        // Tell other devices only about deletions made on purpose.
        const handoffs = tx.objectStore('handoffs')
        const shared = handoffs.get(syncKey(id))
        shared.onsuccess = () => {
          if (shared.result)
            handoffs.put({ ...shared.result, deleted: Date.now(), told: false, key: undefined }, syncKey(id))
        }
        done('deleted')
      }
    },
  )
  if (result === 'deleted') projectSaved()
  return result
}
export async function toShelf(
  blob: Blob,
  name: string,
  app: Workspace,
  bpm?: number,
  thumb?: string,
  credit = creditOf(blob),
) {
  const id = nano()
  const item: ShelfItem = {
    id,
    name,
    app,
    mime: blob.type,
    created: Date.now(),
    bytes: blob.size,
    thumb,
    credit,
    bpm,
  }
  await useDB<void>(['files', 'shelf'], true, (tx, done) => {
    tx.objectStore('files').put(blob, id)
    tx.objectStore('shelf').put(item, id)
    done()
  })
  return item
}
export async function shelfList() {
  return (await read<ShelfItem[]>('shelf')).sort((a, b) => b.created - a.created)
}
export async function shelfFile(id: string) {
  const [blob, meta] = await Promise.all([read<Blob>('files', id), read<ShelfItem>('shelf', id)])
  if (!blob || !meta) throw Error('This item is no longer on this device.')
  return attachCredit(new File([blob], meta.name, { type: meta.mime }), meta.credit)
}
export async function setShelfCredit(id: string, credit: Credit, expected?: Credit) {
  const saved = await useDB<boolean>(['shelf'], true, (tx, done) => {
    const store = tx.objectStore('shelf')
    const r = store.get(id)
    r.onsuccess = () => {
      const entry: ShelfItem | undefined = r.result
      if (!entry || JSON.stringify(entry.credit) !== JSON.stringify(expected)) return done(false)
      store.put({ ...entry, credit }, id)
      done(true)
    }
  })
  if (!saved) throw Error('The shelf item changed. Refresh and check the current credits.')
}
export async function forgetShelf(id: string) {
  return useDB<void>(['files', 'shelf'], true, (tx, done) => {
    for (const key of ['files', 'shelf']) tx.objectStore(key).delete(id)
    done()
  })
}
export type Handoff = {
  sourceVideo?: import('../model').VideoRef
  story?: import('./shotPlan').ShotPlan
  files: string[]
  /** Files the shelf cannot hold, such as MIDI or a Photoshop file. */
  loose?: File[]
  /** The folders that loose files were dropped in, by position in `loose`. */
  folders?: Record<number, string>
  name: string
  seconds?: number
  bpm?: number
  fps?: number
  cues?: { name: string; color: string; at: number }[]
  design?: 'release' | 'cover' | 'score' | 'plain' | 'meme'
  videoOffset?: number
  /** The project folder this work comes from. What is made from it belongs there too. */
  folder?: number
  /** Shown once the files are in, such as which others could not be opened. */
  notice?: string
  /** Projects that some of the files are renders of, by position in `files`. */
  links?: Record<number, import('./model').Reference>
}
export async function linkPicture(key: string, fileId: string) {
  await put('handoffs', 'picture:' + key, fileId)
}
export const linkedPicture = (key: string) => read<string | undefined>('handoffs', 'picture:' + key)
export type Transfer = Awaited<ReturnType<typeof receive>>
export async function transferURL(app: Workspace, data: Handoff, into?: string) {
  const id = nano()
  const { folderHere } = await import('./projectFolders')
  data = { ...data, folder: data.folder ?? (await folderHere()) }
  await put('handoffs', id, data)
  // With a project named, the files join it instead of starting a new one.
  return '/?' + app + '&transfer=' + id + (into ? '#' + app + '=' + into : data.folder ? '&folder=' + data.folder : '')
}
export async function sendTo(app: Workspace, data: Handoff, into?: string) {
  location.assign(await transferURL(app, data, into))
}
/** Loose files exist only in the handoff. Free them once they are in a project. */
export async function finishTransfer(id: string, data: Pick<Handoff, 'loose'>) {
  if (data.loose?.length)
    await useDB<void>(['handoffs'], true, (tx, done) => {
      tx.objectStore('handoffs').delete(id)
      done()
    }).catch(() => {})
}
export async function receive(id: string) {
  if (!validID(id)) throw Error('This link is incomplete. Send the file again from the other workspace.')
  const data = await read<Handoff>('handoffs', id)
  if (!data) throw Error('These files were already opened, or were sent on another device. Look for them in the media shelf or Studio home.')
  return { ...data, ids: data.files, files: [...(await Promise.all(data.files.map(shelfFile))), ...(data.loose || [])] }
}
type Result = { revision: number; doc?: Doc; conflict?: boolean }
export class AccessLost extends Error {}
async function api<T>(data: object): Promise<T> {
  const r = await fetch('/api/docs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forma': 'studio' },
    body: JSON.stringify(data),
  })
  if (r.status === 403 || r.status === 401) throw new AccessLost('Sign in again or request access.')
  if (!r.ok) {
    const info = await r.json().catch(() => ({}))
    throw Error(info.error || 'Forma couldn’t reach the server. Try again, or use Download project to keep a copy.')
  }
  return r.json()
}
export async function load(id: string, rev = -1): Promise<Result> {
  if (home.hosted) return api({ id, action: 'load', revision: rev })
  const row = await read<Saved>('docs', id)
  if (!row) throw Error('Project not found on this device.')
  return rev === row.revision ? { revision: rev } : row
}
export async function save(
  id: string,
  revision: number,
  doc: Doc,
  folder: number,
  imports?: Record<string, string>,
): Promise<Result> {
  if (home.hosted) return api({ id, action: 'save', doc, folder, revision, imports })
  const filing = folder && !revision
  const result = await useDB<Result>(filing ? ['docs', 'index', 'handoffs'] : ['docs', 'index'], true, (tx, done) => {
    const store = tx.objectStore('docs'),
      get = store.get(id)
    get.onsuccess = () => {
      const row = get.result as Saved | undefined
      if ((row?.revision ?? 0) !== revision) {
        if (!row) {
          tx.abort()
          return
        }
        done({ ...row, conflict: true })
        return
      }
      const updated = Date.now()
      const { width, height, name, kind } = doc
      store.put({ doc, id, revision: revision + 1, updated }, id)
      tx.objectStore('index').put({ id, updated, kind, name, width, height, stamp: nano() }, id)
      if (filing) editFolders(tx, (list) => fileProjects(list, [id], folder))
      done({ revision: revision + 1 })
    }
  })
  if (!result.conflict) projectSaved()
  return result
}
export type LocalVersion = Version & { doc: Doc }

// Keep autos in a separate key: an older tab pruning its 20 named rows
// cannot rotate an automatic checkpoint into or out of named history.
export const autoKey = (id: string) => id + ':automatic'
export async function automaticVersion(id: string, revision: number, interval: number) {
  if (home.hosted || !revision || interval <= 0) return
  return useDB<boolean>(['docs', 'index', 'versions'], true, (tx, done) => {
    const index = tx.objectStore('index')
    const history = tx.objectStore('versions')
    const entry = index.get(id)
    const current = tx.objectStore('docs').get(id)
    const request = history.get(autoKey(id))
    request.onsuccess = () => {
      const saved = current.result as Saved | undefined
      if (!entry.result || !saved || saved.revision !== revision) return done(false)
      const previous = (request.result ?? []) as LocalVersion[]
      const latest = previous[0]
      const created = Date.now()
      if (
        latest &&
        (latest.automatic === revision || (created >= latest.created && created - latest.created < interval))
      )
        return done(latest.automatic === revision)
      const row: LocalVersion = {
        title: 'Automatic · ' + saved.doc.name,
        seq: Math.max(created, (latest?.seq ?? 0) + 1),
        checkpointId: nano(),
        author: 'Local',
        created,
        doc: saved.doc,
        automatic: revision,
      }
      history.put([row, ...previous.slice(0, 4)], autoKey(id))
      // History is part of the deletion confirmation, not the media revision.
      index.put({ ...entry.result, stamp: nano() }, id)
      done(true)
    }
  })
}

async function localVersions(id: string, title?: string) {
  // Serialize concurrent snapshots. Browsing history only needs the versions
  // store, but may have to give legacy checkpoints stable identities.
  const stores = title ? ['versions', 'docs', 'index'] : ['versions']
  const list = await useDB<LocalVersion[] | null>(stores, true, (tx, done) => {
    const versions = tx.objectStore('versions')
    const project = title ? tx.objectStore('docs').get(id) : undefined
    const entry = title ? tx.objectStore('index').get(id) : undefined
    const history = versions.get(id)
    history.onsuccess = () => {
      const rows: LocalVersion[] = history.result ?? []
      let changed = false
      // Persist identities before displaying any rows. A pre-upgrade tab
      // might later trim a row or write an old copy without these identities;
      // a pending restore must then fail, never switch to the same timestamp.
      let latest = 0
      for (let i = rows.length - 1; i >= 0; i--) {
        const v = rows[i]
        if (!v.checkpointId || v.seq <= latest) {
          v.checkpointId ??= nano()
          v.seq = Math.max(v.seq, latest + 1)
          changed = true
        }
        latest = v.seq
      }
      if (title) {
        const doc = (project?.result as Saved | undefined)?.doc
        if (!doc || !entry?.result) return done(null)
        const created = Date.now()
        const seq = Math.max(created, latest + 1)
        rows.unshift({ seq, checkpointId: nano(), author: 'Local', title, created, doc })
        rows.splice(20)
        // Do not advance the linked media revision: the render has not changed.
        tx.objectStore('index').put({ ...entry.result, stamp: nano() }, id)
        changed = true
      }
      if (changed) versions.put(rows, id)
      done(rows)
    }
  })
  if (!list) throw Error('Save the project first.')
  if (title) projectSaved()
  return list
}

export async function versions(id: string, title?: string): Promise<Version[]> {
  if (home.hosted) return api({ action: title ? 'snapshot' : 'versions', id, title })
  const list = await localVersions(id, title)
  const auto = await read<LocalVersion[]>('versions', autoKey(id))
  return [...list, ...(auto ?? [])].sort((a, b) => b.created - a.created).map(({ doc, ...v }) => v)
}
export async function readVersion(
  id: string,
  { seq, checkpointId, automatic }: Version,
): Promise<Doc | undefined> {
  if (home.hosted) return api({ id, seq, action: 'readVersion' })
  const history = await read<LocalVersion[]>('versions', automatic ? autoKey(id) : id)
  if (!checkpointId) return
  return history?.find((v) => v.checkpointId === checkpointId)?.doc
}
export async function upload(
  src: Pick<Stored, 'id' | 'mime' | 'name'>,
  file: Blob,
  onProgress: (n: number) => void,
  signal?: AbortSignal,
) {
  let offset = 0,
    retries = 0
  while (offset < file.size) {
    const chunk = file.slice(offset, offset + 4 * 1024 * 1024)
    const res = await fetch('/api/files/' + src.id, {
      method: 'POST',
      headers: {
        'X-Forma': 'studio',
        'X-File-Size': String(file.size),
        'X-File-Offset': String(offset),
        'X-File-Mime': src.mime,
      },
      body: chunk,
      signal,
    })
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new AccessLost()
      const message = await res.json().catch(() => ({}))
      throw Error(message.error || 'Upload failed for ' + src.name + '. Retry the save.')
    }
    const next = Number((await res.json()).received)
    if (!Number.isSafeInteger(next) || (next <= offset && ++retries > 2))
      throw Error('Upload stalled. Retry the save.')
    offset = next
    onProgress(next)
  }
}

export class Files {
  // Temporary source addresses only last until the first successful save.
  // They are absent from archives and from the document shared with peers.
  private origins = new Map<string, string>()
  async borrow(sources: Stored[], from: string, signal: AbortSignal) {
    if (home.hosted) {
      for (const src of sources) if (!src.builtin) this.origins.set(src.id, from)
      return
    }
    const original = new Files(from)
    try {
      for (const src of sources) {
        signal.throwIfAborted()
        if (!src.builtin) this.add(src, await original.blob(src))
      }
    } finally {
      original.dispose()
    }
  }
  imports(sources: Stored[]) {
    if (!this.origins.size) return undefined
    return Object.fromEntries(
      sources.filter((s) => this.origins.has(s.id)).map((s) => [s.id, this.origins.get(s.id)!]),
    )
  }
  attached(sources: Stored[]) {
    for (const src of sources) this.origins.delete(src.id)
  }
  private blobs = new Map<string, Blob>()
  private urls = new Map<string, string>()
  private uploaded = new Set<string>()
  private disposed = false
  constructor(readonly id: string) {}
  add(src: Stored, blob: Blob) {
    this.blobs.set(src.id, blob)
  }
  discard(id: string) {
    const url = this.urls.get(id)
    if (url) URL.revokeObjectURL(url)
    this.urls.delete(id)
    this.blobs.delete(id)
  }
  async url(src: Stored) {
    if (src.builtin) return builtins[src.builtin]
    const cached = this.urls.get(src.id)
    if (cached) return cached
    if (!this.blobs.has(src.id) && home.hosted)
      return '/api/files/' + (this.origins.get(src.id) || this.id) + '/' + src.id
    const file = await this.blob(src)
    if (this.disposed) throw Error('Project closed')
    const again = this.urls.get(src.id)
    if (again) return again
    const url = URL.createObjectURL(file)
    this.urls.set(src.id, url)
    return url
  }
  async blob(src: Stored): Promise<Blob> {
    if (this.blobs.has(src.id)) return this.blobs.get(src.id)!
    if (src.builtin || home.hosted) {
      const r = await fetch(
        src.builtin
          ? builtins[src.builtin]
          : '/api/files/' + (this.origins.get(src.id) || this.id) + '/' + src.id,
      )
      if (!r.ok) throw Error('Could not load ' + src.name)
      return r.blob()
    }
    const blob = await read<Blob>('files', this.id + ':' + src.id)
    if (!blob) throw Error('A media file is missing. Open a downloaded copy of this project to get it back.')
    return blob
  }
  async persist(sources: Stored[], progress: (p: number) => void) {
    const pending = sources.filter((s) => !s.builtin && this.blobs.has(s.id) && !this.uploaded.has(s.id))
    const size = pending.reduce((n, s) => n + s.bytes, 0)
    let done = 0
    for (const src of pending) {
      const file = this.blobs.get(src.id)!
      if (home.hosted) await upload(src, file, (n) => progress((done + n) / size))
      else await put('files', this.id + ':' + src.id, file)
      this.uploaded.add(src.id)
      done += file.size
      progress(done / size)
    }
  }
  dispose() {
    this.disposed = true
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.blobs.clear()
    this.urls.clear()
  }
}

export async function archive(doc: Doc, files: Pick<Files, 'blob'>) {
  const data: Record<string, Uint8Array> = {}
  const copy = { ...doc, sources: [...doc.sources] }
  let size = 0
  for (const [i, src] of doc.sources.entries()) {
    const file = await files.blob(src)
    size += file.size
    if (size > 512 * 1024 * 1024) throw Error('Portable archives support up to 512 MB of source media.')
    data['media/' + src.id] = new Uint8Array(await file.arrayBuffer())
    copy.sources[i] = { ...src, bytes: file.size, builtin: undefined, project: undefined }
  }
  for (const face of doc.fonts ?? []) {
    const file = await files.blob(face)
    size += file.size
    if (size > 512 * 1024 * 1024) throw Error('Portable archives support up to 512 MB of source media.')
    data['media/' + face.id] = new Uint8Array(await file.arrayBuffer())
  }
  const credits = creditsFile(copy.sources)
  if (credits) data['CREDITS.txt'] = strToU8(credits)
  data['project.json'] = strToU8(JSON.stringify(copy))
  return new Blob([zipSync(data, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
export async function unarchive(file: File, files: Pick<Files, 'add'>) {
  if (file.size > 528 * 1024 * 1024) throw Error('This project file is over 528 MB, which is more than Forma can open at once.')
  let bytes = 0
  const bundle = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (x) => {
      if (x.name !== 'project.json' && !/^media\/[0-9a-f]{32}$/.test(x.name)) return false
      bytes += x.originalSize
      if (bytes > 528 * 1024 * 1024 || (x.name === 'project.json' && x.originalSize > 12 * 1024 * 1024))
        throw Error('This project holds over 528 MB of media, which is more than Forma can open at once.')
      return true
    },
  })
  if (!bundle['project.json']) throw Error('This isn’t a Forma project. Choose a file you saved with Download project.')
  const doc = docSchema.parse(JSON.parse(strFromU8(bundle['project.json'])))
  const ids = new Map<string, string>()
  for (const src of doc.sources) {
    if (!validID(src.id) || !bundle['media/' + src.id] || bundle['media/' + src.id].length !== src.bytes)
      throw Error('Some media is missing from this project file. Try another copy, or download the project again.')
    const id = nano()
    ids.set(src.id, id)
    const blob = new Blob([bundle['media/' + src.id] as Uint8Array<ArrayBuffer>], { type: src.mime })
    src.id = id
    delete src.builtin
    files.add(src, blob)
  }
  // Text still opens without its font, so a damaged one never blocks a project.
  doc.fonts = doc.fonts?.flatMap((face) => {
    const bytes = bundle['media/' + face.id]
    if (bytes?.length !== face.bytes) return []
    const copy = { ...face, id: nano() }
    files.add(copy, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: face.mime }))
    return [copy]
  })
  for (const x of allItems(doc.items)) {
    if (x.source) x.source = ids.get(x.source)
    if (x.maskSource) x.maskSource = ids.get(x.maskSource)
    for (const m of x.windows || []) if (m.matte) m.matte = ids.get(m.matte)
    if (x.develop) x.develop.negative = ids.get(x.develop.negative)!
  }
  return doc
}

export type SavedLook = { id: string; name: string; grade: import('./model').Grade }
export async function savedLooks() {
  return (await read<SavedLook[]>('handoffs', 'color:looks')) || []
}
export async function changeLook(id: string, entry?: SavedLook) {
  return useDB<SavedLook[]>(['handoffs'], true, (tx, done) => {
    const store = tx.objectStore('handoffs'),
      req = store.get('color:looks')
    req.onsuccess = () => {
      const list: SavedLook[] = (req.result || []).filter((v: SavedLook) => v.id !== id)
      if (entry) list.unshift(entry)
      store.put(list, 'color:looks')
      done(list)
    }
  })
}

// Renders that a live link has replaced. They wait a day before they are
// deleted, so that another tab or a slow save can still use them.
type Retired = { project: string; source: string; at: number }
const retiredRow = 'links:retired'
export async function retire(project: string, source: string) {
  return useDB<void>(['handoffs'], true, (tx, done) => {
    const store = tx.objectStore('handoffs')
    const rows = store.get(retiredRow)
    rows.onsuccess = () => {
      store.put([...((rows.result ?? []) as Retired[]), { project, source, at: Date.now() }], retiredRow)
      done()
    }
  })
}
/** Free the replaced renders of a project that nothing uses any more. */
export async function sweep(project: string, current: () => Doc, age = 86400000) {
  const due = ((await read<Retired[] | undefined>('handoffs', retiredRow)) ?? []).filter(
    (r) => r.project === project && Date.now() - r.at > age,
  )
  if (!due.length) return
  const ids = new Set(due.map((r) => r.source))
  if (home.hosted)
    for (let list = [...ids]; list.length; list = list.slice(500))
      await api({ id: project, action: 'retire', sources: list.slice(0, 500) })
  return useDB<void>(['handoffs', 'files', 'docs', 'versions'], true, (tx, done) => {
    const store = tx.objectStore('handoffs')
    const named = tx.objectStore('versions').get(project)
    const automatic = tx.objectStore('versions').get(autoKey(project))
    const doc = tx.objectStore('docs').get(project)
    const rows = store.get(retiredRow)
    rows.onsuccess = () => {
      // Requests finish in order, so everything above is ready here.
      const kept = [
        current(),
        (doc.result as Saved | undefined)?.doc,
        ...[...(named.result ?? []), ...(automatic.result ?? [])].map((v: LocalVersion) => v.doc),
      ]
      const used = new Set(kept.flatMap((d) => (d ? d.sources.map((s) => s.id) : [])))
      if (!home.hosted)
        for (const id of ids) if (!used.has(id)) tx.objectStore('files').delete(project + ':' + id)
      // A render that an older version still shows is asked about again next time.
      store.put(
        ((rows.result ?? []) as Retired[]).filter(
          (r) => r.project !== project || !ids.has(r.source) || (!home.hosted && used.has(r.source)),
        ),
        retiredRow,
      )
      done()
    }
  })
}

// Fonts someone added for themselves. The rows sit beside the saved looks and
// their files beside other media, so no database upgrade locks out older tabs.
export type LibraryFont = Face & { restricted?: boolean }
export const fontRow = 'fonts:library'
export const fontFile = (id: string) => 'font:' + id
export async function libraryFonts() {
  return useDB<{ face: LibraryFont; blob: Blob }[]>(['handoffs', 'files'], false, (tx, done) => {
    const list = tx.objectStore('handoffs').get(fontRow)
    list.onsuccess = () => {
      const found: { face: LibraryFont; blob: Blob }[] = []
      done(found)
      for (const face of (list.result ?? []) as LibraryFont[]) {
        const file = tx.objectStore('files').get(fontFile(face.id))
        file.onsuccess = () => file.result && found.push({ face, blob: file.result })
      }
    }
  })
}
export async function changeFonts(add: { face: LibraryFont; blob: Blob }[], remove: string[]) {
  return useDB<void>(['handoffs', 'files'], true, (tx, done) => {
    const rows = tx.objectStore('handoffs')
    const files = tx.objectStore('files')
    const list = rows.get(fontRow)
    list.onsuccess = () => {
      const kept = ((list.result ?? []) as LibraryFont[]).filter((face) => !remove.includes(face.id))
      for (const id of remove) files.delete(fontFile(id))
      for (const { face, blob } of add) files.put(blob, fontFile(face.id))
      rows.put([...kept, ...add.map((x) => x.face)], fontRow)
      done()
    }
  })
}

// A release creates several related projects. Publish the index, media
// references and documents in a single transaction. The server validates
// the chosen folder and every source for the signed-in user.
export async function saveCollection(
  entries: { id: string; doc: Doc }[],
  folder: number,
  files: Map<string, Blob>,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
) {
  const rows = entries.map(({ id, doc }) => ({ id, doc: docSchema.parse(doc) }))
  const sources = new Map(
    rows.flatMap((row) =>
      filesOf(row.doc)
        .filter((s) => !s.builtin)
        .map((s) => [s.id, s] as const),
    ),
  )
  let total = 0,
    done = 0
  for (const s of sources.values()) {
    if (files.get(s.id)?.size !== s.bytes) throw Error('Missing source for ' + s.name)
    total += s.bytes
  }
  signal.throwIfAborted()
  if (home.hosted) {
    for (const s of sources.values()) {
      await upload(s, files.get(s.id)!, (n) => onProgress((done + n) / total), signal)
      done += s.bytes
    }
    signal.throwIfAborted()
    await api({ action: 'release', entries: rows, folder })
    return
  }
  const updated = Date.now()
  // References within the new batch should start at the same saved revision.
  for (const { doc } of rows)
    for (const source of doc.sources) {
      const ref = source.project
      if (ref && rows.some((entry) => entry.id === ref.id)) ref.version = updated
    }
  await useDB<void>(['docs', 'index', 'files', 'handoffs'], true, (tx, finish) => {
    for (const { id, doc } of rows) {
      const { kind, name, width, height } = doc
      tx.objectStore('docs').add({ doc, id, revision: 1, updated }, id)
      tx.objectStore('index').add({ id, updated, kind, name, width, height }, id)
      for (const s of filesOf(doc))
        if (!s.builtin) tx.objectStore('files').add(files.get(s.id)!, id + ':' + s.id)
    }
    if (folder)
      editFolders(tx, (list) =>
        fileProjects(
          list,
          rows.map((r) => r.id),
          folder,
        ),
      )
    finish()
  })
}

// Read, apply and replace in a single transaction. Another tab posting on
// the same project can never clobber an in-flight local conversation.
export function deviceReview<T>(
  id: string,
  mutate: (previous: import('../review/model').Note[]) => {
    rows?: import('../review/model').Note[]
    result: T
  },
) {
  if (!validID(id)) throw Error('Open a saved project to leave notes.')
  return useDB<T>(['files'], true, (tx, done) => {
    const store = tx.objectStore('files'),
      key = id + ':review'
    const request = store.get(key)
    request.onsuccess = () => {
      try {
        const next = mutate(request.result || [])
        if (next.rows) store.put(next.rows, key)
        done(next.result)
      } catch {
        tx.abort()
      }
    }
  })
}
