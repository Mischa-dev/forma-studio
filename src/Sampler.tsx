import { errorText } from './explain'
import PerformanceRack from './PerformanceRack'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { FlipHorizontal, ScanLine, RotateCcw, Slice, Play, ListMusic } from 'lucide-react'
import { type S, Btn } from './ui'
import { type SampleSettings, clamp, noteName } from './model'
import { boundaries, defaultMap, detectCuts, equalCuts, slicePhrase } from './samplerVoice'
import { Waveform } from './Arrangement'
import { drag } from './utils'
import './sampler.css'

const modes = [
  ['classic', 'Classic', 'Play the sample at the pitch of each note'],
  ['one-shot', 'One shot', 'Play the full sample on every strike'],
  ['loop', 'Loop', 'Repeat while the key is down'],
  ['granular', 'Grains', 'Overlap small fragments to play a sustained texture'],
  ['slice', 'Slice', 'Trigger a different slice on each key'],
] as const
export default function Sampler({ s }: S) {
  const [rack, setRack] = useState(false)
  const t = s.track,
    source = t.sampler!,
    m = t.mapping || defaultMap()
  const wave = useRef<HTMLDivElement>(null)
  const series = useMemo(() => (m.reverse ? [...source.peaks].reverse() : source.peaks), [source, m.reverse])
  const marks = boundaries(m)
  const slice = m.mode === 'slice'
  const showTime = (pos: number) => (source.length * pos).toFixed(3) + ' s'
  function change(values: Partial<SampleSettings>, group?: string) {
    const mapping = { ...m, ...values }
    mapping.root = Math.min(mapping.root, mapping.mode === 'slice' ? 129 - boundaries(mapping).length : 127)
    s.modTrack(t, { mapping }, group)
  }
  function slide(e: PointerEvent, index: number) {
    e.stopPropagation()
    const w = wave.current!.clientWidth
    const group = 'slice' + Date.now()
    const last = marks.length - 1
    drag(e, (dx) => {
      const pos = clamp(
        marks[index] + dx / w,
        (marks[index - 1] ?? -1) + 0.0005,
        (marks[index + 1] ?? 2) - 0.0005,
      )
      if (!index) change({ from: Math.max(0, pos) }, group)
      else if (index === last) change({ to: Math.min(1, pos) }, group)
      else change({ cuts: marks.slice(1, -1).map((x, i) => (i + 1 === index ? pos : x)) }, group)
    })
  }
  function addCut(e: PointerEvent) {
    if (e.button !== 0 || !slice || marks.length >= 65) return
    const rect = wave.current!.getBoundingClientRect()
    const pos = (e.clientX - rect.x) / rect.width
    if (pos > m.from && pos < m.to && marks.every((c) => Math.abs(c - pos) > 0.004))
      change({ cuts: [...marks.slice(1, -1), pos].sort((a, b) => a - b) })
  }
  function detect() {
    const cuts = detectCuts(series, source.length, 32).filter((x) => x > m.from + 0.001 && x < m.to - 0.001)
    if (!cuts.length) {
      s.tell('No clear hits found. Use even slices or click the waveform to add cuts.')
      return
    }
    change({ cuts })
  }
  function sequence() {
    if (s.grid) return s.tell('Switch to Arrange to place these slices on the timeline.')
    if (s.recording || s.playing || s.countIn)
      return s.tell('Stop playback or recording before placing slices.')
    const song = s.current.current
    const active = song.tracks.find((x) => x.id === t.id)
    if (!active || active.sampler !== source || active.mapping !== t.mapping)
      return s.tell('The sample changed. Check the cuts and try again.')
    try {
      const next = slicePhrase(song, active, s.beat())
      if (!s.modTrack(active, { clips: [...active.clips, next] })) return
      s.choose(active, next)
      s.openPanel('Piano Roll')
      s.tell(
        'Placed ' +
          next.notes.length +
          ' slice ' +
          (next.notes.length === 1 ? 'trigger' : 'triggers') +
          ' at the playhead.',
      )
    } catch (e) {
      s.tell(errorText(e, 'Could not place these slices.'))
    }
  }
  function strike(e: PointerEvent, n: number) {
    e.currentTarget.setPointerCapture(e.pointerId)
    s.note(n, 0.87)
  }
  return (
    <div className="sampler-rack">
      {rack && <PerformanceRack s={s} close={() => setRack(false)} />}
      <div className="sm-controls">
        <div className="sm-row">
          <strong title={source.name}>{source.name}</strong>
          <button aria-label="Sample zones and MIDI FX" onClick={() => setRack(true)}>
            Zones
          </button>
          {slice && (
            <Btn
              cls="sm-sequence"
              icon={ListMusic}
              size={14}
              label="Create MIDI from slices at playhead"
              onClick={sequence}
            >
              Slices to MIDI
            </Btn>
          )}
        </div>
        <div className="sm-modes">
          {modes.map(([value, label, tip]) => (
            <button
              title={tip}
              key={value}
              aria-pressed={m.mode === value}
              onClick={() =>
                change({
                  mode: value,
                  ...(value === 'slice' && !m.cuts.length ? { cuts: equalCuts(8, m.from, m.to) } : {}),
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="sm-row">
          <label>
            Root{' '}
            <select
              aria-label="Sampler root note"
              value={m.root}
              onChange={(e) => change({ root: +e.target.value })}
            >
              {Array.from({ length: slice ? 130 - marks.length : 128 }, (_, i) => (
                <option key={i} value={i}>
                  {noteName(i)}
                </option>
              ))}
            </select>
          </label>
          <Btn
            icon={FlipHorizontal}
            size={14}
            label="Reverse sample"
            active={m.reverse}
            onClick={() =>
              change({
                reverse: !m.reverse,
                from: 1 - m.to,
                to: 1 - m.from,
                cuts: m.cuts.map((c) => 1 - c).reverse(),
              })
            }
          >
            Reverse
          </Btn>
          <Btn icon={RotateCcw} size={14} label="Reset mapping" onClick={() => change(defaultMap())} />
        </div>
        {m.mode === 'granular' ? (
          <div className="sm-grains">
            {(
              [
                ['grainMs', 'Grain', 12, 300, 90, 1],
                ['scatter', 'Scatter', 0, 1, 0.16, 0.01],
                ['scan', 'Scan', -1, 1, 0.18, 0.01],
              ] as const
            ).map(([key, label, min, max, value, step]) => (
              <label key={key}>
                {label}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={m[key] ?? value}
                  onChange={(e) => change({ [key]: +e.target.value }, t.id + key)}
                />
                {key === 'grainMs' ? (m[key] ?? value) + ' ms' : Math.round((m[key] ?? value) * 100) + '%'}
              </label>
            ))}
          </div>
        ) : slice ? (
          <div className="sm-row">
            <Btn icon={ScanLine} size={15} label="Detect transients" onClick={detect}>
              Detect hits
            </Btn>
            <select
              aria-label="Even slices"
              value=""
              onChange={(e) => change({ cuts: equalCuts(+e.target.value, m.from, m.to) })}
            >
              <option disabled value="">
                Even slices
              </option>
              {[1, 2, 4, 8, 12, 16, 24, 32, 48, 64].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'Clear cuts' : n + ' slices'}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p>{modes.find(([v]) => v === m.mode)?.[2]}. Drag handles to trim.</p>
        )}
      </div>
      <div className="sm-right">
        <div>
          <span>{showTime(m.from)}</span>
          <small>
            {slice ? (
              <>
                <Slice size={12} /> Click to cut · Right-click to remove
              </>
            ) : (
              showTime(m.to - m.from) + ' selected'
            )}
          </small>
          <span>{showTime(m.to)}</span>
        </div>
        <div ref={wave} className={'sm-wave ' + (slice ? 'slicing' : '')} onPointerDown={addCut}>
          <Waveform peaks={series} />
          <div className="sm-trim" style={{ width: m.from * 100 + '%' }} />
          <div className="sm-trim" style={{ right: 0, width: (1 - m.to) * 100 + '%' }} />
          {marks.map((x, i) => {
            const edge = i === 0 || i === marks.length - 1
            return (
              (slice || edge) && (
                <button
                  key={i}
                  className={'sm-line ' + (edge ? 'edge' : '')}
                  aria-label={edge ? (i ? 'End point' : 'Start point') : 'Slice point ' + i}
                  style={{ left: 100 * x + '%' }}
                  onPointerDown={(ev) => slide(ev, i)}
                  onContextMenu={(ev) => {
                    ev.preventDefault()
                    if (!edge) change({ cuts: marks.slice(1, -1).filter((y) => y !== x) })
                  }}
                />
              )
            )
          })}
        </div>
        <div className="sm-pads">
          {(slice ? marks.slice(0, -1) : [0]).map((_, i) => (
            <button
              key={i}
              className={s.held.includes(m.root + i) ? 'lit' : ''}
              onPointerDown={(ev) => strike(ev, m.root + i)}
              onLostPointerCapture={() => s.note(m.root + i, 0)}
            >
              <Play size={10} fill="currentColor" />
              {noteName(m.root + i)}
              {!slice && ' · Hold to preview'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
