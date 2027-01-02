import { AsyncUnzipInflate, Unzip, UnzipPassThrough } from 'fflate'

const wanted = /\.(wav|wave|mp3|m4a|mp4|aac|flac|oga|ogg|opus|aiff?|caf|midi?)$/i
/** Far more than a long song needs, and little enough for a browser to hold. */
const most = 3 * 1024 ** 3

/** The sounds and MIDI files in a ZIP. Anything else in it is left out. */
export async function unpackSounds(zip: File, progress?: (text: string) => void): Promise<File[]> {
  const found: Promise<File>[] = []
  let size = 0
  const unzip = new Unzip((entry) => {
    const name = entry.name.split(/[\\/]/).pop()!
    // Macs add a hidden twin of every file.
    if (!wanted.test(name) || name.startsWith('.') || /(^|\/)__MACOSX\//.test(entry.name)) return
    if (found.length >= 256) throw Error('This ZIP has more than 256 sounds. Open it and drop in the ones you need.')
    found.push(
      new Promise((resolve, reject) => {
        const parts: Blob[] = []
        entry.ondata = (error, data, final) => {
          if (error) return reject(Error('“' + name + '” in this ZIP is damaged. Download it again.'))
          size += data.length
          if (size > most) {
            entry.terminate()
            return reject(Error('This ZIP is too large. Open it and drop in the files from inside.'))
          }
          if (data.length) parts.push(new Blob([data as Uint8Array<ArrayBuffer>]))
          if (final) resolve(new File(parts, name, { lastModified: zip.lastModified }))
        }
        entry.start()
      }),
    )
  })
  unzip.register(UnzipPassThrough)
  unzip.register(AsyncUnzipInflate)
  const reader = zip.stream().getReader()
  let read = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      unzip.push(value ?? new Uint8Array(0), done)
      if (done) break
      read += value.length
      progress?.('Opening the ZIP ' + Math.round((read / zip.size) * 100) + '%')
    }
  } catch (e) {
    for (const f of found) f.catch(() => {})
    throw e instanceof Error && /^This ZIP/.test(e.message)
      ? e
      : Error('This ZIP is damaged or only partly downloaded. Download it again.')
  }
  const files = await Promise.all(found)
  if (!files.length) throw Error('This ZIP has no sounds that Forma can open.')
  return files
}
