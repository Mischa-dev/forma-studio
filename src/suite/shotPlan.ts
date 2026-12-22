import { table } from './table'
import { type Doc, type Item, type Shot, type Point, clamp } from './model'
/** One file of a shot. Times count from the start of the shot. */
export type ShotLayer = {
  file: number
  lane?: 'over' | 'under'
  from: number
  duration: number
  props?: Partial<Item>
  project?: import('./model').Reference
}
export type ShotPlan = {
  /** Width and height of the movie, when the first file doesn't decide it. */
  size?: [number, number]
  soundtrack?: {
    name: string
    offset: number
    duration: number
    volume: number
    repeat: boolean
    fade: number
    project?: import('./model').Reference
  }
  frames: { name: string; duration: number; shot?: Shot; layers?: ShotLayer[] }[]
  subtitles: boolean
  animate: boolean
}
export function story(d: Doc) {
  return d.items
    .filter((i) => i.type === 'frame' && !i.hidden)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
}
export function sequence<T extends { duration: number }>(frames: T[], fps = 30, uniform?: number) {
  // Keep accumulated time on the frame grid. Rounding individual durations
  // independently drifts noticeably on a long sequence of short cuts.
  let sum = 0,
    last = 0
  return frames.map((frame, index) => {
    sum += clamp(uniform ?? frame.duration, 0.04, 3600)
    const next = Math.max(last + 1, Math.round(sum * fps))
    const row = { frame, index, start: last / fps, end: next / fps, duration: (next - last) / fps }
    last = next
    return row
  })
}
export type Camera = { x: number; y: number; scale: number }
export function camera(
  m: Shot['movement'],
  size: Pick<Doc, 'width' | 'height'>,
  center: Point,
  t: number,
): Camera {
  const { width, height } = size
  const x = center.x,
    y = center.y
  switch (m) {
    case 'Push in':
      return { x, y, scale: 1 + 0.18 * t }
    case 'Pull out':
      return { x, y, scale: 1.18 - 0.18 * t }
    case 'Pan left':
    case 'Pan right':
      return { x: x + width * 0.076 * (m === 'Pan left' ? 1 : -1) * (2 * t - 1), y, scale: 1.16 }
    case 'Tilt up':
    case 'Tilt down':
      return { x, y: y + height * 0.076 * (m === 'Tilt up' ? 1 : -1) * (2 * t - 1), scale: 1.16 }
    default:
      return { x, y, scale: 1 }
  }
}
export const shotNo = (n: number) => String(n + 1).padStart(2, '0')
export function shotName(i: Pick<Item, 'name'>, index: number) {
  return i.name.trim() || 'Shot ' + shotNo(index)
}
export function csv(d: Doc) {
  const rows = sequence(story(d), d.fps)
  return table([
    [
      'Shot',
      'Title',
      'Start (s)',
      'End (s)',
      'Duration (s)',
      'Status',
      'Framing',
      'Camera movement',
      'Lens',
      'Location',
      'Assigned to',
      'Take',
      'Direction',
      'Dialogue',
      'Due date',
      'Priority',
    ],
    ...rows.map(({ frame: f, start, end, index, duration }) => {
      const s = f.shot || {}
      return [
        index + 1,
        shotName(f, index),
        start.toFixed(3),
        end.toFixed(3),
        duration.toFixed(3),
        s.status || 'Planned',
        s.framing || '',
        s.movement || 'Static',
        s.lens,
        s.location,
        s.owner,
        s.take,
        s.direction,
        s.dialogue,
        s.due,
        s.priority || 'Normal',
      ]
    }),
  ])
}
