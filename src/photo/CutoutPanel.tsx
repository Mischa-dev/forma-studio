import { useEffect, useState, useRef, useLayoutEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { themed } from '../look/look'
import {
  Check,
  Minus,
  Plus,
  Undo2,
  Redo2,
  RotateCcw,
  Paintbrush,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react'
import type { WorkProps } from '../suite/workbench'
import { clamp, type Item, errorText, mediaOf } from '../suite/model'
import { draw, canvas } from '../suite/media'
import { Help, Slider, Tabs, IconButton, dragPointer, cx } from '../suite/widgets'
import { applyStrokes, isMask } from '../suite/strokes'
import { useChanges } from './useChanges'
import { asSource } from './operations'
import { fromAlpha } from './pixels'
import type { Raster, Settings, Scribble, Subjects } from './cutout'
import type { Reply, Request } from './cutout.worker'
import '../suite/warp.css'
import './cutout.css'

type Mode = 'Overlay' | 'Cutout' | 'Mask' | 'Original'
const pixelData = (c: HTMLCanvasElement): Raster => draw(c, true).getImageData(0, 0, c.width, c.height)
const color = (keep: boolean) => (keep ? '#65efac' : '#ff7469')
function mark(g: CanvasRenderingContext2D, m: Scribble) {
  const { width: w, height: h } = g.canvas
  const size = Math.min(w, h) * m.radius
  g.save()
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.lineWidth = size * 2
  g.strokeStyle = g.fillStyle = color(m.keep)
  g.shadowColor = '#0008'
  g.shadowBlur = 2
  g.beginPath()
  for (const [u, v] of m.path) g.lineTo(u * w, v * h)
  if (m.path.length === 1) {
    const [u, v] = m.path[0]
    g.arc(u * w, v * h, size, 0, Math.PI * 2)
    g.fill()
  } else g.stroke()
  g.restore()
}
function Cutout({ w, i }: WorkProps & { i: Item }) {
  const [mode, show] = useState<Mode>('Overlay')
  const [keep, tool] = useState(true),
    [lines, visible] = useState(true)
  const [size, radius] = useState(5)
  const [plain, detect] = useState<Reply['plain']>()
  const [traced, trace] = useState(false)
  const [cursor, position] = useState<[number, number]>()
  const corrected = !!(i.strokes?.some(isMask) || i.maskInverted || (i.maskDensity ?? 1) !== 1)
  const defaults: Settings & { feather?: number; preserve: boolean } = {
    marks: [],
    bias: 0,
    detail: 65,
    grow: 0,
    subjects: 'all',
    guidedOnly: false,
    feather: undefined,
    preserve: corrected,
  }
  const { settings, modify, begin, travel, undo, redo } = useChanges(
    { ...defaults, ...i.cutout, subjects: i.cutout?.subjects ?? 'all', feather: i.maskFeather },
    // Stored strokes remain undoable when a saved cutout is reopened.
    (state) => (state.marks.length ? { ...state, marks: state.marks.slice(0, -1) } : undefined),
  )
  const { marks, bias, detail, grow, subjects, guidedOnly, preserve } = settings
  const feather = settings.feather ?? (traced ? 0 : 0.6)
  const [surface, preview] = useState<HTMLCanvasElement>(),
    [mask, result] = useState<HTMLCanvasElement>()
  const [area, coverage] = useState(0),
    [busy, working] = useState(true),
    [final, applying] = useState(false),
    [message, warn] = useState('')
  const [space, resize] = useState({ w: 500, h: 360 })
  const [zoom, scale] = useState(1),
    [pan, move] = useState({ x: 0, y: 0 })
  const [hand, hold] = useState(false)
  const pointerActive = useRef(false)
  const stage = useRef<HTMLDivElement>(null),
    target = useRef<HTMLCanvasElement>(null),
    brush = useRef<HTMLCanvasElement>(null),
    circle = useRef<HTMLElement>(null)
  const worker = useRef<Worker>(null),
    first = useRef(true),
    id = useRef(0)
  const native = w.d.sources.find((q) => q.id === i.source)
  const k = Math.min(
    16384 / Math.max(i.w, i.h),
    Math.sqrt(16e6 / (i.w * i.h)),
    Math.max(1, (native?.width || 0) / i.w, (native?.height || 0) / i.h),
  )
  const fullW = Math.max(1, Math.round(i.w * k)),
    fullH = Math.max(1, Math.round(i.h * k))
  const fit = Math.min((space.w - 22) / i.w, (space.h - 22) / i.h)
  const width = Math.max(2, i.w * fit * zoom),
    height = Math.max(2, i.h * fit * zoom)
  const diameter = (size / 100) * Math.min(width, height)
  const panLimit = (pos: { x: number; y: number }) => ({
    x: clamp(pos.x, -Math.max(0, (width - space.w) / 2), Math.max(0, (width - space.w) / 2)),
    y: clamp(pos.y, -Math.max(0, (height - space.h) / 2), Math.max(0, (height - space.h) / 2)),
  })
  const offset = panLimit(pan)
  const outdated = () => !w.d.items.some((q) => q.id === i.id && JSON.stringify(q) === JSON.stringify(i))
  const stale = outdated()
  const previous = i.maskSource || corrected
  const maskEdits = {
    maskFeather: feather,
    maskDisabled: false,
    maskInverted: preserve && !!i.maskInverted,
    maskDensity: preserve ? (i.maskDensity ?? 1) : 1,
    strokes: preserve ? i.strokes : i.strokes?.filter((q) => !isMask(q)),
  }
  const unmasked = { ...i, maskDisabled: true }
  function source(z: number) {
    return w.paint.layer(unmasked, z, i.source ? w.media.images.get(i.source) : undefined)
  }
  function reset() {
    modify({ ...defaults, subjects: 'all' })
    radius(5)
    hold(false)
    scale(1)
    move({ x: 0, y: 0 })
    tool(true)
    visible(true)
    show('Overlay')
  }
  useEffect(() => {
    const el = stage.current!
    const measure = () => resize({ w: el.clientWidth, h: el.clientHeight })
    const observe = new ResizeObserver(measure)
    observe.observe(el)
    measure()
    const thread = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
    worker.current = thread
    thread.onerror = (e) => {
      warn(e.message || 'Unable to process this image.')
      working(false)
      applying(false)
    }
    w.media
      .ready({ ...w.d, items: [i] })
      .then(() => {
        if (worker.current === thread) preview(source(Math.min(k, 1380 / Math.max(i.w, i.h))))
      })
      .catch((e) => warn(errorText(e)))
    return () => {
      observe.disconnect()
      worker.current = null
      thread.terminate()
      first.current = true
    }
  }, [i])
  useLayoutEffect(() => {
    if (!surface || !worker.current || final) return
    const thread = worker.current
    const current = ++id.current
    working(true)
    warn('')
    const options: Settings = {
      marks,
      bias,
      detail,
      subjects,
      guidedOnly,
      grow: Math.round((grow * surface.width) / i.w),
    }
    const timer = setTimeout(
      () => {
        if (!worker.current) return
        const pixels = first.current ? pixelData(surface) : undefined
        first.current = false
        const req: Request = { id: current, preview: pixels, options }
        thread.onmessage = ({ data: q }: MessageEvent<Reply>) => {
          if (q.id !== id.current || worker.current !== thread) return
          working(false)
          if (!q.mask || q.error) {
            coverage(0)
            result(undefined)
            warn(q.error || 'Unable to preview the mask.')
            return
          }
          detect(q.plain)
          trace(!!q.traced)
          coverage(q.visible / q.mask.length)
          result(fromAlpha(surface.width, surface.height, q.mask))
        }
        thread.postMessage(req, pixels ? [pixels.data.buffer] : [])
      },
      first.current ? 0 : 80,
    )
    return () => clearTimeout(timer)
  }, [surface, marks, bias, grow, detail, subjects, guidedOnly, final])
  useLayoutEffect(() => {
    if (!surface || !target.current) return
    const c = target.current
    c.width = surface.width
    c.height = surface.height
    const g = draw(c)
    if (!mask || mode === 'Original') {
      g.drawImage(surface, 0, 0)
      return
    }
    const cut = canvas(c.width, c.height),
      m = draw(cut)
    // Use the same mask renderer as the layer, including hand-painted
    // corrections, density and inversion. The stored PNG remains editable.
    m.fillStyle = 'white'
    m.fillRect(0, 0, c.width, c.height)
    applyStrokes(
      cut,
      { ...i, ...maskEdits, maskSource: i.maskSource ?? 'preview' },
      c.width / i.w,
      true,
      mask,
    )
    if (mode === 'Mask') {
      g.fillStyle = '#010101'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(cut, 0, 0)
    } else {
      g.drawImage(surface, 0, 0)
      if (mode === 'Overlay') {
        m.filter = 'none'
        m.globalCompositeOperation = 'source-out'
        m.fillStyle = '#e7416f'
        m.fillRect(0, 0, c.width, c.height)
        g.globalAlpha = 0.59
      } else g.globalCompositeOperation = 'destination-in'
      g.drawImage(cut, 0, 0)
    }
  }, [surface, mask, mode, feather, preserve])
  const strokes = (temp?: Scribble) => {
    if (!surface || !brush.current) return
    const c = brush.current
    if (c.width !== surface.width) c.width = surface.width
    if (c.height !== surface.height) c.height = surface.height
    const g = draw(c)
    g.clearRect(0, 0, c.width, c.height)
    if (lines && mode === 'Overlay') for (const m of marks) mark(g, m)
    if (temp) mark(g, temp)
  }
  useLayoutEffect(() => strokes(), [lines, marks, mode, surface])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        pointerActive.current ||
        e.defaultPrevented ||
        (e.target instanceof HTMLInputElement && e.target.type === 'text') ||
        final
      )
        return
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault()
        travel(e.shiftKey || key === 'y')
      } else if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement) return
      else if (key === '[' || key === ']') {
        e.preventDefault()
        radius((n) => clamp(n + (key === ']' ? 1 : -1), 1, 30))
      } else if (key === 'k' || key === 'r') {
        hold(false)
        tool(key === 'k')
      } else if (key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        hold(true)
      }
    }
    const clear = (e: KeyboardEvent) => {
      if (e.key === ' ') hold(false)
    }
    const blur = () => hold(false)
    window.addEventListener('keydown', handle)
    window.addEventListener('keyup', clear)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', handle)
      window.removeEventListener('keyup', clear)
      window.removeEventListener('blur', blur)
    }
  })
  function addMark(m: Scribble) {
    if (marks.length >= 512) {
      warn('Use Undo or Reset before adding more marks.')
      return
    }
    if (mode === 'Original') show('Overlay')
    modify({ marks: [...marks, m] })
  }
  function pointer(e: ReactPointerEvent<HTMLDivElement>) {
    if (!surface || final || e.button > 1 || !e.isPrimary || pointerActive.current) return
    position(undefined)
    e.currentTarget.focus({ preventScroll: true })
    const box = e.currentTarget.getBoundingClientRect()
    if (hand || e.button === 1) {
      dragPointer(
        e,
        (_, dx, dy) => move(panLimit({ x: offset.x + dx, y: offset.y + dy })),
        (up) => {
          if (!up) move(offset)
        },
      )
      return
    }
    const m: Scribble = { keep: e.altKey ? !keep : keep, radius: size / 200, path: [] }
    function point(ev: PointerEvent) {
      const u = clamp((ev.clientX - box.left) / box.width, 0, 1),
        v = clamp((ev.clientY - box.top) / box.height, 0, 1)
      const last = m.path.at(-1)
      if (last && Math.hypot((last[0] - u) * width, (last[1] - v) * height) < 0.8) return
      if (m.path.length >= 8000) return
      m.path.push([Math.round(u * 100000) / 100000, Math.round(v * 100000) / 100000])
      strokes(m)
    }
    point(e.nativeEvent)
    pointerActive.current = true
    dragPointer(e, point, (up) => {
      pointerActive.current = false
      if (up) {
        point(up)
        addMark(m)
      }
      strokes()
    })
  }
  function apply() {
    const thread = worker.current
    if (!surface || !thread || final || stale || busy || !area) return
    if (w.d.sources.length >= 500 && !(i.cutout && i.maskSource)) {
      warn('Reduce the number of media files first.')
      return
    }
    applying(true)
    warn('')
    const current = ++id.current
    const fail = (e: unknown) => {
      if (worker.current === thread) {
        applying(false)
        warn(errorText(e))
      }
    }
    const commit = async (reply: Reply) => {
      if (reply.id !== current || worker.current !== thread) return
      if (!reply.mask || !reply.visible)
        throw Error(reply.error || 'The mask is empty. Mark part of the image to keep.')
      const c = fromAlpha(fullW, fullH, reply.mask)
      const src = await asSource(w, c, 'Cutout · ' + i.name)
      if (worker.current !== thread) return
      if (outdated()) throw Error('This layer changed. Reopen Cutout and try again.')
      const items = w.d.items.map((q) =>
        q.id !== i.id
          ? q
          : {
              ...q,
              cutout: { marks, bias, grow, detail, subjects, guidedOnly },
              maskSource: src.id,
              ...maskEdits,
            },
      )
      // Undo holds the earlier document. Keep the old mask if a copy still needs it.
      const old = i.cutout && i.maskSource
      const sources =
        old && !items.some((q) => mediaOf(q).includes(old))
          ? w.d.sources.filter((q) => q.id !== old)
          : w.d.sources
      if (sources.length >= 500) throw Error('Reduce the number of media files first.')
      w.s.update({ items, sources: [...sources, src] }, 'Cut out subject')
      w.close()
      w.s.tell('Mask added · Press M to paint corrections.')
    }
    requestAnimationFrame(() => {
      if (worker.current !== thread) return
      try {
        const output = pixelData(surface.width === fullW && surface.height === fullH ? surface : source(k))
        const req: Request = {
          id: current,
          output,
          options: { marks, bias, detail, subjects, guidedOnly, grow: Math.round(grow * k) },
        }
        thread.onmessage = ({ data }: MessageEvent<Reply>) => void commit(data).catch(fail)
        thread.postMessage(req, [output.data.buffer])
      } catch (e) {
        fail(e)
      }
    })
  }

  const setZoom = (n: number) => {
    if (n <= 1) hold(false)
    scale(clamp(n, 1, 8))
    move({ x: 0, y: 0 })
  }
  return (
    <>
      <div className="wr-bar ct-toolbar">
        <div className="s-strip">
          <IconButton
            label="Undo mark"
            disabled={final || (!undo && !marks.length)}
            icon={Undo2}
            run={() => travel()}
          />
          <IconButton label="Redo mark" disabled={final || !redo} icon={Redo2} run={() => travel(true)} />
          <IconButton label="Reset cutout" disabled={final} icon={RotateCcw} run={reset} />
        </div>
        <div className="grow" />
        <Tabs
          label="Cutout view"
          options={['Overlay', 'Cutout', 'Mask', 'Original']}
          value={mode}
          set={show}
        />
      </div>
      <div className="wr-wrap">
        <div className="ct-preview">
          <div className="wr-stage" ref={stage}>
            <div
              className={cx('wr-work', 'checker', 'ct-image', !hand && 'paint')}
              tabIndex={0}
              role="group"
              aria-label="Cutout brush"
              aria-description="Move with arrow keys, hold Shift for larger steps and press Enter to mark. K keeps, R removes."
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) position([0.5, 0.5])
              }}
              onBlur={() => position(undefined)}
              onKeyDown={(e) => {
                if (!surface || final || e.ctrlKey || e.metaKey) return
                const [x, y] = cursor ?? [0.5, 0.5]
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (!e.repeat)
                    addMark({ keep: e.altKey ? !keep : keep, radius: size / 200, path: [[x, y]] })
                } else if (e.key.startsWith('Arrow')) {
                  e.preventDefault()
                  const step = e.shiftKey ? 10 : 1
                  const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
                  const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
                  const u = clamp(x + dx / fullW, 0, 1),
                    v = clamp(y + dy / fullH, 0, 1)
                  position([u, v])
                  if (zoom > 1) move(panLimit({ x: (0.5 - u) * width, y: (0.5 - v) * height }))
                }
              }}
              style={{
                width,
                height,
                transform: 'translate(calc(-50% + ' + offset.x + 'px),calc(-50% + ' + offset.y + 'px))',
                cursor: hand ? 'grab' : 'crosshair',
              }}
              onPointerDown={pointer}
              onPointerMove={(e) => {
                if (!circle.current) return
                if (cursor) position(undefined)
                const box = e.currentTarget.getBoundingClientRect()
                circle.current.style.left = e.clientX - box.left + 'px'
                circle.current.style.top = e.clientY - box.top + 'px'
                circle.current.style.borderColor = color(e.altKey ? !keep : keep)
              }}
            >
              <canvas aria-label="Cutout preview" ref={target} />
              <canvas aria-hidden="true" ref={brush} />
              <i
                ref={circle}
                style={{
                  width: diameter,
                  height: diameter,
                  borderColor: color(keep),
                  ...(cursor && {
                    left: cursor[0] * 100 + '%',
                    top: cursor[1] * 100 + '%',
                    display: 'block',
                  }),
                }}
              />
            </div>
            {(final || (busy && !message)) && (
              <span role="status">{final ? 'Saving mask…' : 'Tracing edges…'}</span>
            )}
          </div>
          <div className="wr-bar ct-hud">
            <IconButton label="Zoom out" icon={ZoomOut} disabled={zoom <= 1} run={() => setZoom(zoom / 2)} />
            <IconButton label="Fit cutout" icon={Maximize2} run={() => setZoom(1)} />
            <IconButton label="Zoom in" icon={ZoomIn} disabled={zoom >= 8} run={() => setZoom(zoom * 2)} />
            {zoom > 1 && (
              <button className="s-chip" aria-pressed={hand} onClick={() => hold(!hand)}>
                {hand ? 'Paint' : 'Pan'}
              </button>
            )}
            <div className="grow" />
            <small
              role="status"
              aria-label="Base mask coverage"
              title="Before feathering and painted corrections"
            >
              {mask ? (area > 0 && area < 0.0001 ? '<0.01' : +(area * 100).toFixed(2)) + '% kept' : ''}
            </small>
            <IconButton
              label="Show marks on overlay"
              icon={Paintbrush}
              active={lines && mode === 'Overlay'}
              run={() => {
                visible(mode !== 'Overlay' || !lines)
                show('Overlay')
              }}
            />
          </div>
          <div className="ct-feedback" role="status">
            <b style={{ color: themed(color(keep)) }}>
              {keep ? 'Keep' : 'Remove'} · {Math.max(1, Math.round((size * Math.min(fullW, fullH)) / 100))} px
            </b>
            {cursor ? (
              <span>
                ({Math.round(cursor[0] * fullW)}, {Math.round(cursor[1] * fullH)}) · Arrows to move · Enter to
                mark
              </span>
            ) : (
              <span>
                {marks.length === 1 ? '1 mark' : marks.length + ' marks'} ·{' '}
                {traced ? 'Fine edges' : 'Guided edges'}
              </span>
            )}
          </div>
          <Help>
            Paint inside the subject with Keep (K). Use Remove (R) on the background. Hold Alt to swap or [
            and ] to resize.
          </Help>
        </div>
        <fieldset className="wr-controls ct-panel" disabled={final} onPointerDownCapture={begin}>
          <div className="s-grid2">
            <button
              className="s-chip"
              aria-pressed={keep}
              onClick={() => {
                tool(true)
                hold(false)
              }}
            >
              <Plus size={16} color={themed(color(true))} /> Keep
            </button>
            <button
              className="s-chip"
              aria-pressed={!keep}
              onClick={() => {
                tool(false)
                hold(false)
              }}
            >
              <Minus size={16} color={themed(color(false))} /> Remove
            </button>
          </div>
          <Slider label="Brush size" value={size} min={1} max={30} reset={5} set={radius} unit="%" />
          <label className="ct-subjects">
            Subjects{' '}
            <select
              className="s-chip"
              aria-label="Retain subjects"
              value={subjects}
              disabled={final}
              onChange={(e) => modify({ subjects: e.target.value as Subjects })}
            >
              <option value="all">All regions</option>
              <option value="largest">Largest region</option>
              <option value="marked">Only with Keep marks</option>
            </select>
          </label>
          {plain && (
            <label className="ct-check">
              <input
                type="checkbox"
                checked={!guidedOnly}
                onChange={(e) => modify({ guidedOnly: !e.target.checked })}
              />
              {plain === 'transparent'
                ? 'Use original transparency'
                : 'Trace fine edges on plain backgrounds'}
            </label>
          )}
          {corrected && (
            <label className="ct-check">
              <input
                type="checkbox"
                checked={preserve}
                onChange={(e) => modify({ preserve: e.target.checked })}
              />
              Keep painted corrections and mask settings
            </label>
          )}
          {plain === 'transparent' && traced ? (
            <Help>
              Source transparency defines the edges. Turn this off to adjust Balance and Edge detail.
            </Help>
          ) : (
            <>
              <Slider label="Balance" value={bias} min={-100} set={(bias) => modify({ bias }, 'bias')} />
              <div className="ct-scale">
                <span>Remove more</span>
                <span>Keep more</span>
              </div>
              <Slider
                label="Edge detail"
                value={detail}
                reset={65}
                set={(detail) => modify({ detail }, 'detail')}
                unit="%"
              />
            </>
          )}
          <Slider
            label="Shift edge"
            value={grow}
            min={-32}
            max={32}
            set={(grow) => modify({ grow }, 'grow')}
            unit="px"
          />
          <Slider
            label="Feather"
            value={feather}
            step={0.1}
            max={Math.max(20, i.maskFeather || 0)}
            set={(feather) => modify({ feather }, 'feather')}
            unit="px"
          />
          {message || stale ? (
            <p role="alert">
              {stale ? 'The layer changed. Reopen Cutout to use its current version.' : message}
            </p>
          ) : mask && !area && !busy ? (
            <Help>Mark the area to keep with the green brush.</Help>
          ) : (
            <Help>
              {previous
                ? 'Applying replaces the current mask. Undo restores it.'
                : 'Use Mask to check fine detail. White stays visible and black is hidden.'}
            </Help>
          )}
        </fieldset>
      </div>
      <div className="wr-bar ct-footer">
        <strong title={i.name}>
          {i.name}
          <small className="ct-size">
            {' '}
            · {fullW} × {fullH}
          </small>
        </strong>
        <button className="s-chip" onClick={w.close}>
          Cancel
        </button>
        <button className="s-action" disabled={busy || final || stale || !area} onClick={apply}>
          <Check size={14} />
          {previous ? 'Replace mask' : 'Apply mask'}
        </button>
      </div>
    </>
  )
}
export default function CutoutPanel({ w }: WorkProps) {
  const [layer] = useState(() => w.record)
  if (!layer || layer.locked || layer.type !== 'image')
    return <Help>Select an unlocked image to cut out a subject.</Help>
  return <Cutout w={w} i={layer} />
}
