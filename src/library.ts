import { home } from './home'
import { uid, type Project } from './model'
import { attach, mediaKey, readMedia, writeSong, type StoredMedia, type StoredSong } from './songMedia'
import { spaceError } from './space'

export interface Snapshot {
  id: string
  title: string
  project: string
  saved: number
  tracks: number
  automatic?: string
  // Recordings this version uses. Versions share them, so ten checkpoints of
  // a long recording store it once. Versions from before this hold their own.
  media?: string[]
}
const owner = 'versions'
const library = async () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(home.hosted ? 'forma-library-' + home.user : 'forma-library', 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('titles', { keyPath: 'id' })
      open.result.createObjectStore('projects')
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })

async function transaction<T>(
  write: boolean,
  run: (titles: IDBObjectStore, projects: IDBObjectStore) => IDBRequest<T> | void,
) {
  const db = await library()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['titles', 'projects'], write ? 'readwrite' : 'readonly', {
        durability: 'strict',
      })
      const request = run(tx.objectStore('titles'), tx.objectStore('projects'))
      tx.oncomplete = () => resolve(request ? request.result : (undefined as T))
      tx.onabort = () => reject(spaceError(tx.error))
    })
  } finally {
    db.close()
  }
}

// Commit one version, drop the ones it replaces, and clear recordings that no
// remaining version uses, all or nothing.
function write(p: Project, row: Snapshot, replaced: (rows: Snapshot[]) => Snapshot[] = () => []) {
  return writeSong(p, (song, media, storeMedia) =>
    transaction<void>(true, (titles, projects) => {
      const request = titles.getAll()
      request.onsuccess = () => {
        const rows = request.result as Snapshot[]
        const old = new Set(replaced(rows).map((v) => v.id))
        const used = new Set(rows.filter((v) => !old.has(v.id)).flatMap((v) => v.media ?? []))
        storeMedia(projects, owner, used, () => {
          for (const id of old) {
            titles.delete(id)
            projects.delete(id)
          }
          projects.put({ song } satisfies StoredSong, row.id)
          titles.put({ ...row, media })
        })
      }
    }),
  )
}
export function saveVersion(p: Project, title: string) {
  return write(p, { id: uid(), title, project: p.name, saved: Date.now(), tracks: p.tracks.length })
}
export function deleteVersion(id: string) {
  return transaction<void>(true, (titles, projects) => {
    const request = titles.getAll()
    request.onsuccess = () => {
      const rows = request.result as Snapshot[]
      const used = new Set(rows.filter((v) => v.id !== id).flatMap((v) => v.media ?? []))
      for (const media of rows.find((v) => v.id === id)?.media ?? [])
        if (!used.has(media)) projects.delete(mediaKey(owner, media))
      projects.delete(id)
      titles.delete(id)
    }
  })
}
export async function listVersions(): Promise<Snapshot[]> {
  return (await transaction(false, (titles) => titles.getAll())).sort((a, b) => b.saved - a.saved)
}
export async function restoreVersion(id: string): Promise<Project | undefined> {
  let saved: Project | StoredSong | undefined
  let media: Map<string, StoredMedia | undefined> | undefined
  await transaction<void>(false, (_, projects) => {
    const request = projects.get(id)
    request.onsuccess = () => {
      saved = request.result
      if (saved && 'song' in saved) media = readMedia(projects, owner, saved.song)
    }
  })
  return saved && 'song' in saved ? attach(saved.song, media!) : saved
}

// Automatic versions rotate. Explicit snapshots never do.
export function checkpoint(p: Project, slot: string) {
  const row: Snapshot = {
    id: uid(),
    project: p.name,
    title: 'Automatic · ' + p.name,
    saved: Date.now(),
    tracks: p.tracks.length,
    automatic: slot,
  }
  return write(p, row, (rows) =>
    rows
      .filter((v) => v.automatic === slot)
      .sort((a, b) => b.saved - a.saved)
      .slice(4),
  )
}
