import { prepareOrbit } from './orbit/output'
import { timing } from './conductor'
import { loadInstruments } from './instruments'
import { loadSamplers } from './samplerVoice'
import { prepareDynamics, usesDynamics } from './dynamics'
import { Mixer } from './mixer'
import { voice } from './synthesis'
import type { Clip, Project, Track, Note } from './model'

export type PreviewGuide = { track: Track; notes: Note[]; gain: number }

/** Private playback. The studio transport, shared session and project remain untouched. */
export function audition(
  project: Project,
  track: Track,
  clip: Clip,
  notes: Note[],
  startBeat: number,
  position: (beat: number) => void,
  complete: (error?: string) => void,
  guide?: PreviewGuide,
) {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  // Use one clock and one mixer for both sides of the comparison.
  const parts = [{ track, notes, gain: clip.gain ?? 1 }, ...(guide ? [guide] : [])].map(
    ({ track, notes, gain }, i) => ({
      track: { ...track, id: '@midi-preview-' + i, mute: false, solo: false, clips: [] },
      notes,
      gain,
    }),
  )
  const p = { ...project, tracks: parts.map((part) => part.track), fx: undefined }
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
    await Promise.all([ctx.resume(), loadInstruments(ctx, p), loadSamplers(ctx, p), prepareOrbit(ctx, p), usesDynamics(p) && prepareDynamics(ctx).catch(() => {})])
    if (cancelled) return
    const mix = (mixer = new Mixer(ctx))
    mix.set(p)
    const start = ctx.currentTime + 0.025
    mix.syncEffects(clip.start + startBeat, start)
    for (const { track } of parts)
      mix.channels
        .get(track.id)!
        .automate(track, clip.start + startBeat, start, map, clip.start + clip.duration)
    mix.scheduleEffects({
      map,
      from: clip.start + startBeat,
      to: clip.start + clip.duration,
      at: start,
      chase: true,
    })
    const list = parts
      .flatMap(({ track, notes, gain }) => notes.map((n) => ({ n, track, gain })))
      .sort((a, b) => a.n.start - b.n.start)
    const release = Math.min(0.55, Math.max(...parts.map((p) => p.track.release)))
    let next = 0
    const since = () => map.advance(clip.start + startBeat, ctx.currentTime - start) - clip.start
    const tick = () => {
      const now = Math.max(startBeat, since())
      while (next < list.length && list[next].n.start < map.advance(clip.start + now, 0.13) - clip.start) {
        const { n, track, gain } = list[next++]
        const from = Math.max(n.start, now)
        const play = Math.min(n.start + n.duration, clip.duration) - from
        if (play <= 0 || (track.instrument === 'drums' && from - n.start > 0.02)) continue
        voice(
          mix.channels.get(track.id)!.sequence,
          track,
          n.pitch,
          n.velocity,
          start + span(startBeat, from),
          span(from, from + play),
          span(n.start, from),
          gain,
        )
      }
      if (span(clip.duration, now) > release) {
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
