import { loopCore } from './regionLoops'
import { noteTools, transformNotes, type NoteTool } from './noteTransforms'
import { chord } from './keymap'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  ChartNoAxesColumn,
  ChartSpline,
  ChevronDown,
  ChevronUp,
  Focus,
  AudioLines,
  Footprints,
  Grid2X2,
  Layers2,
  Magnet,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react'
import { clamp, noteName, uid, type Clip, type Note } from './model'
import { meter, timing } from './conductor'
import { quantizedStart } from './regions'
import { BarGrid } from './BarGrid'
import OctaveDialog, { type LayerPreview } from './OctaveDialog'
import { layerOptions, selectNotes } from './phraseRequest'
import GrooveDialog from './GrooveDialog'
import VelocityDialog from './VelocityDialog'
import { useBeat } from './studio'
import { Btn, Menu, css, type S } from './ui'
import { drag } from './utils'
import { onFinger, usePinch } from './touch'
import { wasTap } from './tap'
import { nearby, nearbyRows, overlaps, useDrawn, type Drawn } from './visible'
import { OtherNotes, OthersMenu, useOthers } from './OtherNotes'
import { closeMarks, closeScale } from './CloseUp'
import { StepBar, StepCell } from './StepBar'
import { DrumGrid, DrumMode, drumName } from './DrumGrid'
import './piano.css'

const keys = Array.from({ length: 128 }, (_, i) => 127 - i)
const divisions = [
  [1, '1/4'],
  [0.5, '1/8'],
  [1 / 3, '1/8T'],
  [0.25, '1/16'],
  [1 / 6, '1/16T'],
  [0.125, '1/32'],
  [0.01, 'Free'],
] as const
const keyboard = 60,
  ruler = 19
type Edit = Partial<Note>
type Changes = Map<string, Edit>
type SelectionBox = {
  left: number
  top: number
  width: number
  height: number
}

function Cursor({ clip }: { clip: Clip }) {
  const offset = useBeat() - clip.start
  return offset < 0 || offset > clip.duration ? null : (
    // Moving a full-width holder keeps the notes below from being repainted.
    <div
      className="pr-cursor-holder"
      style={{
        transform: 'translateX(' + (100 * offset) / clip.duration + '%)',
      }}
    >
      <div className="pr-cursor" />
    </div>
  )
}

