import { home } from './home'
import { uid, type Project } from './model'

export interface Snapshot {
  id: string
  title: string
  project: string
  saved: number
  tracks: number
  automatic?: string
}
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
  run: (titles: IDBObjectStore, projects: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await library()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['titles', 'projects'], write ? 'readwrite' : 'readonly')
      const request = run(tx.objectStore('titles'), tx.objectStore('projects'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export function saveVersion(p: Project, title: string) {
  const row: Snapshot = { id: uid(), title, project: p.name, saved: Date.now(), tracks: p.tracks.length }
  return transaction(true, (titles, projects) => {
    projects.put(p, row.id)
    return titles.put(row)
  })
}
export function deleteVersion(id: string) {
  return transaction(true, (titles, projects) => {
    projects.delete(id)
    return titles.delete(id)
  })
}
export async function listVersions(): Promise<Snapshot[]> {
  return (await transaction(false, (titles) => titles.getAll())).sort((a, b) => b.saved - a.saved)
}
export function restoreVersion(id: string): Promise<Project> {
  return transaction(false, (_, projects) => projects.get(id))
}

// Prune automatic versions in the same transaction. Explicit snapshots are never rotated.
export function checkpoint(p: Project, slot: string) {
  const row: Snapshot = {
    id: uid(),
    project: p.name,
    title: 'Automatic · ' + p.name,
    saved: Date.now(),
    tracks: p.tracks.length,
    automatic: slot,
  }
  return transaction(true, (titles, projects) => {
    const existing = titles.getAll()
    existing.onsuccess = () => {
      const older = (existing.result as Snapshot[])
        .filter((v) => v.automatic === slot)
        .sort((a, b) => b.saved - a.saved)
      for (const v of older.slice(4)) {
        titles.delete(v.id)
        projects.delete(v.id)
      }
      projects.put(p, row.id)
      titles.put(row)
    }
    return existing
  })
}
