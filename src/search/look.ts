import workerFile from './look.worker?worker&url'
import type { Ask } from './look.worker'
import type { Status } from '../localModels'
import { openRoom } from '../vision/room'
import { getPictureModel } from './models'

/** Describes pictures and words as 512 numbers that can be compared. All on this computer. */
export class Look {
  private waiting = new Map<number, { resolve: (v: Float32Array) => void; reject: (e: Error) => void }>()
  private serial = 0
  private closed = false
  private known = new Map<string, Promise<Float32Array>>()
  private constructor(
    private port: MessagePort,
    private leave: () => void,
  ) {
    port.onmessage = ({ data }) => {
      const w = this.waiting.get(data.id)
      if (data.error !== undefined && !w)
        return this.fail('Looking through footage stopped unexpectedly. Close other tabs, then try again.')
      this.waiting.delete(data.id)
      if (data.error !== undefined) w!.reject(Error(data.error))
      else w?.resolve(data.result)
    }
  }
  static async open(signal: AbortSignal, status: Status) {
    const files = await getPictureModel(signal, status)
    const { port, close } = await openRoom(workerFile, signal)
    const look = new Look(port, close)
    const buffers = Object.values(files)
    await look.ask({ files }, buffers)
    return look
  }
  private ask(ask: Ask, transfer: Transferable[] = []) {
    return new Promise<Float32Array>((resolve, reject) => {
      if (this.closed) return reject(Error('Closed.'))
      const id = ++this.serial
      this.waiting.set(id, { resolve, reject })
      this.port.postMessage({ id, ask }, transfer)
    })
  }
  private fail(message: string) {
    for (const w of this.waiting.values()) w.reject(Error(message))
    this.waiting.clear()
  }
  picture(picture: ImageBitmap) {
    return this.ask({ picture }, [picture])
  }
  words(words: string) {
    let found = this.known.get(words)
    if (!found) {
      found = this.ask({ words })
      this.known.set(words, found)
      found.catch(() => this.known.delete(words))
    }
    return found
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.fail('Closed.')
    this.leave()
  }
}
