import { errorText } from '../suite/model'
import { openDestination } from './exportFile'

export type Part = 'screen' | 'camera' | 'voice'
/** One finished file, and how long after the start of the recording it began. */
export type Piece = { part: Part; file: File; at: number }
export type Setup = {
  screen: boolean
  camera: boolean
  voice: boolean
  computerSound: boolean
  cleanVoice: boolean
  cameraId?: string
  micId?: string
}
export type Streams = {
  screen?: MediaStream
  camera?: MediaStream
  voice?: MediaStream
}
const labels: Record<Part, string> = {
  screen: 'Screen',
  camera: 'Camera',
  voice: 'Voice',
}
const folder = 'forma-recordings'
// The media shelf takes files up to 2 GB. A longer recording continues in a second file.
const largest = 1.7 * 1024 ** 3
const quality = { screen: 8e6, camera: 6e6 }

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
export const canShareScreen = () => canRecord() && 'getDisplayMedia' in navigator.mediaDevices

const release = (stream?: MediaStream) => stream?.getTracks().forEach((t) => t.stop())
export const releaseAll = (s: Streams) => Object.values(s).forEach(release)

/** Ask for the camera and microphone. Done first, so the preview can be checked. */
export async function openDevices(setup: Setup): Promise<Streams> {
  const audio = setup.voice && {
    deviceId: setup.micId ? { exact: setup.micId } : undefined,
    echoCancellation: setup.cleanVoice,
    noiseSuppression: setup.cleanVoice,
    autoGainControl: setup.cleanVoice,
  }
  const video = setup.camera && {
    deviceId: setup.cameraId ? { exact: setup.cameraId } : undefined,
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    frameRate: { ideal: 30 },
  }
  if (!audio && !video) return {}
  const stream = await navigator.mediaDevices.getUserMedia({ audio, video })
  // A voice on camera stays in the same file, so lips and words can't drift apart.
  return video ? { camera: stream } : { voice: stream }
}
export function openScreen(computerSound: boolean) {
  const options = {
    video: { frameRate: { ideal: 30, max: 60 } },
    audio: computerSound && {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    systemAudio: computerSound ? 'include' : 'exclude',
    surfaceSwitching: 'include',
  }
  return navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions)
}

function kind(stream: MediaStream) {
  const sound = stream.getAudioTracks().length > 0
  const wanted = stream.getVideoTracks().length
    ? [
        'video/mp4;codecs=avc1.640033' + (sound ? ',mp4a.40.2' : ''),
        'video/webm;codecs=vp9' + (sound ? ',opus' : ''),
        'video/webm;codecs=vp8' + (sound ? ',opus' : ''),
        'video/mp4',
      ]
    : ['audio/webm;codecs=opus', 'audio/mp4']
  return wanted.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

async function directory() {
  if (typeof FileSystemFileHandle === 'undefined' || !('createWritable' in FileSystemFileHandle.prototype))
    return
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true })
  } catch {
    // Private windows can refuse file storage. Memory works for shorter recordings.
    return
  }
}
/**
 * Where recorded data goes as it arrives: a row of small files, so a crash
 * loses a few seconds at most and an hour of video never sits in memory.
 */
async function keep(name: string, type: string) {
  const dir = await directory()
  const parts: Blob[] = [],
    files: string[] = []
  let waiting: Blob[] = []
  let queue = Promise.resolve()
  async function save() {
    if (!dir || !waiting.length) return
    const data = waiting
    const file = [name, String(files.length).padStart(5, '0'), extension(type)].join('.')
    files.push(file)
    try {
      const handle = await dir.getFileHandle(file, { create: true })
      const out = await handle.createWritable()
      await out.write(new Blob(data))
      await out.close()
      parts.push(await handle.getFile())
      waiting = waiting.slice(data.length)
    } catch (e) {
      // Keep it in memory when the disk is full, so nothing is lost.
      parts.push(...data)
      waiting = waiting.slice(data.length)
      throw e
    }
  }
  return {
    write(b: Blob) {
      waiting.push(b)
      if (waiting.length < 5) return Promise.resolve()
      const run = queue.then(save)
      queue = run.catch(() => {})
      return run
    },
    /** Put what is still in memory into a file as well. */
    async flush() {
      await queue
      await save().catch(() => {})
    },
    async finish() {
      await queue
      return new Blob([...parts, ...waiting], { type })
    },
    async remove() {
      await queue
      for (const file of files) await dir!.removeEntry(file).catch(() => {})
    },
  }
}
const extension = (type: string) => (type.includes('mp4') ? 'mp4' : 'webm')
type Store = Awaited<ReturnType<typeof keep>>

