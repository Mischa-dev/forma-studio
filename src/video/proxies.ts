import { type Source, errorText } from '../suite/model'
import { openVideo, when, releaseMedia } from '../suite/media'
import { previewFile, type Files } from '../suite/storage'
import { home } from '../home'
import { type ProxyReport, type ProxySize, type PreviewVideo, proxyFingerprint } from './proxyData'

type Pending = { src: Source; limit: ProxySize; controller: AbortController }
type Entry = PreviewVideo & { url: string; cached: boolean }
type Status = {
  version: number
  enabled: boolean
  count: number
  busy?: string
  progress: number
  queue: number
}
type Listener = () => void
const isVideo = (s: Source) => s.mime.startsWith('video/')
const stable = (src: Source, preview: PreviewVideo) => preview.fingerprint === proxyFingerprint(src)
async function check(url: string, file: PreviewVideo, src: Source) {
  const v = openVideo(url)
  try {
    if (v.readyState < 2) await when(v, 'loadeddata')
    if (
      !Number.isFinite(v.duration) ||
      Math.abs(v.duration - src.duration) > 0.125 ||
      v.videoWidth !== file.width ||
      v.videoHeight !== file.height
    )
      throw Error('The preview timing or dimensions changed. Using the original instead.')
  } finally {
    releaseMedia(v)
  }
}

export class ProxyBank {
  private closed = false
  private listeners = new Set<Listener>()
  private state: Status = { version: 0, enabled: true, count: 0, queue: 0, progress: 0 }
  private waiting: Pending[] = []
  private current?: Pending
  private sources = new Map<string, Source>()
  private clips = new Map<string, Entry>()
  private errors = new Map<string, string>()
  private reads = new Map<string, Promise<void>>()
  private low = true
  constructor(
    private files: Files,
    private invalidate: (id?: string) => void,
  ) {}
  subscribe = (fn: Listener) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.state
  private refresh(p: Partial<Status> = {}) {
    if (this.closed) return
    this.state = {
      ...this.state,
      ...p,
      version: this.state.version + 1,
      count: this.clips.size,
      busy: this.current?.src.id,
      queue: this.waiting.length,
    }
    this.listeners.forEach((fn) => fn())
  }
  file = (s: Source) => this.clips.get(s.id)
  inUse = (s: Source) => (this.state.enabled && this.low ? this.file(s)?.url : undefined)
  issue = (s: Source) => this.errors.get(s.id)
  queued = (s: Source) => this.waiting.some((j) => j.src.id === s.id)
  toggle = (enabled = !this.state.enabled) => {
    if (enabled === this.state.enabled) return
    this.refresh({ enabled })
    this.invalidate()
  }
  quality = (quality: number) => {
    const low = quality < 16384
    if (low === this.low) return
    this.low = low
    if (this.clips.size) this.invalidate()
    this.refresh()
  }
  // Never reuse a proxy on a different project, another account or a replaced
  // source. Hosted sessions keep their previews in the current tab only.
  sync(sources: Source[]) {
    const next = new Map(sources.filter(isVideo).map((s) => [s.id, s]))
    for (const [id, was] of this.sources) {
      const src = next.get(id)
      if (!src || proxyFingerprint(src) !== proxyFingerprint(was)) this.remove(was)
    }
    for (const [id, src] of next)
      if (!home.hosted && !this.sources.has(id)) {
        const key = previewFile(this.files.id, id)
        const request = key
          .get()
          .then(async (video) => {
            if (
              !video ||
              this.closed ||
              !stable(src, video) ||
              this.reads.get(id) !== request ||
              this.clips.has(id)
            )
              return
            try {
              await this.install(src, video, true, () => this.reads.get(id) === request)
            } catch {
              await key.remove()
            }
          })
          .catch(() => {})
          .finally(() => {
            if (this.reads.get(id) === request) this.reads.delete(id)
          })
        this.reads.set(id, request)
      }
    this.sources = next
  }
  async url(src: Source) {
    const pending = this.reads.get(src.id)
    if (pending) await pending
    return this.inUse(src) || this.files.url(src)
  }
  private async install(src: Source, video: PreviewVideo, cached: boolean, valid: () => boolean) {
    const id = src.id,
      url = URL.createObjectURL(video.blob)
    let keep = false
    try {
      await check(url, video, src)
      if (this.closed || !valid() || !this.sources.has(id) || !stable(this.sources.get(id)!, video)) return
      const old = this.clips.get(id)
      this.clips.set(id, { ...video, url, cached })
      keep = true
      this.refresh()
      if (this.inUse(src)) this.invalidate(id)
      if (old) URL.revokeObjectURL(old.url)
      if (!cached && !home.hosted) {
        try {
          await previewFile(this.files.id, id).set(video)
          const entry = this.clips.get(id)
          if (entry?.url === url) entry.cached = true
        } catch {
          this.errors.set(id, 'Device storage is full. This proxy lasts until the tab closes.')
        }
        this.refresh()
      }
    } finally {
      if (!keep) URL.revokeObjectURL(url)
    }
  }
  remove(src: Source) {
    this.cancel(src)
    this.reads.delete(src.id)
    const item = this.clips.get(src.id)
    this.clips.delete(src.id)
    this.errors.delete(src.id)
    if (!home.hosted)
      void previewFile(this.files.id, src.id)
        .remove()
        .catch(() => {})
    this.refresh()
    if (item) {
      this.invalidate(src.id)
      URL.revokeObjectURL(item.url)
    }
  }
  cancel = (src?: Source) => {
    this.waiting = this.waiting.filter((q) => src && q.src.id !== src.id)
    if (!src || this.current?.src.id === src.id) this.current?.controller.abort()
    this.refresh()
  }
  enqueue(src: Source, limit: ProxySize) {
    if (!this.sources.has(src.id) || this.current?.src.id === src.id || this.queued(src)) return
    this.errors.delete(src.id)
    this.waiting.push({ src, limit, controller: new AbortController() })
    this.refresh()
    void this.run()
  }
  private async run() {
    if (this.current || this.closed) return
    const job = (this.current = this.waiting.shift())
    this.refresh({ progress: 0 })
    if (!job) return
    const { src, limit, controller } = job,
      { signal } = controller
    let worker: Worker | undefined
    try {
      const { videoFile } = await import('./source')
      const data = await videoFile(this.files, src)
      signal.throwIfAborted()
      worker = new Worker(new URL('./proxy.worker.ts', import.meta.url), { type: 'module' })
      const video = await new Promise<PreviewVideo>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        worker!.onerror = () =>
          reject(Error('Video conversion could not start. Use the original or try another browser.'))
        worker!.onmessage = ({ data }: MessageEvent<ProxyReport>) => {
          if ('error' in data) reject(Error(data.error))
          else if ('video' in data) resolve(data.video)
          else this.refresh({ progress: data.progress })
        }
        worker!.postMessage({ data, src, limit })
      })
      signal.throwIfAborted()
      await this.install(src, video, false, () => !signal.aborted)
    } catch (e) {
      if (!signal.aborted) this.errors.set(src.id, errorText(e))
    } finally {
      worker?.terminate()
      this.current = undefined
      void this.run()
    }
  }
  dispose() {
    this.closed = true
    this.cancel()
    for (const clip of this.clips.values()) URL.revokeObjectURL(clip.url)
    this.clips.clear()
    this.reads.clear()
    this.listeners.clear()
  }
}
