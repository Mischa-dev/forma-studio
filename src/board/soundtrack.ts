import { type Doc, type Item, clamp } from '../suite/model'
import { type ShotPlan, story, sequence } from '../suite/shotPlan'
import { phaseOf } from '../video/beats'
import type { Rhythm } from '../warp'

export type Bed = NonNullable<ShotPlan['soundtrack']>
export function validateBed(sound: Bed, total: number, frameCount: number) {
  if (frameCount > 499) throw Error('A movie with audio can include up to 499 stills.')
  if (sound.repeat && Math.ceil(total / sound.duration) + frameCount * 2 > 3000)
    throw Error('This would create too many repeats. Choose a longer excerpt or turn repeat off.')
}
export function canFit(count: number, duration: number, fps: number) {
  return (
    count > 0 &&
    count * Math.max(1, Math.ceil(0.04 * fps)) <= Math.round(duration * fps) &&
    duration <= count * 3600
  )
}
export function cutPoints(
  frames: Item[],
  duration: number,
  fps: number,
  mode: 'Even' | 'Proportion' | 'Beat' | 'Accent',
  bpm: number,
  offset: number,
  analysis?: Rhythm,
) {
  const n = frames.length,
    last = Math.round(duration * fps),
    space = Math.max(1, Math.ceil(0.04 * fps))
  if (!canFit(n, duration, fps)) throw Error('Use a longer excerpt or fewer shots.')
  const old = sequence(frames, fps),
    total = old.at(-1)!.end
  const points = [0]
  const period = 60 / clamp(bpm, 20, 400)
  const phase = phaseOf(analysis?.hits || [], bpm)
  const hits =
    mode === 'Accent'
      ? analysis?.hits.filter((t) => t > offset && t < offset + duration).map((t) => t - offset)
      : undefined
  const snap = (aim: number, min: number, max: number) => {
    if (mode !== 'Beat' && mode !== 'Accent') return aim
    if (hits?.length) {
      let best = Infinity,
        bias = Infinity
      for (let i = 0; i < hits.length; i++) {
        const t = hits[i],
          delta = Math.abs(t - aim)
        const score = delta + (i / Math.max(1, hits.length)) * period * 0.3
        if (score < bias && t >= min && t <= max && delta < Math.min((0.42 * duration) / n, 0.8)) {
          bias = score
          best = t
        }
      }
      if (Number.isFinite(best)) return best
    }
    const grid = phase + Math.round((aim + offset - phase) / period) * period - offset
    return grid >= min && grid <= max ? grid : aim
  }
  for (let i = 1; i < n; i++) {
    const min = points[i - 1] + space,
      max = last - space * (n - i)
    const aim = (mode === 'Proportion' ? old[i].start / total : i / n) * duration
    const cut = Math.round(snap(aim, min / fps, max / fps) * fps)
    points.push(clamp(cut, min, max))
  }
  points.push(last)
  return points
}
export function moveCut(points: number[], index: number, at: number, fps: number) {
  const next = points.slice()
  if (index <= 0 || index >= next.length - 1) return next
  const gap = Math.max(1, Math.ceil(0.04 * fps))
  next[index] = clamp(Math.round(at * fps), next[index - 1] + gap, next[index + 1] - gap)
  return next
}
export function retime(d: Doc, points: number[], fps: number, ids: string[]) {
  const rows = story(d)
  if (rows.length !== ids.length || rows.some((r, j) => r.id !== ids[j]) || d.fps !== fps)
    throw Error('Shots changed while timing. Reopen timing to include those changes.')
  if (points.length !== ids.length + 1) throw Error('Choose one start for each frame.')
  if (rows.some((f) => f.locked)) throw Error('Unlock every frame before changing shot lengths.')
  const durations = new Map(
    rows.map((frame, i) => {
      const duration = (points[i + 1] - points[i]) / fps
      if (duration < 0.04 || duration > 3600) throw Error('Keep each shot between 0.04 seconds and one hour.')
      return [frame.id, duration]
    }),
  )
  return {
    ...d,
    items: d.items.map((i) => (durations.has(i.id) ? { ...i, duration: durations.get(i.id)! } : i)),
  }
}

export function tap(points: number[], nth: number, time: number, fps: number) {
  if (nth < 1 || nth >= points.length - 1) return points
  const left = points[nth - 1],
    gap = Math.max(1, Math.ceil(0.04 * fps))
  const right = points.at(-1)!,
    count = points.length - 1 - nth,
    frame = Math.round(time * fps)
  if (frame < left + gap || right - frame < count * gap) return points
  return points.map((n, k) => (k < nth ? n : Math.round(frame + ((k - nth) * (right - frame)) / count)))
}
