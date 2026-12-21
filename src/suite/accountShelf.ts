import { creditOf, attachCredit } from './credit'
import { home, request } from '../home'
import { partner, type FolderInfo } from '../Access'
import { nano, type Workspace, mediaMimes } from './model'
import { mimeOf } from './media'
import { upload, type ShelfItem, shelfFile, toShelf } from './storage'

export type Entry = ShelfItem & { owner?: string; folder?: number; pinned?: number }
export type AccountShelf = { items: Entry[]; folders: FolderInfo[] }
export const accountURL = (entry: Entry) => '/api/files/shelf/' + entry.id
export const accountList = (patch?: object) => request('shelf', patch) as Promise<AccountShelf>

export function shareCheck(folder: FolderInfo | undefined, count: number) {
  const other = partner(folder)
  return (
    !other ||
    window.confirm(
      'Share ' +
        (count === 1 ? 'this file' : count + ' files') +
        ' with ' +
        other +
        ' in “' +
        folder?.title +
        '”? They can read the credits, download and reuse the media in their own projects.',
    )
  )
}
export async function addFile(
  file: File,
  app: Workspace | undefined,
  folder: FolderInfo | undefined,
  signal: AbortSignal,
  progress: (n: number) => void,
  existing?: ShelfItem,
) {
  if (!home.hosted || !home.user) throw Error('Sign in to save to an account.')
  const mime = mimeOf(file),
    bytes = file.size
  if (!mime || !mediaMimes.has(mime)) throw Error('The shelf holds sounds, videos and pictures. Choose one of those.')
  if (!bytes || bytes > 2147483648) throw Error('Each file must be between 1 byte and 2 GB.')
  const entry = { id: existing?.id || nano(), name: file.name.trim().slice(0, 256) || 'Untitled', mime }
  await upload(entry, file, (n) => progress(n / bytes), signal)
  signal.throwIfAborted()
  const source =
    existing?.app ||
    app ||
    (mime.startsWith('image/') ? 'photo' : mime.startsWith('audio/') ? 'studio' : 'video')
  const data = await accountList({
    id: entry.id,
    name: entry.name,
    app: source,
    action: 'add',
    bpm: existing?.bpm,
    credit: existing?.credit ?? creditOf(file),
    folder: folder?.id || 0,
    peer: partner(folder),
  })
  return { data, id: entry.id }
}
export async function fetchEntry(entry: Entry, signal?: AbortSignal) {
  if (!entry.owner) return shelfFile(entry.id)
  const res = await fetch(accountURL(entry), { signal, cache: 'no-store' })
  if (!res.ok) throw Error('This shelf file can’t be opened. It may have been removed or is no longer shared with you.')
  const blob = await res.blob()
  if (blob.size !== entry.bytes) throw Error('Incomplete media download. Try again.')
  return attachCredit(new File([blob], entry.name, { type: entry.mime }), entry.credit)
}
// Transfers and music picture links point to device-local shelf IDs. Copy
// explicitly chosen account files so later revocation cannot break a saved edit.
export async function localCopy(entry: Entry, file: File) {
  if (!entry.owner) return entry
  return toShelf(file, entry.name, entry.app, entry.bpm || undefined)
}
