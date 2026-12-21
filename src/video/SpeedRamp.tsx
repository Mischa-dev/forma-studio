import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { type Item, type RampPoint, clamp, nano, round } from '../suite/model'
import { Help, IconButton, Num, Select, Tabs, cx, trackPointer } from '../suite/widgets'
import {
  type RampShape,
  fastest,
  follow,
  heightSpeed,
  rampLimit,
  rampShapes,
  setRamp,
  shapeRamp,
  slowest,
  sourceEnd,
  sourceTime,
  speedAt,
  speedHeight,
} from './speed'
import { active, unlocked } from './timeline'
import { usePlayer } from './Player'
import type { DeskProps } from './TimelineView'

const width = 260,
  height = 118
const eases = ['smooth', 'linear', 'hold'] as const
const lines = [0.25, 0.5, 1, 2, 4]
const y = (speed: number) => 8 + (1 - speedHeight(speed)) * (height - 16)
/** Draws the curve over the footage, with one dot for each speed. */
export function SpeedRamp({ desk, i }: { i: Item } & DeskProps) {
  const { s, d, player: p } = desk
  usePlayer(p)
  const svg = useRef<SVGSVGElement>(null)
  const [chosen, choose] = useState('')
  const [stay, attach] = useState<'Move later clips' | 'Leave them'>('Move later clips')
  const from = i.offset,
    to = sourceEnd(i),
    span = Math.max(0.001, to - from)
  const x = (at: number) => ((at - from) / span) * width
  const points = i.ramp || []
  const shown = points.filter((q) => q.at >= from - 0.001 && q.at <= to + 0.001)
  const point = shown.find((q) => q.id === chosen)
  function put(ramp: RampPoint[] | undefined, label: string, group = '', base = i, items = s.doc.items) {
    const next = setRamp(base, ramp)
    if (next.start + next.duration > 86400) return s.tell('That would make the clip too long.')
    s.edit(
      {
        ...s.doc,
        items:
          stay === 'Leave them'
            ? items.map((q) => (q.id === i.id ? next : q))
            : follow(items, base, next, (q) => unlocked(s.doc, q)),
      },
      label,
      group,
    )
  }
  const change = (id: string, patch: Partial<RampPoint>, group = '') =>
    put(
      points.map((q) => (q.id === id ? { ...q, ...patch } : q)),
      'Speed ramp',
      group && i.id + id + group,
    )
  function add(at: number, speed: number) {
    if (points.length >= rampLimit) return s.tell('A clip can hold up to ' + rampLimit + ' speed points.')
    const q: RampPoint = { id: nano(), at, speed: round(clamp(speed, slowest, fastest), 2), ease: 'smooth' }
    choose(q.id)
    put([...points.filter((v) => Math.abs(v.at - at) > 0.001), q], 'Add speed point')
  }
  const under = active(i, p.time)
  function drag(e: ReactPointerEvent, q: RampPoint) {
    if (e.button) return
    e.stopPropagation()
    choose(q.id)
    if (p.running) p.pause()
    const box = svg.current!.getBoundingClientRect(),
      base = i,
      items = s.doc.items
    const sorted = points.slice().sort((a, b) => a.at - b.at),
      n = sorted.findIndex((v) => v.id === q.id)
    const low = Math.max(from, (sorted[n - 1]?.at ?? -1) + 0.01),
      high = Math.min(to, (sorted[n + 1]?.at ?? Infinity) - 0.01)
    s.begin()
    trackPointer(
      e,
      (ev, dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 2) return
        const at = high > low ? clamp(q.at + (dx / box.width) * span, low, high) : q.at
        let speed = heightSpeed(speedHeight(q.speed) - (dy * height) / box.height / (height - 16))
        // Settle on normal speed when close to it.
        if (!ev.altKey && Math.abs(Math.log(speed)) < 0.06) speed = 1
        put(
          points.map((v) => (v.id === q.id ? { ...q, at, speed: round(speed, 2) } : v)),
          'Speed ramp',
          '',
          base,
          items,
        )
      },
      () => s.end(),
    )
  }
  const curve = Array.from({ length: 131 }, (_, j) => {
    const at = from + (span * j) / 130
    // Read the curve against the footage, without the overall speed.
    const v = rampSpeed(i, at)
    return (j ? 'L' : 'M') + round(x(at), 1) + ' ' + round(y(v), 1)
  }).join('')
  return (
    <div className="vr">
      <div className="vr-head">
        <b>Speed ramp</b>
        {i.ramp && (
          <button className="s-chip" onClick={() => put(undefined, 'Remove speed ramp')}>
            Remove ramp
          </button>
        )}
      </div>
      <div className="vr-shapes">
        {(Object.keys(rampShapes) as RampShape[]).map((name) => (
          <button
            key={name}
            title={name}
            onClick={() => {
              choose('')
              put(shapeRamp(i, name, nano), 'Speed ramp · ' + name)
            }}
          >
            <svg viewBox="0 0 60 26" aria-hidden="true">
              <path
                d={rampShapes[name]
                  .map(
                    ([u, v], j) =>
                      (j
                        ? 'C' +
                          (2 + 56 * ((u + rampShapes[name][j - 1][0]) / 2)) +
                          ' ' +
                          (23 - 20 * speedHeight(rampShapes[name][j - 1][1])) +
                          ' ' +
                          (2 + 56 * ((u + rampShapes[name][j - 1][0]) / 2)) +
                          ' ' +
                          (23 - 20 * speedHeight(v)) +
                          ' '
                        : 'M') +
                      (2 + 56 * u) +
                      ' ' +
                      (23 - 20 * speedHeight(v)),
                  )
                  .join('')}
              />
            </svg>
            <span>{name}</span>
          </button>
        ))}
      </div>
      {i.ramp ? (
        <>
          <svg
            ref={svg}
            className="vr-graph"
            viewBox={'0 0 ' + width + ' ' + height}
            role="group"
            aria-label="Speed over the clip"
            onDoubleClick={(e) => {
              if ((e.target as Element).closest('[data-point]')) return
              const r = e.currentTarget.getBoundingClientRect()
              add(
                from + clamp((e.clientX - r.left) / r.width, 0, 1) * span,
                heightSpeed(1 - (((e.clientY - r.top) / r.height) * height - 8) / (height - 16)),
              )
            }}
          >
            {lines.map((v) => (
              <g key={v} className={cx('vr-line', v === 1 && 'one')}>
                <line x1={0} x2={width} y1={y(v)} y2={y(v)} />
                <text x={3} y={y(v) - 2}>
                  {v}×
                </text>
              </g>
            ))}
            <path d={curve} />
            {under && (
              <line
                className="vr-now"
                x1={x(sourceTime(i, p.time))}
                x2={x(sourceTime(i, p.time))}
                y1={0}
                y2={height}
              />
            )}
            {shown.map((q, n) => (
              <circle
                key={q.id}
                data-point={q.id}
                role="button"
                tabIndex={0}
                aria-label={'Speed point ' + (n + 1) + ', ' + round(q.speed, 2) + '×'}
                aria-pressed={q.id === chosen}
                className={cx(q.id === chosen && 'on')}
                cx={x(q.at)}
                cy={y(q.speed)}
                r={6}
                onPointerDown={(e) => drag(e, q)}
                onFocus={() => choose(q.id)}
                onKeyDown={(e) => {
                  const up = { ArrowUp: 1, ArrowDown: -1 }[e.key]
                  if (up)
                    change(q.id, { speed: round(clamp(q.speed * 1.1 ** up, slowest, fastest), 2) }, 'key')
                  else if (e.key === 'Delete' || e.key === 'Backspace') remove(q)
                  else return
                  e.preventDefault()
                  e.stopPropagation()
                }}
              />
            ))}
          </svg>
          <div className="s-strip">
            <button
              className="s-chip grow"
              disabled={!under}
              onClick={() => {
                const at = sourceTime(i, p.time)
                add(at, rampSpeed(i, at))
              }}
            >
              <Plus size={13} /> Point at playhead
            </button>
            <IconButton
              icon={Trash2}
              label="Delete speed point"
              disabled={!point}
              run={() => point && remove(point)}
            />
          </div>
          {point && (
            <div className="s-grid2">
              <Num
                label="Speed here"
                unit="×"
                min={slowest}
                max={fastest}
                step={0.05}
                value={point.speed}
                set={(speed) => change(point.id, { speed }, 'speed')}
              />
              <Select
                label="Then"
                value={point.ease}
                values={eases}
                format={(v) => ({ smooth: 'Ease', linear: 'Steady change', hold: 'Jump' })[v]}
                set={(ease) => change(point.id, { ease })}
              />
            </div>
          )}
          <Tabs
            label="Clips after this one"
            value={stay}
            options={['Move later clips', 'Leave them']}
            set={attach}
          />
          <Help>
            Drag a dot up to speed up or down to slow down. Double-click the graph to add one. The slow part
            stays on the same moment when you trim. Sound changes pitch with the speed.
            {i.type === 'video' &&
              !i.flow &&
              ' Turn on Optical flow below for smoother slow motion in exports.'}
          </Help>
        </>
      ) : (
        <Help>Pick a shape to ease this clip between slow and fast, then drag its dots.</Help>
      )}
    </div>
  )
  function remove(q: RampPoint) {
    choose('')
    put(
      points.filter((v) => v.id !== q.id),
      'Delete speed point',
    )
  }
}
const rampSpeed = (i: Item, at: number) => speedAt({ ...i, speed: 1, offset: at, start: 0, duration: 1 }, 0)