const pianoActions: Record<string, NoteTool> = {
  'Mod+L': 'Legato',
  'Mod+G': 'Glue',
  'Mod+U': 'Chop',
  'Alt+U': 'Chop',
  'Alt+S': 'Strum',
  'Alt+F': 'Flam',
  'Alt+Y': 'Flip time',
  'Shift+D': 'Grid lengths',
  'Alt+A': 'Arpeggiate',
}
const labelled = (pitch: number, drums: boolean) => (drums ? drumName(pitch) : noteName(pitch))
type NoteActions = {
  edit: (e: PointerEvent, n: Note) => void
  level: (e: PointerEvent, n: Note) => void
  remove: (id: string) => void
}
type NoteProps = {
  n: Note
  chosen: boolean
  label: boolean
  span: number
  row: number
  drums: boolean
  actions: NoteActions
}
const RollNote = memo(({ n, chosen, label, span, row, drums, actions }: NoteProps) => {
  const name = labelled(n.pitch, drums)
  return (
    <div
      role="button"
      aria-label={name + ' note'}
      aria-pressed={chosen}
      title={
        name +
        ' · Velocity ' +
        Math.round(127 * n.velocity) +
        ' · Drag to move, Shift to select, right-click to delete'
      }
      className={'pr-note ' + (chosen ? 'pr-selected' : '')}
      style={{
        left: (n.start / span) * 100 + '%',
        top: (127 - n.pitch) * row,
        width: (Math.min(span - n.start, n.duration) / span) * 100 + '%',
      }}
      onPointerDown={(e) => actions.edit(e, n)}
      onDoubleClick={() => actions.remove(n.id)}
      onContextMenu={(e) => {
        e.preventDefault()
        actions.remove(n.id)
      }}
    >
      {label && <span>{name}</span>}
      <b style={{ width: n.velocity * 100 + '%' }} />
      <div data-edge="end" />
    </div>
  )
})
type LayerProps = Omit<NoteProps, 'n' | 'chosen' | 'label'> & {
  notes: Note[]
  chosen: Set<string>
  drawn: Drawn
}
/** The notes near the visible part of the roll. */
const RollNotes = memo(({ notes, chosen, drawn, ...rest }: LayerProps) =>
  notes
    .filter(
      (n) =>
        127 - n.pitch >= drawn.first &&
        127 - n.pitch < drawn.last &&
        overlaps(n.start, n.duration, drawn.from * rest.span, drawn.to * rest.span),
    )
    .map((n) => (
      <RollNote
        key={n.id}
        n={n}
        chosen={chosen.has(n.id)}
        label={rest.row > 11 && (n.duration / rest.span) * drawn.width > 30}
        {...rest}
      />
    )),
)
const RollLevels = memo(({ notes, chosen, drawn, span, drums, actions }: Omit<LayerProps, 'row'>) =>
  notes
    .filter((n) => overlaps(n.start, 0, drawn.from * span, drawn.to * span))
    .map((n) => (
      <button
        key={n.id}
        className={chosen.has(n.id) ? 'pr-chosen' : ''}
        tabIndex={-1}
        title={labelled(n.pitch, drums) + ' · Velocity ' + Math.round(n.velocity * 127)}
        style={{
          left: (n.start / span) * 100 + '%',
          height: n.velocity * 100 + '%',
        }}
        onPointerDown={(e) => actions.level(e, n)}
      />
    )),
)
const RollRows = memo(({ held }: { held: number[] }) =>
  keys.map((p) => (
    <div
      key={p}
      className={
        'pr-row ' +
        (noteName(p).includes('#') ? 'pr-sharp ' : '') +
        (p % 12 ? '' : 'pr-octave') +
        (held.includes(p) ? ' pr-audition' : '')
      }
    />
  )),
)
function Editor({ s, clip, toolbar }: S & { clip: Clip; toolbar: ReactNode }) {
  const { track, project } = s
  const editor = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [row, setRow] = useState(14)
  const [others, setOthers] = useOthers()
  const [step, setStep] = useState<number>(0.25)
  const [velocity, setVelocity] = useState(100)
  const [lane, setLane] = useState(false)
  const laneHeight = lane ? 51 : 0
  const [selected, select] = useState<string[]>([])
  const [preview, setPreview] = useState<Changes>()
  const [box, setBox] = useState<SelectionBox>()
  const [ghost, setGhost] = useState<{ start: number; pitch: number }>()
  const [center, setCenter] = useState(0)
  const [layering, setLayering] = useState<LayerPreview>()
  // Return focus as the octave window closes. A frame later, someone may already be typing elsewhere.
  const wasLayering = useRef(false)
  useLayoutEffect(() => {
    if (wasLayering.current && !layering) editor.current?.focus({ preventScroll: true })
    wasLayering.current = !!layering
  }, [layering])
  const [following, setFollowing] = useState(false)
  const [shaping, setShaping] = useState(false)
  const fitOnce = useRef<Note[] | undefined>(undefined)
  const chosen = useMemo(() => new Set(selected), [selected])
  const notes = useMemo(
    () => (preview ? apply(clip.notes, preview) : clip.notes).filter((n) => n.start < clip.duration),
    [clip.notes, clip.duration, preview],
  )
  const group = useMemo(() => notes.filter((n) => chosen.has(n.id)), [notes, chosen])
  // Undo, a trim or a peer edit can remove the selected IDs. Keep in-progress
  // copies while dragging, but never let stale IDs outlive the visible selection.
  useLayoutEffect(() => {
    if (!preview && selected.length !== group.length) select(group.map((n) => n.id))
  }, [preview, selected.length, group])
  const primary = group[0]
  const level = primary ? Math.round(primary.velocity * 127) : velocity
  const targets = primary ? group : notes
  const high = (ns: Note[]) => Math.max(...ns.map((n) => n.pitch))
  const low = (ns: Note[]) => Math.min(...ns.map((n) => n.pitch))
  const rel = (beats: number) => (beats / clip.duration) * 100 + '%'
  const beatPx = () => grid.current!.clientWidth / clip.duration
  const snap = (n: number) => Math.round(n / step) * step
  const onset = (x: number) =>
    clamp(Math.floor(x / beatPx() / step) * step, 0, Math.max(0, clip.duration - 0.01))
  const pitchAt = (y: number) => clamp(127 - Math.floor(y / row), 0, 127)
  const cap = (v: number) => clamp(v, Math.min(step, clip.duration), clip.duration)
  const noteLength = step === 0.01 ? 0.25 : step
  const rollHeight = 128 * row
  const isDrum = track.instrument === 'drums'
  const keyWidth = isDrum ? 92 : keyboard
  const keyName = (pitch: number) => labelled(pitch, isDrum)
  const measure = meter(project)
  useLayoutEffect(() => {
    s.previewOctave.current = (request) => {
      if (
        isDrum ||
        track.mapping?.mode === 'slice' ||
        !primary ||
        group.length !== selected.length ||
        project !== s.current.current
      )
        return selectNotes
      if (s.recording || s.busy || preview || layering || shaping || following)
        return 'Finish the current edit or recording before previewing a layer.'
      const options = layerOptions(request, project, clip, step)
      if (typeof options === 'string') return options
      setLayering({
        clip,
        selected: group,
        options,
        onBeat: request.timing === 'beat',
      })
      return (
        'Opened an octave preview for ' +
        group.length +
        (group.length === 1 ? ' note.' : ' notes.') +
        ' Nothing changes until you apply it.'
      )
    }
    return () => {
      s.previewOctave.current = null
    }
  })
  const firstBar = measure.bar(clip.start)
  const count = Math.ceil(measure.barsAt(clip.start + clip.duration) - firstBar - 1e-9)
  const variable =
    !!project.meters?.length ||
    !!(project.beatUnit && project.beatUnit !== 4) ||
    clip.start !== measure.floor(clip.start)
  const bars = variable ? <BarGrid grid={measure} from={clip.start} to={clip.start + clip.duration} /> : null
  const unit = Math.max(1, Math.ceil(count / (zoom * 25)))
  const clock = timing(project)

  // Fit once per clip or panel resize. Never scroll away from a note being dragged.
  const span = useRef({ min: 0, max: 0 })
  useLayoutEffect(() => {
    const view = viewport.current!
    const focus = fitOnce.current || (primary ? group : notes)
    fitOnce.current = undefined
    const middle = isDrum ? 42 : 64
    span.current = {
      min: focus.length ? low(focus) : middle - 5,
      max: focus.length ? high(focus) : middle + 5,
    }
    const fit = () =>
      setRow(
        clamp(
          Math.floor((view.clientHeight - ruler - laneHeight) / (span.current.max - span.current.min + 3)),
          10,
          24,
        ),
      )
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(view)
    return () => observer.disconnect()
  }, [center, laneHeight])
  useLayoutEffect(() => {
    const view = viewport.current!
    const { min, max } = span.current
    view.scrollTop = (127.5 - (max + min) / 2) * row - (view.clientHeight - ruler - laneHeight) / 2
  }, [row, center, laneHeight])
  // Far enough in to tell apart notes a few milliseconds from each other.
  const deepest = () => {
    const fit = (viewport.current?.clientWidth ?? 0) - keyWidth
    return Math.max(16, fit > 0 ? (4000 * clip.duration) / fit : 0)
  }
  /** Zoom and keep one point of the clip, a fraction of its length, at this place in the window. */
  const zoomAround = (value: number, part: number, x: number) => {
    anchor.current = { part, x }
    setZoom(clamp(value, 1, deepest()))
  }
  const anchor = useRef<{ part: number; x: number } | null>(null)
  useLayoutEffect(() => {
    const at = anchor.current
    anchor.current = null
    if (at) viewport.current!.scrollLeft = at.part * grid.current!.clientWidth - at.x
  }, [zoom])
  // After the scroll above, so the first frame already holds the right rows.
  const drawn = useDrawn(
    viewport,
    (view) => {
      const width = grid.current!.clientWidth
      const [from, to] = nearby(view.scrollLeft, view.clientWidth - keyWidth, width)
      // An octave to spare, so a doubled phrase is there before it is scrolled to.
      const [first, last] = nearbyRows(view.scrollTop, view.clientHeight - ruler - laneHeight, row, 12)
      return { from, to, first, last, width }
    },
    [zoom, row, center, keyWidth, laneHeight],
  )
  /** Pixels per beat. Up close the ruler counts inside the bar as well. */
  const scale = drawn.width / clip.duration
  const changeZoom = (factor: number) => {
    const view = viewport.current!
    const middle = (view.clientWidth - keyWidth) / 2
    const part = primary
      ? (primary.start + primary.duration / 2) / clip.duration
      : (view.scrollLeft + middle) / grid.current!.clientWidth
    zoomAround(zoom * factor, part, middle)
  }
  // Pinching a trackpad arrives as a scroll with Control held.
  const wheelZoom = useRef<(e: WheelEvent) => void>(null!)
  wheelZoom.current = (e) => {
    if (!e.ctrlKey && !e.altKey) return
    e.preventDefault()
    const by = (e.deltaY || e.deltaX) * (e.deltaMode ? 16 : 1)
    const rect = grid.current!.getBoundingClientRect()
    const x = e.clientX - viewport.current!.getBoundingClientRect().x - keyWidth
    zoomAround(
      zoom * Math.exp(-clamp(by, -60, 60) * 0.008),
      clamp((e.clientX - rect.x) / rect.width, 0, 1),
      x,
    )
  }
  useEffect(() => {
    const view = viewport.current!
    const wheel = (e: WheelEvent) => wheelZoom.current(e)
    view.addEventListener('wheel', wheel, { passive: false })
    return () => view.removeEventListener('wheel', wheel)
  }, [])
  usePinch(viewport, (factor, clientX) => {
    const rect = grid.current!.getBoundingClientRect()
    const x = clientX - viewport.current!.getBoundingClientRect().x - keyWidth
    zoomAround(zoom * factor, clamp((clientX - rect.x) / rect.width, 0, 1), x)
  })
  function apply(ns: Note[], edits: Changes) {
    const next = ns.map((n) => (edits.has(n.id) ? { ...n, ...edits.get(n.id) } : n))
    // Newly drawn notes and copies are the only complete notes in a change set.
    for (const item of edits.values()) if (item.id) next.push(item as Note)
    return next
  }
  function commit(edits: Changes, undoGroup?: string) {
    const live = s.current.current.tracks.find((t) => t.id === track.id)?.clips.find((c) => c.id === clip.id)
    if (!live || !edits.size) return false
    return s.modClip(track, live, { notes: apply(live.notes, edits) }, undoGroup)
  }
  function remove(ids: Set<string>) {
    s.modClip(track, clip, { notes: clip.notes.filter((n) => !ids.has(n.id)) })
    select(selected.filter((id) => !ids.has(id)))
  }
  function quantize(strength = 1) {
    if (step === 0.01) return s.tell('Choose a piano roll grid to quantize notes.')
    if (preview) return
    const edits: Changes = new Map()
    for (const n of targets) {
      const start = quantizedStart(n.start, clip.duration, step, strength)
      if (start !== n.start) edits.set(n.id, { start })
    }
    if (!edits.size) return s.tell(targets.length ? 'Already on the grid.' : 'No notes to quantize.')
    commit(edits)
    s.tell(
      'Quantized ' + edits.size + (edits.size === 1 ? ' note' : ' notes') + (strength < 1 ? ' at 50%.' : '.'),
    )
  }
  function shift(ns: Note[], dx: number, dy: number, copies?: string[]) {
    const a = Math.min(...ns.map((n) => n.start)),
      b = Math.max(...ns.map((n) => n.start + n.duration))
    const startDelta = clamp(dx, -a, Math.max(0, clip.duration - b))
    const pitchDelta = clamp(dy, -low(ns), 127 - high(ns))
    const edits: Changes = new Map()
    ns.forEach((n, i) => {
      const v = { start: n.start + startDelta, pitch: n.pitch + pitchDelta }
      if (copies) edits.set(copies[i], { ...n, ...v, id: copies[i] })
      else edits.set(n.id, v)
    })
    return edits
  }
  function transpose(d: number) {
    commit(shift(targets, 0, d))
    const p = primary?.pitch
    if (p !== undefined) ensureVisible(clamp(p + d, 0, 127))
  }
  function ensureVisible(p: number) {
    const view = viewport.current!
    const top = (127 - p) * row
    if (top < view.scrollTop) view.scrollTop = top
    if (top + row > view.scrollTop + view.clientHeight - ruler - laneHeight)
      view.scrollTop = top + row - view.clientHeight + ruler + laneHeight
  }
  function setLevel(v: number) {
    setVelocity(v)
    if (group.length) commit(new Map(group.map((n) => [n.id, { velocity: v / 127 }])), clip.id + '-velocity')
  }
  function levelHandle(e: PointerEvent, n: Note) {
    if (e.button) return
    const ns = chosen.has(n.id) ? group : [n]
    if (!chosen.has(n.id)) select([n.id])
    const height = e.currentTarget.parentElement!.getBoundingClientRect().height
    let edits: Changes = new Map()
    drag(
      e,
      (_, dy) => {
        edits = new Map(ns.map((a) => [a.id, { velocity: clamp(a.velocity - dy / height, 1 / 127, 1) }]))
        setPreview(edits)
      },
      () => {
        commit(edits)
        setPreview(undefined)
      },
    )
  }
  /** Hear a note. Notes drawn or moved by hand are not step recorded as well. */
  function listen(pitch: number, v: number, drawn = true) {
    let sounding = pitch
    const play = (p: number, v: number) => {
      const step = s.stepNote.current
      if (drawn) s.stepNote.current = null
      s.note(p, v)
      s.stepNote.current = step
    }
    play(pitch, Math.max(0.01, v))
    return (p?: number) => {
      if (p === sounding) return
      play(sounding, 0)
      if (p !== undefined) {
        play(p, Math.max(0.01, v))
        sounding = p
      }
    }
  }
  function draw(e: PointerEvent<HTMLDivElement>) {
    if (e.button || onFinger(e, place, place, { shiftKey: true })) return
    place(e)
  }
  function place(e: PointerEvent<HTMLDivElement>) {
    const { left, top } = grid.current!.getBoundingClientRect(),
      x = e.clientX - left,
      y = e.clientY - top
    const pitch = pitchAt(y),
      start = onset(x)
    setGhost(undefined)
    if (e.shiftKey) {
      drag(
        e,
        (dx, dy) => {
          const a = Math.min(x, x + dx),
            b = Math.min(y, y + dy)
          const width = Math.abs(dx),
            height = Math.abs(dy)
          setBox({ left: a, top: b, width, height })
          select(
            notes
              .filter(
                (n) =>
                  n.start * beatPx() < a + width &&
                  (n.start + n.duration) * beatPx() > a &&
                  n.pitch <= pitchAt(b) &&
                  n.pitch >= pitchAt(b + height),
              )
              .map((n) => n.id),
          )
        },
        () => setBox(undefined),
      )
      select([])
      return
    }
    const n = {
      id: uid(),
      pitch,
      start,
      velocity: velocity / 127,
      duration: Math.min(clip.duration - start, noteLength),
    }
    const sound = listen(pitch, n.velocity)
    select([n.id])
    setPreview(new Map([[n.id, n]]))
    drag(
      e,
      (dx) => {
        if (Math.abs(dx) < 3) return
        n.duration = Math.min(clip.duration - start, cap(snap((x + dx) / beatPx()) - start))
        setPreview(new Map([[n.id, n]]))
      },
      () => {
        // A tap is too short to hear the note.
        if (wasTap(e)) setTimeout(sound, 180)
        else sound()
        setPreview(undefined)
        if (!commit(new Map([[n.id, n]]))) select(selected)
      },
    )
  }
  function edit(e: PointerEvent, n: Note) {
    e.stopPropagation()
    if (e.button || (!chosen.has(n.id) && onFinger(e, (e) => pick(e, n)))) return
    pick(e, n)
  }
  function pick(e: PointerEvent, n: Note) {
    setGhost(undefined)
    if (e.shiftKey) {
      select(chosen.has(n.id) ? selected.filter((id) => id !== n.id) : [...selected, n.id])
      return
    }
    const resize = (e.target as HTMLElement).dataset.edge
    const ns = chosen.has(n.id) ? group : [n]
    if (!chosen.has(n.id)) select([n.id])
    const copies = e.altKey && !resize ? ns.map(() => uid()) : undefined
    const sound = listen(n.pitch, n.velocity)
    let edits: Changes = new Map()
    drag(
      e,
      (dx, dy) => {
        if (Math.abs(dx) + Math.abs(dy) < 3 && !edits.size) return
        const delta = snap(dx / beatPx())
        if (resize) {
          edits = new Map(
            ns.map((a) => [
              a.id,
              {
                duration: Math.min(clip.duration - a.start, cap(a.duration + delta)),
              },
            ]),
          )
        } else {
          edits = shift(ns, delta, -Math.round(dy / row), copies)
          if (copies) select(copies)
          sound(edits.get(copies?.[ns.indexOf(n)] || n.id)?.pitch)
        }
        setPreview(edits)
      },
      (canceled) => {
        sound()
        if (canceled) edits = new Map()
        if (!commit(edits) && copies && edits.size) select(selected)
        setPreview(undefined)
      },
    )
  }
  // Unchanged notes are not drawn again, so they always call the latest editor.
  const act = useRef<NoteActions>(null!)
  act.current = {
    edit,
    level: levelHandle,
    remove: (id) => remove(new Set([id])),
  }
  const [actions] = useState<NoteActions>(() => ({
    edit: (e, n) => act.current.edit(e, n),
    level: (e, n) => act.current.level(e, n),
    remove: (id) => act.current.remove(id),
  }))
  function duplicate() {
    const start = Math.min(...group.map((n) => n.start))
    const end = Math.max(...group.map((n) => n.start + n.duration))
    const offset = Math.ceil((end - start) / step) * step
    if (end + offset > clip.duration) return s.tell('These notes need more room at the end of the clip.')
    const ids = group.map(() => uid())
    if (commit(shift(group, offset, 0, ids))) select(ids)
  }
  function transform(tool: NoteTool) {
    try {
      const result = transformNotes(
        clip,
        selected,
        tool,
        step === 0.01 ? 0.25 : step,
        tool === 'Scale velocity' ? 1.15 : 1,
      )
      if (s.modClip(track, clip, { notes: result.notes })) select(result.ids)
      editor.current?.focus({ preventScroll: true })
    } catch (error) {
      s.tell((error as Error).message)
    }
  }
  function shortcut(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('dialog')) return
    // Space activates a focused control, not the transport. Returning from
    // a phrase preview must not leave Delete armed on the selected notes.
    if (e.target instanceof HTMLButtonElement && [' ', 'Enter', 'Delete', 'Backspace'].includes(e.key)) {
      if (e.key === 'Delete' || e.key === 'Backspace') e.preventDefault()
      e.stopPropagation()
      return
    }
    if (
      e.target instanceof HTMLInputElement &&
      (e.key.startsWith('Arrow') || e.key === 'Backspace' || e.key === 'Delete')
    )
      return
    if (
      e.isDefaultPrevented() ||
      e.nativeEvent.isComposing ||
      s.busy ||
      s.dialog ||
      preview ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement ||
      (e.target instanceof HTMLInputElement && e.target.type !== 'range')
    )
      return
    const key = chord(e.nativeEvent),
      fl = s.prefs.layout === 'FL Studio',
      logic = s.prefs.layout === 'Logic Pro',
      action = s.commandFor(e.nativeEvent)
    if (fl && Object.hasOwn(pianoActions, key)) {
      if (!e.repeat) transform(pianoActions[key])
    } else if (fl && key === 'Mod+D') select([])
    else if (fl && (key === 'Mod+ArrowUp' || key === 'Mod+ArrowDown'))
      transpose(key === 'Mod+ArrowUp' ? 12 : -12)
    else if (fl && key === 'Alt+X') {
      if (notes.length && !s.recording) {
        setLane(true)
        setShaping(true)
      }
    } else if (fl && key === 'Shift+Enter') setLane(!lane)
    else if (fl && key === 'Shift+I') select(notes.filter((n) => !chosen.has(n.id)).map((n) => n.id))
    else if (action === 'zoomIn' || (fl && key === 'PageUp')) changeZoom(1.5)
    else if (action === 'zoomOut' || (fl && key === 'PageDown')) changeZoom(1 / 1.5)
    else if (logic && key === 'Mod+J') {
      if (!e.repeat) transform('Glue')
    } else if (
      action === 'quantize' ||
      action === 'half' ||
      (fl && ['Mod+Q', 'Alt+Q', 'Mod+Alt+Q'].includes(key))
    ) {
      // Do not let a piano-roll edit fall through to the arrangement shortcut.
      if (!e.repeat && !e.nativeEvent.isComposing && !s.busy && !s.dialog && !preview)
        quantize(action === 'half' ? 0.5 : 1)
    } else if (e.key === 'Escape') select([])
    else if (action === 'copy' || action === 'cut') {
      if (primary && !e.repeat) {
        s.noteClipboard.current = group.map((n) => ({ ...n }))
        if (action === 'cut') remove(chosen)
      }
    } else if (action === 'paste') {
      const copies = s.noteClipboard.current
      if (!e.repeat && copies.length) {
        const delta = Math.max(0, s.beat() - clip.start) - Math.min(...copies.map((n) => n.start))
        if (
          notes.length + copies.length > 8192 ||
          copies.some((n) => n.start + delta + n.duration > clip.duration + 1e-7)
        )
          s.tell('Move the playhead earlier or make room in this region.')
        else {
          const pasted = copies.map((n) => ({
            ...n,
            id: uid(),
            start: delta + n.start,
          }))
          if (s.modClip(track, clip, { notes: [...notes, ...pasted] })) select(pasted.map((n) => n.id))
        }
      }
    } else if (action === 'all') select(notes.map((n) => n.id))
    else if (action === 'none') select([])
    else if (action === 'invert') select(notes.filter((n) => !chosen.has(n.id)).map((n) => n.id))
    else if (
      action === 'pitchUp' ||
      action === 'pitchDown' ||
      action === 'octaveUp' ||
      action === 'octaveDown'
    ) {
      if (primary) transpose((action.startsWith('octave') ? 12 : 1) * (action.endsWith('Up') ? 1 : -1))
    } else if (action === 'left' || action === 'right') {
      if (primary) commit(shift(group, action === 'left' ? -step : step, 0))
    } else if (action === 'del' || action === 'delBack') {
      if (primary) remove(chosen)
    } else if (action === 'duplicate') {
      if (primary && !e.repeat) duplicate()
    } else if (primary && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
      transpose((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1))
    else if (primary && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))
      commit(shift(group, e.key === 'ArrowLeft' ? -step : step, 0))
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      ref={editor}
      className="pr-editor"
      role="group"
      aria-label="Piano roll editor"
      aria-keyshortcuts="Q Shift+Q Control+A Meta+A"
      tabIndex={0}
      onKeyDown={shortcut}
      onPointerDownCapture={(e) => {
        if ((e.target as HTMLElement).closest('.pr-viewport')) e.currentTarget.focus({ preventScroll: true })
      }}
    >
      <div className="pr-toolbar">
        {toolbar}
        <OthersMenu s={s} others={others} set={setOthers} />
        <Menu
          label="Note transforms"
          button={
            <>
              Transform <ChevronDown size={12} />
            </>
          }
        >
          <label>{primary ? group.length + ' selected' : 'All visible notes'}</label>
          {noteTools.map((t) => (
            <button key={t} onClick={() => transform(t)}>
              {t}
              {t === 'Scale velocity' ? ' +15%' : ''}
            </button>
          ))}
        </Menu>
        <Menu
          cls="pr-snap"
          label="Piano roll grid"
          button={
            <>
              <Magnet size={13} />
              {divisions.find(([v]) => v === step)?.[1]}
              <ChevronDown size={12} />
            </>
          }
        >
          {divisions.map(([v, label]) => (
            <button
              key={v}
              className={v === step ? 'picked' : ''}
              onClick={() => {
                setStep(v)
                editor.current?.focus({ preventScroll: true })
              }}
            >
              {label}
            </button>
          ))}
        </Menu>
        <Btn
          icon={Grid2X2}
          label={primary ? 'Quantize selected notes' : 'Quantize all notes'}
          disabled={!notes.length || step === 0.01}
          onClick={() => quantize()}
          size={14}
        >
          <span>Quantize</span>
        </Btn>
        <Btn
          icon={AudioLines}
          label="Follow groove"
          size={14}
          disabled={!notes.length || s.recording || !!s.busy || !!preview || selected.length !== group.length}
          onClick={() => setFollowing(true)}
        >
          <span>Groove</span>
        </Btn>
        {!isDrum && track.mapping?.mode !== 'slice' && (
          <Btn
            icon={Layers2}
            label="Octave layer"
            disabled={!notes.length || s.recording || !!s.busy || !!preview}
            onClick={() =>
              setLayering({
                clip,
                selected: group,
                options: { interval: -12, velocity: 70, step, strength: 0 },
              })
            }
            size={14}
          >
            <span>Layer</span>
          </Btn>
        )}
        <i />
        <Btn
          label="Transpose down a semitone"
          icon={ChevronDown}
          size={15}
          disabled={!notes.length}
          onClick={() => transpose(-1)}
        />
        <span className="pr-readout">
          {group.length > 1 ? group.length + ' notes' : primary ? noteName(primary.pitch) : 'All'}
        </span>
        <Btn
          label="Transpose up a semitone"
          icon={ChevronUp}
          size={15}
          disabled={!notes.length}
          onClick={() => transpose(1)}
        />
        <i />
        <Btn
          icon={ChartNoAxesColumn}
          label="Toggle velocity lane"
          active={lane}
          onClick={() => setLane(!lane)}
          size={15}
        >
          <span>Velocity</span>
        </Btn>
        <label className="pr-velocity" title={primary ? 'Selected velocity' : 'Velocity for new notes'}>
          <input
            aria-label="Note velocity"
            type="range"
            min={1}
            max={127}
            style={css({ '--value': (level / 127) * 100 + '%' })}
            value={level}
            onChange={(e) => setLevel(+e.target.value)}
          />
          <span>{level}</span>
        </label>
        <Btn
          label="Delete selected notes"
          icon={Trash2}
          size={14}
          disabled={!primary}
          onClick={() => remove(chosen)}
        />
        <div className="pr-space" />
        <Btn
          label="Zoom out in piano roll"
          icon={Minus}
          size={14}
          disabled={zoom <= 1}
          onClick={() => changeZoom(0.67)}
        />
        <Btn
          label="Fit notes"
          icon={Focus}
          size={15}
          onClick={() => {
            setZoom(1)
            setCenter((c) => c + 1)
          }}
        />
        <Btn
          label="Zoom in on notes"
          icon={Plus}
          size={15}
          disabled={zoom >= deepest() * 0.999}
          onClick={() => changeZoom(1.5)}
        />
      </div>
      {s.stepping && !s.recording && <StepBar s={s} clip={clip} step={noteLength} />}
      <div
        ref={viewport}
        className={'pr-viewport' + (variable ? ' var-meter' : '')}
        style={css({
          '--pr-row': row + 'px',
          '--pr-keys': keyWidth + 'px',
          '--pr-ruler': ruler + 'px',
          '--pr-beat': rel(1),
          '--pr-bar': rel(measure.at(clip.start).size),
          '--pr-sub': rel(step === 0.01 ? 0.25 : step),
        })}
      >
        <div
          className="pr-scroll"
          style={{
            width: 'calc(var(--pr-keys) + (100% - var(--pr-keys)) * ' + zoom + ')',
          }}
        >
          <div className="pr-head">
            <div className="pr-corner">
              <Btn
                icon={ChevronUp}
                size={13}
                label="View higher octave"
                onClick={() => (viewport.current!.scrollTop -= 12 * row)}
              />
              <Btn
                icon={ChevronDown}
                size={13}
                label="View lower octave"
                onClick={() => (viewport.current!.scrollTop += 12 * row)}
              />
            </div>
            <div
              className="pr-ruler"
              title="Seek within this clip"
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                const seek = (x: number) =>
                  s.seek(clip.start + clamp(snap((x - rect.left) / beatPx()), 0, clip.duration))
                seek(e.clientX)
                drag(e, (_, __, ev) => seek(ev.clientX))
              }}
            >
              {bars}
              {scale > closeScale
                ? closeMarks(
                    measure,
                    (b) => clock.seconds(b),
                    clip.start + drawn.from * clip.duration,
                    clip.start + drawn.to * clip.duration,
                    scale,
                  ).map((m) => (
                    <span key={m.beat} style={{ left: rel(m.beat - clip.start) }}>
                      {m.label}
                    </span>
                  ))
                : Array.from({ length: Math.ceil(count / unit) }, (_, i) => (
                    <span
                      key={i}
                      style={{
                        left: rel(Math.max(0, measure.start(firstBar + i * unit) - clip.start)),
                      }}
                    >
                      {firstBar + 1 + i * unit}
                    </span>
                  ))}
              <Cursor clip={clip} />
            </div>
          </div>
          <div className="pr-body" style={{ height: rollHeight }}>
            <div className={'pr-keys' + (isDrum ? ' pr-drum-keys' : '')}>
              {keys.map((p) => (
                <button
                  key={p}
                  title={keyName(p)}
                  tabIndex={-1}
                  aria-label={'Play ' + keyName(p)}
                  className={
                    (noteName(p).includes('#') ? 'pr-black ' : '') + (s.held.includes(p) ? 'pr-held' : '')
                  }
                  onPointerDown={(e) => {
                    if (e.button) return
                    const sound = listen(p, 0.8, false)
                    drag(
                      e,
                      (_, __, ev) => sound(pitchAt(ev.clientY - grid.current!.getBoundingClientRect().top)),
                      () => sound(),
                    )
                  }}
                >
                  {isDrum && p >= 35 && p <= 76 ? keyName(p) : p % 12 === 0 || row >= 17 ? noteName(p) : ''}
                </button>
              ))}
            </div>
            <div
              className="pr-grid"
              ref={grid}
              title="Click or drag to draw · Shift-drag to select"
              onPointerDown={draw}
              onPointerLeave={() => setGhost(undefined)}
              onPointerMove={(e) => {
                if (e.buttons || e.pointerType === 'touch' || e.target !== e.currentTarget)
                  return setGhost(undefined)
                const r = e.currentTarget.getBoundingClientRect()
                const start = onset(e.clientX - r.left),
                  pitch = pitchAt(e.clientY - r.top)
                if (start !== ghost?.start || pitch !== ghost?.pitch) setGhost({ start, pitch })
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <RollRows held={s.held} />
              <div className="pr-lines">{bars}</div>
              <OtherNotes s={s} others={others} clip={clip} drawn={drawn} row={row} />
              {s.stepping && <StepCell clip={clip} step={noteLength} />}
              <RollNotes
                notes={notes}
                chosen={chosen}
                drawn={drawn}
                span={clip.duration}
                row={row}
                drums={isDrum}
                actions={actions}
              />
              {ghost && (
                <div
                  className="pr-ghost"
                  style={{
                    left: rel(ghost.start),
                    top: (127 - ghost.pitch) * row,
                    width: rel(noteLength),
                  }}
                />
              )}
              {box && <div className="pr-box" style={box} />}
              <Cursor clip={clip} />
            </div>
          </div>
          {lane && (
            <div className="pr-lane" style={{ height: laneHeight }}>
              <button
                type="button"
                aria-label="Shape velocities"
                className="pr-lane-label"
                aria-haspopup="dialog"
                title="Shape velocities · drag individual bars up or down"
                disabled={!notes.length || s.recording || !!s.busy || !!preview}
                onClick={() => setShaping(true)}
              >
                <ChartSpline size={15} />
                Shape
              </button>
              <div className="pr-levels">
                {bars}
                <RollLevels
                  notes={notes}
                  chosen={chosen}
                  drawn={drawn}
                  span={clip.duration}
                  drums={isDrum}
                  actions={actions}
                />
                <Cursor clip={clip} />
              </div>
            </div>
          )}
        </div>
      </div>
      {following && <GrooveDialog s={s} clip={clip} selected={group} close={() => setFollowing(false)} />}
      {shaping && <VelocityDialog s={s} clip={clip} selected={group} close={() => setShaping(false)} />}
      {layering && (
        <OctaveDialog
          s={s}
          clip={clip}
          initial={layering}
          division={divisions.find(([value]) => value === layering.options.step)?.[1] ?? '1/2'}
          close={(applied) => {
            setLayering(undefined)
            if (applied) {
              // Show both octaves, but keep just the source selected for the next edit.
              fitOnce.current = applied
              select(targets.map((n) => n.id))
              setCenter((v) => v + 1)
            }
          }}
        />
      )}
    </div>
  )
}
export default function PianoRoll({ s }: S) {
  const [grid, setGrid] = useState(true)
  if (!s.clip || s.clip.audio) {
    const audio = s.track.instrument === 'audio'
    const clips = s.track.clips.filter((c) => !c.audio)
    const start = () => Math.max(meter(s.project).floor(s.beat()), ...clips.map((c) => c.start + c.duration))
    return (
      <div className="pr-empty">
        {audio ? (
          <button onClick={() => s.openPanel('Audio')}>Open audio editor</button>
        ) : (
          <>
            {clips.length > 0 && (
              <button onClick={() => s.choose(s.track, clips[0])}>Edit {clips[0].name}</button>
            )}
            <button onClick={() => s.addClip(s.track, start())}>
              <Plus size={15} /> New MIDI clip
            </button>
            <button onClick={() => s.addClip(s.track, start(), true)}>Generate pattern</button>
          </>
        )}
      </div>
    )
  }
  const { track } = s
  const clip = loopCore(s.clip)
  const isDrum = track.instrument === 'drums'
  const toolbar = (
    <>
      {isDrum && (
        <DrumMode
          grid={grid && !s.stepping}
          onChange={(grid) => {
            s.setStepping(false)
            setGrid(grid)
          }}
        />
      )}
      <Menu
        cls="pr-title"
        label="Choose MIDI clip"
        button={
          <>
            <span />
            {clip.name}
            <ChevronDown size={13} />
          </>
        }
      >
        {track.clips
          .filter((c) => !c.audio)
          .map((c) => (
            <button
              key={c.id}
              className={c.id === clip.id ? 'picked' : ''}
              onClick={() => s.choose(track, c)}
            >
              {c.name}
            </button>
          ))}
      </Menu>
      <i />
      <Btn
        cls="pr-step"
        icon={Footprints}
        label="Step recording"
        size={14}
        active={s.stepping}
        disabled={s.recording}
        onClick={() => s.setStepping(!s.stepping)}
      >
        <span>Step in</span>
      </Btn>
    </>
  )
  if (isDrum && grid && !s.stepping) return <DrumGrid key={clip.id} s={s} clip={clip} toolbar={toolbar} />
  return <Editor key={clip.id} s={s} clip={clip} toolbar={toolbar} />
}
