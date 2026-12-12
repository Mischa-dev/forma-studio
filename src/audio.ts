import type { MasterOptions } from './mastering'
import { clamp, type Clip, type Project, type Track } from './model'
import { loadInstruments } from './instruments'
import { loadSamplers } from './samplerVoice'
import { fxTail } from './fx'
import { loadClips, lookup, type AudioPool } from './audioBuffers'
import { Mixer } from './mixer'
import { click, voice } from './synthesis'

const epsilon = 1e-6
const seconds = (p: Project) => 60 / p.bpm

function automate(out: GainNode, track: Track, beat: number, at: number, spb: number, boundary: number) {
  if (!track.automation?.length) return
  const points = [...track.automation].sort((a, b) => a.beat - b.beat)
  const gain = out.gain
  gain.cancelScheduledValues(at)
  let last = points[0],
    value = last.value
  for (const point of points) {
    if (point.beat > beat) {
      const fraction = Math.max(0, beat - last.beat) / (point.beat - last.beat || 1)
      value = last.value + fraction * (point.value - last.value)
      break
    }
    last = point
    value = last.value
  }
  gain.setValueAtTime(value, at)
  let previous = { beat, value }
  for (const point of points)
    if (point.beat > beat) {
      if (point.beat >= boundary) {
        // Finish the ramp just before the next cycle resets this parameter.
        const fraction = (boundary - previous.beat) / (point.beat - previous.beat)
        gain.linearRampToValueAtTime(
          previous.value + (point.value - previous.value) * fraction,
          Math.max(at, at + (boundary - beat) * spb - 1 / out.context.sampleRate),
        )
        break
      }
      gain.linearRampToValueAtTime(point.value, at + (point.beat - beat) * spb)
      previous = point
    }
}

function sample(
  out: GainNode,
  clip: Clip,
  bpm: number,
  pool: AudioPool,
  at: number,
  elapsed: number,
  duration: number,
) {
  const data = lookup(pool, clip, bpm)
  if (!data) return
  const { buffer, rate, stretch } = data
  const ctx = out.context,
    src = ctx.createBufferSource(),
    amp = ctx.createGain()
  src.buffer = buffer
  src.playbackRate.value = rate
  const spb = 60 / bpm
  let offset = (clip.offset || 0) * stretch
  if (clip.reverse) offset = Math.max(0, buffer.duration - offset - clip.duration * spb * rate)
  offset += elapsed * rate
  duration = Math.min(duration, (buffer.duration - offset) / rate)
  if (duration <= 0) return
  src.connect(amp).connect(out)
  const gain = (clip.gain ?? 1) * 0.8
  const fadeIn = Math.max(0.001, (clip.fadeIn || 0) * spb)
  const fadeOut = Math.max(0.004, (clip.fadeOut || 0) * spb)
  const full = clip.duration * spb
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
  const spb = seconds(project)
  for (const track of project.tracks) {
    if (tracks && !tracks.has(track.id)) continue
    const out = mix.channels.get(track.id)!.sequence
    if (chase) automate(out, track, from, at, spb, boundary)
    for (const clip of track.clips) {
      const end = Math.min(boundary, clip.start + clip.duration)
      if (clip.muted || end <= from || clip.start >= to - epsilon) continue
      if (clip.audio) {
        if (!chase && clip.start < from - epsilon) continue
        const start = Math.max(from, clip.start)
        sample(
          out,
          clip,
          project.bpm,
          pool,
          at + (start - from) * spb,
          (start - clip.start) * spb,
          (end - start) * spb,
        )
        continue
      }
      for (const note of clip.notes) {
        const beat = clip.start + note.start
        if (beat >= to - epsilon || beat >= end || (!chase && beat < from - epsilon)) continue
        const start = Math.max(from, beat)
        const duration = Math.min(end, beat + note.duration) - start
        if (duration <= epsilon || (track.instrument === 'drums' && start - beat > 0.01)) continue
        const velocity = note.velocity * (clip.gain ?? 1)
        voice(
          out,
          track,
          note.pitch,
          velocity,
          at + (start - from) * spb,
          duration * spb,
          (start - beat) * spb,
        )
      }
    }
  }
  if (metro)
    for (let b = Math.ceil(from - epsilon); b < to - epsilon; b++) {
      click(mix.metro, at + Math.max(0, b - from) * spb, b % project.beats === 0)
    }
}

