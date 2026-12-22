import { themed } from './look/look'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Plus, Minus, Trash2, Undo2, Redo2 } from 'lucide-react'
import { type S } from './ui'
import { tempoPath, timing, meter, ordered, maxTempoPoints, maxMeters } from './conductor'
import { type BeatUnit, type Project, type TempoPoint, type MeterPoint, uid, clamp, endBeat } from './model'
import { Modal, Help, Num, Select, Tabs, IconButton, trackPointer } from './suite/widgets'
import './suite/workspace.css'
import './tempo.css'
type Timing = { bpm: number; beats: number; beatUnit: BeatUnit; tempos: TempoPoint[]; meters: MeterPoint[] }
type Entry = TempoPoint | MeterPoint
const display = (n: number) => Math.round(n * 10000) / 10000
const initial = (p: Project): Timing => ({
  bpm: p.bpm,
  beats: p.beats,
  beatUnit: p.beatUnit ?? 4,
  tempos: ordered(p.tempos),
  meters: ordered(p.meters),
})
const changes = (m: Timing) => ({
  ...m,
  tempos: m.tempos.length ? m.tempos : undefined,
  meters: m.meters.length ? m.meters : undefined,
})
const origin = '@initial'
const H = 218,
  top = 32,
  bottom = 18
const key = (x: Entry) => x.id
const sorted = (a: Entry, b: Entry) => a.beat - b.beat
function change(d: Timing, row: Entry): Timing {
  if (row.id === origin)
    return 'bpm' in row ? { ...d, bpm: row.bpm } : { ...d, beats: row.beats, beatUnit: row.unit }
  const keep = (p: Entry) => p.id !== row.id && Math.abs(p.beat - row.beat) > 1e-6
  if ('bpm' in row) return { ...d, tempos: [...d.tempos.filter(keep), row].sort(sorted) }
  return { ...d, meters: [...d.meters.filter(keep), row].sort(sorted) }
}
export default function TempoEditor({ s }: S) {
  const p = s.project
  const [base, opened] = useState(() => initial(p)),
    [draft, set] = useState(base)
  const [past, stash] = useState<Timing[]>([]),
    [future, later] = useState<Timing[]>([])
  const [mode, show] = useState<'Tempo' | 'Meter'>('Tempo')
  const [snap, quantize] = useState<'Bar' | 'Beat' | '1/16' | 'Free'>('Bar')
  const [zoom, scale] = useState(1),
    [width, resize] = useState(600)
  const [selected, select] = useState(origin),
    [warning, warn] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const map = timing(draft),
    grid = meter(draft)
  const entries: Entry[] =
    mode === 'Tempo'
      ? [{ id: origin, bpm: draft.bpm, beat: 0 }, ...draft.tempos]
      : [{ id: origin, beats: draft.beats, unit: draft.beatUnit, beat: 0 }, ...draft.meters]
  const index = Math.max(
    0,
    entries.findIndex((t) => t.id === selected),
  )
  const current = entries[index]
  const next = entries[index + 1],
    previous = entries[index - 1]
  const last = Math.min(
    32768,
    Math.max(
      grid.start(8),
      endBeat(p),
      p.loopEnd,
      ...draft.meters.map((t) => t.beat + 2),
      ...draft.tempos.map((t) => t.beat + 2),
    ),
  )
  const chartWidth = Math.max(240, Math.round((width - 1) * zoom))
  const x = (n: number) => 36 + ((chartWidth - 48) * n) / last
  const min = Math.max(
    20,
    Math.floor((Math.min(draft.bpm, ...draft.tempos.map((t) => t.bpm)) - 36) / 20) * 20,
  )
  const max = Math.min(
    400,
    Math.ceil((Math.max(draft.bpm, ...draft.tempos.map((t) => t.bpm)) + 36) / 20) * 20,
  )
  const y = (bpm: number) => top + ((H - bottom - top) * (max - bpm)) / (max - min)
  const pos = grid.position(current.beat)
  const bar = grid.bar(current.beat)
  const quarter = current.beat - grid.start(bar)
  const count = grid.bar(last) + 1,
    skip = Math.max(1, Math.ceil((count * 35) / chartWidth))
  const changed = JSON.stringify(initial(p)) !== JSON.stringify(base)
  const close = () => s.show('')
  useLayoutEffect(() => {
    const el = ref.current!,
      r = new ResizeObserver(() => resize(el.clientWidth))
    r.observe(el)
    return () => r.disconnect()
  }, [])
  const view = (point: Entry) => {
    select(point.id)
    const el = ref.current
    if (el && (x(point.beat) < el.scrollLeft + 12 || x(point.beat) > el.scrollLeft + el.clientWidth - 14))
      el.scrollLeft = x(point.beat) - el.clientWidth / 2
  }
  function edit(data: Timing) {
    if (data === draft) return
    warn('')
    stash((old) => [...old.slice(-49), draft])
    later([])
    set(data)
  }
  function update(row: Entry) {
    if (
      row.id !== origin &&
      (row.beat <= 0 ||
        row.beat > 32768 ||
        entries.some((t) => t.id !== row.id && Math.abs(t.beat - row.beat) < 0.00001))
    ) {
      warn('Choose an empty position after the start and before beat 32,768.')
      return
    }
    edit(change(draft, row))
  }
  function create(at: number, bpm?: number) {
    if (at <= 0.00001) {
      view(entries[0])
      return
    }
    if (entries.length > (mode === 'Tempo' ? maxTempoPoints : maxMeters)) {
      warn('Remove a point before adding another.')
      return
    }
    const existing = entries.find((t) => Math.abs(t.beat - at) < 0.00001)
    if (existing) {
      view(existing)
      return
    }
    const sig = grid.at(at)
    const row: Entry =
      mode === 'Tempo'
        ? { id: uid(), beat: at, bpm: bpm ?? display(map.tempo(at)) }
        : { id: uid(), beat: at, beats: sig.beats, unit: sig.unit }
    update(row)
    view(row)
  }
  function add() {
    let at = Math.max(current.beat, s.beat())
    if (at === current.beat || entries.some((v) => Math.abs(v.beat - at) < 0.0001))
      at = grid.start(grid.bar(at) + 1)
    while (entries.some((t) => Math.abs(t.beat - at) < 1e-5) && at < 32768) at = grid.start(grid.bar(at) + 1)
    create(at)
  }
  function reset() {
    const v = initial(p)
    opened(v)
    set(v)
    stash([])
    later([])
    warn('')
    select(origin)
  }
  function undo() {
    if (past.length) {
      later([draft, ...future])
      set(past.at(-1)!)
      stash(past.slice(0, -1))
    }
  }
  function redo() {
    if (future.length) {
      stash([...past, draft])
      set(future[0])
      later(future.slice(1))
    }
  }
  function apply() {
    if (changed) return
    if (s.recording || s.grid) {
      warn('Finish the take and exit Live Grid before changing the map.')
      return
    }
    s.patch(changes(draft))
    close()
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 2) return
    const r = e.currentTarget.getBoundingClientRect()
    const xAt = (px: number, free = false) => {
      const t = clamp(((px - r.left - 36) / (chartWidth - 48)) * last, 0, 32768)
      const quant = free ? 'Free' : snap
      const step = quant === '1/16' ? 0.25 : quant === 'Free' ? 0.0001 : grid.at(t).tick
      return Math.min(
        32768,
        quant === 'Bar'
          ? grid.start(Math.round(grid.barsAt(t)))
          : grid.floor(t) + Math.round((t - grid.floor(t)) / step) * step,
      )
    }
    const yAt = (v: number) =>
      clamp(Math.round(max - ((v - r.top - top) * (max - min)) / (H - bottom - top)), 20, 400)
    const el = (e.target as SVGElement).closest('[data-point]')
    const point = entries.find((t) => t.id === el?.getAttribute('data-point'))
    if (!point) {
      if (!e.button) create(xAt(e.clientX, e.altKey), yAt(e.clientY))
      return
    }
    if (e.button === 2) {
      remove(point)
      return
    }
    select(point.id)
    warn('')
    let moved = false
    trackPointer(e, (m, dx, dy) => {
      if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return
      if (!moved) {
        moved = true
        stash([...past.slice(-49), draft])
        later([])
      }
      const at = point.id === origin || m.shiftKey ? point.beat : xAt(m.clientX, m.altKey)
      const time =
        at > 0 && entries.every((t) => t.id === point.id || Math.abs(t.beat - at) > 0.00001) ? at : point.beat
      set(
        change(
          draft,
          'bpm' in point
            ? { ...point, beat: time, bpm: yAt(m.clientY), arrival: undefined }
            : { ...point, beat: time },
        ),
      )
    })
  }
  function remove(point: Entry) {
    if (point.id === origin) return
    const keep = (v: Entry) => v.id !== point.id
    edit({ ...draft, tempos: draft.tempos.filter(keep), meters: draft.meters.filter(keep) })
    select((entries[Math.max(0, entries.indexOf(point) - 1)] || entries[0]).id)
  }
  const time = Math.round(map.seconds(current.beat) * 1000) / 1000

  return (
    <Modal title="Tempo map" subtitle="Music  /  Global tracks" cls="tm-modal" close={close} width={812}>
      <div className="tm-tools">
        <Tabs
          label="Edit global track"
          value={mode}
          set={(v) => {
            show(v)
            select(origin)
            warn('')
          }}
          options={['Tempo', 'Meter']}
        />
        <Select label="Time snap" hide values={['Bar', 'Beat', '1/16', 'Free']} value={snap} set={quantize} />
        <span className="grow" />
        <IconButton label="Undo map change" icon={Undo2} disabled={!past.length} run={undo} />
        <IconButton label="Redo map change" icon={Redo2} disabled={!future.length} run={redo} />
        <i />
        <IconButton
          label="Zoom out"
          icon={Minus}
          disabled={zoom === 1}
          run={() => scale(Math.max(1, zoom / 2))}
        />
        <IconButton
          label="Zoom in"
          icon={Plus}
          disabled={zoom >= 32}
          run={() => scale(Math.min(32, zoom * 2))}
        />
      </div>
      <div ref={ref} className="tm-track">
        <svg
          aria-label={mode + ' graph'}
          className="tm-graph"
          width={chartWidth}
          height={H}
          onPointerDown={down}
          onContextMenu={(e) => e.preventDefault()}
        >
          <rect
            x={x(p.loopStart)}
            width={x(p.loopEnd) - x(p.loopStart)}
            height={H}
            fill="var(--accent)"
            opacity=".035"
          />
          {Array.from({ length: Math.ceil(count / skip) }, (_, k) => {
            const at = grid.start(k * skip),
              left = x(at)
            return (
              <g key={k}>
                <path d={'M' + left + ' 0V' + H} stroke={themed('#ffffff15')} />
                {left < chartWidth - 24 && (
                  <text x={left + 4} y={16}>
                    {1 + k * skip}
                  </text>
                )}
              </g>
            )
          })}
          {Array.from({ length: 5 }, (_, k) => {
            const v = min + ((max - min) * k) / 4
            return (
              <g key={k}>
                <path d={'M0 ' + y(v) + 'H' + chartWidth} stroke={themed('#ffffff14')} strokeDasharray="3 3" />
                <text x={25} textAnchor="end" y={y(v) + 4}>
                  {v}
                </text>
              </g>
            )
          })}
          <path
            d={tempoPath(draft, x, y, last)}
            stroke="var(--accent)"
            strokeWidth={2}
            fill="none"
            opacity={mode === 'Tempo' ? 1 : 0.34}
          />
          <path d={'M' + x(s.beat()) + ' 20V' + H} stroke={themed('#ff9f84')} strokeWidth={1.4} />
          {grid.bars.map((sig) => (
            <path
              key={sig.beat}
              d={'M' + x(sig.beat) + ' 20V' + H}
              stroke={themed('#78ccff')}
              strokeWidth={1}
              opacity=".4"
            />
          ))}
          {entries.map((v) => {
            const selected = current.id === v.id
            return (
              <g
                key={v.id}
                className="tm-point"
                data-point={v.id}
                transform={
                  'translate(' +
                  (mode === 'Meter' ? Math.min(chartWidth - 48, x(v.beat)) : x(v.beat)) +
                  ' ' +
                  ('bpm' in v ? y(v.bpm) : H / 2) +
                  ')'
                }
              >
                {'bpm' in v ? (
                  <>
                    <circle r={11} fill="transparent" />
                    <circle
                      r={selected ? 6 : 4.5}
                      strokeWidth={2}
                      fill={selected ? 'var(--accent)' : themed('#171a1c')}
                      stroke="var(--accent)"
                    />
                  </>
                ) : (
                  <>
                    <rect
                      x={-5}
                      y={-17}
                      width={52}
                      height={34}
                      rx={5}
                      fill={themed(selected ? '#79ceff' : '#223640')}
                      stroke={themed('#79ceff')}
                    />
                    <text x={20} y={4} textAnchor="middle" style={{ fill: themed(selected ? '#131416' : '#79ceff') }}>
                      {v.beats}/{v.unit}
                    </text>
                  </>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <div className="tm-status">
        <b>{pos}</b>
        <span>
          {Math.floor(time / 60)}:{String(Math.floor(time % 60)).padStart(2, '0')}.
          {(time % 1).toFixed(3).slice(2)}
        </span>
        <span className="grow" />
        <span>{display(map.tempo(current.beat))} BPM</span>
        <span>
          {grid.at(current.beat).beats}/{grid.at(current.beat).unit}
        </span>
      </div>
      <div className="tm-steps">
        <IconButton
          label="Previous point"
          icon={ChevronLeft}
          disabled={!previous}
          run={() => view(previous)}
        />
        <select
          aria-label="Map point"
          value={current.id}
          onChange={(e) => view(entries.find((t) => t.id === e.target.value)!)}
        >
          {entries.map((v, k) => (
            <option value={v.id} key={v.id}>
              {k ? grid.position(v.beat) : 'Start'} · {'bpm' in v ? v.bpm + ' BPM' : v.beats + '/' + v.unit}
            </option>
          ))}
        </select>
        <IconButton label="Next point" icon={ChevronRight} disabled={!next} run={() => view(next)} />
        <span className="grow" />
        <button className="s-chip" onClick={add}>
          <Plus size={15} /> Add {mode === 'Tempo' ? 'tempo' : 'meter'}
        </button>
        <IconButton label="Remove point" icon={Trash2} disabled={index === 0} run={() => remove(current)} />
      </div>
      <div className="tm-detail">
        {index > 0 ? (
          <div className="s-grid2">
            <Num
              label="At bar"
              value={bar + 1}
              min={1}
              max={grid.bar(32768) + 1}
              set={(n) => update({ ...current, beat: grid.start(Math.round(n) - 1) })}
            />
            <Num
              label="Quarter offset"
              caption="Offset"
              value={quarter}
              min={0}
              max={32768 - grid.start(bar)}
              step={0.01}
              set={(n) => update({ ...current, beat: grid.start(bar) + n })}
            />
          </div>
        ) : (
          <p>Start of song</p>
        )}
        {'bpm' in current ? (
          <div className="s-grid2">
            <Num
              label="Tempo BPM"
              caption="BPM"
              value={current.bpm}
              min={20}
              max={400}
              step={0.1}
              set={(n) => update({ ...current, bpm: n, arrival: undefined })}
            />
            {index > 0 && (
              <Tabs
                label="Approach"
                options={['Jump', 'Ramp']}
                value={current.ramp ? 'Ramp' : 'Jump'}
                set={(v) => update({ ...current, ramp: v === 'Ramp', arrival: undefined })}
              />
            )}
          </div>
        ) : (
          <div className="s-grid2">
            <Num
              label="Beats in bar"
              caption="Beats"
              value={current.beats}
              min={1}
              max={16}
              set={(n) => update({ ...current, beats: Math.round(n) })}
            />
            <Select
              label="Beat unit"
              values={['2', '4', '8', '16']}
              value={String(current.unit)}
              set={(v) => update({ ...current, unit: +v as BeatUnit })}
              format={(v) => '1/' + v}
            />
          </div>
        )}
      </div>
      <Help>
        {mode === 'Tempo'
          ? 'Click the graph to add a tempo. Drag a point or enter the BPM. Ramp changes smoothly from the previous tempo. Shift locks time while dragging.'
          : 'Each signature starts a new bar. Use Offset for an early change. Positions are in quarter notes. The click follows the selected beat unit.'}
      </Help>
      {changed ? (
        <div className="tm-warning">
          The timing changed while you were editing. <button onClick={reset}>Reload timing</button>
        </div>
      ) : (
        warning && (
          <p role="alert" className="tm-warning">
            {warning}
          </p>
        )
      )}
      <div className="tm-actions">
        <button
          className="s-chip"
          onClick={() => {
            edit({ ...draft, tempos: [], meters: [] })
            select(origin)
          }}
          disabled={!draft.tempos.length && !draft.meters.length}
        >
          Clear changes
        </button>
        <span className="grow" />
        <button className="s-secondary" onClick={close}>
          Cancel
        </button>
        <button disabled={changed} className="s-action" onClick={apply}>
          Apply map
        </button>
      </div>
    </Modal>
  )
}
