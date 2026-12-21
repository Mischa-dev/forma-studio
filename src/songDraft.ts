import type { Project } from './model'
import { attach, readMedia, writeSong, type StoredMedia, type StoredSong } from './songMedia'
import { spaceError } from './space'

// The signed-in user's one unshared song. Drafts from before recordings were
// stored separately are plain projects, and convert on their next save.
async function sessions<T>(write: boolean, fn: (store: IDBObjectStore, done: (value: T) => void) => void) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('forma', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('sessions')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('sessions', write ? 'readwrite' : 'readonly', { durability: 'strict' })
      let result: T
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(spaceError(tx.error))
      fn(tx.objectStore('sessions'), (value) => (result = value))
    })
  } finally {
    db.close()
  }
}

export async function openDraft(key: string): Promise<Project | undefined> {
  type Row = { value?: Project | StoredSong; media?: Map<string, StoredMedia | undefined> }
  const { value, media } = await sessions<Row>(false, (store, done) => {
    const request = store.get(key)
    request.onsuccess = () => {
      const value = request.result as Project | StoredSong | undefined
      done({ value, media: value && 'song' in value ? readMedia(store, key, value.song) : undefined })
    }
  })
  return value && 'song' in value ? attach(value.song, media!) : value
}
export const saveDraft = (key: string, project: Project) =>
  writeSong(project, (song, _, storeMedia) =>
    sessions<void>(true, (store) =>
      storeMedia(store, key, new Set(), () => store.put({ song } satisfies StoredSong, key)),
    ),
  )
