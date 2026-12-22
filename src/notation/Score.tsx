import { tone, useLight } from '../look/look'
import { errorText } from '../explain'
import { loopCore } from '../regionLoops'
import {
  useState,
  useMemo,
  useEffect,
  useRef,
  useLayoutEffect,
  type PointerEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import {
  ChevronRight,
  ChevronLeft,
  PenLine,
  MousePointer2,
  Music2,
  Download,
  Printer,
  FileInput,
  Captions,
  Trash2,
  Minus,
  Plus,
  ScanLine,
  ChevronDown,
  ChevronUp,
  Undo2,
} from 'lucide-react'
import { Btn, Menu, type S } from '../ui'
import { type Clip, type Note, uid, noteName, clamp } from '../model'
import { drumName } from '../rhythm'
import { useBeat } from '../studio'
import { meter, clipPages } from '../conductor'
import { download, draw, safeFilename } from '../suite/media'
import { drag } from '../utils'
import { type Bar, type Quant, beat, tick, gridSteps, keySignature, clefFor, notesFor, bars } from './events'
import {
  type Context,
  type Hit,
  type Measure,
  type SheetClef,
  engrave,
  ghost,
  metrics,
  systemLayout,
  across,
  timeAt,
  pitchFor,
  lineAt,
  closestStaff,
} from './engrave'
import { writeMusicXML } from './musicxml'
import '@vexflow-fonts/bravura/index.css'
import './score.css'

type Cell = { bar: Bar; at: number; measure: Measure }
type Mark = { x: number; y: number; natural: number; alter: number; time: number; pitch: number }
const lengths = [4, 3, 2, 1.5, 1, 0.75, 0.5, 1 / 3, 0.375, 0.25, 1 / 6, 0.125]
const lengthsText = [
  'Whole',
  'Half ·',
  'Half',
  'Quarter ·',
  'Quarter',
  'Eighth ·',
  'Eighth',
  'Eighth T',
  '16th ·',
  '16th',
  '16th T',
  '32nd',
]
const pageSize = 6
const onDark = {
  ink: '#e4e6eb',
  rule: '#787d85',
  muted: '#9c9fa7',
  chord: '#d9dce1',
  accent: '#b6f569',
  guide: '#32353c',
}
/** The page follows the theme on screen. Prints have their own colors. */
const pageStyle = () =>
  Object.fromEntries(Object.entries(onDark).map(([part, hex]) => [part, tone(hex)])) as typeof onDark
function Cursor({
  s,
  cells,
  zoom,
  pane,
  clip,
  follow,
  change,
}: S & {
  cells: Cell[]
  zoom: number
  clip: Clip
  pane: RefObject<HTMLDivElement | null>
  follow: boolean
  change: (b: number) => void
}) {
  const now = useBeat()
  const current = cells.find(({ bar: b }) => tick(now) >= b.start && tick(now) < b.end)
  const inside = now >= clip.start && now < clip.start + clip.duration
  const left = 16 + (current ? current.at + across(current.bar, current.measure, tick(now)) : 0) * zoom
  useLayoutEffect(() => {
    if (!s.playing || !follow || !inside || !pane.current) return
    if (!current) {
      change(now)
      return
    }
    const el = pane.current
    if (left < el.scrollLeft || left > el.scrollLeft + el.clientWidth - 32)
      el.scrollLeft = Math.max(0, left - el.clientWidth * 0.17)
  }, [inside, current, left, follow, s.playing])
  return current && inside ? <div className="sc-head" style={{ left }} /> : null
}
type NoteViewProps = {
  ctx: Context
  cell: Cell
  clip: Clip
  zoom: number
  pen: boolean
  step: number
  duration: number
  velocity: number
  select: (n?: Note) => void
  place: (n: Note, changes: Partial<Note>, fresh?: boolean) => void
  remove: (n: Note) => void
  seek: (at: number) => void
  hear: (n: Note) => void
}
function MeasureView({
  ctx,
  cell,
  clip,
  zoom,
  pen,
  step,
  duration,
  velocity,
  select,
  place,
  remove,
  seek,
  hear,
}: NoteViewProps) {
  const { bar, measure: m } = cell
  const canvas = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null)
  const hits = useRef<Hit[]>([])
  const ratio = Math.max(0.5, Math.min(2 * zoom, Math.max(1, devicePixelRatio) * zoom, 8192 / m.width))
  const width = Math.ceil(m.width * ratio),
    height = Math.ceil(ctx.layout.height * ratio)
  const [font, loaded] = useState(false)
  useEffect(() => {
    document.fonts
      .load('40px Bravura')
      .then(() => loaded(true))
      .catch(() => {})
  }, [])
  useLayoutEffect(() => {
    const el = canvas.current!
    const g = draw(el)
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, width, height)
    hits.current = engrave(g, bar, ctx, m, true)
    g.fillStyle = tone('#1011148a')
    const end = clip.start + clip.duration
    if (tick(clip.start) > bar.start) g.fillRect(0, 0, across(bar, m, tick(clip.start)) - 6, height)
    if (tick(end) < bar.end) g.fillRect(across(bar, m, tick(end)), 0, width, height)
  }, [bar, ctx, m, ratio, font, clip])
  function local(x: number, y: number) {
    const r = canvas.current!.getBoundingClientRect()
    return { x: (x - r.left) / zoom, y: (y - r.top) / zoom }
  }
  function point(x: number, y: number, alter = 0): Mark {
    const staff = closestStaff(y, ctx.layout)
    const natural = lineAt(y, staff)
    const raw = timeAt(bar, m, x)
    const snap = beat(bar.start) + Math.round((raw - beat(bar.start)) / step) * step
    const time = clamp(
      snap,
      Math.max(clip.start, beat(bar.start)),
      Math.min(clip.start + clip.duration - step * 0.5, beat(bar.end) - step),
    )
    const pitch = pitchFor(natural, staff, ctx.key, alter)
    return { x: across(bar, m, tick(time)), y, natural, alter, time: time - clip.start, pitch }
  }
  const hint = (pt?: Mark) => {
    const el = overlay.current
    if (!el) return
    const g = draw(el)
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, width, height)
    if (pt) ghost(g, ctx, closestStaff(pt.y, ctx.layout), pt.natural, pt.x, pt.alter)
  }
  const near = (x: number, y: number) => {
    let best = 14 / Math.min(1, zoom),
      hit: Hit | undefined
    for (const h of hits.current) {
      const r = Math.hypot(h.x - x, h.y - y)
      if (r < best) {
        best = r
        hit = h
      }
    }
    return hit
  }
  function hover(e: PointerEvent<HTMLCanvasElement>) {
    if (e.buttons) return
    const { x, y } = local(e.clientX, e.clientY)
    const hit = near(x, y)
    e.currentTarget.style.cursor = hit ? 'grab' : pen ? 'crosshair' : 'pointer'
    hint(
      pen && !hit && y > 20 && x >= m.indent - 12
        ? point(x, y, e.shiftKey ? 1 : e.altKey ? -1 : 0)
        : undefined,
    )
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return
    e.currentTarget.focus({ preventScroll: true })
    const { x, y } = local(e.clientX, e.clientY)
    const hit = near(x, y)
    const u = point(x, y, e.shiftKey ? 1 : e.altKey ? -1 : 0)
    hint()
    if (!hit) {
      if (pen && x >= m.indent - 12 && y > 20) {
        const start = clamp(u.time, 0, clip.duration - 0.01)
        const note = {
          id: uid(),
          pitch: u.pitch,
          start,
          duration: Math.min(duration, clip.duration - start),
          velocity,
        }
        place(note, {}, true)
      } else {
        select()
        seek(clamp(clip.start + u.time, clip.start, clip.start + clip.duration))
      }
      return
    }
    const n = hit.note
    if (e.altKey) {
      remove(n)
      return
    }
    select(n)
    hear(n)
    let update: Partial<Note> | undefined
    drag(
      e,
      (dx, dy, ev) => {
        if (Math.abs(dx) + Math.abs(dy) < 4 && !update) return
        const steps = Math.round(((dx / (m.span * zoom)) * beat(bar.end - bar.start)) / step)
        const start = clamp(n.start + steps * step, 0, Math.max(0, clip.duration - 0.01))
        const line = hit.line - Math.round(dy / zoom / 5)
        const pitch = line === hit.line ? n.pitch : pitchFor(line, hit.staff, ctx.key, ev.shiftKey ? 1 : 0)
        update = { pitch, start, duration: Math.min(n.duration, clip.duration - start) }
        const xx = hit.x + (steps * step * m.span) / beat(bar.end - bar.start)
        hint({ x: xx, y: hit.y + dy / zoom, natural: line, alter: ev.shiftKey ? 1 : 0, time: start, pitch })
      },
      () => {
        hint()
        if (update) place(n, update)
      },
    )
  }
  return (
    <div className="sc-bar" style={{ width: m.width * zoom, height: ctx.layout.height * zoom }}>
      <canvas aria-hidden="true" ref={canvas} width={width} height={height} />
      <canvas
        ref={overlay}
        width={width}
        height={height}
        role="application"
        aria-label={'Measure ' + (bar.index + 1)}
        tabIndex={0}
        data-ready={font}
        onPointerDown={down}
        onPointerMove={hover}
        onPointerLeave={() => hint()}
        onContextMenu={(e) => {
          e.preventDefault()
          const { x, y } = local(e.clientX, e.clientY)
          const hit = near(x, y)
          if (hit) remove(hit.note)
        }}
      />
    </div>
  )
}

