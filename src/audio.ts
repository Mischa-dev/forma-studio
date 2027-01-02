import { errorText } from './explain'
import { shareSound } from './report/sound'
import { fadeRegion, unrolled } from './regionLoops'
import { sliceClip } from './utils'
import { mixFolders } from './folderMix'
import { gridLane, switchBeat } from './scenes'
import { timing, meter, transportBeat, type TimeBase } from './conductor'
import type { MasterOptions } from './mastering'
import { clamp, type Clip, type Project, type Track } from './model'
import { loadInstruments } from './instruments'
import { loadSamplers } from './samplerVoice'
import { fxTail } from './fx'
import { loadClips, lookup, previewSource, type AudioPool } from './audioBuffers'
import { engineFor, prepareOrbit, orbitOutput } from './orbit/output'
import { prepareDynamics, usesDynamics } from './dynamics'
import { prepareSidechain } from './sidechain'
import { pluginLead } from './plugins/session'
import { printPlugins } from './plugins/print'
import { Mixer } from './mixer'
import { mixLatency } from './latency'
import { click, strain, voice } from './synthesis'
import { sounding } from './activity'
import { canFreeze, chip, fits, sameSound, staysLive, toFreeze, weigh, type Ice } from './freeze'
import { dropVoices, voicesFor, prepareVoices } from './engine/output'

