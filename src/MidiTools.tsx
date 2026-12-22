import { themed } from './look/look'
import { errorText } from './explain'
import { loopCore } from './regionLoops'
import { meter, clipPages, type MeterMap } from './conductor'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  AudioLines,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronDown,
  Copy,
  Dices,
  Layers3,
  MousePointer2,
  Music2,
  Piano,
  Play,
  Repeat2,
  RotateCcw,
  Square,
  Waves,
  type LucideIcon,
} from 'lucide-react'
import { clamp, noteName, type Clip, type Note } from './model'
import { type S, css } from './ui'
import { audition } from './midiPreview'
import {
  chords,
  defaults,
  rates,
  roots,
  sameNotes,
  scales,
  transform,
  writeDraft,
  type Tool,
  type Settings,
} from './midiTransform'
import './midiTools.css'

const tools: Record<Tool, [string, LucideIcon, string]> = {
  arp: [
    'Arpeggiator',
    ChartNoAxesColumnIncreasing,
    'Play chord tones one at a time. Auto builds triads from single notes.',
  ],
  chord: ['Chord Trigger', Layers3, 'Build a chord from the lowest note at each onset.'],
  scale: ['Scale Snap', Piano, 'Move pitches into a scale, then shift by scale degrees.'],
  strum: ['Strum', Waves, 'Stagger the notes of a chord like a picked guitar.'],
  humanize: ['Humanize', AudioLines, 'Vary timing, touch and phrasing. Swing delays every other step.'],
  repeat: ['Note Repeat', Repeat2, 'Echo adds taps. Ratchet divides each note into a burst.'],
}

function Controls({ params: q, change }: { params: Settings; change: (patch: Partial<Settings>) => void }) {
  const select = (field: keyof Settings, label: string, choices: readonly string[]) => (
    <label>
      <span>{label}</span>
      <div className="mt-select">
        <select
          aria-label={label}
          value={q[field]}
          onChange={(e) =>
            change({ [field]: typeof q[field] === 'number' ? Number(e.target.value) : e.target.value })
          }
        >
          {choices.map((item, i) => (
            <option key={item} value={field === 'root' || field === 'inversion' ? i : item}>
              {item}
            </option>
          ))}
        </select>
        <ChevronDown size={12} />
      </div>
    </label>
  )
  const range = (field: keyof Settings, label: string, min: number, max: number, unit = '') => {
    const v = Number(q[field])
    const value = (v > 0 && min < 0 ? '+' : '') + v + unit
    return (
      <label>
        <span>{label}</span>
        <input
          aria-label={label}
          aria-valuetext={value}
          type="range"
          min={min}
          max={max}
          value={v}
          style={css({ '--value': ((v - min) / (max - min)) * 100 + '%' })}
          onChange={(e) => change({ [field]: Number(e.target.value) })}
        />
        <small>{value}</small>
      </label>
    )
  }
  switch (q.tool) {
    case 'arp':
      return (
        <>
          {select('source', 'Source', ['Auto', 'Played', 'Triads', 'Sevenths'])}
          {select('order', 'Direction', ['Up', 'Down', 'Up & down', 'Random'])}
          {select('rate', 'Rate', Object.keys(rates))}
          {range('span', 'Octaves', 1, 3)}
          {range('gate', 'Gate', 10, 100, '%')}
        </>
      )
    case 'chord':
      return (
        <>
          {select('shape', 'Chord', Object.keys(chords))}
          {select(
            'inversion',
            'Inversion',
            ['Root position', 'First', 'Second', 'Third'].slice(0, chords[q.shape].length),
          )}
          {select('voicing', 'Voicing', ['Close', 'Open', 'Drop 2'])}
          {range('spread', 'Strum', 0, 65, ' ms')}
        </>
      )
    case 'scale':
      return (
        <>
          {select('root', 'Tonic', roots)}
          {select('scale', 'Scale', Object.keys(scales))}
          {select('snap', 'Snap', ['Nearest', 'Up', 'Down'])}
          {range('degree', 'Degrees', -7, 7)}
        </>
      )
    case 'strum':
      return (
        <>
          {select('direction', 'Stroke', ['Downstroke', 'Upstroke', 'Alternate', 'Random'])}
          {range('spread', 'Spacing', 0, 80, ' ms')}
          {range('grouping', 'Group', 0, 120, ' ms')}
          {range('emphasis', 'Accent', -60, 60, '%')}
        </>
      )
    case 'humanize':
      return (
        <>
          {range('timing', 'Timing', 0, 60, ' ms')}
          {range('velocity', 'Velocity', 0, 50, '%')}
          {range('length', 'Length', 0, 50, '%')}
          {select('grid', 'Swing grid', ['1/8', '1/16'])}
          {range('swing', 'Swing', 50, 75, '%')}
        </>
      )
    case 'repeat':
      return (
        <>
          {select('kind', 'Mode', ['Echo', 'Ratchet'])}
          {q.kind === 'Echo'
            ? select('rate', 'Rate', Object.keys(rates))
            : range('gate', 'Gate', 10, 100, '%')}
          {range('copies', 'Repeats', 1, 8)}
          {range('feedback', 'Feedback', 10, 100, '%')}
          {range('shift', 'Pitch step', -12, 12, ' st')}
        </>
      )
  }
}