/**
 * Recorders write files that can't be searched and don't know their own
 * length. Put the same pictures and sound into an ordinary file.
 */
export async function tidy(blob: Blob): Promise<Blob> {
  const { Input, Output, BlobSource, Conversion, ALL_FORMATS, Mp4OutputFormat, WebMOutputFormat } =
    await import('mediabunny')
  const mp4 = blob.type.includes('mp4')
  const destination = await openDestination(blob.size)
  const input = new Input({
    source: new BlobSource(blob),
    formats: ALL_FORMATS,
  })
  try {
    const output = new Output({
      format: mp4
        ? new Mp4OutputFormat({
            fastStart: destination.disk ? false : 'in-memory',
          })
        : new WebMOutputFormat(),
      target: destination.target,
    })
    const conversion = await Conversion.init({ input, output })
    if (!conversion.isValid || conversion.discardedTracks.length) throw Error('Not a complete recording.')
    await conversion.execute()
    return (await destination.finish(blob.type.split(';')[0]))!
  } catch {
    await destination.discard()
    // The recording itself is what matters. A copy no longer depends on the working file.
    return new Response(blob.stream(), {
      headers: { 'Content-Type': blob.type.split(';')[0] },
    }).blob()
  } finally {
    input.dispose()
  }
}
const named = (part: Part, when: Date, type: string, n = 0) =>
  labels[part] +
  ' ' +
  when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
  ' ' +
  when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }).replaceAll(':', '.') +
  (n ? ' part ' + (n + 1) : '') +
  (type.includes('mp4') ? (part === 'voice' ? '.m4a' : '.mp4') : '.webm')

