import { shareSound } from './report/sound'
import { fadeRegion, unrolled } from './regionLoops'
import { sliceClip } from './utils'
import { gridLane, switchBeat } from './scenes'
import { timing, meter, transportBeat, type TimeBase } from './conductor'
import type { MasterOptions } from './mastering'
import { clamp, type Clip, type Project, type Track } from './model'
import { loadInstruments } from './instruments'
import { loadSamplers } from './samplerVoice'
import { fxTail } from './fx'
import { loadClips, lookup, previewSource, type AudioPool } from './audioBuffers'
import { prepareOrbit, orbitOutput } from './orbit/output'
import { prepareSidechain } from './sidechain'
import { Mixer } from './mixer'
import { click, strain, voice } from './synthesis'

export type RenderOptions = MasterOptions & {
  rate?: 44100 | 48000
  fixed?: boolean
  capture?: import('./stemPlan').Stem
  signal?: AbortSignal
  preFader?: boolean
  /** Preview an absolute interval as if starting playback at this beat. */
  audition?: { from: number; to: number }
}
export function renderGeometry(project: Project, options?: RenderOptions) {
  const ids = options?.capture && new Set(options.capture.members)
  const tracks = ids ? project.tracks.filter((t) => ids.has(t.id)) : project.tracks
  const rate = options?.rate || 44100
  const end = Math.max(0, ...tracks.flatMap((track) => track.clips.map((c) => c.start + c.duration)))
  if (options?.audition) {
    const { from, to } = options.audition
    const seconds = timing(project).span(from, to)
    if (!Number.isFinite(seconds) || from < 0 || to > 32768 || seconds <= 0 || seconds > 8.001)
      throw Error('Choose a preview of up to eight seconds.')
    // Empty spans are valid comparisons against the other mix.
    return { length: Math.ceil(seconds * rate), end: to, rate }
  }
  if (!end) throw new Error('Add a clip before exporting the mix.')
  const tail =
    fxTail(project.fx, project.bpm) +
    Math.max(0, ...(project.buses || []).map((b) => fxTail(b.fx, project.bpm))) +
    Math.max(
      ...tracks.map(
        (t) =>
          t.release +
          fxTail(t.fx, project.bpm) +
          Math.max(
            t.reverb || t.curves?.reverb?.length ? 1.86 : 0.05,
            t.delay || t.curves?.delay?.length ? 180 / project.bpm : 0,
          ),
      ),
    )
  const length = Math.ceil(
    (options?.fixed ? timing(project).seconds(project.loopEnd) : timing(project).seconds(end) + tail) * rate,
  )
  return { length, end, rate }
}

const epsilon = 1e-6

// Chromium counts the output buffers its audio thread failed to fill in time.
type PlaybackStats = { readonly underrunEvents: number }
const dropouts = (ctx: AudioContext) =>
  (ctx as AudioContext & { playbackStats?: PlaybackStats }).playbackStats?.underrunEvents ?? 0

// Warp only the selected region while retaining the original fade envelope.
export function auditionClip(c: Clip, from: number, to: number, project: TimeBase) {
  if (!c.audio) return c
  const start = Math.max(c.start, from)
  // Match ordinary playback before slicing. An untagged sound in a steady
  // passage runs at native speed. A performance spanning tempo changes uses
  // the base tempo, even when just the selected passage sounds steady.
  const nativeBpm =
    !c.sourceBpm && !c.sourceTempos?.length
      ? timing(project).steady(c.start, c.start + c.duration)
      : undefined
  const source = nativeBpm ? { ...c, sourceBpm: nativeBpm } : c
  const piece = sliceClip(source, start - c.start, Math.min(c.start + c.duration, to) - start, project.bpm)
  previewSource.set(piece, c)
  return piece
}

