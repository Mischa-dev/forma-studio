import { folderOf } from '../dropped'
import { blank } from '../music'
import { pending } from '../start/pending'
import { finishTransfer, receive, transferURL } from '../suite/storage'

/** Open Music with these stems. */
export async function mixURL(files: File[]) {
  // A folder's name often holds the song's name and speed, and a file alone doesn't carry it to another page.
  const folders = Object.fromEntries(files.flatMap((f, i) => (folderOf.has(f) ? [[i, folderOf.get(f)!]] : [])))
  return (await transferURL('studio', { files: [], loose: files, folders, name: 'My song' })) + '&stems'
}

/** Stems from the front page join an empty song. Otherwise Music would open, and save, its own example first. */
export async function arrive() {
  const params = new URLSearchParams(location.search)
  const id = params.get('transfer')
  if (!id || !params.has('stems')) return
  const sent = await receive(id).catch(() => undefined)
  // After a reload there is nothing left to bring in, and the song opens as usual.
  history.replaceState(null, '', '/?studio')
  if (!sent) return
  for (const [i, folder] of Object.entries(sent.folders || {})) folderOf.set(sent.files[+i], folder)
  pending.stems = sent.files
  pending.song = { project: blank(), folder: 0 }
  await finishTransfer(id, sent)
}
