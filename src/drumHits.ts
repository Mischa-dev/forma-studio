import { loopCore } from './regionLoops'
import { makeTrack } from './music'
import { uid, type Clip, type Project } from './model'
import { timing } from './conductor'
import { sourceMap } from './tempoEdits'
import { drums } from './rhythm'
import type { Rhythm } from './warp'

// The audio player's steady-rate path leaves untagged audio at native
// speed. Mapped playback (including clips with their own tempo points)
// instead starts its source clock at the project base BPM.
export function sourceClock(p: Project, c: Clip) {
  const steady = !c.sourceTempos?.length && timing(p).steady(c.start, c.start + c.duration)
  return sourceMap(c, steady || p.bpm)
}

export function stillCurrent(p: Project, source: Project, trackId: string, c: Clip) {
  const live = p.tracks.find((t) => t.id === trackId)?.clips.find((x) => x.id === c.id)
  const now = live && loopCore(live)
  return (
    !!now &&
    now.audio === c.audio &&
    now.start === c.start &&
    now.duration === c.duration &&
    now.offset === c.offset &&
    now.reverse === c.reverse &&
    now.sourceBpm === c.sourceBpm &&
    JSON.stringify(now.sourceTempos) === JSON.stringify(c.sourceTempos) &&
    p.bpm === source.bpm &&
    JSON.stringify(p.tempos) === JSON.stringify(source.tempos)
  )
}

export function drumHits(p: Project, c: Clip, info: Pick<Rhythm, 'attacks'>, pitch: number, gate = 0) {
  const clock = sourceClock(p, c)
  const end = clock.seconds(c.duration)
  const hits = info.attacks
    .map(({ seconds, level }) => ({
      start: c.reverse ? c.duration - clock.beat(Math.max(0, end - seconds)) : clock.beat(seconds),
      level,
    }))
    .filter((x) => x.start >= -1e-8 && x.start < c.duration - 1e-8)
    .sort((a, b) => a.start - b.start)
  // Analyze in the order the sound is heard. Only reverse the clock
  // above, not the list of attacks again. Keep the actual playing feel.
  const notes = hits
    .filter((h) => h.level * 100 >= gate)
    .map(({ start, level }, i, active) => ({
      id: uid(),
      pitch,
      start: Math.max(0, start),
      velocity: 0.2 + 0.75 * Math.sqrt(level),
      duration: Math.min(0.125, (active[i + 1]?.start ?? c.duration) - start),
    }))
  const pattern: Clip = {
    id: uid(),
    name: drums[pitch] + ' hits',
    start: c.start,
    duration: c.duration,
    notes,
  }
  const track = { ...makeTrack('drums', p.tracks.length), name: pattern.name, clips: [pattern] }
  return { track, pattern, hits }
}