function sample(
  out: GainNode,
  clip: Clip,
  project: Project,
  pool: AudioPool,
  at: number,
  elapsed: number,
  duration: number,
) {
  const data = lookup(pool, clip, project)
  if (!data) return
  const { buffer, rate, stretch } = data
  const ctx = out.context,
    src = ctx.createBufferSource(),
    amp = ctx.createGain()
  src.buffer = buffer
  src.playbackRate.value = rate
  const map = timing(project),
    source = previewSource.get(clip) ?? clip,
    original = fadeRegion.get(source) ?? source,
    end = original.start + original.duration,
    full = map.span(original.start, end)
  let offset = data.region ? 0 : (clip.offset || 0) * stretch
  if (clip.reverse && !data.region)
    offset = Math.max(0, buffer.duration - offset - map.span(clip.start, clip.start + clip.duration) * rate)
  offset += elapsed * rate
  duration = Math.min(duration, (buffer.duration - offset) / rate)
  if (duration <= 0) return
  src.connect(amp).connect(out)
  const gain = (clip.gain ?? 1) * 0.8
  elapsed += map.span(original.start, clip.start)
  const fadeIn = Math.max(0.001, map.span(original.start, original.start + (original.fadeIn || 0)))
  const fadeOut = Math.max(0.004, map.span(end - (original.fadeOut || 0), end))
  const levelAt = (t: number) => gain * clamp(Math.min(t / fadeIn, (full - t) / fadeOut), 0, 1)
  const knots = [
    0.001,
    fadeIn - elapsed,
    full - fadeOut - elapsed,
    (full * fadeIn) / (fadeIn + fadeOut) - elapsed,
    duration - 0.004,
  ].sort((a, b) => a - b)
  amp.gain.setValueAtTime(0, at)
  for (const t of knots)
    if (t > 0 && t < duration) {
      amp.gain.linearRampToValueAtTime(levelAt(t + elapsed), at + t)
    }
  amp.gain.linearRampToValueAtTime(0, at + duration)
  src.start(at, offset)
  src.stop(at + duration)
  src.addEventListener('ended', () => amp.disconnect(), { once: true })
}

// Half-open windows ensure every note and sample is scheduled exactly once.
// On a seek (or loop boundary) resume notes and buffers already in progress.
function schedule(
  mix: Mixer,
  project: Project,
  pool: AudioPool,
  from: number,
  to: number,
  at: number,
  chase: boolean,
  boundary: number,
  metro: boolean,
  tracks?: Set<string>,
) {
  const map = timing(project)
  if (!tracks) mix.scheduleEffects({ map, from, to, at, chase })
  const when = (beat: number) => at + Math.max(0, map.span(from, beat))
  for (const track of project.tracks) {
    if (tracks && !tracks.has(track.id)) continue
    const out = mix.channels.get(track.id)!.sequence
    if (chase) mix.channels.get(track.id)!.automate(track, from, at, map, boundary)
    for (const clip of track.clips) {
      const end = Math.min(boundary, clip.start + clip.duration)
      if (clip.muted || end <= from || clip.start >= to - epsilon) continue
      if (clip.audio) {
        if (!chase && clip.start < from - epsilon) continue
        const start = Math.max(from, clip.start)
        sample(out, clip, project, pool, when(start), map.span(clip.start, start), map.span(start, end))
        continue
      }
      for (const note of clip.notes) {
        const beat = clip.start + note.start
        if (beat >= to - epsilon || beat >= end || (!chase && beat < from - epsilon)) continue
        const start = Math.max(from, beat)
        const duration = Math.min(end, beat + note.duration) - start
        if (duration <= epsilon || (track.instrument === 'drums' && start - beat > 0.01)) continue
        voice(
          out,
          track,
          note.pitch,
          note.velocity,
          when(start),
          map.span(start, start + duration),
          map.span(beat, start),
          clip.gain ?? 1,
        )
      }
    }
  }
  if (metro) meter(project).clicks(from, to, (b, down) => click(mix.metro, when(b), down))
}

export class AudioEngine {
  private mixer?: Mixer
  private context?: AudioContext
  private assets: AudioPool = new Map()
  private loadId = 0
  private project?: Project
  private held = new Map<string, () => void>()
  private timer?: number
  private start = 0
  private anchor = 0
  private next = 0
  private loop = false
  private metro = false
  private missed = 0
  private strained = false
  private switches = new Map<string, number>()
  private readonly wake = () => this.tick()

