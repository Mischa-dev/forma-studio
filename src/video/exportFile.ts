import { BufferTarget, StreamTarget, type StreamTargetChunk, type Target } from 'mediabunny'
import { sizeText } from '../suite/model'

// Short movies are put together in memory. Longer ones are written to disk as
// they are encoded, so their size is limited by free space and not by memory.
export const inMemory = 256 * 1024 ** 2
const memoryLimit = 800 * 1024 ** 2
const folder = 'forma-exports'
// Long enough for the browser to finish copying a download.
const keepFor = 30 * 60 * 1000

type Picker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>
const picker = () => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker
// Ask where to save before the work starts. Browsers only allow the question
// right after a click. Returns undefined where the browser cannot ask.
export async function chooseFile(name: string, mime: string) {
  const ask = picker()
  if (!ask) return
  try {
    return await ask.call(window, {
      suggestedName: name,
      types: [{ description: 'Movie', accept: { [mime]: ['.' + name.split('.').at(-1)!] } }],
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    // An embedded page may not open the dialog. The browser's storage works.
    return
  }
}
async function exports() {
  if (typeof FileSystemFileHandle === 'undefined' || !('createWritable' in FileSystemFileHandle.prototype)) return
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true })
  } catch {
    // Private windows can refuse file storage.
    return
  }
}
export async function clearExports() {
  const dir = await exports()
  if (!dir) return
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
    if (!(Date.now() - parseInt(name, 10) < keepFor))
      // A movie still being written in another tab is locked, and stays.
      await dir.removeEntry(name).catch(() => {})
}
export type Destination = {
  target: Target
  disk: boolean
  // The finished movie, or undefined when it is already where the user chose.
  finish: (mime: string) => Promise<Blob | undefined>
  discard: () => Promise<void>
}
// Where the movie goes next. A download can read the working file directly.
// Without either, the movie is kept in the project or on the shelf.
export type SaveTo = 'download' | FileSystemFileHandle
export async function openDestination(bytes: number, to?: SaveTo): Promise<Destination> {
  const chosen = to === 'download' ? undefined : to
  if (!chosen && bytes <= inMemory) return memory()
  let handle = chosen,
    remove = async () => {
      // Not every browser can delete the file it created. Leave it empty then.
      await (chosen as unknown as { remove?: () => Promise<void> })?.remove?.().catch(() => {})
    }
  if (!handle) {
    await clearExports()
    const dir = await exports()
    if (!dir) {
      if (bytes <= memoryLimit) return memory()
      throw Error(
        'This browser can only export movies up to 800 MB. Use Chrome or Edge, select a shorter range or lower the bitrate.',
      )
    }
    const { quota, usage } = await navigator.storage.estimate()
    const free = quota === undefined ? Infinity : quota - (usage || 0)
    if (free < bytes * 1.05)
      throw Error(
        'This movie needs about ' +
          sizeText(bytes) +
          ' and the browser has ' +
          sizeText(Math.max(0, free)) +
          ' free. Clear some space, select a shorter range or lower the bitrate.',
      )
    const name = Date.now() + '-' + crypto.randomUUID()
    handle = await dir.getFileHandle(name, { create: true })
    remove = async () => {
      // The browser can hold on to a file for a moment after its last write.
      for (let n = 0; n < 10; n++) {
        const gone = await dir.removeEntry(name).then(
          () => true,
          (e) => e instanceof DOMException && e.name === 'NotFoundError',
        )
        if (gone) return
        await new Promise((done) => setTimeout(done, 100))
      }
    }
  }
  const file = await handle.createWritable()
  let open = true
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write: (chunk) => file.write(chunk),
      close: async () => {
        // The muxer also closes its file when it is cancelled.
        if (!open) return
        open = false
        await file.close()
      },
    }),
    { chunked: true, chunkSize: 8 * 1024 ** 2 },
  )
  return {
    target,
    disk: true,
    finish: async (mime) => {
      if (chosen) return
      const file = await handle.getFile()
      if (to === 'download') return file.slice(0, file.size, mime)
      // A stored blob still points at the working file and breaks when that
      // is cleared. Copy it into a blob that the browser owns, on disk.
      const own = await new Response(file.stream(), { headers: { 'Content-Type': mime } }).blob()
      await remove()
      return own
    },
    discard: async () => {
      if (open) {
        open = false
        await file.abort().catch(() => {})
      }
      await remove()
    },
  }
  function memory(): Destination {
    const target = new BufferTarget()
    return {
      target,
      disk: false,
      finish: async (mime) => new Blob([target.buffer!], { type: mime }),
      discard: async () => {},
    }
  }
}
