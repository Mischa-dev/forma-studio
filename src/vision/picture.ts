import workerFile from './picture.worker?worker&url'
import type { Raster } from './fill'

/** Everything here runs on this computer. Pictures are never sent anywhere. */
export type Job =
  | { do: 'subject'; picture: Raster }
  | { do: 'edges'; picture: Raster; mask: Uint8Array; radius: number; loose?: Uint8Array }
  | { do: 'colors'; picture: Raster; mask: Uint8Array }
  | { do: 'fill'; picture: Raster; mask: Uint8Array }
export type Note = { loading: number } | { working: number }
type Reply = { id: number; note?: Note; result?: Uint8Array | Uint8ClampedArray; error?: string }
type Room = { port: MessagePort; close: () => void }

let room: Promise<Room> | undefined,
  serial = 0,
  active = 0,
  rest = 0
const broken = 'That stopped unexpectedly. Close other tabs to free some memory, then try again.'

/** A page kept apart from others may use every processor core. Without one, a single core still works. */
function enter(): Promise<Room> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.src = '/models/room.html'
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('message', hear)
    }
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || !e.data?.room) return
      done()
      frame.contentWindow!.postMessage({ worker: workerFile }, location.origin, [port2])
      resolve({ port: port1, close: () => (port1.close(), frame.remove()) })
    }
    const timer = setTimeout(() => {
      done()
      frame.remove()
      const worker = new Worker(workerFile, { type: 'module' })
      worker.onerror = () => port2.postMessage({ id: 0, error: '' })
      worker.postMessage({ port: port2 }, [port2])
      resolve({ port: port1, close: () => (port1.close(), worker.terminate()) })
    }, 6000)
    window.addEventListener('message', hear)
    document.body.append(frame)
  })
}
function leave() {
  void room?.then((r) => r.close())
  room = undefined
}

export async function work(job: Job, note: (n: Note) => void, signal?: AbortSignal) {
  signal?.throwIfAborted()
  clearTimeout(rest)
  active++
  try {
    const { port } = await (room ??= enter())
    signal?.throwIfAborted()
    const id = ++serial
    return await new Promise<Uint8Array | Uint8ClampedArray>((resolve, reject) => {
      const hear = ({ data }: MessageEvent<Reply>) => {
        if (data.id && data.id !== id) return
        if (data.note) return note(data.note)
        port.removeEventListener('message', hear)
        signal?.removeEventListener('abort', stop)
        if (data.result) return resolve(data.result)
        if (!data.id) leave()
        reject(Error(data.error || broken))
      }
      // A network can't be interrupted, so stopping means closing its room.
      const stop = () => {
        port.removeEventListener('message', hear)
        leave()
        reject(signal!.reason)
      }
      port.addEventListener('message', hear)
      port.start()
      signal?.addEventListener('abort', stop, { once: true })
      port.postMessage({ id, job })
    })
  } finally {
    // Give the memory back when nobody has needed it for a while.
    if (!--active) rest = window.setTimeout(leave, 120000)
  }
}