function wrap(position: number, project: Project, loop: boolean) {
  const { loopStart, loopEnd } = project
  const length = loopEnd - loopStart
  if (!loop || length < 0.01 || position < loopEnd) return position
  return loopStart + ((position - loopEnd) % length)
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
  private readonly wake = () => this.tick()

  private unlock() {
    const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }))
    const resumed = ctx.resume()
    if (!this.mixer) {
      this.mixer = new Mixer(ctx)
      if (this.project) this.mixer.set(this.project)
    }
    return resumed
  }

  async ready(project: Project) {
    await this.unlock()
    await this.load(project)
  }

  async load(project: Project) {
    const id = ++this.loadId
    // Coalesce pitch-slider updates before copying a long recording into the
    // stretch worker. Existing buffers can be reused immediately on edits.
    if (
      this.timer &&
      project.tracks.some((t) => t.clips.some((c) => c.audio && !lookup(this.assets, c, project.bpm)))
    ) {
      await new Promise((resolve) => setTimeout(resolve, 60))
      if (id !== this.loadId) return
    }
    const ctx = this.context ?? new OfflineAudioContext(2, 1, 44100)
    const [pool] = await Promise.all([
      loadClips(ctx, project),
      loadInstruments(ctx, project),
      loadSamplers(ctx, project),
    ])
    if (id !== this.loadId) return
    const old = this.assets
    this.assets = pool
    if (this.timer && project === this.project) {
      const changed = project.tracks.filter((t) =>
        t.clips.some((c) => c.audio && lookup(old, c, project.bpm) !== lookup(pool, c, project.bpm)),
      )
      if (changed.length) this.reschedule(changed, false)
    }
  }

  play(project: Project, beat: number, loop: boolean, metro: boolean, preRoll = 0) {
    if (!this.context || !this.mixer) throw new Error('Audio is not ready')
    this.stop()
    this.project = project
    this.mixer.set(project)
    this.loop = loop && project.loopEnd - project.loopStart >= 0.01
    this.metro = metro
    this.anchor = beat >= project.loopEnd && this.loop ? project.loopStart : beat
    const cue = this.context.currentTime + 0.014
    for (let i = 0; i < preRoll; i++)
      click(this.mixer.metro, cue + i * seconds(project), i % project.beats === 0)
    this.start = this.next = cue + preRoll * seconds(project)
    this.mixer.syncEffects(this.anchor, this.start)
    this.timer = window.setInterval(this.wake, 32)
    document.addEventListener('visibilitychange', this.wake)
    this.tick()
  }

  update(project: Project, loop: boolean, metro: boolean) {
    const previous = this.project
    if (!previous || !this.timer) {
      this.project = project
      this.mixer?.set(project)
      return
    }
    if (
      previous.bpm !== project.bpm ||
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
      return (
        !old ||
        old.clips !== t.clips ||
        old.automation !== t.automation ||
        old.instrument !== t.instrument ||
        old.wave !== t.wave ||
        old.program !== t.program ||
        old.sampler !== t.sampler ||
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
    this.mixer!.channels.forEach((channel) => channel.reset())
    this.mixer!.resetMetro()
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
    return wrap(this.anchor + Math.max(0, at - this.start) / seconds(p), p, this.loop)
  }

  private reschedule(tracks: Track[], metro: boolean) {
    for (const track of tracks) this.mixer!.channels.get(track.id)?.reset()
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
      spb = seconds(p)
    const boundary = this.loop ? p.loopEnd : Infinity
    let beat = this.beatAt(at)
    if (this.loop && Math.abs(beat - p.loopStart) <= epsilon) chase = true
    while (at < until - epsilon) {
      const to = Math.min(boundary, beat + (until - at) / spb)
      schedule(this.mixer!, p, this.assets, beat, to, at, chase, boundary, metro, tracks)
      if (to < boundary) break
      at += (to - beat) * spb
      beat = p.loopStart
      chase = true
    }
  }

  private tick() {
    if (!this.timer) return
    const now = this.context!.currentTime
    // The Web Audio clock drives all timing. Look further ahead in background
    // tabs where browsers throttle callbacks to roughly one wake per second.
    const until = now + (document.hidden ? 2.1 : 0.22)
    if (this.next >= until) return
    this.fill(Math.max(now, this.next), until, this.next === this.start || now > this.next, this.metro)
    this.next = until
  }

  noteOn(track: Track, pitch: number, velocity: number) {
    void this.unlock()
    this.noteOff(track.id, pitch)
    const solo = this.project?.tracks.some((t) => t.solo) ?? false
    const out = this.mixer!.setTrack(track, solo).input
    const release = voice(out, track, pitch, velocity, this.context!.currentTime)
    this.held.set(track.id + ':' + pitch, release)
  }

  noteOff(trackId: string, pitch: number) {
    const key = trackId + ':' + pitch
    this.held.get(key)?.()
    this.held.delete(key)
  }

  level(trackId?: string) {
    if (!this.mixer) return 0
    return (trackId ? this.mixer.channels.get(trackId)?.monitor : this.mixer.monitor)?.read() ?? 0
  }

  async render(project: Project, options?: MasterOptions & { rate?: 44100 | 48000; fixed?: boolean }) {
    const rate = options?.rate || 44100
    const end = Math.max(
      0,
      ...project.tracks.flatMap((track) => track.clips.map((c) => c.start + c.duration)),
    )
    if (!end) throw new Error('Add a clip before exporting the mix.')
    const tail =
      fxTail(project.fx, project.bpm) +
      Math.max(
        ...project.tracks.map(
          (t) =>
            t.release +
            fxTail(t.fx, project.bpm) +
            Math.max(t.reverb ? 1.86 : 0.05, t.delay ? 180 / project.bpm : 0),
        ),
      )
    const length = Math.ceil(
      (options?.fixed ? project.loopEnd * seconds(project) : end * seconds(project) + tail) * rate,
    )
    if (length > 60 * 20 * rate) throw new Error('The mix exceeds the 20-minute browser export limit.')
    const ctx = new OfflineAudioContext(2, length, rate)
    const [pool] = await Promise.all([
      loadClips(ctx, project),
      loadInstruments(ctx, project),
      loadSamplers(ctx, project),
    ])
    const mixer = new Mixer(ctx)
    mixer.set(project)
    // Only queue a few seconds of notes at a time. Otherwise every future
    // oscillator participates in each render quantum, even on a long song.
    const spb = seconds(project)
    const step = typeof ctx.suspend === 'function' ? 3 / spb : end
    const chunk = (beat: number) =>
      schedule(
        mixer,
        project,
        pool,
        beat,
        Math.min(end, beat + step),
        beat * spb,
        beat === 0,
        Infinity,
        false,
      )
    chunk(0)
    let pause = step < end ? ctx.suspend(step * spb - 0.05) : undefined
    const rendered = ctx.startRendering()
    for (let beat = step; pause; beat += step) {
      await pause
      chunk(beat)
      pause = beat + step < end ? ctx.suspend((beat + step) * spb - 0.05) : undefined
      await ctx.resume()
    }
    const { masterWav } = await import('./mastering')
    return masterWav(await rendered, options)
  }
}

export const engine = new AudioEngine()
