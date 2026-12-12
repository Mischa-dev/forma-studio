import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Grid3X3, Piano, Trash2 } from 'lucide-react'
import { clamp, noteName, uid, type Clip, type Note } from './model'
import { useBeat } from './studio'
import { Btn, Menu, css, type S } from './ui'
import { drag } from './utils'

// Match the synth's C4 computer-keyboard bank. Keep each hit's original
// pitch, velocity and microtiming when editing a different step.
const home = [36, 37, 38, 40, 39, 42, 44, 46, 56, 45, 48, 49, 51, 53, 41, 43, 47]
const drums: Record<number, string> = {
  36: 'Kick',
  38: 'Snare',
  42: 'Closed hat',
  46: 'Open hat',
  39: 'Clap',
  37: 'Rim',
  44: 'Pedal hat',
  40: 'High snare',
  41: 'Floor tom',
  43: 'Low tom',
  45: 'Mid tom',
  47: 'High tom',
  48: 'Hi-mid tom',
  50: 'Top tom',
  49: 'Crash',
  51: 'Ride',
  52: 'China',
  53: 'Ride bell',
  55: 'Splash',
  56: 'Cowbell',
  57: 'Crash 2',
  59: 'Ride 2',
}
function kitRow(pitch: number) {
  const key = home[pitch - 60] ?? pitch
  if (key <= 36) return 36
  return drums[key] ? key : 42
}
export const drumName = (pitch: number) => drums[kitRow(pitch)]
const kit = [36, 38, 42, 46, 39, 37, 45, 48, 49, 51, 40, 44, 41, 43, 47, 50, 52, 53, 55, 56, 57, 59]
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
  beats,
  division,
  page,
  follow,
}: {
  clip: Clip
  beats: number
  division: number
  page: number
  follow?: (bar: number) => void
}) {
  const offset = useBeat() - clip.start
  const bar = offset >= 0 && offset < clip.duration ? Math.floor(offset / beats) : -1
  useEffect(() => {
    if (bar >= 0) follow?.(bar)
  }, [bar, follow])
  if (page !== bar) return null
  const step = Math.floor((offset - page * beats) * division)
  return <div className="pr-playing" style={{ left: 'calc(' + step + ' * 100% / var(--steps))' }} />
}

type Props = S & { clip: Clip; toolbar: ReactNode }
export function DrumGrid({ s, clip, toolbar }: Props) {
  const {
    track,
    project: { beats },
  } = s
  const [bar, setBar] = useState(() =>
    s.beat() >= clip.start && s.beat() < clip.start + clip.duration
      ? Math.floor((s.beat() - clip.start) / beats)
      : 0,
  )
  const [division, setDivision] = useState(4)
  const [velocity, setVelocity] = useState(100)
  const pages = Math.ceil(clip.duration / beats)
  const page = clamp(bar, 0, pages - 1)
  const start = page * beats,
    end = Math.min(start + beats, clip.duration)
  const count = Math.ceil((end - start) * division)
  const steps = Array.from({ length: count }, (_, i) => i)
  const onPage = (n: Note) => n.start >= start && n.start < end
  const stepOf = (n: Note) => clamp(Math.round((n.start - start) * division), 0, count - 1)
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
  function audition(row: number, level = velocity / 127) {
    const pitch = pitchFor.get(row) ?? row
    s.note(pitch, level)
    s.note(pitch, 0)
  }
  function jump(next: number) {
    setBar(next)
    s.seek(clip.start + next * beats)
  }
  function copyBar() {
    const next = start + beats,
      limit = Math.min(clip.duration, next + beats)
    const notes = clip.notes.filter((n) => n.start < next || n.start >= limit)
    for (const hit of clip.notes.filter(onPage)) {
      const at = hit.start + beats
      if (at < limit) notes.push({ ...hit, id: uid(), start: at, duration: Math.min(hit.duration, limit - at) })
    }
    s.modClip(track, clip, { notes })
    jump(page + 1)
    s.tell('Copied to bar ' + (page + 2))
  }
  function paint(row: number, index: number, mode: 'add' | 'remove' | 'accent', gesture?: string) {
    const live = s.current.current.tracks.find((t) => t.id === track.id)?.clips.find((c) => c.id === clip.id)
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
      s.modClip(track, live, { notes: live.notes.map((n) => (match(n) ? { ...n, velocity: level } : n)) }, gesture)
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
      s.modClip(track, live, { notes: [...live.notes, note] }, gesture)
    }
    if (!s.playing) audition(row, level)
  }
  function stroke(e: ReactPointerEvent, row: number, index: number) {
    if (e.button || e.pointerType === 'touch') return
    const mode = e.shiftKey ? 'accent' : hits.has(row * count + index) ? 'remove' : 'add'
    const gesture = uid()
    const visited = new Set([row * count + index])
    paint(row, index, mode, gesture)
    drag(e, (_, __, move) => {
      const pad = document.elementFromPoint(move.clientX, move.clientY)?.closest<HTMLElement>('[data-pad]')
      if (!pad) return
      const key = Number(pad.dataset.pad)
      if (visited.has(key)) return
      visited.add(key)
      paint(Math.floor(key / count), key % count, mode, gesture)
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
              <div className="pr-pad-row" key={row}>
                <button
                  className="pr-pad-voice"
                  title={'Play ' + drums[row] + ' · ' + keyHint}
                  onClick={() => audition(row)}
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
                      className={
                        'pr-pad' + (Math.floor(i / division) % 2 ? ' alt' : '') + (i % division ? '' : ' downbeat')
                      }
                      aria-pressed={!!cell}
                      aria-label={label}
                      title={label + hint + ' · Click or drag to toggle · Right-click to accent'}
                      onPointerDown={(e) => stroke(e, row, i)}
                      onClick={(e) => {
                        if (!e.detail || ('pointerType' in e.nativeEvent && e.nativeEvent.pointerType === 'touch'))
                          paint(row, i, cell ? 'remove' : 'add')
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        paint(row, i, 'accent')
                      }}
                    >
                      {!!cell && <b style={{ opacity: 0.35 + 0.65 * volume }}>{volume > 0.9 && <span />}</b>}
                    </button>
                  )
                })}
              </div>
            )
          })}
          <div className="pr-step-progress">
            <GridPosition
              clip={clip}
              beats={beats}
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
