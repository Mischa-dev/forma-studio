import { blank } from '../music'
import { pending } from '../start/pending'
import { finishTransfer, receive, transferURL } from '../suite/storage'

/** Open Music with these stems. */
export const mixURL = async (files: File[]) =>
  (await transferURL('studio', { files: [], loose: files, name: 'My song' })) + '&stems'

/** Stems from the front page join an empty song. Otherwise Music would open, and save, its own example first. */
export async function arrive() {
  const params = new URLSearchParams(location.search)
  const id = params.get('transfer')
  if (!id || !params.has('stems')) return
  const sent = await receive(id).catch(() => undefined)
  // After a reload there is nothing left to bring in, and the song opens as usual.
  history.replaceState(null, '', '/?studio')
  if (!sent) return
  pending.stems = sent.files
  pending.song = { project: blank(), folder: 0 }
  await finishTransfer(id, sent)
}
