import { shareSound } from '../report/sound'
import { ProxyBank } from './proxies'
import { proxyFingerprint } from './proxyData'
import { useSyncExternalStore } from 'react'
import { type Doc, type Item, type Source, isMatte, getTime, clamp, errorText } from '../suite/model'
import { type Workbench } from '../suite/workbench'
import { onFonts } from '../suite/fonts'
import { openVideo, when, releaseMedia, mini, getPeaks } from '../suite/media'
import { type Image } from '../suite/render'
import { type Spectrum, analyse, spectrumAt } from '../suite/analysis'
import { canHear, active, frame, monitorTime, end, sourceTime, hasAudio, audible, enabled } from './timeline'
import { holdsPitch, speedAt } from './speed'
import { type Flow, type HeldClip, flows, heldClip, land } from './heldPitch'
import { speedCurve, clipGain, gainEnvelope, fitPan } from './mix'
import { SoundRack } from './SoundRack'
import { activeRepairs, keyOf } from '../repair/model'
import { repaired } from '../repair/cache'
import { movieFrame } from './composite'

type ElementEntry = {
  id: string
  src: string
  media: HTMLMediaElement
  lane?: string
  gain?: GainNode
  pan?: StereoPannerNode
  source?: MediaElementAudioSourceNode
  failed?: boolean
}
type Playing = {
  stop: () => void
  gain: GainNode
  pan: StereoPannerNode
}
type State = {
  t: number
  running: boolean
  waiting: boolean
  loop: boolean
  monitor: boolean
  quality: number
  serial: number
  from: number
  to: number
}
export class Player {
  private state: State = {
    t: 0,
    running: false,
    waiting: false,
    loop: false,
    monitor: true,
    quality: 960,
    serial: 0,
    from: 0,
    to: 0,
  }
  private listeners = new Set<() => void>()
  private repairs = new Map<string, { key: string; work: Promise<AudioBuffer>; buffer?: AudioBuffer }>()
  private slots = new Map<string, ElementEntry>()
  private loading = new Map<string, Promise<ElementEntry | undefined>>()
  private voices = new Map<string, Playing>()
  /** Sound that keeps its pitch, by the first of the clips that share it. */
  private held = new Map<string, { head: Item; clip: HeldClip }>()
  private joins?: { items: Item[]; flow: Map<string, Flow> }
  private doc?: Doc
  private anim = 0
  private marked = 0
  private clock = 0
  private throttle = 0
  private startID = 0
  private closed = false
  private detach?: () => void
  private node?: HTMLCanvasElement
  private temporaryKeys?: Pick<Item, 'id' | 'keys'>
  previewKeys = (item?: Pick<Item, 'id' | 'keys'>) => {
    this.temporaryKeys = item
    this.invalidate()
  }
  private temporaryTransform?: Item
  previewTransform = (item?: Item) => {
    if (item === this.temporaryTransform) return
    this.temporaryTransform = item
    this.refresh()
    this.invalidate()
  }
  transformItem = (item: Item) => (item.id === this.temporaryTransform?.id ? this.temporaryTransform : item)
  rack?: SoundRack
  private master?: GainNode
  private analyser?: AnalyserNode
  private context?: AudioContext
  drawSerial = 0
  private lastDraw = -1
  private sourceKeys = ''
  private preparing = new Set<string>()
  private prepared = new Set<string>()
  private missing = new Set<string>()
  readonly thumbs = new Map<string, string[]>()
  readonly peaks = new Map<string, number[]>()
  readonly durations = new Map<string, number>()
  readonly level = new Float32Array(2)
  private channels: AnalyserNode[] = []
  readonly proxies: ProxyBank
  constructor(readonly w: Workbench) {
    this.proxies = new ProxyBank(w.s.files, this.changePlayback)
  }
  get d() {
    return this.w.d
  }
  get duration() {
    return getTime(this.d)
  }
  get time() {
    return this.state.t
  }
  get running() {
    return this.state.running
  }
  get range(): [number, number] {
    const length = this.duration
    const start = Math.max(0, Math.min(length - 1 / this.d.fps, this.state.from))
    const finish = this.state.to > start ? Math.min(this.state.to, length) : length
    return [start, finish]
  }
  get canvas() {
    return this.node
  }
  stereoScope() {
    return this.channels
  }
  get masterReduction() {
    return this.rack?.meter()?.reduction || 0
  }
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  set = (patch: Partial<State>) => {
    if (this.closed) return
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((fn) => fn())
  }
  refresh = () => this.set({ serial: this.state.serial + 1 })
  attach = (node: HTMLCanvasElement | null) => {
    if (node) {
      this.node = node
      this.invalidate()
    } else this.node = undefined
  }
  init = () => {
    const detach = this.w.s.subscribe(this.onChange)
    const forget = onFonts(this.typeset)
    this.detach = () => {
      detach()
      forget()
    }
    this.onChange()
    return this.dispose
  }
  private changePlayback = (id?: string) => {
    if (this.closed) return
    // Keep the transport and Web Audio buffers running. Replace only the
    // native video decoders associated with the changed source.
    for (const slot of this.slots.values()) {
      if (!(slot.media instanceof HTMLVideoElement) || (id && id !== slot.src)) continue
      this.loading.delete(slot.id)
      this.free(slot)
    }
    this.refresh()
    this.invalidate()
  }
  private typeset = () =>
    void this.w.media
      .ready(this.d)
      .then(() => this.invalidate())
      .catch((e) => this.w.s.tell(errorText(e)))
  private onChange = () => {
    const d = this.d
    if (d === this.doc) return
    const old = this.doc
    this.doc = d
    const sources = d.sources.map(proxyFingerprint).join('|')
    if (this.sourceKeys !== sources || !old) {
      this.sourceKeys = sources
      this.proxies.sync(d.sources)
      const ids = new Set(d.sources.map((src) => src.id))
      for (const key of this.prepared)
        if (!ids.has(key)) {
          this.prepared.delete(key)
          this.thumbs.delete(key)
          this.peaks.delete(key)
          this.durations.delete(key)
          this.missing.delete(key)
        }
      this.fillBin()
    }
    if (!old || d.items !== old.items) this.typeset()
    for (const [id, v] of this.slots) {
      const i = d.items.find((i) => i.id === id)
      if (!i || i.source !== v.src) this.free(v)
    }
    if (!old || old.items !== d.items || old.sources !== d.sources) {
      const keep = new Set<string>()
      for (const item of d.items) {
        if (!item.source || !hasAudio(d, item) || !activeRepairs(item.repair)) continue
        const src = d.sources.find((s) => s.id === item.source)
        if (!src) continue
        keep.add(item.id)
        const key = src.id + keyOf(item.repair)
        if (this.repairs.get(item.id)?.key === key) continue
        const work = this.w.media.audio(src).then((raw) => repaired(raw, item.repair))
        this.repairs.set(item.id, { key, work })
        work
          .then((buffer) => {
            const record = this.repairs.get(item.id)
            if (!this.closed && record?.work === work) {
              record.buffer = buffer
              this.invalidate()
            }
          })
          .catch((e) => {
            if (this.repairs.get(item.id)?.work === work) this.w.s.tell('Audio repair · ' + errorText(e))
          })
      }
      for (const key of this.repairs.keys()) if (!keep.has(key)) this.repairs.delete(key)
    }
    const changed = !old || d.lanes !== old.lanes || d.master !== old.master || d.ceiling !== old.ceiling
    if (this.rack && changed)
      void this.rack.sync(d).catch((e) => {
        this.pause()
        this.w.s.tell(errorText(e))
      })
    // Faders and signal processing can change without breaking a playing clip.
    const audioChanged =
      old &&
      this.running &&
      d.items !== old.items &&
      (() => {
        const previous = old.items.filter(canHear),
          current = d.items.filter(canHear)
        return current.length !== previous.length || current.some((item, k) => item !== previous[k])
      })()
    const reset =
      old &&
      (audioChanged ||
        d.sources !== old.sources ||
        d.lanes.length !== old.lanes.length ||
        d.lanes.some((l, j) => {
          const prev = old.lanes[j]
          return (
            !prev || l.id !== prev.id || l.pan !== prev.pan || l.mute !== prev.mute || l.solo !== prev.solo
          )
        }))
    if (this.running && reset) {
      const t = this.current()
      this.stopVoices()
      this.clock = this.context!.currentTime
      this.marked = t
      this.set({ t })
    }
    if (this.time > this.duration) this.seek(this.duration, true)
    if (this.master) this.master.gain.value = this.state.monitor ? 1 : 0
    this.invalidate()
  }
  // Thumbnails need independent decoders to seek without interrupting the
  // playhead. Give the active cut priority and keep the queue small on mobile.
  private fillBin() {
    if (this.closed || this.preparing.size >= 2) return
    const activeIds = new Set(this.d.items.filter((i) => active(i, this.time)).map((i) => i.source))
    const available = this.d.sources.filter((s) => !isMatte(s) && !this.prepared.has(s.id) && !this.preparing.has(s.id))
    const pending = available
      .filter((s) => activeIds.has(s.id))
      .concat(available.filter((s) => !activeIds.has(s.id)))
    for (const src of pending.slice(0, 2 - this.preparing.size)) {
      this.preparing.add(src.id)
      void this.prepare(src).finally(() => {
        this.preparing.delete(src.id)
        if (this.closed) return
        if (this.d.sources.some((s) => s.id === src.id)) this.prepared.add(src.id)
        this.fillBin()
      })
    }
  }
  private async prepare(src: Source) {
    if (this.closed) return
    const r = this.w.media
    try {
      if (src.mime.startsWith('image/')) {
        await r.image(src)
        this.thumbs.set(src.id, [r.thumbs.get(src.id)!])
      } else {
        if (src.peaks) this.peaks.set(src.id, src.peaks)
        if (src.mime.startsWith('video/')) {
          if (r.thumbs.get(src.id)) this.thumbs.set(src.id, [r.thumbs.get(src.id)!])
          if (!this.thumbs.has(src.id) || this.thumbs.get(src.id)!.length < 3) {
            const url = await this.proxies.url(src)
            if (this.closed) return
            const video = openVideo(url)
            try {
              if (video.readyState < 2) await when(video, 'loadeddata')
              const thumbs: string[] = []
              for (let k = 0; k < 6 && !this.closed; k++) {
                const t = (src.duration * (k + 0.15)) / 6
                if (t > 0 && Math.abs(video.currentTime - t) > 0.005) {
                  const event = when(video, 'seeked')
                  video.currentTime = t
                  await event
                }
                thumbs.push(mini(video, src.width, src.height, 216))
                if (!k) {
                  this.thumbs.set(src.id, thumbs.slice())
                  this.refresh()
                }
              }
              this.thumbs.set(src.id, thumbs)
            } finally {
              releaseMedia(video)
            }
          }
        }
        // Never download a large movie in full just to draw a bin thumbnail.
        const eager = src.mime.startsWith('video/')
          ? src.bytes <= 16 * 1024 ** 2 && !src.peaks
          : src.bytes < 130 * 1024 ** 2
        if (eager && !this.proxies.inUse(src) && src.hasAudio !== false && src.duration <= 600) {
          try {
            const buf = await r.audio(src)
            if (!this.peaks.has(src.id)) this.peaks.set(src.id, getPeaks(buf))
          } catch {
            /* Playback can use a native media element. */
          }
        }
      }
    } catch (e) {
      if (!this.closed) this.w.s.tell(errorText(e))
    }
    if (!this.closed) {
      this.refresh()
      this.invalidate()
    }
  }
  private free(e: ElementEntry) {
    if (this.slots.get(e.id) === e) this.slots.delete(e.id)
    e.media.onseeked = null
    e.media.onloadeddata = null
    releaseMedia(e.media)
    e.source?.disconnect()
    e.gain?.disconnect()
    e.pan?.disconnect()
  }
  private async create(i: Item, src: Source) {
    const url = i.type === 'video' ? await this.proxies.url(src) : await this.w.media.files.url(src)
    if (this.closed) return
    const media = i.type === 'video' ? openVideo(url) : new Audio(url)
    media.muted = true
    media.preload = 'auto'
    const entry: ElementEntry = { id: i.id, src: src.id, media }
    this.slots.set(i.id, entry)
    const preview = () => {
      if (!this.running) this.invalidate()
    }
    media.onseeked = preview
    media.onloadeddata = preview
    try {
      if (media.readyState < 2) await when(media, 'loadeddata')
      if (this.slots.get(i.id) !== entry || !this.d.items.some((a) => a.id === i.id && a.source === src.id)) {
        this.free(entry)
        return
      }
      const t = sourceTime(i, clamp(this.time, i.start, end(i)))
      if (Math.abs(t - media.currentTime) > 0.015) {
        const seek = when(media, 'seeked')
        media.currentTime = Math.min(t, Math.max(0, src.duration - 0.001))
        await seek
      }
      if (!this.closed) this.invalidate()
      return entry
    } catch (e) {
      if (this.slots.get(i.id) !== entry) return
      entry.failed = true
      if (!this.closed && !this.missing.has(src.id)) {
        this.missing.add(src.id)
        this.w.s.tell('“' + src.name + '” can’t be played in this browser. Convert it to an H.264 MP4, then use File → Replace media.')
      }
    }
  }
  private ensure(i: Item, src: Source) {
    const pending = this.loading.get(i.id)
    if (pending) return pending
    const slot = this.slots.get(i.id)
    if (slot && slot.src === src.id) return Promise.resolve(slot)
    const promise = this.create(i, src)
      .catch((e) => {
        if (!this.closed) this.w.s.tell(errorText(e))
        return undefined
      })
      .finally(() => {
        if (this.loading.get(i.id) === promise) this.loading.delete(i.id)
      })
    this.loading.set(i.id, promise)
    return promise
  }
  private async prime() {
    const pending: Promise<unknown>[] = []
    const show = new Set(enabled(this.d).map((l) => l.id))
    for (const i of this.d.items) {
      if (!active(i, this.time) || !i.source || !i.lane || !show.has(i.lane) || i.hidden) continue
      const src = this.d.sources.find((x) => x.id === i.source)!
      if (i.type === 'image') pending.push(this.w.media.load(src))
      if (i.type === 'video') pending.push(this.ensure(i, src))
      if (hasAudio(this.d, i) && audible(this.d, i)) {
        if (this.repairs.has(i.id)) pending.push(this.repairs.get(i.id)!.work)
        else if (!this.proxies.inUse(src) && src.duration <= 600 && src.bytes < 130 * 1024 ** 2)
          pending.push(this.w.media.audio(src).catch(() => this.ensure(i, src)))
        else pending.push(this.ensure(i, src))
      }
    }
    await Promise.all(pending)
  }
  private unshare?: () => void
  private connect() {
    if (this.context) return this.context
    const c = (this.context = new AudioContext())
    const master = (this.master = c.createGain())
    this.analyser = c.createAnalyser()
    this.analyser.fftSize = 2048
    master.gain.value = this.state.monitor ? 1 : 0
    this.rack = new SoundRack(c, master)
    master.connect(this.analyser).connect(c.destination)
    this.unshare = shareSound(c, this.analyser)
    const splitter = c.createChannelSplitter(2)
    master.connect(splitter)
    for (let j = 0; j < 2; j++) {
      const m = c.createAnalyser()
      m.fftSize = 512
      splitter.connect(m, j)
      this.channels.push(m)
    }
    return c
  }
  current() {
    return this.running && this.context
      ? this.marked + Math.max(0, this.context.currentTime - this.clock)
      : this.time
  }
  private stopVoices() {
    for (const v of this.voices.values()) {
      v.stop()
      v.gain.disconnect()
      v.pan.disconnect()
    }
    this.voices.clear()
    this.held.clear()
    for (const entry of this.slots.values()) entry.media.pause()
  }
  play = async () => {
    if (this.running || this.state.waiting || !this.duration) return
    const id = ++this.startID
    try {
      const context = this.connect()
      void context.resume()
      const [a, b] = this.range
      if (this.time >= b - 0.0001 || this.time < a) this.set({ t: a })
      this.set({ waiting: true })
      await Promise.all([this.prime(), this.rack!.sync(this.d)])
      await context.resume()
      if (this.closed || id !== this.startID) return
      this.marked = this.time
      this.clock = context.currentTime + 0.01
      this.set({ running: true, waiting: false })
      cancelAnimationFrame(this.anim)
      this.loop()
    } catch (e) {
      this.set({ waiting: false })
      this.w.s.tell(errorText(e))
    }
  }
  pause = () => {
    this.startID++
    const t = this.current()
    cancelAnimationFrame(this.anim)
    this.anim = 0
    this.stopVoices()
    this.level.fill(0)
    this.set({ t: clamp(frame(t, this.d.fps), 0, this.duration), running: false, waiting: false })
    this.invalidate()
  }
  toggle = () => (this.running || this.state.waiting ? this.pause() : void this.play())
  seek = (time: number, exact = false) => {
    const t = clamp(exact ? time : frame(time, this.d.fps), 0, this.duration)
    if (this.running) {
      this.stopVoices()
      this.marked = t
      this.clock = this.context!.currentTime
    }
    this.set({ t })
    this.invalidate()
  }
  step = (n: number) => {
    if (this.running) this.pause()
    this.seek(this.time + n / this.d.fps)
  }
  rewind = () => {
    this.pause()
    this.seek(this.range[0])
  }
  loopRange = () => this.set({ loop: !this.state.loop })
  monitor = () => {
    const on = !this.state.monitor
    this.set({ monitor: on })
    if (this.master) this.master.gain.value = on ? 1 : 0
  }
  markIn = () => {
    if (this.time < this.duration)
      this.set({ from: this.time, to: this.state.to <= this.time ? 0 : this.state.to })
  }
  markOut = () => {
    if (this.time > 0) this.set({ to: this.time, from: this.state.from >= this.time ? 0 : this.state.from })
  }
  clear = () => this.set({ from: 0, to: 0 })
  quality = (quality: number) => {
    this.set({ quality })
    this.proxies.quality(quality)
    this.invalidate()
  }
  invalidate = () => {
    this.lastDraw = -1
    if (!this.anim && !this.closed) this.anim = requestAnimationFrame(this.loop)
  }
  private loop = () => {
    this.anim = 0
    if (this.closed) return
    const d = this.d
    let t = this.current()
    const [a, b] = this.range
    if (this.running && t >= b) {
      if (this.state.loop && b > a) {
        this.seek(a)
        return
      }
      this.pause()
      this.seek(b, true)
      return
    }
    const display = monitorTime(t, this.duration)
    const step = Math.floor(display * d.fps + 0.00001)
    if (step !== this.lastDraw || !this.running) {
      this.lastDraw = step
      this.render(display)
      if (this.running) this.set({ t: display })
    }
    if (this.running && !this.anim) this.anim = requestAnimationFrame(this.loop)
  }
  private audioElement(e: ElementEntry, i: Item, t: number) {
    const c = this.context!
    if (!e.source) {
      e.source = c.createMediaElementSource(e.media)
      e.gain = c.createGain()
      e.pan = c.createStereoPanner()
      e.source.connect(e.gain).connect(e.pan)
    }
    if (e.lane !== i.lane) {
      e.pan!.disconnect()
      e.pan!.connect(this.rack!.input(i.lane!))
      e.lane = i.lane
    }
    e.gain!.gain.setTargetAtTime(clipGain(this.d, i, t), c.currentTime, 0.005)
    e.pan!.pan.value = fitPan(this.d, i)
    e.media.muted = false
  }
  /** Make a clip's sound at its new speed a few seconds ahead of where it's playing. */
  private heldVoice(i: Item, b: AudioBuffer, from: number, length: number, when: number, to: AudioNode) {
    const c = this.context!,
      rate = c.sampleRate
    const sound = {
      channels: Array.from({ length: b.numberOfChannels }, (_, k) => b.getChannelData(k)),
      rate: b.sampleRate,
      origin: 0,
    }
    const { head, lands } = this.flow(i)
    const start = Math.round((from - head.start) * rate),
      last = Math.round((from + length - head.start) * rate),
      begin = Math.round(when * rate)
    let held = this.held.get(head.id)
    if (held?.head !== head) this.held.set(head.id, (held = { head, clip: heldClip(rate, head) }))
    const { clip } = held
    let at = start
    const nodes = new Set<AudioBufferSourceNode>()
    const fill = () => {
      // A background tab may only get a turn once a second.
      while (at < last && at - start + begin < (c.currentTime + 3) * rate) {
        const made = clip.read(at, Math.min(last - at, Math.round(rate * 1.5)), sound)
        if (lands) land(made, rate, last - at, sourceTime(i, end(i)), sound)
        const buffer = c.createBuffer(made.length, made[0].length, rate)
        made.forEach((d, k) => buffer.copyToChannel(d as Float32Array<ArrayBuffer>, k))
        const node = c.createBufferSource()
        node.buffer = buffer
        node.connect(to)
        const time = (begin + at - start) / rate
        at += made[0].length
        // After a long stall, pick up where the picture is.
        const late = Math.max(0, c.currentTime - time)
        if (late < buffer.duration) {
          node.start(time + late, late)
          nodes.add(node)
          node.onended = () => {
            nodes.delete(node)
            node.disconnect()
          }
        }
      }
      if (at >= last) clearInterval(timer)
    }
    const timer = setInterval(fill, 500)
    fill()
    return () => {
      clearInterval(timer)
      for (const node of nodes) {
        node.onended = null
        try {
          node.stop()
        } catch {}
        node.disconnect()
      }
    }
  }
  private flow(i: Item) {
    if (this.joins?.items !== this.d.items) this.joins = { items: this.d.items, flow: flows(this.d.items) }
    return this.joins.flow.get(i.id) || { head: i, lands: false }
  }
  private bufferVoice(i: Item, b: AudioBuffer, t: number) {
    if (this.voices.has(i.id)) return
    const c = this.context!
    const from = Math.max(i.start, t),
      length = end(i) - from,
      offset = sourceTime(i, from)
    if (offset >= b.duration || length < 0.0001) return
    const due = this.clock + (from - this.marked),
      when = Math.max(c.currentTime, due)
    const gain = c.createGain(),
      pan = c.createStereoPanner()
    pan.pan.value = fitPan(this.d, i)
    gainEnvelope(gain.gain, this.d, i, from, length, when)
    gain.connect(pan).connect(this.rack!.input(i.lane!))
    if (holdsPitch(i)) {
      this.voices.set(i.id, { stop: this.heldVoice(i, b, from, length, due, gain), gain, pan })
      return
    }
    const node = c.createBufferSource()
    node.buffer = b
    speedCurve(node.playbackRate, i, from, length, when)
    node.connect(gain)
    node.start(when, offset)
    node.stop(when + length)
    const stop = () => {
      try {
        node.stop()
      } catch {}
      node.disconnect()
    }
    this.voices.set(i.id, { stop, gain, pan })
  }
  private render(t: number) {
    const node = this.node
    if (!node) return
    const d = this.d
    const media = new Map<string, Image>()
    const show = new Set(enabled(d).map((l) => l.id))
    const images = this.w.media.sounds
    let offline: Spectrum | undefined
    const keep = new Set<string>(),
      starting: [Item, AudioBuffer][] = []
    const motion = d.items.some((i) => i.type === 'motion' && active(i, t))
    for (const i of d.items) {
      if (
        i.hidden ||
        !i.source ||
        !i.lane ||
        !show.has(i.lane) ||
        i.type === 'image' ||
        i.start > t + 1.5 ||
        end(i) < t - 0.2
      )
        continue
      const src = d.sources.find((a) => a.id === i.source)!
      const now = active(i, t)
      const sound = audible(d, i) && src.hasAudio !== false
      const prepared = this.repairs.get(i.id)
      const b = sound ? (prepared ? prepared.buffer : images.get(src.id)) : undefined
      if (b && this.running && t < end(i) && t + 0.18 >= i.start) starting.push([i, b])
      if (b && now && !this.running && motion) offline = spectrumAt(b, sourceTime(i, t))
      const useBuffer = !!prepared || !!b || this.voices.has(i.id)
      if (i.type !== 'video' && (!sound || useBuffer || !this.running)) continue
      keep.add(i.id)
      const slot = this.slots.get(i.id)
      if (!slot) {
        void this.ensure(i, src)
        continue
      }
      const el = slot.media
      if (slot.failed || el.readyState < 1) continue
      const live = this.running && now
      if (!live && !el.paused) el.pause()
      const target = clamp(sourceTime(i, Math.max(t, i.start)), 0, Math.max(0, src.duration - 0.0001))
      if (!el.seeking && Math.abs(el.currentTime - target) > (live ? 0.11 : 0.5 / d.fps))
        el.currentTime = target
      const speed = clamp(speedAt(i, t), 0.0625, 16)
      el.preservesPitch = !!i.holdPitch
      if (el.playbackRate !== speed) el.playbackRate = speed
      if (sound && !useBuffer && live) this.audioElement(slot, i, t)
      else el.muted = true
      if (live && el.paused)
        void el.play().catch((e) => {
          if (e.name !== 'AbortError' && !this.closed) this.w.s.tell('Click Play to allow media playback.')
        })
      if (now && el instanceof HTMLVideoElement && el.readyState >= 2) media.set(i.id, el)
    }
    // In order, because a cut clip carries on the sound of the one before.
    for (const [i, b] of starting.sort((a, b) => a[0].start - b[0].start)) this.bufferVoice(i, b, t)
    for (const v of this.slots.values())
      if (!keep.has(v.id)) {
        v.media.pause()
        if (this.slots.size > 8 && !this.loading.has(v.id)) this.free(v)
      }
    if (this.running && this.analyser) {
      const values = new Float32Array(512)
      this.channels.forEach((meter, index) => {
        meter.getFloatTimeDomainData(values)
        let peak = 0
        for (const x of values) peak = Math.max(peak, Math.abs(x))
        this.level[index] = Math.max(peak, this.level[index] * 0.84)
      })
      if (motion) {
        const window = new Float32Array(2048)
        this.analyser.getFloatTimeDomainData(window)
        offline = analyse(window, this.context!.sampleRate)
      }
    }
    const z = Math.min(1, this.state.quality / Math.max(d.width, d.height))
    const width = Math.max(1, Math.round(d.width * z)),
      height = Math.max(1, Math.round(d.height * z))
    if (node.width !== width || node.height !== height) {
      node.width = width
      node.height = height
    }
    const preview = this.temporaryKeys
    const scene =
      preview || this.temporaryTransform
        ? {
            ...d,
            items: d.items.map((item) => {
              const i = this.transformItem(item)
              return i.id === preview?.id ? { ...i, keys: preview.keys } : i
            }),
          }
        : d
    movieFrame(this.w.paint, scene, t, media, node, offline, true)
    this.drawSerial++
  }
  dispose = () => {
    this.closed = true
    this.detach?.()
    this.stopVoices()
    cancelAnimationFrame(this.anim)
    for (const entry of this.slots.values()) this.free(entry)
    this.proxies.dispose()
    this.repairs.clear()
    this.rack?.dispose()
    this.unshare?.()
    if (this.context) void this.context.close()
  }
}
export function usePlayer(player: Player) {
  return useSyncExternalStore(player.subscribe, player.snapshot)
}
