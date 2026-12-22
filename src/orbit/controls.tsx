import { themed } from '../look/look'
import { type PointerEvent, useRef, useState } from 'react'
import { PencilLine } from 'lucide-react'
import { clamp } from '../model'
import { trackPointer, cx } from '../suite/widgets'
import type { Envelope, Patch, Wave } from './schema'
import { shapes } from './schema'
import { cycleOf } from './tables'

type DialProps = {
  name: string
  value: number
  set: (x: number) => void
  min?: number
  max?: number
  step?: number
  reset?: number
  label?: string
  unit?: string
  log?: boolean
  display?: (x: number) => string
}
const round = (n: number, step: number) => Number((Math.round(n / step) * step).toFixed(5))
export const percent = (n: number) => Math.round(n * 100) + '%'
export const hz = (n: number) => (n < 1000 ? Math.round(n) + ' Hz' : (n / 1000).toFixed(1) + ' k')
export const seconds = (x: number) => (x < 1 ? Math.round(x * 1000) + ' ms' : x.toFixed(2) + ' s')

export function Dial({
  name,
  value,
  set,
  min = 0,
  max = 1,
  step = 0.001,
  reset,
  label = name,
  unit = '',
  log = false,
  display,
}: DialProps) {
  const [draft, edit] = useState<string>()
  const [pressed, dragging] = useState(false)
  const normalize = (x: number) =>
    log ? Math.log(Math.max(min, x) / min) / Math.log(max / min) : (x - min) / (max - min)
  const from = (v: number) => (log ? min * (max / min) ** v : min + v * (max - min))
  const update = (n: number) => set(clamp(round(n, step), min, max))
  const drag = (e: PointerEvent) => {
    dragging(true)
    const start = normalize(value)
    trackPointer(
      e,
      (m, dx, dy) => update(from(clamp(start + (-dy + 0.37 * dx) / (m.shiftKey ? 880 : 134), 0, 1))),
      () => dragging(false),
    )
  }
  const pos = clamp(normalize(value), 0, 1)
  const ref = min < 0 ? normalize(0) : 0
  const length = (283 / 360) * 2 * Math.PI * 19.5
  const text = display
    ? display(value)
    : max === 1 && step < 0.1
      ? percent(value)
      : Number(value.toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2)) + unit
  const cancel = useRef(false)
  return (
    <div className={cx('or-dial', pressed && 'or-pressed')}>
      <div
        className="or-knob"
        tabIndex={0}
        role="slider"
        title={name + ' · Drag vertically, Shift for fine adjustment, double-click to reset'}
        aria-label={name}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={text}
        onKeyDown={(e) => {
          const inc = Math.max(step, (max - min) * (e.shiftKey ? 0.1 : 0.01))
          if (['ArrowDown', 'ArrowLeft'].includes(e.key)) update(value - inc)
          else if (['ArrowUp', 'ArrowRight'].includes(e.key)) update(value + inc)
          else if (e.key === 'Home') update(min)
          else if (e.key === 'End') update(max)
          else return
          e.preventDefault()
        }}
        onPointerDown={drag}
        onDoubleClick={() => update(reset ?? clamp(0, min, max))}
      >
        <svg aria-hidden viewBox="0 0 44 44">
          <g transform="rotate(128.5 22 22)" fill="none" strokeWidth={2.5} strokeLinecap="round">
            <circle cx={22} cy={22} r={19.5} stroke={themed('#111315')} strokeDasharray={length + ' 150'} />
            <circle
              cx={22}
              cy={22}
              r={19.5}
              stroke="var(--dial-color,var(--lime))"
              strokeDashoffset={-Math.min(pos, ref) * length}
              strokeDasharray={Math.abs(pos - ref) * length + ' 150'}
            />
          </g>
        </svg>
        <i style={{ transform: 'rotate(' + (-141.5 + 283 * pos) + 'deg)' }} />
      </div>
      <span onPointerDown={drag}>{label}</span>
      {draft === undefined ? (
        <button
          title={'Enter ' + name}
          aria-label={'Enter ' + name}
          onClick={() => {
            cancel.current = false
            edit(String(round(value, step)))
          }}
        >
          {text}
        </button>
      ) : (
        <input
          className="or-entry"
          aria-label={name + ' value'}
          aria-description={'Range ' + min + ' to ' + max}
          type="text"
          inputMode="decimal"
          autoFocus
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => edit(e.target.value)}
          onBlur={() => {
            if (!cancel.current && draft.trim() && Number.isFinite(+draft)) update(+draft)
            edit(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancel.current = true
              edit(undefined)
            }
          }}
        />
      )}
    </div>
  )
}

