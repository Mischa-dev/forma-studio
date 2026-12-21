import { loopCore } from './regionLoops'
import { meter, clipPages, type MeterMap } from './conductor'
import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Grid3X3, Piano, Trash2 } from 'lucide-react'
import { clamp, noteName, uid, type Clip, type Note } from './model'
import { useBeat } from './studio'
import { Btn, Menu, css, type S } from './ui'
import { drag } from './utils'

import {
  kitRow,
  kit,
  drums,
  home,
  rhythm,
  cellSettings,
  writeStep,
  rowNotes,
  pulseSteps,
  type Step,
  type RowEdit,
} from './rhythm'
export { drumName } from './rhythm'
import { makePattern } from './music'
import { ChevronsLeft, ChevronsRight, AudioLines, SlidersHorizontal, Dices, X, Plus } from 'lucide-react'
const divisions = [
  [2, '1/8'],
  [3, '1/8T'],
  [4, '1/16'],
  [6, '1/16T'],
  [8, '1/32'],
] as const

export function DrumMode({ grid, onChange }: { grid: boolean; onChange: (grid: boolean) => void }) {
  return (
    <div className="pr-mode">
      <Btn icon={Grid3X3} size={13} label="Drum grid" active={grid} onClick={() => onChange(true)}>
        Grid
      </Btn>
      <Btn icon={Piano} size={13} label="Piano editor" active={!grid} onClick={() => onChange(false)}>
        Piano
      </Btn>
    </div>
  )
}

// Subscribe to the transport only here, so all the pads aren't repainted every frame.
function GridPosition({
  clip,
  grid,
  division,
  page,
  follow,
}: {
  clip: Clip
  grid: MeterMap
  division: number
  page: number
  follow?: (bar: number) => void
}) {
  const offset = useBeat() - clip.start
  const { pageAt, offsetAt } = clipPages(grid, clip)
  const bar = offset >= 0 && offset < clip.duration ? pageAt(offset) : -1
  useEffect(() => {
    if (bar >= 0) follow?.(bar)
  }, [bar, follow])
  if (page !== bar) return null
  const step = Math.floor((offset - offsetAt(page)) * division)
  return <div className="pr-playing" style={{ left: 'calc(' + step + ' * 100% / var(--steps))' }} />
}