function Roll({
  clip,
  notes,
  grid,
  cursor,
  onSeek,
}: {
  clip: Clip
  notes: Note[]
  grid: MeterMap
  cursor: RefObject<HTMLDivElement | null>
  onSeek: (beat: number) => void
}) {
  const rows = useMemo(() => {
    const active = clip.notes.filter((n) => n.start < clip.duration)
    const all = [...active, ...notes]
    let low = 127,
      high = 0
    for (const n of all) {
      low = Math.min(low, n.pitch)
      high = Math.max(high, n.pitch)
    }
    if (low > high) {
      low = 60
      high = 72
    }
    if (high - low < 9) {
      low = clamp(Math.floor((high + low) / 2) - 5, 0, 117)
      high = low + 10
    }
    const height = Math.min(8, 76 / (high - low))
    const path = (list: Note[]) =>
      list
        .map((n) => {
          const x = (n.start / clip.duration) * 1000
          const y = 8 + ((high - n.pitch) / (high - low)) * 84
          const width = Math.max(2, (n.duration / clip.duration) * 1000 - 1.8)
          return 'M' + x.toFixed(2) + ' ' + y.toFixed(2) + 'h' + width.toFixed(2)
        })
        .join('')
    return { low, high, height, original: path(active), draft: path(notes) }
  }, [clip, notes])
  const { count: bars, offsetAt } = clipPages(grid, clip)
  const stride = Math.max(1, Math.ceil(bars / 12))
  const dividers = Array.from(
    { length: Math.ceil(bars / stride) },
    (_, i) => (offsetAt(i * stride) / clip.duration) * 100 + '%',
  )
  const [start, setStart] = useState(0)
  function seek(beat: number) {
    const next = clamp(beat, 0, clip.duration * 0.995)
    setStart(next)
    onSeek(next)
  }
  return (
    <div className="mt-chart">
      <div className="mt-pitches">
        {[rows.high, Math.round((rows.high + rows.low) / 2), rows.low].map((n) => (
          <small key={n}>{noteName(n)}</small>
        ))}
      </div>
      <div
        className="mt-graph"
        title="Set preview start with a click or the arrow keys"
        tabIndex={0}
        role="slider"
        aria-label="Preview start"
        aria-valuemin={0}
        aria-valuemax={clip.duration}
        aria-valuenow={start}
        aria-valuetext={Number(start.toFixed(2)) + ' beats'}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Home') seek(0)
          else if (e.key === 'End') seek(clip.duration)
          else {
            const direction = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1
            seek(
              e.shiftKey
                ? grid.beatAt(grid.barsAt(clip.start + start) + direction) - clip.start
                : start + 0.25 * direction,
            )
          }
        }}
        onClick={(e) => {
          const bounds = e.currentTarget.getBoundingClientRect()
          seek(((e.clientX - bounds.left) / bounds.width) * clip.duration)
        }}
      >
        <div className="mt-bars">
          {dividers.map((left, i) => (
            <small key={i} style={{ left }}>
              {1 + i * stride}
            </small>
          ))}
        </div>
        <div
          className="mt-roll"
          style={css({
            '--step': 100 / clip.duration + '%',
            '--row': 100 / (rows.high - rows.low + 2) + '%',
          })}
        >
          {dividers.map((left) => (
            <i
              key={left}
              style={{ position: 'absolute', top: 0, bottom: 0, left, borderLeft: `1px solid ${themed('#ffffff14')}` }}
            />
          ))}
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            aria-label="MIDI notes before and after processing"
            role="img"
          >
            <path d={rows.original} stroke="var(--color)" strokeOpacity=".52" strokeWidth={rows.height} />
            <path d={rows.draft} stroke="var(--lime)" strokeWidth={rows.height * 0.85} />
          </svg>
          <div ref={cursor} className="mt-line" />
        </div>
      </div>
    </div>
  )
}