function Editor({ s, clip }: S & { clip: Clip }) {
  const { project: p, track: t } = s
  const [id, choose] = useState(''),
    selected = clip.notes.find((n) => n.id === id)
  const [quantize, grid] = useState<Quant>('Auto')
  const [pen, tool] = useState(!clip.notes.length),
    [length, duration] = useState(1),
    [velocity, level] = useState(0.8)
  const [clef, staff] = useState<SheetClef>(() =>
    t.instrument === 'drums' ? 'Percussion' : clefFor(clip.notes),
  )
  const [labels, label] = useState(false),
    [zoom, scale] = useState(1),
    [follow, enable] = useState(true)
  const [pending, rendering] = useState(false)
  const pane = useRef<HTMLDivElement>(null)
  const display = gridSteps[quantize],
    step =
      display > 0
        ? display
        : Math.abs(length - 1 / 3) < 0.001
          ? 1 / 3
          : Math.abs(length - 1 / 6) < 0.001
            ? 1 / 6
            : Math.min(0.25, length)
  const signature = useMemo(() => keySignature(p.key), [p.key])
  const clock = meter(p),
    pages = clipPages(clock, clip),
    first = clock.bar(clip.start)
  const [offset, turn] = useState(() =>
    s.beat() >= clip.start && s.beat() < clip.start + clip.duration
      ? Math.floor(pages.pageAt(s.beat() - clip.start) / pageSize) * pageSize
      : 0,
  )
  const start = Math.min(offset, Math.floor((pages.count - 1) / pageSize) * pageSize)
  const change = (beat: number) => turn(Math.floor(pages.pageAt(beat - clip.start) / pageSize) * pageSize)
  const light = useLight()
  const layout = useMemo(
    () => systemLayout(clef, clip.notes, signature, labels),
    [clef, clip.notes, signature, labels],
  )
  const ctx = useMemo(
    () => ({
      layout,
      key: signature,
      clef,
      labels,
      quant: quantize,
      style: { ...pageStyle(), accent: tone(t.color) },
      p,
      selected: id,
    }),
    [p, layout, signature, clef, labels, quantize, t.color, id, light],
  )
  const notes = useMemo(() => notesFor([clip], display, clock), [clip, clock, display])
  const cells = useMemo(() => {
    let at = 0
    const set = bars(p, notes, first + start, Math.min(pageSize, pages.count - start))
    return set.map((bar, j) => {
      const prev = set[j - 1]
      const measure = metrics(bar, ctx, !j, !prev || prev.beats !== bar.beats || prev.unit !== bar.unit)
      const cell = { bar, measure, at }
      at += measure.width
      return cell
    })
  }, [p, notes, first, start, pages.count, ctx])
  useLayoutEffect(() => {
    if (pane.current) pane.current.scrollLeft = 0
  }, [start])
  function select(n?: Note) {
    choose(n?.id || '')
  }
  const sounding = useRef(new Map<number, number>())
  useEffect(
    () => () => {
      for (const [pitch, timer] of sounding.current) {
        clearTimeout(timer)
        s.note(pitch, 0)
      }
      sounding.current.clear()
    },
    [],
  )
  function hear(n: Note) {
    if (s.recording || s.playing) return
    const timers = sounding.current
    clearTimeout(timers.get(n.pitch))
    s.note(n.pitch, Math.max(n.velocity, 0.04))
    timers.set(
      n.pitch,
      window.setTimeout(() => {
        s.note(n.pitch, 0)
        timers.delete(n.pitch)
      }, 240),
    )
  }
  function place(n: Note, changes: Partial<Note>, fresh = false, group?: string, mute = false) {
    const live = s.current.current.tracks.find((q) => q.id === t.id)?.clips.find((c) => c.id === clip.id)
    const current = live && loopCore(live)
    if (!current || current.audio || (!fresh && !current.notes.some((q) => q.id === n.id))) return
    if (fresh && current.notes.length >= 32768) {
      s.tell('Split this part into shorter clips before adding more notes.')
      return
    }
    const note = { ...(current.notes.find((q) => q.id === n.id) || n), ...changes }
    if (note.start >= current.duration) return
    note.duration = Math.max(0.001, Math.min(note.duration, current.duration - note.start))
    const list = (
      fresh ? [...current.notes, note] : current.notes.map((q) => (q.id === n.id ? note : q))
    ).sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    if (!s.modClip(t, current, { notes: list }, group)) return
    select(note)
    if (!mute) hear(note)
  }
  function remove(n: Note) {
    s.modClip(t, clip, { notes: clip.notes.filter((q) => q.id !== n.id) })
    select()
  }
  function cycle(dir: number) {
    if (!notes.length) return
    const a = notes.findIndex((q) => q.note.id === id)
    const next = notes[a === -1 ? (dir > 0 ? 0 : notes.length - 1) : (a + dir + notes.length) % notes.length]
    change(clip.start + next.note.start)
    select(next.note)
    hear(next.note)
    requestAnimationFrame(() => {
      const bar = clock.bar(clip.start + next.note.start) + 1
      const target = pane.current?.querySelector('[aria-label="Measure ' + bar + '"]')
      if (target && pane.current) {
        const box = target.getBoundingClientRect(),
          view = pane.current.getBoundingClientRect()
        const loc = box.left + (clock.barsAt(clip.start + next.note.start) - bar + 1) * box.width
        if (loc < view.left || loc > view.right - 40)
          pane.current.scrollLeft += loc - view.left - view.width / 2
      }
    })
  }
  function transpose(by: number) {
    if (selected) place(selected, { pitch: clamp(selected.pitch + by, 0, 127) }, false, 'score-pitch' + id)
  }
  function key(e: KeyboardEvent) {
    if (
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLInputElement ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const d = e.key === 'ArrowLeft' ? -1 : 1
      if (e.shiftKey && selected)
        place(
          selected,
          { start: clamp(selected.start + d * step, 0, clip.duration - 0.01) },
          false,
          'score-time' + id,
        )
      else cycle(d)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      transpose((e.key === 'ArrowDown' ? -1 : 1) * (e.shiftKey ? 12 : 1))
    else if (e.key === 'Backspace' || e.key === 'Delete') {
      if (selected) remove(selected)
    } else if (e.key === 'Escape') {
      select()
      tool(false)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  async function save(kind: 'all' | 'part' | 'pdf') {
    try {
      rendering(true)
      const name = safeFilename(p.name + (kind !== 'all' ? ' · ' + t.name : '')).slice(0, 95)
      if (kind === 'pdf') {
        const { printScore } = await import('./print')
        download(await printScore(p, t, clef, quantize, labels), name + '.pdf')
      } else
        download(
          new Blob([writeMusicXML(p, kind === 'part' ? t : undefined)], {
            type: 'application/vnd.recordare.musicxml+xml',
          }),
          name + '.musicxml',
        )
    } catch (e) {
      s.tell(errorText(e, 'Unable to export this score.'))
    } finally {
      rendering(false)
    }
  }
  const currentLength = selected?.duration ?? length
  const index = lengths.findIndex((n) => Math.abs(n - currentLength) < 0.001)
  const pickNext = () => {
    turn(start + pageSize)
    enable(false)
  }
  const pickBack = () => {
    turn(Math.max(0, start - pageSize))
    enable(false)
  }
  const previous = start > 0,
    next = start + pageSize < pages.count
  const noteLabel = selected
    ? t.instrument === 'drums'
      ? drumName(selected.pitch)
      : noteName(selected.pitch)
    : ''
  return (
    <section className="sc-editor" tabIndex={0} onKeyDown={key} aria-label="Score editor">
      <div className="sc-top">
        <div className="sc-tools">
          <Menu
            cls="sc-name"
            label="Choose score region"
            button={
              <>
                <i />
                {clip.name}
                <ChevronDown size={14} />
              </>
            }
          >
            {t.clips
              .filter((c) => !c.audio)
              .map((c) => (
                <button
                  key={c.id}
                  className={c.id === clip.id ? 'picked' : ''}
                  onClick={() => s.choose(t, c)}
                >
                  {c.name}
                </button>
              ))}
          </Menu>
          <div className="sc-pair">
            <Btn
              icon={MousePointer2}
              active={!pen}
              size={14}
              onClick={() => tool(false)}
              label="Select notes"
            />
            <Btn
              icon={PenLine}
              active={pen}
              size={14}
              onClick={() => {
                select()
                tool(true)
              }}
              label="Draw notes"
            />
          </div>
          <select aria-label="Score clef" value={clef} onChange={(e) => staff(e.target.value as SheetClef)}>
            {['Treble', 'Bass', 'Grand', 'Percussion'].map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
          <select
            aria-label="Note length"
            value={index}
            onChange={(e) => {
              const next = lengths[Number(e.target.value)]
              if (next) {
                duration(next)
                if (selected) place(selected, { duration: next })
              }
            }}
          >
            {index < 0 && (
              <option value={-1} disabled>
                {currentLength.toFixed(2)} beats
              </option>
            )}
            {lengthsText.map((q, j) => (
              <option key={q} value={j}>
                {q}
              </option>
            ))}
          </select>
          <label title="Display grid only. Your original timing stays intact.">
            Grid
            <select
              aria-label="Score display grid"
              value={quantize}
              onChange={(e) => grid(e.target.value as Quant)}
            >
              {Object.keys(gridSteps).map((q) => (
                <option key={q}>{q}</option>
              ))}
            </select>
          </label>
          <Btn label="Show note names" icon={Captions} onClick={() => label(!labels)} active={labels} />
          <Btn
            label="Follow playback in score"
            icon={ScanLine}
            onClick={() => enable(!follow)}
            active={follow}
          />
          <Btn
            label="Zoom score out"
            icon={Minus}
            disabled={zoom <= 0.6}
            onClick={() => scale(Math.max(0.6, zoom - 0.2))}
          />
          <button className="sc-zoom" onClick={() => scale(1)} title="Reset zoom">
            {Math.round(zoom * 100)}%
          </button>
          <Btn
            label="Zoom score in"
            icon={Plus}
            disabled={zoom >= 1.99}
            onClick={() => scale(Math.min(2, zoom + 0.2))}
          />
        </div>
        <Menu
          align="right"
          cls="sc-files"
          label="Score files"
          button={
            <>
              <Download size={14} />
              <span>{pending ? 'Preparing…' : 'Score'}</span>
              <ChevronDown size={13} />
            </>
          }
        >
          <button disabled={pending} onClick={() => void save('pdf')}>
            <Printer />
            Part as PDF
          </button>
          <button disabled={pending} onClick={() => void save('part')}>
            <Music2 />
            Part as MusicXML
          </button>
          <button disabled={pending} onClick={() => void save('all')}>
            <Download />
            Song as MusicXML
          </button>
          <hr />
          <button onClick={() => s.pickFile()}>
            <FileInput />
            Import MusicXML
          </button>
        </Menu>
      </div>
      <div ref={pane} className="sc-surface">
        <div className="sc-line">
          {cells.map((cell) => (
            <MeasureView
              key={cell.bar.index}
              {...{
                ctx,
                cell,
                clip,
                zoom,
                pen,
                step,
                duration: length,
                velocity,
                select,
                place,
                remove,
                seek: s.seek,
                hear,
              }}
            />
          ))}
          <Cursor {...{ s, cells, zoom, pane, clip, follow, change }} />
        </div>
      </div>
      <div className="sc-bottom">
        <div className="sc-tools">
          {(next || previous) && (
            <>
              <Btn
                label="Previous score page"
                icon={ChevronLeft}
                onClick={pickBack}
                disabled={!previous}
                size={14}
              />
              <b>
                {first + start + 1}–{first + start + cells.length}
              </b>
              <Btn
                label="Next score page"
                icon={ChevronRight}
                onClick={pickNext}
                disabled={!next}
                size={14}
              />
              <i />
            </>
          )}
          <Btn
            icon={ChevronLeft}
            size={14}
            label="Previous score note"
            onClick={() => cycle(-1)}
            disabled={!notes.length}
          />
          <b aria-label="Current note">{noteLabel || notes.length + ' notes'}</b>
          <Btn
            icon={ChevronRight}
            size={14}
            label="Next score note"
            onClick={() => cycle(1)}
            disabled={!notes.length}
          />
          <i />
          {selected && (
            <>
              <Btn icon={ChevronDown} label="Lower a semitone" size={15} onClick={() => transpose(-1)} />
              <Btn icon={ChevronUp} label="Raise a semitone" size={15} onClick={() => transpose(1)} />
              <Btn icon={Trash2} label="Delete score note" size={14} onClick={() => remove(selected)} />
            </>
          )}
          <label>
            Velocity
            <input
              type="range"
              aria-label="Score velocity"
              min={1}
              max={127}
              value={Math.round((selected?.velocity ?? velocity) * 127)}
              onChange={(e) => {
                const v = Number(e.target.value) / 127
                if (selected) place(selected, { velocity: v }, false, 'score-velocity' + id, true)
                level(v)
              }}
            />
            <b>{Math.round((selected?.velocity ?? velocity) * 127)}</b>
          </label>
          <i />
          <span className="sc-hint">
            {pen
              ? 'Click to write · Shift sharp · Alt flat'
              : selected
                ? 'Drag to move · ↑ ↓ Pitch · Shift for octave · Alt-click to delete'
                : 'Click a note to edit · The display grid leaves timing unchanged'}
          </span>
        </div>
        <Btn
          label="Undo score edit"
          onClick={() => s.undo()}
          icon={Undo2}
          size={15}
          disabled={!s.history.past.length}
        />
      </div>
    </section>
  )
}
export default function Score({ s }: S) {
  const clips = s.track.clips.filter((c) => !c.audio)
  const clip = s.clip && !s.clip.audio ? s.clip : clips[0]
  if (!clip)
    return (
      <div className="pr-empty">
        <button
          onClick={() => {
            s.addClip(s.track, meter(s.project).floor(s.beat()))
            s.openPanel('Score')
          }}
        >
          <Plus size={15} /> New MIDI clip
        </button>
        <button onClick={() => s.pickFile()}>Import MusicXML or MIDI</button>
      </div>
    )
  return <Editor key={clip.id} s={s} clip={loopCore(clip)} />
}