  private unlock() {
    const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }))
    const resumed = ctx.resume()
    if (!this.mixer) {
      this.mixer = new Mixer(ctx)
      shareSound(ctx, this.mixer.monitor.node)
      if (this.project) this.mixer.set(this.project)
    }
    return resumed
  }

  async ready(project: Project) {
    await this.unlock()
    await this.load(project)
  }

  async load(source: Project) {
    const project = unrolled(source)
    const id = ++this.loadId
    // Coalesce pitch-slider updates before copying a long recording into the
    // stretch worker. Existing buffers can be reused immediately on edits.
    if (
      this.timer &&
      !gridLane(project.tracks[0]) &&
      project.tracks.some((t) => t.clips.some((c) => c.audio && !lookup(this.assets, c, project)))
    ) {
      await new Promise((resolve) => setTimeout(resolve, 60))
      if (id !== this.loadId) return
    }
    const ctx = this.context ?? new OfflineAudioContext(2, 1, 44100)
    const [pool] = await Promise.all([
      loadClips(ctx, project),
      loadInstruments(ctx, project),
      loadSamplers(ctx, project),
      prepareSidechain(ctx, project),
      prepareOrbit(ctx, project),
    ])
    if (id !== this.loadId) return
    if (this.mixer && project.tracks.some((t) => t.duck) && this.project === project) this.mixer.set(project)
    const old = this.assets
    this.assets = pool
    if (this.timer && project === this.project) {
      const changed = project.tracks.filter((t) => {
        const live = gridLane(t)
        if (!live) return t.clips.some((c) => c.audio && lookup(old, c, project) !== lookup(pool, c, project))
        // Ignore newly decoded regions outside the lookahead window.
        const pos = this.position(),
          until = this.beatAt(this.next)
        const first = t.clips.find(
          (c) =>
            c.audio &&
            c.start + c.duration > pos &&
            c.start < until &&
            lookup(old, c, project) !== lookup(pool, c, project),
        )
        if (!first) return false
        if (first.start <= pos) return !this.switches.has(t.id)
        this.defer(t.id, first.start)
        return false
      })
      if (changed.length) this.reschedule(changed, false)
    }
  }

  play(source: Project, beat: number, loop: boolean, metro: boolean, preRoll = 0) {
    const project = unrolled(source)
    if (!this.context || !this.mixer) throw new Error('Audio is not ready')
    this.stop()
    this.project = project
    this.mixer.set(project)
    this.loop = loop && project.loopEnd - project.loopStart >= 0.01
    this.metro = metro
    this.anchor = beat >= project.loopEnd && this.loop ? project.loopStart : beat
    const cue = this.context.currentTime + 0.014
    const sig = meter(project).at(this.anchor),
      tick = (sig.tick * 60) / timing(project).tempo(this.anchor)
    for (let i = 0; i < preRoll; i++) click(this.mixer.metro, cue + i * tick, i % sig.beats === 0)
    this.start = this.next = cue + preRoll * tick
    this.mixer.syncEffects(this.anchor, this.start)
    this.relieve(false)
    this.timer = window.setInterval(this.wake, 32)
    document.addEventListener('visibilitychange', this.wake)
    this.tick()
  }

  update(source: Project, loop: boolean, metro: boolean) {
    const project = unrolled(source)
    const previous = this.project
    if (!previous || !this.timer) {
      this.project = project
      this.mixer?.set(project)
      return
    }
    if (
      timing(previous) !== timing(project) ||
      meter(previous) !== meter(project) ||
      loop !== this.loop ||
      (loop && (project.loopStart !== previous.loopStart || project.loopEnd !== previous.loopEnd))
    ) {
      this.play(project, this.position(), loop, metro)
      return
    }
    const clickChanged = metro !== this.metro || project.beats !== previous.beats
    this.metro = metro
    this.project = project
    this.mixer!.set(project)
    const changed = project.tracks.filter((t) => {
      const old = previous.tracks.find((p) => p.id === t.id)
      if (old && old.clips !== t.clips) {
        const beat = switchBeat(old, t)
        if (beat !== undefined && Number.isFinite(beat) && beat > this.position() + epsilon) {
          this.defer(t.id, beat)
          return false
        }
      }
      return (
        !old ||
        old.clips !== t.clips ||
        old.automation !== t.automation ||
        old.curves !== t.curves ||
        old.instrument !== t.instrument ||
        old.wave !== t.wave ||
        !!old.orbit !== !!t.orbit ||
        !!old.monk !== !!t.monk ||
        old.program !== t.program ||
        old.sampler !== t.sampler ||
        old.zones !== t.zones ||
        old.articulation !== t.articulation ||
        old.midiFx !== t.midiFx ||
        old.pads !== t.pads ||
        old.mapping !== t.mapping ||
        old.detune !== t.detune
      )
    })
    if (changed.length || clickChanged) this.reschedule(changed, clickChanged)
  }

  stop() {
    if (!this.timer) return
    this.anchor = this.position()
    window.clearInterval(this.timer)
    document.removeEventListener('visibilitychange', this.wake)
    this.timer = undefined
    this.switches.clear()
    this.mixer!.channels.forEach((channel) => channel.reset())
    this.mixer!.resetMetro()
  }

  elapsed() {
    return this.timer && this.context ? this.context.currentTime - this.start : 0
  }
  // Replace automation in the scheduling window without restarting voices.
  // Repeat boundaries can already be queued in Web Audio's look-ahead.
  ride(id: string, key: import('./model').Parameter, next: number | import('./model').AutomationPoint[]) {
    const channel = this.mixer?.channels.get(id),
      p = this.project
    if (!this.timer || !this.context || !channel || !p) return
    const at = Math.max(this.context.currentTime, this.start)
    const beat = this.beatAt(at),
      map = timing(p)
    channel.ride(key, next, beat, at, map, this.loop ? p.loopEnd : Infinity)
    if (this.loop && Array.isArray(next)) {
      const span = map.span(p.loopStart, p.loopEnd)
      if (span > 0)
        for (let t = at + map.span(beat, p.loopEnd); t < this.next; t += span)
          channel.ride(key, next, p.loopStart, t, map, p.loopEnd)
    }
  }
  dispose() {
    this.stop()
    this.loadId++
    const ctx = this.context
    this.context = undefined
    this.mixer?.channels.forEach((c) => c.close())
    this.mixer?.buses.forEach((b) => b.close())
    this.mixer = undefined
    this.assets = new Map()
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }
  leadTime() {
    return this.timer && this.context ? Math.max(0, this.start - this.context.currentTime) : 0
  }
  position() {
    if (!this.timer) return this.anchor
    return this.beatAt(this.context!.currentTime)
  }

  private beatAt(at: number) {
    const p = this.project!
    return transportBeat(p, this.anchor, at - this.start, this.loop)
  }

  private defer(id: string, beat: number) {
    // Queue only the first switch. Later events already exist in the new
    // project's scheduled rows and will be read in the normal fill pass.
    const at = Math.min(
      this.switches.get(id) ?? Infinity,
      this.start + timing(this.project!).span(this.anchor, beat),
    )
    if (at >= this.next) {
      this.switches.set(id, at)
      return
    }
    this.switches.delete(id)
    const time = Math.max(at, this.context!.currentTime)
    this.mixer!.channels.get(id)?.switchAt(time)
    this.fill(time, this.next, true, false, new Set([id]))
  }
  private reschedule(tracks: Track[], metro: boolean) {
    for (const track of tracks) {
      this.switches.delete(track.id)
      this.mixer!.channels.get(track.id)?.reset()
    }
    if (metro) this.mixer!.resetMetro()
    this.fill(
      Math.max(this.start, this.context!.currentTime),
      this.next,
      true,
      metro && this.metro,
      new Set(tracks.map((t) => t.id)),
    )
  }

  private fill(at: number, until: number, chase: boolean, metro: boolean, tracks?: Set<string>) {
    const p = this.project!,
      map = timing(p)
    const boundary = this.loop ? p.loopEnd : Infinity
    let beat = this.beatAt(at)
    if (this.loop && Math.abs(beat - p.loopStart) <= epsilon) chase = true
    while (at < until - epsilon) {
      const to = Math.min(boundary, map.advance(beat, until - at))
      schedule(this.mixer!, p, this.assets, beat, to, at, chase, boundary, metro, tracks)
      if (to < boundary) break
      at += map.span(beat, to)
      beat = p.loopStart
      chase = true
    }
  }

  // Each pass starts with full voices. If the audio thread falls behind, play
  // the rest of it with lighter ones and hold fewer of them in the queue.
  private relieve(on: boolean) {
    this.strained = on
    this.missed = dropouts(this.context!)
    strain(this.context!, on)
    this.mixer!.lighten(on)
  }

  private tick() {
    if (!this.timer) return
    if (!this.strained && dropouts(this.context!) > this.missed + 1) this.relieve(true)
    const now = this.context!.currentTime
    // Keep a second of music plus scheduling margin queued on the audio clock
    // through UI stalls. Build the reserve over several ticks so Play and seek
    // still only construct a short first batch of voices. Live grid launches
    // can replace upcoming rows, so keep their short scheduling window.
    let at = Math.max(now, this.next)
    const until = document.hidden
      ? now + 2.1
      : Math.min(now + (gridLane(this.project!.tracks[0]) ? 0.22 : this.strained ? 0.5 : 1.25), at + 0.22)
    if (this.next >= until) return
    let chase = this.next === this.start || now > this.next
    while (this.switches.size) {
      const due = Math.min(...this.switches.values())
      if (due >= until) break
      if (at < due) {
        this.fill(at, due, chase, this.metro)
        at = due
        chase = false
      }
      for (const [id, when] of this.switches) {
        if (when > at + epsilon) continue
        this.switches.delete(id)
        this.mixer!.channels.get(id)?.switchAt(at)
      }
    }
    this.fill(at, until, chase, this.metro)
    this.next = until
  }

  noteOn(track: Track, pitch: number, velocity: number, source = 'local') {
    void this.unlock()
    this.noteOff(track.id, pitch, source)
    const solo = this.project?.tracks.some((t) => t.solo) ?? false
    const strip = this.mixer!.setTrack(track, solo)
    strip.prepareLive()
    const out = strip.input
    const release = voice(out, track, pitch, velocity, this.context!.currentTime)
    this.held.set(source + ':' + track.id + ':' + pitch, release)
  }

  noteOff(trackId: string, pitch: number, source = 'local') {
    const key = source + ':' + trackId + ':' + pitch
    this.held.get(key)?.()
    this.held.delete(key)
  }

  control(track: Track, key: import('./model').Parameter, value: number) {
    if (!this.mixer) return
    const strip = this.mixer.channels.get(track.id) ?? this.mixer.setTrack(track, false)
    strip.control(key, value)
  }
  resetLive(trackId: string) {
    this.mixer?.channels.get(trackId)?.resetLive()
  }

  moveOrbit(id: string, x: number, y: number) {
    this.mixer?.channels.get(id)?.moveOrbit(x, y)
  }
  resetOrbit(id: string) {
    this.mixer?.channels.get(id)?.resetOrbit()
  }
  level(trackId?: string) {
    if (!this.mixer) return 0
    return this.mixer.meterFor(trackId)?.read() ?? 0
  }
  spectrum(id?: string) {
    return this.mixer?.meterFor(id)?.node
  }
  reduction(id: string) {
    return this.mixer?.channels.get(id)?.detector.reduction || 0
  }
  stereoScope() {
    return this.mixer?.stereoMonitor()
  }
  get masterReduction() {
    return -(this.mixer?.compressor.reduction || 0)
  }

  async render(source: Project, options?: RenderOptions) {
    const project = unrolled(source)
    options?.signal?.throwIfAborted()
    const { length, end, rate } = renderGeometry(project, options)
    if (length > 60 * 20 * rate) throw new Error('A mix can be up to 20 minutes long. Export it in parts: set the loop around each part, then choose Loop only.')
    // Studio mode sends every frame through the built-in compressor. Its
    // fixed 6 ms lookahead shifts the whole file later than MIDI and stems,
    // and cuts that much off a fixed-length loop. Render the extra frames
    // and exclude only this delay, not the user's insert effects or silence.
    const lookahead = options?.capture || project.masterMode === 'clean' ? 0 : Math.floor(rate * 0.006)
    const ctx = new OfflineAudioContext(2, length + lookahead, rate)
    const [pool] = await Promise.all([
      loadClips(ctx, project),
      loadInstruments(ctx, project),
      loadSamplers(ctx, project),
      prepareSidechain(ctx, project),
      prepareOrbit(ctx, project),
    ])
    options?.signal?.throwIfAborted()
    const mixer = new Mixer(ctx)
    mixer.set(project)
    if (options?.capture)
      mixer.capture(options.capture.tap, options.capture.kind === 'source', options.preFader)
    // Only queue a few seconds of notes at a time. Otherwise every future
    // oscillator participates in each render quantum, even on a long song.
    const map = timing(project)
    const start = options?.audition?.from ?? 0
    const origin = map.seconds(start)
    const limit = options?.audition?.to ?? (options?.fixed ? project.loopEnd : Infinity)
    for (const strip of mixer.channels.values())
      orbitOutput(strip.sequence)?.prequeue(map, start, options?.audition?.to)
    const span = map.span(start, Math.min(end, limit))
    const step = typeof ctx.suspend === 'function' ? 3 : Math.max(span, 1)
    const chunk = (time: number) =>
      schedule(
        mixer,
        project,
        pool,
        time === 0 ? start : map.beat(origin + time),
        Math.min(end, map.beat(origin + time + step)),
        time,
        time === 0,
        limit,
        false,
      )
    chunk(0)
    let pause = step < span ? ctx.suspend(step - 0.05) : undefined
    const rendered = ctx.startRendering()
    for (let time = step; pause; time += step) {
      await pause
      if (options?.signal?.aborted) {
        await ctx.resume()
        await rendered
        options.signal.throwIfAborted()
      }
      chunk(time)
      pause = time + step < span ? ctx.suspend(time + step - 0.05) : undefined
      await ctx.resume()
    }
    const { masterWav } = await import('./mastering')
    const buffer = await rendered
    options?.signal?.throwIfAborted()
    return masterWav(
      {
        sampleRate: rate,
        length,
        numberOfChannels: buffer.numberOfChannels,
        getChannelData: (channel) => buffer.getChannelData(channel).subarray(lookahead),
      },
      options,
    )
  }
}

export const engine = new AudioEngine()
