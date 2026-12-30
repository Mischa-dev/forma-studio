import { CanvasSink } from 'mediabunny'
import { type Source, blank, errorText, isMatte } from '../suite/model'
import { sourceItem, type Resources } from '../suite/media'
import { footageFile } from '../suite/storage'
import { hasPictureModel } from '../search/models'
import { Look } from '../search/look'
import {
  type Found,
  type Moment,
  depth,
  pack,
  plain,
  saidMoments,
  sentence,
  shownMoments,
  stillAt,
} from '../search/footage'
import { installed } from '../speech/models'
import { transcribe } from '../speech/recognition'
import { speechPCM } from './cues'
import { fileStart, inputFile, videoFile } from './source'

export type Kinds = { shown: boolean; said: boolean }
export type Progress = { message: string; n: number }
type State = {
  /** Changes whenever something new can be found. */
  serial: number
  progress?: Progress
  error?: string
}
const canShow = (s: Source) => s.mime.startsWith('video/') || s.mime.startsWith('image/')
const canSay = (s: Source) => s.duration > 0 && s.hasAudio !== false
const stretch = 300

/** Looks through the footage of one project and remembers what is in it, on this device. */
export class FootageSearch {
  private found = new Map<string, Found>()
  private asked = new Map<string, Promise<void>>()
  private look?: Promise<Look>
  private run?: AbortController
  private life = new AbortController()
  private state: State = { serial: 0 }
  private listeners = new Set<() => void>()
  constructor(private media: Resources) {}
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }
  private file(source: Source) {
    return footageFile(this.media.files.id, source.id)
  }
  /** Bring back what was found on an earlier visit. */
  async recall(sources: Source[]) {
    await Promise.all(
      sources.map((s) => {
        if (isMatte(s) || this.found.has(s.id)) return
        let old = this.asked.get(s.id)
        if (!old) {
          old = this.file(s)
            .get()
            .then((v) => {
              if (v?.version !== 1 || this.found.has(s.id)) return
              this.found.set(s.id, v)
              this.set({ serial: this.state.serial + 1 })
            })
            .catch(() => {})
          this.asked.set(s.id, old)
        }
        return old
      }),
    )
  }
  /** Files that have not been looked through yet. */
  missing(sources: Source[], kinds: Kinds) {
    return sources.filter((s) => {
      if (isMatte(s)) return false
      const known = this.found.get(s.id)
      return (kinds.shown && canShow(s) && !known?.shown) || (kinds.said && canSay(s) && !known?.said)
    })
  }
  ready(kinds: Kinds) {
    return [...this.found.values()].some((f) => (kinds.shown && f.shown) || (kinds.said && f.said))
  }
  /** Megabytes that still have to be downloaded, once. */
  static async download(kinds: Kinds) {
    const [pictures, speech] = await Promise.all([hasPictureModel(), installed('base')])
    return (kinds.shown && !pictures ? 119 : 0) + (kinds.said && !speech ? 78 : 0)
  }
  private open(signal: AbortSignal, status: (p: number) => void) {
    if (!this.look) {
      this.look = Look.open(signal, (_, n) => status(n))
      this.look.catch(() => (this.look = undefined))
    }
    return this.look
  }
  async study(sources: Source[], kinds: Kinds) {
    if (this.run) return
    const control = (this.run = new AbortController())
    const signal = AbortSignal.any([control.signal, this.life.signal])
    const jobs = this.missing(sources, kinds).flatMap((s) => {
      const known = this.found.get(s.id)
      return [
        ...(kinds.shown && canShow(s) && !known?.shown
          ? [{ s, kind: 'shown' as const, size: s.duration || 1 }]
          : []),
        ...(kinds.said && canSay(s) && !known?.said ? [{ s, kind: 'said' as const, size: s.duration }] : []),
      ]
    })
    const total = jobs.reduce((n, j) => n + j.size, 0) || 1
    let done = 0,
      failed = ''
    this.set({ error: undefined, progress: { message: 'Getting ready…', n: 0 } })
    try {
      for (const { s, kind, size } of jobs) {
        const report = (message: string, n: number) =>
          this.set({ progress: { message, n: (done + size * n) / total } })
        try {
          const part =
            kind === 'shown'
              ? { shown: await this.watch(s, signal, report) }
              : { said: await this.listen(s, signal, report) }
          const next: Found = { ...this.found.get(s.id), version: 1, ...part }
          this.found.set(s.id, next)
          // It still works for this visit when there is no room to keep it.
          await this.file(s)
            .set(next)
            .catch(() => {})
          this.set({ serial: this.state.serial + 1 })
        } catch (e) {
          if (signal.aborted) throw e
          // One file that can't be read must not stop the others.
          failed ||= '“' + s.name + '”: ' + errorText(e)
        }
        done += size
      }
    } catch (e) {
      if (!signal.aborted) failed = errorText(e)
    } finally {
      this.run = undefined
      if (!this.life.signal.aborted) this.set({ progress: undefined, error: failed || undefined })
    }
  }
  stop() {
    this.run?.abort()
  }
  private async watch(s: Source, signal: AbortSignal, report: (message: string, n: number) => void) {
    const look = await this.open(signal, (n) =>
      report('Loading picture recognition, ' + Math.round(100 * n) + '%', 0),
    )
    const message = 'Looking at ' + s.name
    report(message, 0)
    const every = s.duration < 20 ? 1 : s.duration < 3600 ? 2 : 4
    const count = s.duration ? Math.max(1, Math.ceil(s.duration / every - 0.25)) : 1
    const times = Array.from({ length: count }, (_, k) =>
      s.duration ? Math.min(s.duration - 0.01, (k + 0.5) * every) : 0,
    )
    const data = new Int8Array(count * depth),
      stills: (Blob | undefined)[] = []
    const small = new OffscreenCanvas(16, 9),
      tiny = small.getContext('2d', { willReadFrequently: true })!
    let last: Uint8ClampedArray | undefined
    const take = async (picture: CanvasImageSource & { width: number; height: number }, k: number) => {
      tiny.drawImage(picture, 0, 0, 16, 9)
      const now = tiny.getImageData(0, 0, 16, 9).data
      const moved = !last || now.reduce((n, v, j) => n + Math.abs(v - last![j]), 0) / now.length > 2.5
      if (!moved) {
        // The picture hasn't changed, so neither has what is in it.
        data.copyWithin(k * depth, (k - 1) * depth, k * depth)
        stills.push(stills.at(-1))
        return
      }
      last = now
      const scale = 176 / Math.max(picture.width, picture.height)
      const c = new OffscreenCanvas(
        Math.max(1, Math.round(picture.width * scale)),
        Math.max(1, Math.round(picture.height * scale)),
      )
      const g = c.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.drawImage(picture, 0, 0, c.width, c.height)
      stills.push(await c.convertToBlob({ type: 'image/jpeg', quality: 0.7 }))
      data.set(pack(await look.picture(await createImageBitmap(picture))), k * depth)
    }
    if (!s.duration) {
      await take(await createImageBitmap(await this.media.image(s)), 0)
      return { times, every, data, stills }
    }
    const input = inputFile(await videoFile(this.media.files, s))
    try {
      const track = await input.getPrimaryVideoTrack()
      if (!track || !(await track.canDecode())) throw Error('This browser can’t read its pictures.')
      const start = await fileStart(input)
      const sink = new CanvasSink(track, { width: Math.min(s.width || 448, 448), poolSize: 2 })
      let k = 0
      for await (const frame of sink.canvasesAtTimestamps(times.map((t) => start + t))) {
        signal.throwIfAborted()
        if (frame) await take(frame.canvas, k)
        else stills.push(undefined)
        report(message, ++k / count)
      }
    } finally {
      input.dispose()
    }
    return { times, every, data, stills }
  }
  private async listen(s: Source, signal: AbortSignal, report: (message: string, n: number) => void) {
    const message = 'Listening to ' + s.name
    const lines: NonNullable<Found['said']> = []
    let language = ''
    for (let from = 0; from < s.duration - 0.05; from += stretch) {
      const length = Math.min(stretch, s.duration - from)
      const share = (n: number) => (from + length * n) / s.duration
      report(message, share(0))
      const d = blank('video')
      const lane = d.lanes.find((l) => l.type === (s.mime.startsWith('audio/') ? 'audio' : 'picture'))!
      const doc = {
        ...d,
        sources: [s],
        items: [sourceItem(s, d, { lane: lane.id, offset: from, duration: length })],
      }
      const pcm = await speechPCM(doc, this.media, 0, length, '', signal, (n) =>
        report(message, share(0.1 * n)),
      )
      // Quiet stretches have no words, and guessing at them invents some.
      let loud = 0
      for (const v of pcm) loud = Math.max(loud, Math.abs(v))
      if (loud < 0.004) continue
      const result = await transcribe(
        pcm,
        { size: 'base', language, translate: false },
        false,
        signal,
        (m, n) =>
          report(/load|verif/i.test(m) ? 'Loading speech recognition…' : message, share(0.1 + 0.9 * n)),
      )
      if (result.segments.length) language ||= result.language
      for (const line of result.segments)
        if (line.text.trim())
          lines.push({
            start: from + line.start,
            end: Math.min(s.duration, from + line.end),
            text: line.text,
          })
    }
    return lines
  }
  /** The best moments for some words, best first. */
  async find(query: string, sources: Source[], kinds: Kinds): Promise<Moment[]> {
    if (!query.trim()) return []
    const list: Moment[] = []
    const seen = sources.filter((s) => this.found.get(s.id)?.shown)
    if (kinds.said)
      for (const s of sources) {
        const found = this.found.get(s.id)
        if (found?.said) list.push(...saidMoments(s.id, found.said, query, (at) => stillAt(found.shown, at)))
      }
    list.sort((a, b) => b.score - a.score)
    if (kinds.shown && seen.length) {
      const look = await this.open(this.life.signal, () => {})
      const [words, ...common] = await Promise.all([sentence(query), ...plain].map((w) => look.words(w)))
      const shown = seen.flatMap((s) =>
        shownMoments(s.id, s.duration, this.found.get(s.id)!.shown!, words, common),
      )
      shown.sort((a, b) => b.score - a.score)
      // Far weaker than the best means something else.
      list.push(...shown.filter((m) => m.score > shown[0].score * 0.45))
    }
    return list.slice(0, 60)
  }
  /** Lives as long as the workspace is open. Returns how to end it. */
  init() {
    if (this.life.signal.aborted) this.life = new AbortController()
    return () => {
      this.life.abort()
      void this.look?.then((l) => l.close()).catch(() => {})
      this.look = undefined
    }
  }
}