export type RenderOptions = MasterOptions & {
  /** An MP3 instead of a WAV. */
  mp3?: boolean
  rate?: number
  fixed?: boolean
  capture?: import('./stemPlan').Stem
  signal?: AbortSignal
  preFader?: boolean
  /** Capture a track straight after its effects, as the freezer does. */
  print?: boolean
  onProgress?: (done: number) => void
  /** Preview an absolute interval as if starting playback at this beat. */
  audition?: { from: number; to: number; /** The longest preview allowed, in seconds. */ most?: number }
}
export function renderGeometry(project: Project, options?: RenderOptions) {
  const ids = options?.capture && new Set(options.capture.members)
  const tracks = ids ? project.tracks.filter((t) => ids.has(t.id)) : project.tracks
  const rate = options?.rate || 44100
  const end = Math.max(0, ...tracks.flatMap((track) => track.clips.map((c) => c.start + c.duration)))
  if (options?.audition) {
    const { from, to, most = 8 } = options.audition
    const seconds = timing(project).span(from, to)
    if (!Number.isFinite(seconds) || from < 0 || to > 32768 || seconds <= 0 || seconds > most + 0.001)
      throw Error('Choose a preview of up to ' + (most === 8 ? 'eight' : most) + ' seconds.')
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

/** Frames that pass before the first beat comes out of the mixer. */
function renderLatency(project: Project, rate: number, options?: RenderOptions) {
  // A frozen track's recording goes back in after its own effects, so it keeps their delay.
  if (options?.print || options?.capture?.kind === 'source') return 0
  const { tracks, buses, master } = mixLatency(project, rate)
  if (options?.capture) return tracks + (options.capture.tap.startsWith('@bus:') ? buses : 0)
  return tracks + buses + master + (project.masterMode === 'clean' ? 0 : Math.floor(rate * 0.006))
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
  if (rate === 1) offset = Math.round(offset * buffer.sampleRate) / buffer.sampleRate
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
  sounding(out, at + duration)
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
  frozen?: (track: Track) => Ice | undefined,
) {
  const map = timing(project)
  if (!tracks) mix.scheduleEffects({ map, from, to, at, chase })
  // Events begin on whole samples. A sound started between two is interpolated
  // all the way through, which takes the edge off hats and other bright sounds.
  const { sampleRate } = mix.ctx
  const when = (beat: number) =>
    Math.round((at + Math.max(0, map.span(from, beat))) * sampleRate) / sampleRate
  for (const track of project.tracks) {
    if (tracks && !tracks.has(track.id)) continue
    const strip = mix.channels.get(track.id)!
    const out = strip.sequence
    if (chase) mix.channels.get(track.id)!.automate(track, from, at, map, boundary)
    // Its recording covers the rest of the song in one go.
    const ice = frozen?.(track)
    if (ice) {
      if (chase)
        strip.playFrozen(
          ice.pieces,
          map.seconds(from),
          boundary < Infinity ? map.seconds(boundary) : Infinity,
          at,
        )
      continue
    }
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
  private freezer = new Map<string, Ice>()
  private freezing?: { id: string; abort: AbortController }
  private freezeTimer = 0
  private restTimer = 0
  private rested = 0
  private readonly frozen = (track: Track) => {
    const ice = this.freezer.get(track.id)
    return fits(ice, this.project!, track) ? ice : undefined
  }
  /** Called with a message when a track can't be frozen. */
  onFreezeError?: (track: Track, reason: string) => void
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

  /** Turn sound on without loading a song. */
  async wakeUp() {
    await this.unlock()
    return this.context!
  }
  async ready(project: Project) {
    await this.unlock()
    await this.load(project)
  }

  async load(source: Project) {
    const project = mixFolders(unrolled(source))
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
      prepareVoices(ctx),
      // Until it's ready, or where it can't run, the browser's own compressor plays instead.
      usesDynamics(project) && prepareDynamics(ctx).catch(() => {}),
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
    const project = mixFolders(unrolled(source))
    if (!this.context || !this.mixer) throw new Error('Audio is not ready')
    this.stop()
    this.project = project
    this.mixer.set(project)
    this.loop = loop && project.loopEnd - project.loopStart >= 0.01
    this.metro = metro
    this.anchor = beat >= project.loopEnd && this.loop ? project.loopStart : beat
    const cue = this.context.currentTime + Math.max(0.014, pluginLead(project.tracks))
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
    const project = mixFolders(unrolled(source))
    const previous = this.project
    if (previous !== project) this.freezeSoon(project)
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
    const wasFrozen = new Set(previous.tracks.filter(this.frozen).map((t) => t.id))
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
        wasFrozen.has(t.id) !== !!this.frozen(t) ||
        old.clips !== t.clips ||
        old.automation !== t.automation ||
        old.curves !== t.curves ||
        old.instrument !== t.instrument ||
        old.wave !== t.wave ||
        !!old.orbit !== !!t.orbit ||
        !!old.monk !== !!t.monk ||
        old.plugin?.id !== t.plugin?.id ||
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
    // Notes already handed to the audio thread have their envelope built in.
    // Replace the ones still waiting, and let sounding ones finish.
    this.refresh(
      project.tracks.filter((t) => {
        const old = previous.tracks.find((p) => p.id === t.id)
        return (
          old &&
          !changed.includes(t) &&
          (old.attack !== t.attack ||
            old.decay !== t.decay ||
            old.sustain !== t.sustain ||
            old.release !== t.release)
        )
      }),
    )
  }

  private refresh(tracks: Track[]) {
    const from = Math.max(this.start, this.context!.currentTime + 0.03)
    if (from >= this.next) return
    const ids = tracks.filter(
      (t) =>
        !engineFor(t) &&
        !gridLane(t) &&
        !this.frozen(t) &&
        !t.clips.some((c) => c.audio) &&
        dropVoices(this.mixer!.channels.get(t.id)!.sequence, from),
    )
    if (ids.length) this.fill(from, this.next, false, false, new Set(ids.map((t) => t.id)))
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
    this.settle()
  }

  // While stopped, keep checking until every tail has died away.
  private settle() {
    clearTimeout(this.restTimer)
    this.restTimer = window.setTimeout(() => {
      if (!this.timer && this.mixer && !this.mixer.rest()) this.settle()
    }, 1000)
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
    // Only the mixer's own controls can be ridden over a recording.
    if (!staysLive(key)) this.thaw(id)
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
    clearTimeout(this.restTimer)
    clearTimeout(this.freezeTimer)
    this.freezing?.abort.abort()
    this.freezer.clear()
    const ctx = this.context
    this.context = undefined
    this.mixer?.channels.forEach((c) => c.close())
    this.mixer?.buses.forEach((b) => b.close())
    this.mixer = undefined
    this.assets = new Map()
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }
  /** The clock that everything is played on, once sound is on. */
  get clock() {
    return this.context
  }
  /** When the playhead left where it started, on that clock. */
  get began() {
    return this.start
  }
  leadTime() {
    return this.timer && this.context ? Math.max(0, this.start - this.context.currentTime) : 0
  }
  position() {
    if (!this.timer) return this.anchor
    return this.beatAt(this.context!.currentTime)
  }

  /** The beat someone hears while playing a track by hand. The song waits for slow effects and their notes don't. */
  heard(trackId: string) {
    if (!this.timer) return this.anchor
    return this.beatAt(this.context!.currentTime - this.mixer!.behind(trackId))
  }
  /** Seconds from the transport to what comes out of the mixer. */
  delay() {
    if (!this.mixer) return 0
    return this.mixer.behind() + (this.project?.masterMode === 'clean' ? 0 : 0.006)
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
      schedule(this.mixer!, p, this.assets, beat, to, at, chase, boundary, metro, tracks, this.frozen)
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
    if (performance.now() - this.rested > 500) {
      this.rested = performance.now()
      this.mixer!.rest()
    }
    if (!this.strained && dropouts(this.context!) > this.missed + 1) this.relieve(true)
    const now = this.context!.currentTime
    // Keep a second of music plus scheduling margin queued on the audio clock
    // through UI stalls. Build the reserve over several ticks so Play and seek
    // still only construct a short first batch of voices. Live grid launches
    // can replace upcoming rows, so keep their short scheduling window.
    // Notes for the voice engine are only data until they sound, so it can
    // hold far more of them.
    const roomy = this.project!.tracks.some((t) => voicesFor(this.mixer!.channels.get(t.id)!.sequence))
    let at = Math.max(now, this.next)
    const until = document.hidden
      ? now + (roomy ? 5 : 2.1)
      : Math.min(
          now + (gridLane(this.project!.tracks[0]) ? 0.22 : roomy ? 5 : this.strained ? 0.5 : 1.25),
          at + 0.22,
        )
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
    // A folder's level and mute reach a note played by hand too.
    const { volume, mute } = this.project?.tracks.find((t) => t.id === track.id) ?? track
    if (volume !== track.volume || mute !== track.mute) track = { ...track, volume, mute }
    const strip = this.mixer!.setTrack(track, solo)
    strip.prepareLive()
    const out = strip.input
    const release = voice(out, track, pitch, velocity, this.context!.currentTime)
    this.held.set(source + ':' + track.id + ':' + pitch, release)
    if (!this.timer) this.settle()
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

  // Wait for a pause in editing, then record any frozen track whose recording
  // is missing or out of date. Until it's ready the track plays live.
  private freezeSoon(project = this.project, wait = 1200) {
    clearTimeout(this.freezeTimer)
    const id = this.freezing?.id
    if (this.freezing && !project?.tracks.some((t) => t.id === id && t.frozen)) this.freezing.abort.abort()
    this.freezeTimer = window.setTimeout(() => void this.freezeNext(), wait)
  }
  private readonly refused = new WeakMap<Track['clips'], Track>()
  private async freezeNext() {
    const p = this.project,
      ctx = this.context
    if (!p) return
    for (const [id] of this.freezer)
      if (!p.tracks.some((t) => t.id === id && t.frozen)) this.freezer.delete(id)
    if (this.freezing) return
    const track = p.tracks.find((t) => {
      const no = this.refused.get(t.clips)
      return t.frozen && canFreeze(t) && !this.frozen(t) && !(no && sameSound(no, t))
    })
    if (!track) return
    const abort = new AbortController()
    this.freezing = { id: track.id, abort }
    this.announce()
    try {
      const rate = ctx?.sampleRate ?? 48000
      const alone = toFreeze(p, track)
      if (renderGeometry(alone, { rate }).length > 30 * 60 * rate)
        throw Error('Tracks longer than 30 minutes can’t be frozen.')
      const { buffer } = await this.bounce(alone, { rate, print: true, signal: abort.signal })
      const pieces = chip(buffer, (channels) => {
        const piece = new AudioBuffer({
          numberOfChannels: channels.length,
          length: channels[0].length,
          sampleRate: rate,
        })
        channels.forEach((data, ch) => piece.copyToChannel(data as Float32Array<ArrayBuffer>, ch))
        return piece
      })
      const bytes = weigh(pieces)
      let held = bytes
      for (const [id, ice] of this.freezer) if (id !== track.id) held += ice.bytes
      if (held > 1024 ** 3)
        throw Error('Frozen tracks already use 1 GB of memory. Unfreeze another one first.')
      // Edited while recording: go round again with the latest version.
      const now = this.project?.tracks.find((t) => t.id === track.id)
      const ice = { project: p, track, pieces, bytes }
      if (now && fits(ice, this.project!, now)) {
        this.freezer.set(track.id, ice)
        if (this.timer) this.reschedule([now], false)
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        this.refused.set(track.clips, track)
        this.onFreezeError?.(track, errorText(e))
      }
    } finally {
      this.freezing = undefined
      this.announce()
      this.freezeSoon(this.project, 50)
    }
  }
  private thaw(id: string) {
    const track = this.project?.tracks.find((t) => t.id === id)
    if (!track || !this.frozen(track)) return
    this.freezer.delete(id)
    this.reschedule([track], false)
  }
  private listeners = new Set<() => void>()
  private announce() {
    this.listeners.forEach((fn) => fn())
  }
  /** Hear about tracks finishing or starting to freeze. */
  readonly watchFreezing = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  readonly freezingTrack = () => this.freezing?.id

  async render(project: Project, options?: RenderOptions) {
    const mixed = await this.mix(project, options)
    if (options?.mp3)
      return (await import('./mp3')).masterMp3(mixed, { ...options, onProgress: undefined, title: project.name })
    return (await import('./mastering')).masterWav(mixed, options)
  }
  /** The finished song as sound in memory. */
  async mix(project: Project, options?: RenderOptions) {
    const { buffer, length, rate, lookahead } = await this.bounce(project, options)
    return {
      sampleRate: rate,
      length,
      numberOfChannels: buffer.numberOfChannels,
      buffer,
      /** Frames of the buffer to leave out of the start. */
      late: lookahead,
      getChannelData: (channel: number) => buffer.getChannelData(channel).subarray(lookahead),
    }
  }

  private async bounce(source: Project, options?: RenderOptions) {
    const project = mixFolders(unrolled(source))
    options?.signal?.throwIfAborted()
    const { length, end, rate } = renderGeometry(project, options)
    // Reject what a WAV file can't hold before spending minutes on it.
    if (length * 2 * ((options?.bits ?? 16) / 8) > 0xffffffff - 64)
      throw new Error(
        'This mix is too long for one WAV file. Choose a lower bit depth or export it in parts.',
      )
    // Effects hold every track back until the slowest is ready, and Studio
    // mode's built-in compressor adds a fixed 6 ms. That would shift the whole
    // file later than MIDI and cut it off a fixed-length loop. Render the extra
    // frames and leave them out of the start.
    const lookahead = renderLatency(project, rate, options)
    const ctx = new OfflineAudioContext(2, length + lookahead, rate)
    const [pool] = await Promise.all([
      loadClips(ctx, project),
      loadInstruments(ctx, project),
      loadSamplers(ctx, project),
      prepareSidechain(ctx, project),
      prepareOrbit(ctx, project),
      usesDynamics(project) && prepareDynamics(ctx),
    ])
    const prints = await printPlugins(
      project,
      {
        rate,
        length: ctx.length,
        from: options?.audition?.from ?? 0,
        to: options?.audition?.to ?? (options?.fixed ? project.loopEnd : undefined),
        signal: options?.signal,
      },
      options?.onProgress,
    )
    options?.signal?.throwIfAborted()
    const mixer = new Mixer(ctx)
    mixer.set(project)
    if (options?.print) mixer.capture(project.tracks[0].id, false, false, true)
    else if (options?.capture)
      mixer.capture(options.capture.tap, options.capture.kind === 'source', options.preFader)
    // Only queue a few seconds of notes at a time. Otherwise every future
    // oscillator participates in each render quantum, even on a long song.
    const map = timing(project)
    const start = options?.audition?.from ?? 0
    const origin = map.seconds(start)
    const limit = options?.audition?.to ?? (options?.fixed ? project.loopEnd : Infinity)
    for (const strip of mixer.channels.values())
      orbitOutput(strip.sequence)?.prequeue(map, start, options?.audition?.to)
    for (const [id, buffer] of prints) {
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.connect(mixer.channels.get(id)!.sequence)
      src.start()
    }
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
      options?.onProgress?.(time / span)
      pause = time + step < span ? ctx.suspend(time + step - 0.05) : undefined
      await ctx.resume()
    }
    const buffer = await rendered
    options?.signal?.throwIfAborted()
    return { buffer, length, rate, lookahead }
  }
}

export const engine = new AudioEngine()
