import { useRef, useMemo, useState, useEffect, useLayoutEffect, type PointerEvent } from 'react'
import {
  MapPin,
  Pencil,
  Undo2,
  Trash2,
  ArrowUpRight,
  Square,
  Circle,
  Plus,
  Minus,
  Maximize,
  ChevronRight,
  ChevronLeft,
  Eye,
  EyeOff,
} from 'lucide-react'
import { type WorkProps } from '../suite/workbench'
import { clamp, round, errorText, timecode } from '../suite/model'
import { IconButton, trackPointer } from '../suite/widgets'
import { enclose, dist } from '../suite/geometry'
import { boardBounds, boardImage } from '../board/operations'
import { frame, active } from '../video/timeline'
import { type Line, type Anchor, type Point, inkTools, type InkTool } from './model'
import { locateVisual, linkVisual, center, lastFrame, reducePath } from './location'
import Panel from './Panel'

type Props = WorkProps & { value: Anchor; set: (anchor: Anchor) => void; locked: boolean }
const icons = [MapPin, Pencil, ArrowUpRight, Square, Circle]
const inks = ['#fefcf4', '#ff6d52', '#d2ff6a', '#55cbff', '#bc93ff']
function mark(g: CanvasRenderingContext2D, l: Line, to: (q: Point) => Point, k: number) {
  const points = l.points.map(to)
  const from = points[0],
    end = points.at(-1)
  if (!end || !from) return
  g.save()
  g.strokeStyle = l.color
  g.fillStyle = l.color
  g.lineWidth = 2.5 * k
  g.shadowColor = '#0007'
  g.shadowBlur = 2 * k
  g.lineCap = g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(from.x, from.y)
  if (l.kind === 'Box') g.rect(from.x, from.y, end.x - from.x, end.y - from.y)
  else if (l.kind === 'Ellipse') {
    g.beginPath()
    g.ellipse(
      (end.x + from.x) / 2,
      (end.y + from.y) / 2,
      Math.abs(end.x - from.x) / 2,
      Math.abs(end.y - from.y) / 2,
      0,
      0,
      Math.PI * 2,
    )
  } else if (l.kind === 'Arrow') {
    const t = Math.atan2(end.y - from.y, end.x - from.x)
    const size = Math.min(k * 13, dist(from, end) * 0.42)
    g.lineTo(end.x, end.y)
    for (const offset of [0.49, -0.49]) {
      g.moveTo(end.x, end.y)
      g.lineTo(end.x - Math.cos(t + offset) * size, end.y - Math.sin(t + offset) * size)
    }
  } else for (const p of points) g.lineTo(p.x, p.y)
  g.stroke()
  g.restore()
}
function Artwork({ w, value, set, locked }: Props) {
  const d = w.d,
    movie = d.kind === 'video',
    board = d.kind === 'board'
  const [tool, mode] = useState<InkTool>('Pin'),
    [ink, color] = useState(inks[1]),
    [zoom, scale] = useState(1),
    [hide, hidden] = useState(false)
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [size, measure] = useState({ w: 540, h: 365 })
  const [source, picture] = useState<HTMLCanvasElement>()
  const pending = useRef(0)
  const [gesture, drag] = useState<Line | Point>()
  const viewport = useRef<HTMLDivElement>(null),
    target = useRef<HTMLCanvasElement>(null)
  const { anchor: a, missing } = locateVisual(d, value)
  const at = a.at || 0,
    max = lastFrame(d)
  const pos = locked ? center(a) : undefined
  const box = useMemo(() => {
    const b = board ? boardBounds(d) : { x: 0, y: 0, w: d.width, h: d.height }
    return board && pos ? enclose([b, { x: pos.x - 30, y: pos.y - 30, w: 60, h: 60 }]) : b
  }, [board, d, pos?.x, pos?.y])
  const mult = Math.min(size.w / box.w, size.h / box.h) * zoom
  const width = Math.max(1, Math.round(box.w * mult)),
    height = Math.max(1, Math.round(box.h * mult))
  const layer = w.record
  const tie = layer && layer.type !== 'adjust' && (!movie || active(layer, at)) ? layer : undefined
  const chosen = d.items.find((i) => i.id === a.item)
  const update = (patch: Partial<Anchor>, i = chosen) => set(linkVisual(d, { ...a, ...patch }, i))
  function seek(t: number) {
    set(linkVisual(d, { ...a, at: clamp(frame(t, d.fps), 0, max) }, chosen))
  }
  useLayoutEffect(() => {
    const el = viewport.current!
    const observer = new ResizeObserver(() => measure({ w: el.clientWidth, h: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const uid = ++pending.current
    const k = Math.min(2, 1800 / box.w, 1400 / box.h)
    const render = async () => {
      warn('')
      wait(true)
      try {
        let img: HTMLCanvasElement
        if (board) img = await boardImage(w, d, box, k)
        else if (movie) img = await (await import('../video/encode')).still(w.media, d, at, k)
        else {
          await w.media.ready(d)
          img = w.paint.render(d, { width: Math.max(1, d.width * k), height: Math.max(1, d.height * k) })
        }
        if (pending.current === uid) picture(img)
      } catch (e) {
        if (uid === pending.current) {
          warn(errorText(e))
          picture(undefined)
        }
      } finally {
        if (uid === pending.current) wait(false)
      }
    }
    const timer = setTimeout(() => void render(), movie ? 70 : 0)
    return () => {
      clearTimeout(timer)
      pending.current++
    }
  }, [d, w, board, movie, at, box])
  useLayoutEffect(() => {
    const el = target.current!
    const k = Math.min(2, window.devicePixelRatio || 1, 4096 / width, 4096 / height)
    el.width = Math.max(1, Math.round(width * k))
    el.height = Math.max(1, Math.round(height * k))
    const g = el.getContext('2d')!
    if (source) g.drawImage(source, 0, 0, el.width, el.height)
    if (hide) return
    const to = (p: Point) => ({
      x: ((p.x - box.x) / box.w) * el.width,
      y: ((p.y - box.y) / box.h) * el.height,
    })
    for (const l of a.drawing || []) mark(g, l, to, k)
    if (gesture && 'points' in gesture) mark(g, gesture, to, k)
    const pin = gesture && 'x' in gesture ? gesture : a.pin
    if (pin) {
      const p = to(pin)
      g.shadowColor = '#0009'
      g.shadowBlur = 4 * k
      g.strokeStyle = '#111'
      g.lineWidth = 2 * k
      g.fillStyle = '#ccfa76'
      g.beginPath()
      g.arc(p.x, p.y, k * 9, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      g.beginPath()
      g.arc(p.x, p.y, k * 3, 0, Math.PI * 2)
      g.fillStyle = '#171719'
      g.fill()
    }
  }, [value, source, box, width, height, gesture, hide, d])
  useLayoutEffect(() => {
    if (!locked) return
    hidden(false)
    if (!pos) return
    const el = viewport.current!
    el.scrollLeft = ((pos.x - box.x) / box.w) * width - el.clientWidth / 2
    el.scrollTop = ((pos.y - box.y) / box.h) * height - el.clientHeight / 2
  }, [locked, pos?.x, pos?.y, width, height])
  function adjustZoom(to: number) {
    const el = viewport.current!
    const k = clamp(to, 1, 6) / zoom
    const x = el.scrollLeft + el.clientWidth * 0.5,
      y = el.scrollTop + el.clientHeight * 0.5
    scale(clamp(to, 1, 6))
    requestAnimationFrame(() => {
      if (pos) return
      el.scrollLeft = x * k - el.clientWidth * 0.5
      el.scrollTop = y * k - el.clientHeight * 0.5
    })
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (locked || busy || hide || !source || e.button !== 0) return
    const r = e.currentTarget.getBoundingClientRect()
    const world = (e: { clientX: number; clientY: number }) => ({
      x: round(box.x + clamp((e.clientX - r.x) / r.width, 0, 1) * box.w, 2),
      y: round(box.y + clamp((e.clientY - r.y) / r.height, 0, 1) * box.h, 2),
    })
    const p = world(e),
      points = [p],
      original = a.drawing || []
    const limit = Math.min(768, 900 - original.reduce((n, l) => n + l.points.length, 0))
    if (tool !== 'Pin' && (limit < 2 || original.length >= 24)) {
      warn('Markup full. Undo a stroke or start another note.')
      return
    }
    const line = tool === 'Pin' ? undefined : { kind: tool, color: ink, points }
    function move(ev: globalThis.PointerEvent) {
      const q = world(ev)
      if (!line) {
        drag(q)
        return
      }
      if (line.kind === 'Pen') {
        if (dist(points.at(-1)!, q) * mult > 1) points.push(q)
      } else points[1] = q
      drag({ ...line })
    }
    drag(line || p)
    trackPointer(e, move, (ev) => {
      drag(undefined)
      if (ev.type !== 'pointerup') return
      const q = world(ev)
      if ((line && dist(p, q) * mult > 2) || (line?.kind === 'Pen' && points.length > 2)) {
        if (line!.kind === 'Pen') points.push(q)
        else points[1] = q
        update({ drawing: [...original, { ...line!, points: reducePath(points, limit) }] })
      } else update({ pin: q })
    })
  }
  const marked = !!a.pin || !!a.drawing?.length
  return (
    <>
      <div className="rv-canvas-head">
        {!locked &&
          inkTools.map((q, i) => (
            <IconButton
              key={q}
              label={q + ' annotation'}
              icon={icons[i]}
              size={15}
              active={q === tool}
              run={() => {
                mode(q)
                hidden(false)
              }}
            />
          ))}
        {!locked &&
          tool !== 'Pin' &&
          inks.map((v, i) => (
            <button
              className="rv-color"
              key={v}
              aria-pressed={v === ink}
              title={'Ink ' + (i + 1)}
              aria-label={'Ink ' + (i + 1)}
              style={{ background: v }}
              onClick={() => color(v)}
            />
          ))}
        <div className="grow" />
        {marked && (
          <IconButton
            label={hide ? 'Show markup' : 'Hide markup'}
            icon={hide ? EyeOff : Eye}
            size={15}
            run={() => hidden(!hide)}
          />
        )}
        {!locked && (
          <>
            <IconButton
              label="Undo annotation"
              disabled={!marked}
              icon={Undo2}
              size={15}
              run={() => {
                warn('')
                update(a.drawing?.length ? { drawing: a.drawing.slice(0, -1) } : { pin: undefined })
              }}
            />
            <IconButton
              label="Clear markup"
              disabled={!marked}
              icon={Trash2}
              size={14}
              run={() => {
                warn('')
                update({ drawing: undefined, pin: undefined })
              }}
            />
          </>
        )}
        <IconButton
          label="Zoom out review"
          icon={Minus}
          disabled={zoom <= 1}
          run={() => adjustZoom(zoom / 1.5)}
        />
        <IconButton label="Fit review" icon={Maximize} size={14} run={() => adjustZoom(1)} />
        <IconButton
          label="Zoom in review"
          icon={Plus}
          disabled={zoom >= 6}
          run={() => adjustZoom(zoom * 1.5)}
        />
      </div>
      <div className="rv-screen" ref={viewport}>
        <canvas
          ref={target}
          aria-label="Review canvas"
          style={{
            width,
            height,
            touchAction: locked || hide ? 'auto' : 'none',
            cursor: locked || hide ? 'default' : 'crosshair',
          }}
          onPointerDown={start}
        />
        {busy && <small className="rv-loading">Preparing frame…</small>}
      </div>
      {movie && (
        <div className="rv-scrub">
          <IconButton
            icon={ChevronLeft}
            label="Previous review frame"
            disabled={locked || at <= 0}
            run={() => seek(at - 1 / d.fps)}
          />
          <input
            type="range"
            aria-label="Review frame"
            min={0}
            max={Math.round(max * d.fps)}
            value={Math.round(at * d.fps)}
            disabled={locked}
            onChange={(e) => seek(+e.target.value / d.fps)}
          />
          <IconButton
            icon={ChevronRight}
            label="Next review frame"
            disabled={locked || at >= max}
            run={() => seek(at + 1 / d.fps)}
          />
          <small>{timecode(at, d.fps)}</small>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      {missing ? (
        <div className="rv-help">Original layer unavailable. Showing the saved position.</div>
      ) : !locked ? (
        <div className="rv-help">
          {tie && (
            <label>
              <input
                type="checkbox"
                checked={tie.id === a.item}
                onChange={(e) => set(linkVisual(d, a, e.target.checked ? tie : undefined))}
              />
              Follow {tie.name}
            </label>
          )}
          <span>Click to pin or draw a suggestion.</span>
        </div>
      ) : (
        <div className="rv-help">Markup stays in project notes. Your exports stay clean.</div>
      )}
    </>
  )
}
export default function VisualReview({ w }: WorkProps) {
  const d = w.d
  const initial = linkVisual(
    d,
    { kind: d.kind, label: '', at: w.tools?.time?.() },
    d.kind === 'video' ? w.record : undefined,
  )
  function jump(value: Anchor) {
    const { anchor, missing } = locateVisual(w.d, value)
    w.close()
    if (anchor.item) w.s.select(anchor.item)
    const point = center(anchor)
    w.tools?.locate?.({ point, time: anchor.at })
    if (missing) w.s.tell('Original layer unavailable. Showing the saved position.')
  }
  return (
    <Panel
      key={w.s.id}
      id={w.s.id}
      view={{
        initial,
        jump,
        location: (a) => locateVisual(w.d, a).anchor.label,
        plain: (a) => a.kind !== 'video' && !a.pin && !a.item && !a.drawing?.length,
        stage: (value, set, locked) => <Artwork w={w} value={value} set={set} locked={locked} />,
      }}
    />
  )
}
