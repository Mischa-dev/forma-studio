import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { type Channel, type Keyframe, type Item, type Mark, clamp, round, nano } from '../../suite/model'
import { trackPointer } from '../../suite/widgets'
import { frame } from '../timeline'
import { curveOf, segment, track } from './curves'
import { chart, pathFor } from './graph'
import { bend, shift, channelNames, factor } from './keys'
type Props = {
  i: Item
  data: Item
  ch: Channel
  mode: 'Value' | 'Speed'
  at: number
  focus?: string
  fps: number
  markers: Mark[]
  start: number
  span: number
  snap: boolean
  join: boolean
  seek: (time: number) => void
  choose: (k: Keyframe) => void
  draft: (keys?: Keyframe[]) => void
  commit: (keys: Keyframe[], label: string) => void
  add: (at: number, v?: number) => void
}
export default function Graph({
  i,
  data,
  ch,
  mode,
  at,
  focus,
  fps,
  markers,
  start,
  span,
  snap,
  join,
  seek,
  choose,
  draft,
  commit,
  add,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 420, h: 265 })
  const [moving, show] = useState<{ t: number; v: number }>()
  const { w, h } = size
  useLayoutEffect(() => {
    const el = root.current!
    const watch = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width),
        h = Math.round(rect.height)
      if (w > 100 && h > 90) resize({ w, h })
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const grid = useMemo(
    () => chart(i, ch, start, span, w, h, mode, fps),
    [i, ch, start, span, w, h, mode, fps],
  )
  const line = track(data, ch)
  const path = useMemo(() => pathFor(grid, data, ch), [grid, data, ch])
  const { left, right, top, bottom, x, y, v, t, end } = grid
  const current = line.find((k) => k.id === focus)
  const index = current ? line.indexOf(current) : -1
  const speed = mode === 'Speed'
  const snapAt = (time: number, alt: boolean) => clamp(snap && !alt ? frame(time, fps) : time, 0, i.duration)
  const locate = (e: { clientX: number; clientY: number }) => {
    const rect = root.current!.getBoundingClientRect()
    const px = e.clientX - rect.left,
      py = e.clientY - rect.top
    return { px, py, time: clamp(t(px), 0, i.duration), n: v(py) }
  }
  function drag(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || !root.current) return
    const node = (e.target as Element).closest<SVGElement>('[data-id]')
    const key = line.find((k) => k.id === node?.dataset.id)
    const side = node?.dataset.side as 'a' | 'b' | undefined
    const base = locate(e)
    if (!key || speed) {
      seek(snapAt(base.time, e.altKey))
      return trackPointer(e, (m) => seek(snapAt(locate(m).time, m.altKey)))
    }
    if (!side) choose(key)
    const id = nano()
    let keys: Keyframe[] | undefined
    let destination: Keyframe | undefined
    trackPointer(
      e,
      (m, dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 2 && !keys) return
        const q = locate(m)
        if (side) {
          keys = bend(i, ch, key.id, side, q.time, q.n, join || m.shiftKey)
          show({ t: q.time, v: q.n })
        } else {
          const onlyY = m.shiftKey && Math.abs(dy) >= Math.abs(dx)
          const onlyX = m.shiftKey && Math.abs(dx) > Math.abs(dy)
          const time = onlyY ? key.at : snapAt(key.at + t(base.px + dx) - t(base.px), m.altKey)
          const n = onlyX ? key.values[ch]! : key.values[ch]! + v(base.py + dy) - v(base.py)
          keys = shift(i, ch, key.id, time, n, fps, id)
          destination = track({ keys }, ch)[line.indexOf(key)]
          if (destination) {
            show({ t: destination.at, v: destination.values[ch]! })
            seek(destination.at)
          }
        }
        draft(keys)
      },
      (ev) => {
        draft()
        show(undefined)
        if (!keys || ev.type === 'pointercancel') return
        commit(keys, side ? 'Bend ' + channelNames[ch] : 'Move ' + channelNames[ch] + ' key')
        if (destination) choose(destination)
      },
    )
  }
  function handles(j: number) {
    const a = line[j],
      b = line[j + 1]
    if (speed || !a || !b || curveOf(a, ch).mode === 'hold') return
    const c = segment(ch, a, b)
    return (
      <g key={a.id} className="mg-handles">
        {(['a', 'b'] as const).map((side, m) => {
          const k = side === 'a' ? 0 : 3
          const key = c[k],
            p = c[m + 1]
          return (
            <g key={side}>
              <line x1={x(key[0])} y1={y(key[1])} x2={x(p[0])} y2={y(p[1])} />
              <circle
                data-id={a.id}
                data-side={side}
                cx={x(p[0])}
                cy={y(p[1])}
                r={5}
                className="mg-ball"
                aria-label={(side === 'a' ? 'Outgoing' : 'Incoming') + ' handle ' + (j + 1)}
              />
            </g>
          )
        })}
      </g>
    )
  }
  const px = x(at)
  const knots = useMemo(() => {
    const keys = line.filter((k) => k.at >= start - 0.000001 && k.at <= end + 0.000001)
    // With a dense tracking path, draw every sample but keep DOM interaction
    // targets spaced. Zoom in to reach a particular frame.
    const stride = Math.max(1, Math.floor(keys.length / (w / 3)))
    return keys.filter((k, j) => j % stride === 0 || k.id === focus || j === keys.length - 1)
  }, [line, start, end, w, focus])
  return (
    <div className="mg-graph" ref={root}>
      <svg
        viewBox={'0 0 ' + w + ' ' + h}
        role="img"
        aria-label={channelNames[ch] + ' ' + mode.toLowerCase() + ' curve'}
        width={w}
        height={h}
        onPointerDown={drag}
        onDoubleClick={(e) => {
          if (speed || (e.target as Element).closest('[data-id]')) return
          const p = locate(e)
          if (p.py >= top && p.py <= bottom) add(snapAt(p.time, e.altKey), p.n)
        }}
      >
        <defs>
          <clipPath id="mg-crop">
            <rect x={left} y={top - 5} width={right - left} height={bottom - top + 9} />
          </clipPath>
          <linearGradient id="mg-wash" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity=".19" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".012" />
          </linearGradient>
        </defs>
        <g className="mg-grid">
          {grid.grid.map((row) => (
            <g key={row.v}>
              <line x1={left} x2={right} y1={row.y} y2={row.y} opacity={row.v === 0 ? 0.47 : 0.18} />
              <text x={left - 10} y={row.y + 3} textAnchor="end">
                {row.label}
              </text>
            </g>
          ))}
          {grid.frames.map((point) => (
            <g key={point.frame}>
              <line x1={point.x} x2={point.x} y1={top} y2={bottom} opacity=".16" />
              <text x={point.x} y={16} textAnchor="middle">
                {point.frame}f
              </text>
            </g>
          ))}
          <line x1={left} x2={right} y1={bottom} y2={bottom} opacity=".18" />
          {markers.map((m) => {
            const pos = x(m.at - i.start)
            return pos > left && pos < right ? (
              <path
                key={m.id}
                d={'M' + pos + ' ' + top + 'v' + (bottom - top)}
                stroke={m.color}
                opacity=".65"
                strokeDasharray="3 5"
              />
            ) : null
          })}
        </g>
        <g clipPath="url(#mg-crop)">
          <path d={path + 'L' + right + ' ' + bottom + 'H' + left + 'Z'} fill="url(#mg-wash)" />
          <path d={path} stroke="currentColor" fill="none" strokeWidth={2.2} strokeLinejoin="round" />
        </g>
        {px >= left - 1 && px <= right + 1 && (
          <path className="mg-playhead" d={'M' + (px - 5) + ' 22h10l-5 6Z M' + px + ' 26V' + bottom} />
        )}
        {!speed && index >= 0 && (
          <g>
            {handles(index - 1)}
            {handles(index)}
          </g>
        )}
        {!speed &&
          knots.map((k, n) => {
            const cx = x(k.at),
              cy = y(k.values[ch]!)
            return (
              <g
                key={k.id}
                transform={'translate(' + cx + ' ' + cy + ')'}
                data-id={k.id}
                className={'mg-knot' + (k.id === focus ? ' active' : '')}
                aria-label={'Key at frame ' + round(k.at * fps, 2)}
              >
                <circle r={w < 500 ? 11 : 8} fill="transparent" />
                <path d="M0 -6 L6 0 L0 6 L-6 0 Z" />
              </g>
            )
          })}
      </svg>
      {moving && (
        <span className="mg-tip">
          {round(moving.t * fps, 1)}f · {round(moving.v * factor(ch), 2)}
        </span>
      )}
    </div>
  )
}