function Edit({ s, clip }: S & { clip: Clip }) {
  const { track, project } = s
  const pitched = track.instrument !== 'drums' && track.mapping?.mode !== 'slice'
  const [q, set] = useState(() => defaults(project.key, pitched ? 'arp' : 'humanize'))
  const [listening, listen] = useState<'' | 'Original' | 'Preview'>('')
  const cancel = useRef<(() => void) | null>(null)
  const marker = useRef(0)
  const cursor = useRef<HTMLDivElement>(null)
  const result = useMemo(() => {
    try {
      return { notes: transform(clip, project.bpm, q), error: '' }
    } catch (err) {
      return { notes: [], error: errorText(err, 'Try fewer notes.') }
    }
  }, [q, clip, project.bpm])
  const notes = result.notes
  const original = useMemo(
    () => [...clip.notes].filter((n) => n.start < clip.duration).sort((a, b) => a.start - b.start),
    [clip],
  )
  const changed = notes.length > 0 && !sameNotes(original, notes)
  const [label, , hint] = tools[q.tool]
  const variable =
    q.tool === 'humanize' ||
    (q.tool === 'arp' && q.order === 'Random') ||
    (q.tool === 'strum' && q.direction === 'Random')
  const message =
    result.error ||
    (!changed ? (q.tool === 'strum' ? 'Choose a chord, or widen Group.' : 'No note changes') : '')
  const show = (at: number) => {
    if (cursor.current) cursor.current.style.left = (at / clip.duration) * 100 + '%'
  }
  function stop() {
    cancel.current?.()
    cancel.current = null
    listen('')
    show(marker.current)
  }
  useEffect(
    () => () => {
      cancel.current?.()
    },
    [],
  )
  useEffect(() => {
    stop()
  }, [clip, project.bpm])
  useEffect(() => {
    if (s.playing || s.recording) stop()
  }, [s.playing, s.recording])
  function hear(which: 'Original' | 'Preview', restart = false) {
    stop()
    if (!restart && listening === which) return
    if (s.playing) s.stop(false, false)
    listen(which)
    try {
      cancel.current = audition(
        project,
        track,
        clip,
        which === 'Original' ? original : notes,
        marker.current,
        show,
        (error) => {
          stop()
          if (error) s.tell(error)
        },
      )
    } catch {
      stop()
      s.tell('Audio preview unavailable.')
    }
  }
  function update(next: Partial<Settings>) {
    stop()
    set({ ...q, ...next, ...(next.shape ? { inversion: 0 } : {}) })
  }
  function reset(tool: Tool = q.tool) {
    stop()
    set(defaults(project.key, tool))
  }
  function write(copy: boolean) {
    stop()
    const clips = project.tracks.flatMap((t) => t.clips)
    if (copy && (track.clips.length >= 2048 || clips.length >= 16384))
      return s.tell('This project has reached its clip limit.')
    const count = clips.reduce((n, c) => n + c.notes.length, 0)
    if (count + notes.length - (copy ? 0 : original.length) > 250000)
      return s.tell('This would exceed 250,000 notes. Try a slower rate.')
    try {
      const written = writeDraft(track, clip, notes, copy, label)
      if (copy) {
        if (!s.modTrack(track, { clips: [...track.clips, written] })) return
        s.choose(track, written)
        s.tell(
          'Saved ' +
            label +
            ' copy at bar ' +
            Number((1 + meter(project).barsAt(written.start)).toFixed(2)) +
            '.',
        )
      } else {
        if (!s.modClip(track, clip, { notes: written.notes })) return
        s.tell(label + ' applied. Undo to restore the original notes.')
      }
    } catch (error) {
      s.tell(errorText(error, 'Could not apply effect.'))
    }
  }
  return (
    <div className="mt-panel">
      <nav className="mt-tools" aria-label="MIDI effects">
        {(Object.keys(tools) as Tool[]).map((tool) => {
          const [name, Icon] = tools[tool]
          const unavailable = !pitched && tool !== 'humanize' && tool !== 'repeat'
          return (
            <button
              key={tool}
              disabled={unavailable}
              title={unavailable ? 'Use a pitched instrument for this effect' : tools[tool][2]}
              aria-pressed={q.tool === tool}
              onClick={() => reset(tool)}
            >
              <Icon size={15} />
              {name}
            </button>
          )
        })}
      </nav>
      <div className="mt-controls">
        <div className="mt-heading">
          <strong>{label}</strong>
          <small>{project.key}</small>
          <span />
          {variable && (
            <button
              aria-label="New variation"
              title="New variation"
              onClick={() => update({ seed: q.seed + 1 })}
            >
              <Dices size={15} />
            </button>
          )}
          <button aria-label="Reset MIDI effect" title="Reset settings" onClick={() => reset()}>
            <RotateCcw size={13} />
          </button>
        </div>
        <div className="mt-fields">
          <Controls params={q} change={update} />
        </div>
        <p>{hint}</p>
      </div>
      <section className="mt-result">
        <div className="mt-top">
          <Music2 size={14} />
          <strong>{clip.name}</strong>
          <span />
          <div className="mt-audition">
            {(['Original', 'Preview'] as const).map((side) => {
              const active = listening === side
              const Icon = active ? Square : Play
              return (
                <button
                  key={side}
                  aria-pressed={active}
                  disabled={s.recording || (!notes.length && side === 'Preview')}
                  onClick={() => hear(side)}
                  title={active ? 'Stop preview' : 'Listen to ' + side.toLowerCase()}
                >
                  <Icon size={10} fill="currentColor" />
                  {side}
                </button>
              )
            })}
          </div>
        </div>
        <Roll
          clip={clip}
          notes={notes}
          grid={meter(project)}
          cursor={cursor}
          onSeek={(beat) => {
            marker.current = beat
            show(beat)
            if (listening) hear(listening, true)
          }}
        />
        <div className="mt-bottom">
          {message ? (
            <span className="mt-hint" title={message}>
              {message}
            </span>
          ) : (
            <small>
              <b>{original.length}</b> → <b>{notes.length}</b> notes
            </small>
          )}
          <span />
          <button
            disabled={!changed || s.recording}
            title="Keep the original and add a separate clip in the next free space"
            onClick={() => write(true)}
          >
            <Copy size={13} />
            Save copy
          </button>
          <button
            className="mt-apply"
            disabled={!changed || s.recording}
            title="Update this clip’s notes"
            onClick={() => write(false)}
          >
            <Check size={14} />
            Apply
          </button>
        </div>
      </section>
    </div>
  )
}

export default function MidiTools({ s }: S) {
  const clip = s.clip && loopCore(s.clip)
  const usable = s.track.clips.find((c) => !c.audio && c.notes.length)
  return (
    <div className="midi-tools">
      {!clip?.notes.length || clip.audio ? (
        <div className="empty mt-empty">
          <MousePointer2 size={20} />
          Choose a MIDI clip with notes.
          {usable && <button onClick={() => s.choose(s.track, usable)}>Select {usable.name}</button>}
          <button onClick={() => s.openPanel('Piano Roll')}>
            <Piano size={16} />
            Piano roll
          </button>
        </div>
      ) : (
        <Edit
          s={s}
          key={[
            s.track.id,
            clip.id,
            clip.duration,
            s.project.key,
            s.track.instrument,
            s.track.mapping?.mode,
          ].join(':')}
          clip={clip}
        />
      )}
    </div>
  )
}
