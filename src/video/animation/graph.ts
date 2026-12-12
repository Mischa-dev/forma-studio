import { type Channel, type Item, type Keyframe, clamp, round } from '../../suite/model'
import { atValue, curveOf, segment, track, speed } from './curves'
import { factor } from './keys'

export function step(span: number, count: number) {
  const ideal = Math.max(span / Math.max(1, count), 1e-10)
  const scale = 10 ** Math.floor(Math.log10(ideal))
  return ([1, 2, 2.5, 5, 10].find((s) => s * scale >= ideal) || 10) * scale
}
export function ticks(start: number, end: number, step: number) {
  const first = Math.ceil((start - 1e-9) / step) * step
  return Array.from({ length: clamp(1 + Math.floor((end - first + 1e-9) / step), 0, 500) }, (_, n) =>
    round(first + n * step, 8),
  )
}
type Mode = 'Value' | 'Speed'
export type Chart = ReturnType<typeof chart>
export function chart(
  i: Item,
  ch: Channel,
  start: number,
  span: number,
  width: number,
  height: number,
  mode: Mode,
  fps: number,
) {
  const keys = track(i, ch),
    f = factor(ch)
  const left = width > 510 ? 64 : 48,
    right = width - 21,
    top = 31,
    bottom = height - 24
  const values = [atValue(i, ch, start), atValue(i, ch, start + span)]
  const samples: { t: number; value: number }[] = []
  const velocity = mode === 'Speed'
  if (velocity) {
    const n = Math.min(1200, Math.max(240, Math.round(width * 1.35)))
    for (let j = 0; j <= n; j++) {
      const t = start + (span * j) / n
      samples.push({ t, value: speed(i, ch, t) })
    }
  } else {
    for (let j = 0; j < keys.length; j++) {
      const a = keys[j],
        b = keys[j + 1]
      if (!b || b.at < start || a.at > start + span) continue
      const control = segment(ch, a, b)
      values.push(...control.map((p) => p[1]))
    }
  }
  const pad = width < 510 ? 0.2 : 0.15
  const maxSpeed = Math.max(1e-5, ...samples.map((s) => Math.abs(s.value)))
  const min = velocity ? -maxSpeed : Math.min(...values)
  const max = velocity ? maxSpeed : Math.max(...values)
  const length = Math.max(
    max - min,
    { x: 30, y: 30, rotation: 18, w: 30, h: 30, opacity: 0.15, scale: 0.15, volume: 0.15 }[ch],
  )
  const middle = (max + min) / 2
  const low = middle - length * (0.5 + pad),
    high = middle + length * (0.5 + pad)
  const end = start + span
  const x = (t: number) => left + ((right - left) * (t - start)) / span
  const t = (px: number) => start + ((px - left) / (right - left)) * span
  const y = (v: number) => bottom - ((bottom - top) * (v - low)) / (high - low)
  const v = (py: number) => low + ((bottom - py) / (bottom - top)) * (high - low)
  const spacing = step((high - low) * f, (bottom - top) / 44)
  const grid = ticks(low * f, high * f, spacing).map((q) => ({ v: q / f, y: y(q / f), label: label(q) }))
  const delta = Math.max(1, Math.round(step(span * fps, (right - left) / 83)))
  const frames = ticks(start * fps, end * fps, delta).map((n) => ({ frame: n, x: x(n / fps) }))
  return { start, end, span, width, height, left, right, top, bottom, x, t, y, v, grid, frames, samples }
}
function label(v: number) {
  return Math.abs(v) >= 10000 ? String(round(v / 1000, 1)) + 'k' : String(round(v, 2))
}
export function pathFor(grid: Chart, i: Item, ch: Channel) {
  const { x, y, start, end, samples } = grid
  const xy = ([t, v]: number[]) => round(x(t), 3) + ' ' + round(y(v), 3)
  if (samples.length) return samples.map(({ t, value }, j) => (j ? 'L' : 'M') + xy([t, value])).join('')
  const line = track(i, ch)
  const parts = ['M' + xy([start, atValue(i, ch, start)])]
  for (let j = 0; j < line.length; j++) {
    const a = line[j],
      b = line[j + 1]
    if (a.at > end || (b && b.at < start)) continue
    const pos = (q: Keyframe) => [q.at, q.values[ch]!]
    if (j === 0 || a.at <= start) parts.push('L' + xy(pos(a)))
    if (!b) continue
    const mode = curveOf(a, ch).mode
    if (mode === 'hold') parts.push('H' + x(b.at) + 'V' + y(b.values[ch]!))
    else if (mode === 'linear') parts.push('L' + xy(pos(b)))
    else {
      const [, p, q, r] = segment(ch, a, b)
      parts.push('C' + xy(p) + ' ' + xy(q) + ' ' + xy(r))
    }
  }
  parts.push('L' + xy([end, atValue(i, ch, end)]))
  return parts.join('')
}
export function positions(i: Item) {
  const xs = track(i, 'x'),
    ys = track(i, 'y')
  if (Math.max(xs.length, ys.length) < 2) return
  const n = Math.max(40, Math.min(640, Math.ceil(i.duration * 30)))
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = (i.duration * k) / n
    return [atValue(i, 'x', t), atValue(i, 'y', t)]
  })
}