type Props = S & { clip: Clip; toolbar: ReactNode }
export function DrumGrid({ s, clip, toolbar }: Props) {
  const { track } = s
  const grid = meter(s.project)
  const { count: pages, pageAt, offsetAt } = clipPages(grid, clip)
  const [bar, setBar] = useState(() =>
    s.beat() >= clip.start && s.beat() < clip.start + clip.duration ? pageAt(s.beat() - clip.start) : 0,
  )
  const [division, setDivision] = useState(4)
  const [velocity, setVelocity] = useState(100)
  const page = clamp(bar, 0, pages - 1)
  const start = offsetAt(page),
    end = offsetAt(page + 1)
  const view = rhythm(start, end, division)
  const { count } = view
  const [mode, setMode] = useState<'Step' | 'Row' | null>(null)
  const [activeRow, setRow] = useState(36)
  const [index, select] = useState(0)
  const selected = Math.min(index, count - 1)
  const [density, setDensity] = useState(5)
  const pulses = Math.min(density, count)
  const steps = Array.from({ length: count }, (_, i) => i)
  const { includes: onPage, step: stepOf } = view
  const hits = new Map<number, Note[]>()
  const pitchFor = new Map<number, number>()
  for (const n of clip.notes) {
    const row = kitRow(n.pitch)
    pitchFor.set(row, n.pitch)
    if (!onPage(n)) continue
    const key = row * count + stepOf(n)
    const cell = hits.get(key)
    if (cell) cell.push(n)
    else hits.set(key, [n])
  }
  const cell = hits.get(activeRow * count + selected) || []
  const values = cellSettings(view, selected, cell, velocity)
  const group = 'drum:' + clip.id + ':' + page + ':' + activeRow + ':' + selected
  function write(notes: Note[], gesture?: string) {
    if (notes.length > 32768) {
      s.tell('This region is full. Split it before adding more hits.')
      return
    }
    return s.modClip(track, clip, { notes }, gesture)
  }
  function updateStep(patch: Partial<Step>, gesture?: string) {
    const notes = clip.notes.filter((n) => !cell.includes(n))
    const added = writeStep(view, selected, pitchFor.get(activeRow) ?? activeRow, cell, {
      ...values,
      ...patch,
    })
    write([...notes, ...added], gesture)
  }
  function editRow(action: RowEdit) {
    write(rowNotes(view, clip.notes, activeRow, action))
  }
  function distribute() {
    const notes = rowNotes(view, clip.notes, activeRow, 'clear')
    for (const i of pulseSteps(count, pulses)) {
      const prior = hits.get(activeRow * count + i) || []
      notes.push(
        ...writeStep(view, i, pitchFor.get(activeRow) ?? activeRow, prior, {
          velocity,
          shift: 0,
          tail: velocity,
          repeats: 1,
        }),
      )
    }
    write(notes)
  }
  function pattern(style: string) {
    const next = makePattern(track, s.project, clip.start + start, 1, style).notes
    const replacements = next
      .filter((n) => n.start < end - start - 1e-8)
      .map((n) => ({ ...n, start: start + n.start, duration: Math.min(end - start - n.start, n.duration) }))
    if (!write([...clip.notes.filter((n) => !onPage(n)), ...replacements])) return
    s.tell(style + ' · replaced bar ' + (page + 1) + '. Undo to restore it.')
  }
  function audition(row: number, level = velocity / 127) {
    const pitch = pitchFor.get(row) ?? row
    s.note(pitch, level)
    s.note(pitch, 0)
  }
  function jump(next: number) {
    setBar(next)
    s.seek(clip.start + offsetAt(next))
  }
  function copyBar() {
    const next = end,
      limit = offsetAt(page + 2)
    const notes = clip.notes.filter((n) => n.start < next || n.start >= limit)
    for (const hit of clip.notes.filter(onPage)) {
      const at = hit.start - start + next
      if (at < limit)
        notes.push({ ...hit, id: uid(), start: at, duration: Math.min(hit.duration, limit - at) })
    }
    if (notes.length > 32768) {
      s.tell('The next bar would exceed the region limit.')
      return
    }
    if (!write(notes)) return
    jump(page + 1)
    s.tell('Copied to bar ' + (page + 2))
  }
  function paint(row: number, index: number, mode: 'add' | 'remove' | 'accent', gesture?: string) {
    const found = s.current.current.tracks.find((t) => t.id === track.id)?.clips.find((c) => c.id === clip.id)
    const live = found && loopCore(found)
    if (!live) return
    const match = (n: Note) => onPage(n) && kitRow(n.pitch) === row && stepOf(n) === index
    const hit = live.notes.find(match)
    if (mode === 'remove') {
      if (hit) s.modClip(track, live, { notes: live.notes.filter((n) => !match(n)) }, gesture)
      return
    }
    const level = mode === 'accent' ? (hit && hit.velocity > 0.9 ? 0.55 : 1) : velocity / 127
    if (hit) {
      if (mode !== 'accent') return
      s.modClip(
        track,
        live,
        { notes: live.notes.map((n) => (match(n) ? { ...n, velocity: level } : n)) },
        gesture,
      )
    } else {
      const at = start + index / division
      if (at >= live.duration) return
      const note = {
        id: uid(),
        pitch: pitchFor.get(row) ?? row,
        start: at,
        duration: Math.min(0.24, 1 / division, live.duration - at),
        velocity: level,
      }
      if (!s.modClip(track, live, { notes: [...live.notes, note] }, gesture)) return
    }
    if (!s.playing) audition(row, level)
  }
  function stroke(e: ReactPointerEvent, row: number, index: number) {
    if (e.button || e.pointerType === 'touch') return
    if (mode || e.altKey) return
    const strokeMode = e.shiftKey ? 'accent' : hits.has(row * count + index) ? 'remove' : 'add'
    const gesture = uid()
    const visited = new Set([row * count + index])
    paint(row, index, strokeMode, gesture)
    drag(e, (_, __, move) => {
      const pad = document.elementFromPoint(move.clientX, move.clientY)?.closest<HTMLElement>('[data-pad]')
      if (!pad) return
      const key = Number(pad.dataset.pad)
      if (visited.has(key)) return
      visited.add(key)
      paint(Math.floor(key / count), key % count, strokeMode, gesture)
    })
  }
  return (
    <div
      className="pr-editor"
      onKeyDown={(e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
      }}
    >
      <div className="pr-toolbar">
        {toolbar}
        <div className="pr-mode pr-tools">
          <Btn
            icon={SlidersHorizontal}
            size={13}
            label="Edit step detail"
            active={mode === 'Step'}
            onClick={() => setMode(mode === 'Step' ? null : 'Step')}
          >
            Step
          </Btn>
          <Btn
            icon={AudioLines}
            size={13}
            label="Edit drum row"
            active={mode === 'Row'}
            onClick={() => setMode(mode === 'Row' ? null : 'Row')}
          >
            Row
          </Btn>
        </div>
        <Menu
          cls="pr-snap"
          label="Replace bar with beat"
          button={
            <>
              Beat <ChevronDown size={13} />
            </>
          }
        >
          <span className="pr-caution">Replace bar {page + 1}</span>
          {[
            'Hyperpop',
            'House',
            'Trap',
            'Dembow',
            'Funk',
            'Jazz',
            'Rock',
            'Afrobeats',
            'Breakbeat',
            'Lo-fi',
            'Minimal',
          ].map((style) => (
            <button key={style} onClick={() => pattern(style)}>
              {style}
            </button>
          ))}
        </Menu>
        <Menu
          cls="pr-snap"
          label="Step resolution"
          button={
            <>
              {divisions.find(([v]) => v === division)?.[1]}
              <ChevronDown size={13} />
            </>
          }
        >
          {divisions.map(([v, name]) => (
            <button key={v} className={division === v ? 'picked' : ''} onClick={() => setDivision(v)}>
              {name}
            </button>
          ))}
        </Menu>
        <i />
        <Btn
          icon={ChevronLeft}
          size={15}
          label="Previous bar"
          disabled={!page || s.recording}
          onClick={() => jump(page - 1)}
        />
        <button className="pr-readout" title="Seek to start of bar" onClick={() => jump(page)}>
          Bar {page + 1} / {pages}
        </button>
        <Btn
          icon={ChevronRight}
          size={15}
          label="Next bar"
          disabled={page === pages - 1 || s.recording}
          onClick={() => jump(page + 1)}
        />
        <Btn
          icon={Copy}
          size={14}
          label="Copy over next bar"
          disabled={!hits.size || page === pages - 1 || s.recording}
          onClick={copyBar}
        />
        <Btn
          icon={Trash2}
          size={14}
          label="Clear this drum bar"
          disabled={!hits.size}
          onClick={() => s.modClip(track, clip, { notes: clip.notes.filter((n) => !onPage(n)) })}
        />
        <div className="pr-space" />
        <label className="pr-velocity" title="Velocity for new hits">
          Velocity
          <input
            aria-label="New hit velocity"
            type="range"
            min={1}
            max={127}
            style={css({ '--value': (velocity / 127) * 100 + '%' })}
            value={velocity}
            onChange={(e) => setVelocity(+e.target.value)}
          />
          <span>{velocity}</span>
        </label>
      </div>
      {mode && (
        <div className="pr-detail">
          <span className="pr-drum-title">
            {drums[activeRow]}
            {mode === 'Step' && <b>{String(selected + 1).padStart(2, '0')}</b>}
          </span>
          <div className="pr-drum-scroll" key={mode}>
            {mode === 'Step' ? (
              <>
                <Btn
                  icon={cell.length ? Trash2 : Plus}
                  label={cell.length ? 'Remove step' : 'Add step'}
                  size={13}
                  onClick={() =>
                    cell.length ? write(clip.notes.filter((n) => !cell.includes(n))) : updateStep({})
                  }
                />
                <i />
                <StepSlider
                  label="Velocity"
                  value={values.velocity}
                  onChange={(v) => updateStep({ velocity: v }, group + 'v')}
                />
                <StepSlider
                  label="Roll"
                  value={values.repeats}
                  max={8}
                  suffix="×"
                  onChange={(v) => updateStep({ repeats: v }, group + 'r')}
                />
                <StepSlider
                  label="End velocity"
                  value={values.tail}
                  disabled={values.repeats < 2}
                  onChange={(v) => updateStep({ tail: v }, group + 'e')}
                />
                <StepSlider
                  label="Shift"
                  value={values.shift}
                  min={selected ? -14 : 0}
                  max={Math.min(70, Math.floor(view.bounds(selected).hi * 100))}
                  suffix="%"
                  onChange={(v) => updateStep({ shift: v }, group + 's')}
                />
                <span>Pick any pad to edit</span>
              </>
            ) : (
              <>
                <Btn label="Rotate row left" icon={ChevronsLeft} size={14} onClick={() => editRow('left')} />
                <Btn
                  label="Rotate row right"
                  icon={ChevronsRight}
                  size={14}
                  onClick={() => editRow('right')}
                />
                <i />
                <StepSlider label="Pulses" value={pulses} max={count} onChange={setDensity} />
                <button
                  onClick={distribute}
                  title="Replace this row with evenly spaced hits"
                  className="pr-fill-btn"
                >
                  Fill {pulses} / {count}
                </button>
                <i />
                <button onClick={() => editRow('swing')}>Swing</button>
                <button onClick={() => editRow('straight')}>Straight</button>
                <button onClick={() => editRow('accent')}>Accents</button>
                <button onClick={() => editRow('human')}>
                  <Dices size={13} /> Humanize
                </button>
                <button onClick={() => editRow('double')}>Double</button>
                <button onClick={() => editRow('half')}>Thin</button>
                <Btn label="Clear drum row" icon={Trash2} size={13} onClick={() => editRow('clear')} />
                <span>Edits this bar</span>
              </>
            )}
          </div>
          <Btn icon={X} label="Close drum tools" size={14} onClick={() => setMode(null)} />
        </div>
      )}
      <div className="pr-sequencer" style={css({ '--steps': count })}>
        <div className="pr-pad-bank">
          <div className="pr-pad-row pr-step-head">
            <span className="pr-pad-voice">Step</span>
            {steps.map((i) => (
              <button
                key={i}
                title="Seek to step"
                className={i % division ? '' : 'downbeat'}
                onClick={() => s.seek(clip.start + start + i / division)}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {kit.map((row) => {
            const alias = home.indexOf(row)
            const keyHint = noteName(row) + (alias === -1 ? '' : ' / ' + noteName(60 + alias))
            return (
              <div className="pr-pad-row" key={row} data-active={!!mode && row === activeRow}>
                <button
                  className="pr-pad-voice"
                  title={
                    'Play ' +
                    drums[row] +
                    ' · ' +
                    (track.pads?.find((p) => p.id === String(row))?.sample?.name ?? 'Synth') +
                    ' · ' +
                    keyHint
                  }
                  onClick={() => {
                    setRow(row)
                    audition(row)
                  }}
                >
                  <span>{drums[row]}</span>
                  <small>{noteName(pitchFor.get(row) ?? row)}</small>
                </button>
                {steps.map((i) => {
                  const key = row * count + i,
                    cell = hits.get(key)
                  const volume = cell?.reduce((v, n) => Math.max(v, n.velocity), 0) ?? 0
                  const label = drums[row] + ' step ' + (i + 1)
                  const hint = cell
                    ? ' · Velocity ' +
                      Math.round(127 * volume) +
                      (cell.length > 1 ? ' · ' + cell.length + ' hits' : '')
                    : ''
                  return (
                    <button
                      key={key}
                      data-pad={key}
                      data-active={mode === 'Step' && activeRow === row && selected === i}
                      className={
                        'pr-pad' +
                        (Math.floor(i / division) % 2 ? ' alt' : '') +
                        (i % division ? '' : ' downbeat')
                      }
                      aria-pressed={!!cell}
                      aria-label={label}
                      title={
                        label +
                        hint +
                        (mode
                          ? ' · Select'
                          : ' · Click or drag to toggle · Right-click to accent · Alt-click for details')
                      }
                      onPointerDown={(e) => stroke(e, row, i)}
                      onClick={(e) => {
                        setRow(row)
                        select(i)
                        if (mode || e.altKey) {
                          if (e.altKey) setMode('Step')
                          if (!s.playing) audition(row, volume || velocity / 127)
                          return
                        }
                        if (
                          !e.detail ||
                          ('pointerType' in e.nativeEvent && e.nativeEvent.pointerType === 'touch')
                        )
                          paint(row, i, cell ? 'remove' : 'add')
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        paint(row, i, 'accent')
                      }}
                    >
                      {!!cell && (
                        <b style={{ opacity: 0.35 + 0.65 * volume }}>
                          {cell.length > 1 ? <em>{Math.min(99, cell.length)}</em> : volume > 0.9 && <span />}
                        </b>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
          <div className="pr-step-progress">
            <GridPosition
              clip={clip}
              grid={grid}
              division={division}
              page={page}
              follow={s.playing ? setBar : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
function StepSlider({
  label,
  value,
  min = 1,
  max = 127,
  suffix = '',
  disabled = false,
  onChange,
}: {
  label: string
  value: number
  min?: number
  max?: number
  suffix?: string
  disabled?: boolean
  onChange: (v: number) => void
}) {
  const shown = clamp(value, min, max)
  return (
    <label data-muted={disabled}>
      {label}
      <input
        aria-label={'Drum ' + label.toLowerCase()}
        type="range"
        min={min}
        max={max}
        value={shown}
        disabled={disabled || min === max}
        style={css({ '--value': Math.round((100 * (shown - min)) / Math.max(1, max - min)) + '%' })}
        onChange={(e) => onChange(+e.target.value)}
      />
      <output>
        {shown}
        {suffix}
      </output>
    </label>
  )
}
