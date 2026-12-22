// The small part of backup that every page needs. The rest loads only once a
// backup folder is connected.

/** Where a project's place in the backup is kept, beside the project. */
export const syncKey = (id: string) => 'sync:' + id
export const openLock = (id: string) => 'forma-open-' + id
/** Held by every open editor, because editors keep small lists in memory. */
export const editorLock = 'forma-editor'

/** Hold a project open in this tab, so that a backup won't replace it. */
export function holdOpen(id: string, name = openLock(id)): Promise<() => void> {
  if (!navigator.locks) return Promise.resolve(() => {})
  return new Promise((resolve) => {
    navigator.locks
      .request(name, { mode: 'shared' }, () => new Promise<void>((release) => resolve(release)))
      .catch(() => resolve(() => {}))
  })
}
export const savedEvent = 'forma:saved'
export const projectSaved = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(savedEvent))
}
