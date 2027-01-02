import type { Sorted } from '../fileKinds'
import { prepareFile } from '../openFiles'

type Heard = { id: number; ear: Float32Array<ArrayBuffer>; seconds: number; silent: boolean; peaks: number[]; gain: number }
export type Speed = { bpm: number; steady: boolean; off: number; key: string }
export type Ask =
  | { id: number; file: File }
  | { id: number; sides: Float32Array<ArrayBuffer>[]; rate: number }
  | { compare: Float32Array<ArrayBuffer>[]; named: boolean[] }
export type Summary = { mix: number; speed?: Speed; song: Float32Array<ArrayBuffer> }
export type Answer =
  | (Heard & { flac?: Uint8Array<ArrayBuffer> })
  | { id: number; decode: true }
  | { id: number; error: string }
  | Summary

/** A stem that is ready to go into a song. */
export type Read = Omit<Heard, 'id'> & { file: File }

/** One helper. It reads a stem at a time, so a whole song never sits in memory uncompressed. */
class Reader {
  private worker = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' })
  private waiting?: { resolve: (a: Answer) => void; reject: (e: Error) => void }
  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      if ('error' in data) this.waiting?.reject(Error(data.error))
      else this.waiting?.resolve(data)
    }
    this.worker.onerror = () =>
      this.waiting?.reject(Error('This device ran out of memory. Close other tabs, then try again.'))
  }
  private ask(message: Ask, transfer: Transferable[] = []) {
    return new Promise<Answer>((resolve, reject) => {
      this.waiting = { resolve, reject }
      this.worker.postMessage(message, transfer)
    })
  }
  async read(id: number, source: Sorted): Promise<Read> {
    let file = await prepareFile('studio', source)
    let answer = await this.ask({ id, file })
    if ('decode' in answer) {
      const buffer = await new OfflineAudioContext(2, 1, 44100)
        .decodeAudioData(await file.arrayBuffer())
        .catch(() => {
          throw Error('This browser can’t read this sound. Download it as a WAV, then try again.')
        })
      if (!buffer.length) throw Error('This file has no sound in it.')
      const sides = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, n) =>
        buffer.getChannelData(n).slice(),
      )
      answer = await this.ask(
        { id, sides, rate: buffer.sampleRate },
        sides.map((s) => s.buffer),
      )
    }
    if (!('peaks' in answer)) throw Error('This file couldn’t be read.')
    const { flac, id: _, ...heard } = answer
    if (flac) file = new File([flac], file.name.replace(/\.[^.]+$/, '') + '.flac', { type: 'audio/flac' })
    return { ...heard, file }
  }
  /** `named` says which ones are called a mix. The answer's `mix` counts along the list. */
  async compare(sounds: Float32Array<ArrayBuffer>[], named: boolean[]) {
    return (await this.ask(
      { compare: sounds, named },
      sounds.map((s) => s.buffer),
    )) as Summary
  }
  close() {
    this.worker.terminate()
  }
}

/** Reads a pile of stems, a few at once where the device has the cores for it. */
export class StemReader {
  private readers = Array.from({ length: (navigator.hardwareConcurrency || 2) >= 4 ? 3 : 1 }, () => new Reader())
  async readAll(
    files: { id: number; source: Sorted }[],
    done: (id: number, result: Read | Error) => void,
  ) {
    let next = 0
    await Promise.all(
      this.readers.map(async (reader) => {
        while (next < files.length) {
          const { id, source } = files[next++]
          await reader.read(id, source).then(
            (read) => done(id, read),
            (e) => done(id, e instanceof Error ? e : Error('This file couldn’t be read.')),
          )
        }
      }),
    )
  }
  compare(sounds: Float32Array<ArrayBuffer>[], named: boolean[]) {
    return this.readers[0].compare(sounds, named)
  }
  close() {
    for (const r of this.readers) r.close()
  }
}