export function path(samples: number[], close = false) {
  return (
    samples
      .map(
        (v, i) =>
          (i ? 'L' : 'M') + ((i / (samples.length - 1)) * 1000).toFixed(2) + ' ' + (100 - v * 91).toFixed(2),
      )
      .join('') + (close ? 'L1000 100L0 100Z' : '')
  )
}
export function Trace({
  points,
  guide,
  edit,
  label,
}: {
  points: number[]
  guide?: number[]
  edit?: () => void
  label?: string
}) {
  const trace = (
    <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden>
      {guide && (
        <path
          d={path(guide)}
          fill="none"
          stroke="var(--dial-color)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
          opacity={0.29}
        />
      )}
      <path d={path(points, true)} fill="var(--dial-color)" opacity={0.11} />
      <path
        d={path(points)}
        fill="none"
        stroke="var(--dial-color)"
        strokeWidth={1.65}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
  return edit ? (
    <button className="or-trace" onClick={edit} aria-label={label}>
      {trace}
      <PencilLine size={12} />
    </button>
  ) : (
    <div className="or-trace">{trace}</div>
  )
}

export function Oscillator({
  id,
  w,
  set,
  edit,
}: {
  id: 'A' | 'B'
  w: Wave
  set: (v: Partial<Wave>) => void
  edit: () => void
}) {
  const cycle = cycleOf(w)
  const shifted = Array.from({ length: 257 }, (_, i) => cycle[(Math.floor(w.phase * 128) + i) % 128])
  return (
    <section className="or-unit or-osc" data-osc={id}>
      <div className="or-row">
        <b>{id}</b>
        <select
          aria-label={'Oscillator ' + id}
          value={w.shape}
          onChange={(e) => set({ shape: e.target.value as Wave['shape'] })}
        >
          {shapes
            .filter((x) => x !== 'Custom' || w.cycle)
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
        <button className="or-text" onClick={edit} aria-label={'Edit wave ' + id}>
          <PencilLine size={13} />
          Edit
        </button>
      </div>
      <Trace points={shifted} edit={edit} label={'Draw wave ' + id} />
      <div className="or-dials">
        <Dial
          name={'Tune ' + id}
          value={w.tune}
          set={(tune) => set({ tune })}
          min={-36}
          max={36}
          step={1}
          label="Tune"
          unit=" st"
        />
        <Dial
          name={'Fine ' + id}
          value={w.fine}
          set={(fine) => set({ fine })}
          min={-100}
          max={100}
          step={1}
          label="Fine"
          unit=" ct"
        />
        <Dial
          name={'Phase ' + id}
          value={w.phase}
          set={(phase) => set({ phase })}
          label="Phase"
          display={(v) => Math.round(v * 360) + '°'}
        />
      </div>
    </section>
  )
}

export function EnvelopePanel({
  v,
  set,
  filter,
}: {
  v: Envelope
  set: (n: Partial<Envelope>) => void
  filter: boolean
}) {
  const name = filter ? 'Mod' : 'Amp'
  const scale = (x: number) => Math.sqrt(x / 5)
  const a = scale(v.attack),
    d = scale(v.decay),
    r = scale(v.release)
  const total = a + d + r + 0.56
  const x1 = (100 * a) / total,
    x2 = (100 * (a + d)) / total,
    x3 = (100 * (a + d + 0.56)) / total
  const sus = 36 - v.sustain * 32
  const curve =
    'M0 36L' +
    x1 +
    ' 4Q' +
    (x1 + x2) / 2 +
    ' ' +
    sus +
    ' ' +
    x2 +
    ' ' +
    sus +
    'H' +
    x3 +
    'Q' +
    (x3 + 100) / 2 +
    ' 36 100 36'
  const labels = ['Attack', 'Decay', 'Sustain', 'Release']
  const fields = ['attack', 'decay', 'sustain', 'release'] as const
  function drag(e: PointerEvent, k: number) {
    const rect = e.currentTarget.parentElement!.getBoundingClientRect()
    trackPointer(e, (m, dx, dy) => {
      const field = fields[k]
      const value =
        field === 'sustain' ? v.sustain - dy / rect.height : scale(v[field]) + (dx / rect.width) * total
      const patch: Partial<Envelope> = {
        [field]: field === 'sustain' ? clamp(value, 0, 1) : Math.min(8, Math.max(0, value) ** 2 * 5),
      }
      if (field === 'decay') patch.sustain = clamp(v.sustain - dy / rect.height, 0, 1)
      set(patch)
    })
  }
  return (
    <section className={cx('or-unit', 'or-env', filter && 'or-orange')}>
      <div className="or-row">
        <h3>{filter ? 'Mod envelope' : 'Amp envelope'}</h3>
        <small>ADSR</small>
      </div>
      <div className="or-trace">
        <svg viewBox="0 0 100 40" preserveAspectRatio="none">
          <path d={curve + 'L0 36Z'} fill="var(--dial-color)" opacity=".15" />
          <path
            d={curve}
            stroke="var(--dial-color)"
            strokeWidth="1.45"
            vectorEffect="non-scaling-stroke"
            fill="none"
          />
        </svg>
        {[
          [x1, 4],
          [x2, sus],
          [x3, sus],
        ].map(([x, y], j) => (
          <i
            key={j}
            style={{ left: x + '%', top: y * 2.5 + '%' }}
            onPointerDown={(e) => drag(e, j)}
            title={labels[j]}
          />
        ))}
      </div>
      <div className="or-dials">
        {fields.map((key, i) =>
          key === 'sustain' ? (
            <Dial
              key={key}
              name={name + ' sustain'}
              label="Sustain"
              value={v[key]}
              reset={0.78}
              set={(sustain) => set({ sustain })}
            />
          ) : (
            <Dial
              key={key}
              name={name + ' ' + key}
              label={labels[i]}
              value={v[key]}
              set={(n) => set({ [key]: n })}
              min={0.001}
              max={8}
              step={0.001}
              log
              display={seconds}
              reset={key === 'attack' ? 0.01 : 0.24}
            />
          ),
        )}
      </div>
    </section>
  )
}
