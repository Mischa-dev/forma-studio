import { useState } from 'react'
import { Plus, Minus, ArrowRightLeft, MoveUpRight, RotateCcw } from 'lucide-react'
import { type Item, type Ink, clamp, round } from '../suite/model'
import type { Update } from '../suite/Inspector'
import { Slider, Num, Tabs, IconButton, Color, Select, trackPointer } from '../suite/widgets'
import { gradient, fitCurves } from './shapes'
import { alphaColor } from './paint'
import { point } from './curves'
type Part = 'ink' | 'strokeInk'
const swatches = [
  ['Persimmon', '#ffe4ad', '#ff8557', '#bd4065'],
  ['Electric', '#b3f7e6', '#788bff', '#5822a8'],
  ['Soda', '#fbfca7', '#74df96', '#168888'],
  ['Dusk', '#fee5e4', '#cd83e1', '#4456c8'],
  ['Chrome', '#252738', '#ecf4fc', '#787884', '#ffffff', '#6c7081'],
  ['Mono', '#ffffff', '#15151d'],
]
type Props = { i: Item; set: Update }
const defaultInk = (i: Item, edge: boolean, kind: Ink['kind']): Ink => {
  const first = (edge ? i.strokeColor : i.color) || '#ffffff',
    last = edge ? i.color : i.strokeColor
  const radial = kind === 'Radial'
  return {
    kind,
    a: point(radial ? 0.5 : 0, 0.5),
    b: point(1, 0.5),
    stops: [
      { pos: 0, color: first, alpha: 1 },
      {
        pos: 1,
        color: last && last !== first ? last : first === '#2d254f' ? '#fc956a' : '#2d254f',
        alpha: 1,
      },
    ],
  }
}
const sort = (stops: Ink['stops']) => stops.slice().sort((a, b) => a.pos - b.pos)
function interpolate(a: string, b: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round((1 - t) * parseInt(a.slice(i, i + 2), 16) + t * parseInt(b.slice(i, i + 2), 16))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function InkTools({
  i,
  set,
  target,
  position,
}: Props & { target?: Part; position: (part?: Part) => void }) {
  const [box, edit] = useState<Part>(i.type === 'path' && !i.closed ? 'strokeInk' : 'ink')
  const [idx, select] = useState(0)
  const part = target || box,
    edge = part === 'strokeInk'
  const legacy = i.shape === 'gradient' && !edge && !i.ink
  const ink = legacy ? gradient(i) : i[part]
  const at = Math.min(idx, (ink?.stops.length || 1) - 1)
  const stop = ink?.stops[at]
  const value = ink?.kind || 'Solid'
  const visible = edge ? !!i.outline : i.fill !== false
  function apply(g?: Ink, key = '') {
    set(
      {
        [part]: g,
        ...(legacy ? { shape: 'box' } : {}),
        ...(edge ? { outline: i.outline || 3 } : { fill: true }),
      },
      edge ? 'Stroke gradient' : 'Gradient fill',
      key,
    )
  }
  function modify(v: Partial<Ink>, key = '') {
    if (ink) apply({ ...ink, ...v }, key)
  }
  function change(index: number, p: Partial<Ink['stops'][number]>) {
    if (!ink) return
    const next = { ...ink.stops[index], ...p }
    const stops = sort(ink.stops.map((q, k) => (index === k ? next : q)))
    modify({ stops }, 'stops')
    select(stops.indexOf(next))
  }
  function add(pos?: number) {
    if (!ink || ink.stops.length >= 32) return
    const list = sort(ink.stops)
    const distances = list.slice(1).map((q, k) => q.pos - list[k].pos)
    const n = distances.indexOf(Math.max(...distances))
    const x = pos ?? list[n].pos + distances[n] / 2
    const a = list.findLast((q) => q.pos <= x) || list[0],
      b = list.find((q) => q.pos >= x) || list.at(-1)!
    const t = (x - a.pos) / (b.pos - a.pos || 1)
    const node = { pos: x, color: interpolate(a.color, b.color, t), alpha: a.alpha + (b.alpha - a.alpha) * t }
    const stops = sort([...list, node])
    modify({ stops })
    select(stops.indexOf(node))
  }
  function switchKind(kind: 'Solid' | Ink['kind']) {
    if (kind === 'Solid') {
      position(undefined)
      set(
        {
          [part]: undefined,
          ...(legacy ? { shape: 'box' } : {}),
          [edge ? 'strokeColor' : 'color']: stop?.color || (edge ? i.strokeColor : i.color) || '#ffffff',
          [edge ? 'outline' : 'fill']: edge ? i.outline || 3 : true,
        },
        'Solid color',
      )
    } else {
      const next = defaultInk(i, edge, kind)
      apply(ink ? { ...next, stops: ink.stops } : next)
      select(0)
    }
  }
  const alpha = edge ? i.strokeAlpha : i.fillAlpha
  return (
    <div className="ve-ink">
      <div className="s-strip">
        <div className="grow">
          <Tabs
            label="Paint channel"
            options={['Fill', 'Stroke']}
            value={edge ? 'Stroke' : 'Fill'}
            set={(v) => {
              position(undefined)
              edit(v === 'Fill' ? 'ink' : 'strokeInk')
              select(0)
            }}
          />
        </div>
        <button
          className="s-chip"
          aria-label={edge ? 'Enable stroke' : 'Enable vector fill'}
          aria-pressed={visible}
          onClick={() => set(edge ? { outline: visible ? 0 : 4 } : { fill: !visible }, 'Toggle paint')}
        >
          {visible ? 'On' : 'Off'}
        </button>
      </div>
      <Tabs label="Paint style" value={value} options={['Solid', 'Linear', 'Radial']} set={switchKind} />
      {ink && stop ? (
        <div className="ve-steps">
          <div
            className="ve-track"
            style={{
              backgroundImage:
                'linear-gradient(to right,' +
                sort(ink.stops)
                  .map((s) => alphaColor(s.color, s.alpha) + ' ' + s.pos * 100 + '%')
                  .join(',') +
                ')',
            }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return
              const b = e.currentTarget.getBoundingClientRect()
              add(clamp((e.clientX - b.left) / b.width, 0, 1))
            }}
          >
            {ink.stops.map((s, j) => (
              <button
                key={j}
                aria-label={'Select stop ' + (j + 1)}
                aria-pressed={at === j}
                onClick={() => select(j)}
                style={{ left: s.pos * 100 + '%', background: s.color }}
                onPointerDown={(e) => {
                  const b = e.currentTarget.parentElement!.getBoundingClientRect()
                  select(j)
                  trackPointer(e, (ev) =>
                    change(j, { pos: round(clamp((ev.clientX - b.left) / b.width, 0, 1), 4) }),
                  )
                }}
                onKeyDown={(e) => {
                  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    e.preventDefault()
                    change(j, { pos: clamp(s.pos + (e.key === 'ArrowRight' ? 0.01 : -0.01), 0, 1) })
                  }
                }}
              />
            ))}
          </div>
          <div className="s-strip">
            <Color label="Stop color" compact value={stop.color} set={(color) => change(at, { color })} />
            <Num
              label="Stop position"
              compact
              caption="At"
              unit="%"
              value={stop.pos * 100}
              max={100}
              min={0}
              step={0.1}
              set={(v) => change(at, { pos: v / 100 })}
            />
            <IconButton
              label="Add gradient stop"
              icon={Plus}
              size={14}
              run={() => add()}
              disabled={ink.stops.length >= 32}
            />
            <IconButton
              label="Delete gradient stop"
              icon={Minus}
              size={14}
              run={() => {
                modify({ stops: ink.stops.filter((_, j) => j !== at) })
                select(Math.max(0, at - 1))
              }}
              disabled={ink.stops.length <= 2}
            />
          </div>
          <Slider
            label="Stop opacity"
            unit="%"
            value={stop.alpha * 100}
            set={(v) => change(at, { alpha: v / 100 })}
            reset={100}
          />
          <div className="s-strip">
            <button
              className="s-chip grow"
              aria-pressed={!!target}
              onClick={() => position(target ? undefined : part)}
            >
              <MoveUpRight size={14} />
              {target ? 'Finish gradient' : 'Draw gradient'}
            </button>
            <IconButton
              label="Reverse stops"
              icon={ArrowRightLeft}
              size={14}
              run={() => {
                modify({
                  stops: ink.stops
                    .slice()
                    .reverse()
                    .map((s) => ({ ...s, pos: 1 - s.pos })),
                })
                select(ink.stops.length - 1 - at)
              }}
            />
            <IconButton
              label="Reset gradient bounds"
              icon={RotateCcw}
              size={14}
              run={() => apply({ ...defaultInk(i, edge, ink.kind), stops: ink.stops })}
            />
          </div>
          <div className="ve-swatches">
            {swatches.map(([name, ...colors]) => (
              <button
                key={name}
                aria-label={name + ' gradient'}
                title={name}
                style={{ backgroundImage: 'linear-gradient(135deg,' + colors.join(',') + ')' }}
                onClick={() => {
                  modify({
                    stops: colors.map((color, n) => ({ color, pos: n / (colors.length - 1), alpha: 1 })),
                  })
                  select(0)
                }}
              />
            ))}
          </div>
        </div>
      ) : edge ? (
        <Color
          label="Line color"
          value={i.strokeColor || i.color}
          set={(strokeColor) => set({ strokeColor, outline: i.outline || 3 }, 'Line color', 'strokeColor')}
        />
      ) : null}
      {(edge || !ink) && (
        <Slider
          label={edge ? 'Stroke opacity' : 'Fill opacity'}
          unit="%"
          value={(alpha ?? 1) * 100}
          set={(n) =>
            set(
              edge ? { strokeAlpha: n / 100 } : { fillAlpha: n / 100 },
              'Paint opacity',
              edge ? 'strokeAlpha' : 'fillAlpha',
            )
          }
          reset={100}
        />
      )}
    </div>
  )
}
export function StrokeTools({ i, set }: Props) {
  const [advanced, open] = useState(false)
  const patch = (outline: number) => {
    const data =
      i.contours && !i.maskSource && !i.warp && !i.strokes?.length
        ? fitCurves({ ...i, outline }, i.contours)
        : {}
    set({ ...data, outline }, 'Line width', 'line-width')
  }
  return (
    <>
      <div className="s-strip">
        <Num label="Line width" value={i.outline || 0} min={0} max={1024} step={0.5} unit="px" set={patch} />
        <button className="s-chip" aria-expanded={advanced} onClick={() => open(!advanced)}>
          Stroke options
        </button>
      </div>
      {advanced && (
        <>
          <Select
            label="Line cap"
            value={i.cap || 'round'}
            values={['round', 'butt', 'square']}
            set={(cap) => set({ cap }, 'Stroke caps')}
          />
          <Select
            label="Line join"
            value={i.join || 'round'}
            values={['round', 'bevel', 'miter']}
            set={(join) => set({ join }, 'Stroke joins')}
          />
          <div className="s-grid2">
            <Num
              compact
              label="Dash"
              value={i.dash?.[0] || 0}
              min={0}
              max={100000}
              step={0.5}
              set={(n) => set({ dash: n ? [n, i.dash?.[1] || n] : undefined }, 'Dash', 'dash')}
            />
            <Num
              compact
              label="Gap"
              value={i.dash?.[1] || 0}
              min={0}
              max={100000}
              step={0.5}
              set={(n) => set({ dash: n ? [i.dash?.[0] || n, n] : undefined }, 'Dash', 'dash')}
            />
          </div>
          {i.dash && (
            <Num
              label="Dash offset"
              value={i.dashOffset || 0}
              unit="px"
              set={(dashOffset) => set({ dashOffset }, 'Dash offset', 'dash-offset')}
            />
          )}
        </>
      )}
    </>
  )
}
