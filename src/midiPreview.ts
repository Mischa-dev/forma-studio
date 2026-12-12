import { prepareOrbit } from './orbit/output'
import { timing } from './conductor'
import { loadInstruments } from './instruments'
import { loadSamplers } from './samplerVoice'
import { Mixer } from './mixer'
import { voice } from './synthesis'
import type { Clip, Project, Track, Note } from './model'

/** Private playback. The studio transport, shared session and project remain untouched. */
export function audition(
  project: Project,
  track: Track,
  clip: Clip,
  notes: Note[],
  startBeat: number,
  position: (beat: number) => void,
  complete: (error?: string) => void,
) {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  const version = { ...track, id: '@midi-preview', mute: false, solo: false, clips: [] }
  const p = { ...project, tracks: [version], fx: undefined }
  let mixer: Mixer | undefined
  let timer = 0,
    frame = 0,
    cancelled = false
  const map = timing(project),
    span = (a: number, b: number) => map.span(clip.start + a, clip.start + b)
  const stop = () => {
    if (cancelled) return
    cancelled = true
    clearInterval(timer)
    cancelAnimationFrame(frame)
    const active = mixer
    if (active) active.master.gain.setTargetAtTime(0, ctx.currentTime, 0.004)
    window.setTimeout(() => {
      active?.channels.forEach((channel) => channel.close())
      void ctx.close()
    }, 30)
  }
  const run = async () => {
    await Promise.all([ctx.resume(), loadInstruments(ctx, p), loadSamplers(ctx, p), prepareOrbit(ctx, p)])
    if (cancelled) return
    const mix = (mixer = new Mixer(ctx))
    mix.set(p)
    const channel = mix.channels.get(version.id)!
    const start = ctx.currentTime + 0.025
    mix.syncEffects(clip.start + startBeat, start)
    channel.automate(version, clip.start + startBeat, start, map, clip.start + clip.duration)
    mix.scheduleEffects({
      map,
      from: clip.start + startBeat,
      to: clip.start + clip.duration,
      at: start,
      chase: true,
    })
    const list = notes.slice().sort((a, b) => a.start - b.start)
    let next = 0
    const since = () => map.advance(clip.start + startBeat, ctx.currentTime - start) - clip.start
    const tick = () => {
      const now = Math.max(startBeat, since())
      while (next < list.length && list[next].start < map.advance(clip.start + now, 0.13) - clip.start) {
        const n = list[next++]
        const from = Math.max(n.start, now)
        const play = Math.min(n.start + n.duration, clip.duration) - from
        if (play <= 0 || (track.instrument === 'drums' && from - n.start > 0.02)) continue
        voice(
          channel.sequence,
          version,
          n.pitch,
          n.velocity * (clip.gain ?? 1),
          start + span(startBeat, from),
          span(from, from + play),
          span(n.start, from),
        )
      }
      if (span(clip.duration, now) > Math.min(track.release, 0.55)) {
        stop()
        complete()
      }
    }
    const draw = () => {
      position(Math.max(startBeat, Math.min(clip.duration, since())))
      frame = requestAnimationFrame(draw)
    }
    timer = window.setInterval(tick, 38)
    tick()
    draw()
  }
  void run().catch((error) => {
    if (cancelled) return
    stop()
    complete(error instanceof Error ? error.message : 'Preview unavailable')
  })
  return stop
}