type Reel = {
  part: Part
  at: number
  store: Store
  type: string
  n: number
  done: Promise<void>
}
export class Recording {
  private reels: Reel[] = []
  private recorders = new Map<Part, MediaRecorder>()
  private closing = false
  private began = 0
  private pausedAt = 0
  private rested = 0
  private readonly when = new Date()
  private readonly id = this.when.getTime() + '-' + Math.random().toString(36).slice(2, 8)
  private unlock?: () => void
  constructor(
    readonly streams: Streams,
    /** Someone stopped sharing, a device was unplugged or the disk is full. */
    private ended: (reason?: string) => void,
  ) {}
  /** Recorded seconds, without pauses. */
  get seconds() {
    if (!this.began) return 0
    return ((this.pausedAt || performance.now()) - this.began - this.rested) / 1000
  }
  get paused() {
    return !!this.pausedAt
  }
  async start() {
    // Other tabs see that this recording is still being made.
    if (navigator.locks)
      await new Promise<void>((ready) => {
        void navigator.locks.request(folder + this.id, () => {
          ready()
          return new Promise<void>((done) => (this.unlock = done))
        })
      })
    const parts = Object.entries(this.streams) as [Part, MediaStream][]
    const prepared = await Promise.all(parts.map(([part, stream]) => this.prepare(part, stream, 0)))
    this.began = performance.now()
    for (const run of prepared) run()
    for (const [, stream] of parts)
      for (const track of stream.getTracks())
        track.addEventListener('ended', () => {
          if (!this.closing) this.ended()
        })
  }
  private async prepare(part: Part, stream: MediaStream, n: number) {
    const type = kind(stream)
    const store = await keep([this.id, part, n].join('.'), type)
    const recorder = new MediaRecorder(stream, {
      mimeType: type || undefined,
      audioBitsPerSecond: 192000,
      ...(part === 'voice' ? {} : { videoBitsPerSecond: quality[part] }),
    })
    const reel: Reel = {
      part,
      at: 0,
      store,
      n,
      type: recorder.mimeType || type,
      done: Promise.resolve(),
    }
    let bytes = 0,
      next = false
    const more = async () => {
      if (next || this.closing) return
      next = true
      try {
        const run = await this.prepare(part, stream, n + 1)
        if (!this.closing) run()
      } catch (e) {
        this.ended(errorText(e))
      }
      if (recorder.state !== 'inactive') recorder.stop()
    }
    reel.done = new Promise((resolve) => {
      recorder.onstop = () => resolve()
      recorder.onerror = () => {
        // A shared window that changes size can end a file. Go on in another one.
        const early = this.seconds - reel.at < 2
        if (early) this.ended('The recording stopped because the browser could not go on.')
        else void more()
        setTimeout(resolve, 1000)
      }
    })
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return
      bytes += data.size
      store.write(data).catch(() => {
        if (!this.closing) this.ended('This device is out of space. Everything until now was kept.')
      })
      if (bytes > largest) void more()
    }
    return () => {
      reel.at = this.seconds
      recorder.onstart = () => {
        reel.at = Math.max(0, this.seconds)
      }
      this.reels.push(reel)
      this.recorders.set(part, recorder)
      recorder.start(1000)
      if (this.pausedAt) recorder.pause()
    }
  }
  pause() {
    if (this.pausedAt || !this.began) return
    this.pausedAt = performance.now()
    for (const r of this.recorders.values()) if (r.state === 'recording') r.pause()
  }
  resume() {
    if (!this.pausedAt) return
    this.rested += performance.now() - this.pausedAt
    this.pausedAt = 0
    for (const r of this.recorders.values()) if (r.state === 'paused') r.resume()
  }
  private async close() {
    this.closing = true
    for (const r of this.recorders.values()) if (r.state !== 'inactive') r.stop()
    await Promise.all(this.reels.map((r) => r.done))
    releaseAll(this.streams)
  }
  private finishing?: Promise<Piece[]>
  finish() {
    return (this.finishing ??= this.collect())
  }
  private async collect(): Promise<Piece[]> {
    await this.close()
    const first = Math.min(...this.reels.map((r) => r.at))
    const pieces: Piece[] = []
    for (const r of this.reels) {
      const raw = await r.store.finish()
      if (!raw.size) continue
      const blob = await tidy(raw)
      pieces.push({
        part: r.part,
        at: r.at - first,
        file: new File([blob], named(r.part, this.when, blob.type, r.n), {
          type: blob.type,
        }),
      })
    }
    if (!pieces.length) throw Error('Nothing was recorded. Try again, and leave it running a little longer.')
    return pieces
  }
  /** Someone left while recording. Keep what there is, so the next visit can offer it. */
  async leave() {
    // While it is being added to the project, that goes on without the panel.
    if (this.finishing) return
    await this.close()
    await Promise.all(this.reels.map((r) => r.store.flush()))
    this.unlock?.()
  }
  /** Forget the working files. Only once the recording is safe in the project, or not wanted. */
  async forget() {
    if (!this.closing) await this.close()
    await Promise.all(this.reels.map((r) => r.store.remove()))
    this.unlock?.()
  }
}

/** Recordings that a crash or a closed tab left behind. */
export async function unfinished() {
  const dir = await directory()
  if (!dir) return []
  const found = new Map<string, string[]>()
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
    const id = name.split('.')[0]
    found.set(id, [...(found.get(id) || []), name])
  }
  const busy = new Set((await navigator.locks?.query())?.held?.map((l) => l.name))
  return [...found]
    .filter(([id]) => !busy.has(folder + id))
    .map(([id, names]) => ({
      when: new Date(parseInt(id, 10)),
      async pieces(): Promise<Piece[]> {
        // Each name is recording.part.file.chunk.extension, and sorts in order.
        const reels = new Map<string, string[]>()
        for (const name of names.sort()) {
          const key = name.split('.').slice(1, 3).join('.')
          reels.set(key, [...(reels.get(key) || []), name])
        }
        const list: Piece[] = []
        for (const [key, chunks] of reels) {
          const [part, n] = key.split('.') as [Part, string]
          const files = await Promise.all(chunks.map(async (c) => (await dir.getFileHandle(c)).getFile()))
          const raw = new Blob(files, {
            type: (part === 'voice' ? 'audio/' : 'video/') + chunks[0].split('.').at(-1),
          })
          if (!raw.size) continue
          const when = new Date(parseInt(id, 10)),
            blob = await tidy(raw)
          list.push({
            part,
            // A later file continues where the one before it stopped.
            at: +n ? Infinity : 0,
            file: new File([blob], named(part, when, blob.type, +n), {
              type: blob.type,
            }),
          })
        }
        return list
      },
      async remove() {
        for (const name of names) await dir.removeEntry(name).catch(() => {})
      },
    }))
}
