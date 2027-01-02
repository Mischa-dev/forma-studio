import workerFile from './hear.worker?worker&url'
import type { Ask, Reply } from './hear.worker'
import { openRoom } from '../vision/room'
import { split } from '../parts/split'
import type { Resources } from '../suite/media'
import type { Doc } from '../suite/model'
import { mix } from '../video/mix'
import { speechPCM } from '../video/cues'
import type { Heard, Pin } from './align'
import { getListener } from './model'

export const longest = 8 * 60
export type Placed = { words: Heard[]; unsure: boolean[] }
type Status = (message: string, done: number) => void
type Waiting = { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (n: number) => void }

/** What Forma heard in one song. Kept while the project is open, so that fixing one word is instant. */
export class Ear {
  private waiting = new Map<number, Waiting>()
  private serial = 0
  private constructor(
    private port: MessagePort,
    readonly leave: () => void,
    /** The voice alone, 16,000 samples a second, from the start of the movie. */
    readonly voice: Float32Array,
    /** Which sound this was, to notice when the song changes. */
    readonly key: string,
  ) {
    port.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (!data.id) {
        const e = Error('Listening stopped unexpectedly. Close other tabs to free some memory, then try again.')
        for (const w of this.waiting.values()) w.reject(e)
        this.waiting.clear()
        return
      }
      const w = this.waiting.get(data.id)
      if (!w) return
      if (data.progress !== undefined) return w.progress?.(data.progress)
      this.waiting.delete(data.id)
      if (data.error !== undefined) w.reject(Error(data.error))
      else w.resolve(data.result)
    }
  }
  private ask<T>(
    ask: { [K in Ask['do']]: Omit<Extract<Ask, { do: K }>, 'id'> }[Ask['do']],
    transfer: Transferable[] = [],
    progress?: (n: number) => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      const id = ++this.serial
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, progress })
      this.port.postMessage({ ...ask, id }, transfer)
    })
  }
  /** When each word is sung. Pinned words stay where they were put. */
  place(lines: string[][], pins: Pin[] = []) {
    return this.ask<Placed>({ do: 'place', lines, pins })
  }
  static async listen(
    d: Doc,
    media: Resources,
    options: { track: string; alone: boolean; signal: AbortSignal; status: Status },
  ) {
    const { track, alone, signal, status } = options
    const length = soundLength(d)
    if (!length) throw Error('Put a song on the timeline first.')
    if (length > longest) throw Error('Songs can be up to 8 minutes long. Trim this one first.')
    const model = await getListener(signal, (_, n) => status('Getting what Forma needs to hear words…', 0.15 * n))
    const begin = alone ? 0.2 : 0.65
    let voice: Float32Array
    if (alone)
      voice = await speechPCM(d, media, 0, length, track, signal, (n) => status('Reading the song…', 0.15 + 0.05 * n))
    else {
      status('Reading the song…', 0.15)
      const sound = await stereo(d, media, length, track, signal)
      const parts = await split(sound, (n) => status('Separating the voice from the music…', 0.18 + 0.45 * n), signal)
      status('Separating the voice from the music…', 0.64)
      const reader = new OfflineAudioContext(1, 1, 16000)
      const buffer = await reader.decodeAudioData(parts.files.vocals.file.buffer)
      voice = buffer.getChannelData(0).slice()
      if (buffer.numberOfChannels > 1) {
        const right = buffer.getChannelData(1)
        for (let k = 0; k < voice.length; k++) voice[k] = (voice[k] + right[k]) / 2
      }
    }
    signal.throwIfAborted()
    const { port, close } = await openRoom(workerFile, signal)
    const ear = new Ear(port, close, voice, soundKey(d, track))
    const stop = () => close()
    signal.addEventListener('abort', stop, { once: true })
    try {
      const copy = voice.slice()
      await Promise.race([
        ear.ask(
          { do: 'hear', model: model.letters, sound: copy },
          [model.letters, copy.buffer],
          (n) => status('Listening for the words…', begin + (1 - begin) * n),
        ),
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }),
        ),
      ])
    } catch (e) {
      close()
      throw e
    } finally {
      signal.removeEventListener('abort', stop)
    }
    return ear
  }
}
const sounds = (d: Doc) => d.items.filter((i) => i.type === 'audio' || i.type === 'video')
/** Where the last sound ends, or 0 without any. */
export const soundLength = (d: Doc) => Math.max(0, ...sounds(d).map((i) => i.start + i.duration))
export const soundKey = (d: Doc, track = '') =>
  JSON.stringify([
    track,
    sounds(d).map((i) => [i.source, i.start, i.duration, i.offset, i.speed, i.ramp, i.muted, i.lane]),
    d.lanes.filter((l) => l.mute || l.solo).map((l) => [l.id, l.mute, l.solo]),
  ])

/** The sound of the movie at the rate the splitter listens at. */
async function stereo(d: Doc, media: Resources, length: number, track: string, signal: AbortSignal) {
  const rate = 44100
  const only = track
    ? { ...d, lanes: d.lanes.map((l) => ({ ...l, solo: l.id === track, mute: l.id !== track })) }
    : d
  const buffer = await mix(media, only, 0, length, signal)
  signal.throwIfAborted()
  const context = new OfflineAudioContext(2, Math.ceil(length * rate), rate)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  const out = await context.startRendering()
  return { left: out.getChannelData(0).slice(), right: out.getChannelData(1).slice() }
}
