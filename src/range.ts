import type { Project, Track } from './model'
import { sliceClip } from './utils'

export function loopProject(project: Project): Project {
  const { loopStart: start, loopEnd: end } = project
  const tracks = project.tracks.map((t) => {
    const clips = t.clips.flatMap((c) => {
      const a = Math.max(start, c.start),
        b = Math.min(end, c.start + c.duration)
      if (a >= b) return []
      const trimmed = sliceClip(c, a - c.start, b - a, project.bpm)
      return [
        {
          ...trimmed,
          start: a - start,
          fadeIn: Math.max(0, (c.fadeIn || 0) - (a - c.start)),
          fadeOut: Math.max(0, (c.fadeOut || 0) - (c.start + c.duration - b)),
        },
      ]
    })
    return { ...t, clips, automation: cutCurve(t.automation, start, end) }
  })
  return {
    ...project,
    tracks,
    loopStart: 0,
    loopEnd: end - start,
    markers: project.markers
      ?.filter((m) => m.beat >= start && m.beat < end)
      .map((m) => ({ ...m, beat: m.beat - start })),
  }
}
function cutCurve(automation: Track['automation'], start: number, end: number) {
  if (!automation?.length) return
  const points = [...automation].sort((a, b) => a.beat - b.beat)
  const value = (time: number) => {
    const i = points.findIndex((p) => p.beat >= time)
    if (i < 0) return points.at(-1)!.value
    if (!i) return points[0].value
    const a = points[i - 1],
      b = points[i]
    return a.value + (b.value - a.value) * ((time - a.beat) / (b.beat - a.beat))
  }
  return [
    { beat: 0, value: value(start) },
    ...points.filter((p) => p.beat > start && p.beat < end).map((p) => ({ ...p, beat: p.beat - start })),
    { beat: end - start, value: value(end) },
  ]
}
