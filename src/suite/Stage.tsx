import { tone as inTheme, useLight } from '../look/look'
import {
  useRef,
  useState,
  useLayoutEffect,
  useCallback,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
  type CSSProperties,
} from 'react'
import { Minus, Plus, Maximize, Scan, Magnet, Grid2X2, ChevronDown } from 'lucide-react'
import { type Item, type Point, clamp, nano, round } from './model'
import { PeerCursors } from './Presence'
import { type Session } from './session'
import { type Ctx } from './render'
import { type Lean, leanOf } from './pen'
import {
  sharedBox,
  transformSet,
  type View,
  type Box,
  overlap,
  enclose,
  bounds,
  fromScreen,
  fitBox,
  zoomAt,
  hitHandle,
  handles,
  withFrameContents,
  smartSnap,
  pick,
  move,
  dist,
  replaceItems,
  transformItem,
  area,
  radians,
} from './geometry'
import { IconButton, Popup, trackPointer, isTyping } from './widgets'
export type StagePoint = Point & {
  screen: Point
  event: PointerEvent
  z: number
  /** From a pen only, as is its lean. */
  pressure?: number
  lean?: Lean
  /** Every position since the last move. A pen reports more often than the screen draws. */
  trail?: StagePoint[]
}
export const fingerModes = ['Auto', 'Paint', 'Move canvas'] as const
export type FingerMode = (typeof fingerModes)[number]
// Once a pen has been used, a finger is for moving around and a palm is ignored.
let penSeen = false
export type Gesture = { move?: (p: StagePoint) => void; end?: (p: StagePoint, cancelled: boolean) => void }
export function useViewport(width: number, height: number, pad = 44) {
  const [size, setSize] = useState({ width: 1, height: 1 })
  // A fit remembers the world bounds, not their old pixel coordinates.
  // With a manual view keep the same world point under the viewport centre.
  const [custom, setCustom] = useState<{ box: Box } | { offset: View }>()
  const [snap, magnet] = useState(true),
    [grid, lines] = useState(false),
    [safe, safety] = useState(false)
  const [unit, choose] = useState(32)
  const base = { x: 0, y: 0, w: width, h: height }
  const fit = (b?: Box) =>
    fitBox(b || base, size.width, size.height, Math.min(pad, size.width * 0.085, size.height * 0.09))
  const view =
    custom && 'offset' in custom
      ? {
          zoom: custom.offset.zoom,
          x: custom.offset.x + size.width / 2,
          y: custom.offset.y + size.height / 2,
        }
      : fit(custom?.box)
  function camera(next: View) {
    setCustom({ offset: { zoom: next.zoom, x: next.x - size.width / 2, y: next.y - size.height / 2 } })
  }
  function zoom(to: number, p: Point = { x: size.width / 2, y: size.height / 2 }) {
    camera(zoomAt(view, p, to))
  }
  function show(b?: Box) {
    setCustom(b && { box: b })
  }
  return {
    base,
    size,
    setSize,
    view,
    camera,
    show,
    zoom,
    snap,
    magnet,
    grid,
    lines,
    safe,
    safety,
    unit,
    choose,
    auto: !custom,
  }
}
export type Viewport = ReturnType<typeof useViewport>
export function ZoomControls({
  v,
  fit,
  compact = false,
}: {
  v: Viewport
  fit?: () => void
  compact?: boolean
}) {
  const change = (mul: number) => v.zoom(v.view.zoom * mul)
  const reset = fit || (() => v.show())
  return (
    <div className="s-zoomer">
      {!compact && (
        <>
          <IconButton
            label="Snap to edges and centers"
            active={v.snap}
            run={() => v.magnet(!v.snap)}
            icon={Magnet}
            size={14}
          />
          <IconButton label="Grid" active={v.grid} run={() => v.lines(!v.grid)} icon={Grid2X2} size={14} />
          <i />
        </>
      )}
      <IconButton label="Zoom out" run={() => change(1 / 1.25)} icon={Minus} size={14} />
      <Popup
        label="Zoom level"
        align="right"
        commands={[
          { name: 'Fit view', run: reset, keys: '⌘ 0', icon: Maximize },
          ...[0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8].map((n) => ({
            name: n * 100 + '%',
            run: () => v.zoom(n),
            active: v.view.zoom === n,
          })),
        ]}
      >
        {round(v.view.zoom * 100, 1)}%<ChevronDown size={12} />
      </Popup>
      <IconButton label="Zoom in" run={() => change(1.25)} icon={Plus} size={14} />
      <IconButton label="Fit view" run={reset} icon={Scan} size={15} />
    </div>
  )
}
function strokeBox(c: Ctx, b: Box, z: number, fill = false) {
  if (fill) c.fillRect(b.x, b.y, b.w, b.h)
  c.lineWidth = 1 / z
  c.strokeRect(b.x, b.y, b.w, b.h)
}
export function drawSelection(c: Ctx, i: Item, z: number, editable: boolean, accent: string) {
  const w = i.w * i.scale,
    h = i.h * i.scale
  c.save()
  c.strokeStyle = accent
  c.lineWidth = 1.25 / z
  c.translate(i.x, i.y)
  c.rotate(radians(i.rotation))
  c.strokeRect(-w / 2, -h / 2, w, h)
  if (editable) {
    c.beginPath()
    c.moveTo(0, -h / 2)
    c.lineTo(0, -h / 2 - 26 / z)
    c.stroke()
  }
  c.restore()
  if (!editable) return
  c.save()
  c.fillStyle = inTheme('#202126')
  c.strokeStyle = accent
  c.lineWidth = 1.5 / z
  for (const p of handles(i, z)) {
    c.beginPath()
    if (p.k === 'rotate') c.arc(p.x, p.y, 4 / z, 0, Math.PI * 2)
    else c.rect(p.x - 3.6 / z, p.y - 3.6 / z, 7.2 / z, 7.2 / z)
    c.fill()
    c.stroke()
  }
  c.restore()
}
export type StageProps = {
  s: Session
  v: Viewport
  items: Item[]
  accent: string
  tool: string
  style?: CSSProperties
  board?: boolean
  label: string
  paint?: (ctx: Ctx, v: View, dpr: number) => void
  overlay?: (ctx: Ctx, v: View, p?: StagePoint) => void
  start?: (p: StagePoint) => Gesture | true | void
  /** While text is being typed, a press inside it moves the caret and leaves the keyboard where it is. */
  typing?: (p: StagePoint) => Gesture | undefined
  dbl?: (p: StagePoint, item?: Item) => void
  change?: (items: Item[], label: string, group: string) => void
  hit?: (p: Point, z: number) => Item | undefined
  hover?: (p?: StagePoint) => void
  children?: ReactNode
  cursor?: string
  noSpace?: boolean
  noSelection?: boolean
  noFrame?: boolean
  /** Show Display P3 colors on screens that have them. */
  wide?: boolean
  onDrop?: (p: Point, dt: DataTransfer) => void
  /** Set for tools that paint, where a finger may move the canvas instead. */
  fingers?: FingerMode
  /** Two fingers tapped undo, three redo. */
  taps?: boolean
  /** The pen's side button reaches the tool instead of being ignored. */
  sideButton?: boolean
}
type MutableGuides = { multi?: Item; gx?: number; gy?: number; box?: Box }
function dragSelection(p: StagePoint, o: StageProps, guide: MutableGuides): Gesture {
  const { s, v, items } = o
  const group = nano(),
    z = v.view.zoom
  const enabled = (i: Item) => !i.locked && !i.hidden && i.type !== 'adjust' && i.type !== 'audio'
  const picked = items.filter((i) => s.ids.includes(i.id) && enabled(i))
  const many = sharedBox(picked)
  const i = many || picked[0]
  const h = i && hitHandle(i, p, z, p.event.pointerType === 'touch')
  const apply = o.change || ((changed, label, key) => s.edit((d) => replaceItems(d, changed), label, key))
  if (many && h) {
    const content = o.board ? withFrameContents(items, picked) : picked
    return {
      move: (q) => {
        const next = (guide.multi = transformItem(
          many,
          h,
          p,
          q,
          h === 'rotate' ? q.event.shiftKey : true,
          q.event.altKey,
          false,
        ))
        apply(
          transformSet(content, many, next),
          h === 'rotate' ? 'Rotate selection' : 'Scale selection',
          group,
        )
      },
    }
  }
  if (i && h) {
    return {
      move: (q) => {
        const proportional =
          (i.type === 'image' || i.type === 'smart' || i.type === 'video' || i.type === 'text' || i.type === 'caption') &&
          h.length === 2
        const next = transformItem(
          i,
          h,
          p,
          q,
          h === 'rotate' ? q.event.shiftKey : proportional !== q.event.shiftKey,
          q.event.altKey,
          h.length === 2,
        )
        apply([next], h === 'rotate' ? 'Rotate' : 'Resize', group)
      },
    }
  }
  const found = o.hit ? o.hit(p, z) : pick(items, p, z)
  const add = p.event.shiftKey || p.event.ctrlKey || p.event.metaKey
  if (!found || !enabled(found)) {
    const prior = add ? s.ids : []
    if (!add) s.select([])
    return {
      move: (q) => {
        const rect = (guide.box = area(p, q))
        const selected = items.filter((i) => enabled(i) && overlap(rect, bounds(i))).map((i) => i.id)
        s.select([...new Set([...prior, ...selected])])
      },
    }
  }
  const grouped =
    found.group && !p.event.altKey
      ? items.filter((i) => i.group === found.group).map((i) => i.id)
      : [found.id]
  if (add) {
    if (s.ids.includes(found.id)) {
      s.select(s.ids.filter((id) => !grouped.includes(id)))
      return {}
    }
    s.select([...new Set([...s.ids, ...grouped])])
  } else if (!s.ids.includes(found.id)) s.select(grouped)
  const selected = items.filter((i) => s.ids.includes(i.id) && enabled(i))
  const box = enclose(selected.map(bounds))
  const moving = o.board ? withFrameContents(items, selected) : selected
  const moved = new Set(moving.map((i) => i.id))
  const targets = items
    .filter((i) => !moved.has(i.id) && !i.hidden && i.type !== 'adjust' && i.type !== 'audio')
    .map(bounds)
  if (!o.board) targets.push(v.base)
  return {
    move: (q) => {
      let dx = q.x - p.x,
        dy = q.y - p.y
      if (q.event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      guide.gx = guide.gy = undefined
      if (v.snap && !q.event.altKey) {
        const result = smartSnap({ ...box, x: box.x + dx, y: box.y + dy }, targets, z)
        guide.gx = result.gx
        guide.gy = result.gy
        dx += result.dx
        dy += result.dy
      }
      if (dx || dy)
        apply(
          moving.map((i) => move(i, dx, dy)),
          'Move selection',
          group,
        )
    },
  }
}
function grid(ctx: Ctx, view: View, o: StageProps) {
  const { v, board } = o,
    { zoom: z } = view
  if (!v.grid && !board) return
  let unit = v.unit
  while (unit * z < 12) unit *= 2
  while (unit * z > 90) unit /= 2
  const a = fromScreen(view, 0, 0),
    b = fromScreen(view, v.size.width, v.size.height)
  const l = Math.floor(a.x / unit) * unit,
    t = Math.floor(a.y / unit) * unit
  ctx.save()
  if (!board) {
    ctx.beginPath()
    ctx.rect(0, 0, v.base.w, v.base.h)
    ctx.clip()
  }
  if (board && !v.grid) {
    ctx.fillStyle = '#ffffff27'
    for (let x = l; x < b.x; x += unit)
      for (let y = t; y < b.y; y += unit) ctx.fillRect(x, y, 1.5 / z, 1.5 / z)
  } else {
    ctx.beginPath()
    for (let x = l; x < b.x; x += unit) {
      ctx.moveTo(x, t)
      ctx.lineTo(x, b.y)
    }
    for (let y = t; y < b.y; y += unit) {
      ctx.moveTo(l, y)
      ctx.lineTo(b.x, y)
    }
    ctx.lineWidth = 1 / z
    ctx.strokeStyle = o.board ? '#bdbdc940' : '#8d8d9950'
    ctx.stroke()
  }
  ctx.restore()
}
export function Stage(o: StageProps) {
  const { s, v, tool, accent, items } = o
  // A change of theme draws the canvas again.
  useLight()
  const ref = useRef<HTMLDivElement>(null),
    surface = useRef<HTMLCanvasElement>(null)
  const guide = useRef<MutableGuides>({}),
    pointer = useRef<StagePoint | undefined>(undefined)
  const current = useRef(o)
  current.current = o
  const [space, hand] = useState(false),
    [grab, grabbing] = useState(false)
  const touches = useRef(new Map<number, Point>())
  const tap = useRef<{ time: number; most: number; still: boolean; from: Map<number, Point> } | undefined>(undefined)
  const pen = useRef(false)
  const inText = useRef(false)
  const cancel = useRef<(() => void) | undefined>(undefined)
  const redraw = useRef<() => void>(() => {})
  const frame = useRef(0)
  const schedule = useCallback(() => {
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0
        redraw.current()
      })
  }, [])
  useLayoutEffect(() => {
    const t = ref.current!
    const check = () => {
      const b = t.getBoundingClientRect()
      v.setSize({ width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) })
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(t)
    let wheelFrame = 0,
      pending: View | undefined
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const { v, board } = current.current,
        r = t.getBoundingClientRect(),
        base = pending ?? v.view
      if (board && !e.ctrlKey && !e.metaKey && (Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) < 50))
        pending = { ...base, x: base.x - e.deltaX, y: base.y - e.deltaY }
      else
        pending = zoomAt(
          base,
          { x: e.clientX - r.left, y: e.clientY - r.top },
          base.zoom * Math.exp(-clamp(e.deltaY * (e.ctrlKey ? 0.009 : 0.0025), -0.55, 0.55)),
        )
      if (!wheelFrame)
        wheelFrame = requestAnimationFrame(() => {
          wheelFrame = 0
          if (pending) current.current.v.camera(pending)
          pending = undefined
        })
    }
    t.addEventListener('wheel', wheel, { passive: false })
    const down = (e: KeyboardEvent) => {
      if (!current.current.noSpace && e.code === 'Space' && !isTyping(e)) {
        e.preventDefault()
        hand(true)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') hand(false)
    }
    const blur = () => {
      hand(false)
      touches.current.clear()
      cancel.current?.()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(wheelFrame)
      t.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      cancel.current?.()
      cancelAnimationFrame(frame.current)
    }
  }, [])
  redraw.current = () => {
    const c = surface.current
    if (!c) return
    const { width: w, height: h } = v.size,
      dpr = Math.min(2, window.devicePixelRatio || 1)
    const vw = Math.round(w * dpr),
      vh = Math.round(h * dpr)
    if (c.width !== vw) c.width = vw
    if (c.height !== vh) c.height = vh
    const ctx = c.getContext('2d', o.wide ? { colorSpace: 'display-p3' } : undefined)!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, vw, vh)
    const { x, y, zoom: z } = v.view
    ctx.save()
    ctx.scale(dpr, dpr)
    // Start pictures on a whole screen pixel. Between two pixels, a photo at
    // 100% would be blurred slightly.
    if (o.board) ctx.translate(x, y)
    else ctx.translate(Math.round(x * dpr) / dpr, Math.round(y * dpr) / dpr)
    ctx.scale(z, z)
    ctx.save()
    if (o.board) grid(ctx, v.view, o)
    o.paint?.(ctx, v.view, dpr)
    ctx.restore()
    if (!o.board) {
      if (!o.noFrame) {
        ctx.strokeStyle = inTheme('#ffffff23')
        strokeBox(ctx, v.base, z)
      }
      grid(ctx, v.view, o)
      if (v.safe) {
        ctx.strokeStyle = '#ffffff99'
        ctx.setLineDash([5 / z, 4 / z])
        for (const f of [0.05, 0.1])
          strokeBox(
            ctx,
            { x: f * v.base.w, y: f * v.base.h, w: (1 - 2 * f) * v.base.w, h: (1 - 2 * f) * v.base.h },
            z,
          )
        ctx.setLineDash([])
      }
    }
    if (tool === 'move' && !o.noSelection) {
      const list = items.filter(
        (i) => s.ids.includes(i.id) && !i.hidden && i.type !== 'adjust' && i.type !== 'audio',
      )
      const editable = list.filter((i) => !i.locked)
      const box = guide.current.multi || sharedBox(editable)
      for (const i of list) {
        ctx.save()
        if (box) ctx.globalAlpha = 0.35
        drawSelection(ctx, i, z, !i.locked && editable.length === 1, accent)
        ctx.restore()
      }
      if (box) drawSelection(ctx, box, z, true, accent)
    }
    ctx.save()
    o.overlay?.(ctx, v.view, pointer.current)
    ctx.restore()
    const { box, gx, gy } = guide.current
    if (box) {
      ctx.strokeStyle = accent
      ctx.fillStyle = accent + '1a'
      strokeBox(ctx, box, z, true)
    }
    if (gx !== undefined || gy !== undefined) {
      ctx.lineWidth = 1 / z
      ctx.strokeStyle = '#ff579e'
      ctx.beginPath()
      if (gx !== undefined) {
        ctx.moveTo(gx, -y / z)
        ctx.lineTo(gx, (h - y) / z)
      }
      if (gy !== undefined) {
        ctx.moveTo(-x / z, gy)
        ctx.lineTo((w - x) / z, gy)
      }
      ctx.stroke()
    }
    ctx.restore()
  }
  useLayoutEffect(() => {
    schedule()
  })
  function point(e: PointerEvent, view = v.view, r = ref.current!.getBoundingClientRect()): StagePoint {
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top }
    return {
      ...fromScreen(view, screen.x, screen.y),
      event: e,
      screen,
      z: view.zoom,
      pressure: e.pointerType === 'pen' ? e.pressure : undefined,
      lean: e.pointerType === 'pen' ? leanOf(e) : undefined,
    }
  }
  function moved(e: PointerEvent): StagePoint {
    const r = ref.current!.getBoundingClientRect(),
      all = e.getCoalescedEvents?.() || []
    return { ...point(e, v.view, r), trail: (all.length ? all : [e]).map((q) => point(q, v.view, r)) }
  }
  function start(e: ReactPointerEvent<HTMLDivElement>) {
    const isPen = e.pointerType === 'pen'
    if (e.button === 2 && !(isPen && o.sideButton)) return
    if (isPen) penSeen = true
    // The hand resting beside a pen is not a gesture.
    else if (pen.current) return
    inText.current = false
    const caret = e.button === 0 && !space && !touches.current.size ? o.typing?.(point(e.nativeEvent)) : undefined
    if (caret) {
      inText.current = true
      trackPointer(e, (ev) => caret.move?.(point(ev)))
      return
    }
    // Working on the canvas ends typing in a panel, so the next key is a shortcut again.
    const field = document.activeElement
    if (
      field instanceof HTMLElement &&
      field.matches('input,textarea,select') &&
      !e.currentTarget.contains(field)
    )
      field.blur()
    const p = point(e.nativeEvent)
    if (e.pointerType === 'touch') {
      const t = touches.current
      t.set(e.pointerId, p.screen)
      if (t.size === 1) tap.current = { time: e.timeStamp, most: 1, still: true, from: new Map() }
      if (tap.current) {
        tap.current.most = Math.max(tap.current.most, t.size)
        tap.current.from.set(e.pointerId, p.screen)
      }
      if (t.size === 2) {
        cancel.current?.()
        const [a, b] = [...t.values()],
          base = dist(a, b),
          ctr = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        trackPointer(e, () => {
          if (t.size !== 2) return
          const [u, w] = [...t.values()]
          const q = zoomAt(v.view, ctr, (v.view.zoom * dist(u, w)) / Math.max(1, base))
          v.camera({ ...q, x: q.x + (u.x + w.x) / 2 - ctr.x, y: q.y + (u.y + w.y) / 2 - ctr.y })
        })
        return
      }
      if (t.size > 2) return
    }
    // A palm often lands just before the pen does.
    if (isPen) cancel.current?.()
    if (cancel.current) return
    const steer =
      e.pointerType === 'touch' && o.fingers && (o.fingers === 'Move canvas' || (o.fingers === 'Auto' && penSeen))
    if (e.button === 1 || tool === 'pan' || space || steer) {
      grabbing(true)
      let alone = true
      trackPointer(
        e,
        (_, dx, dy) => {
          // A pinch has moved the canvas since, so the finger left over stays out of it.
          if (touches.current.size > 1 || pen.current) alone = false
          if (alone) v.camera({ ...v.view, x: v.view.x + dx, y: v.view.y + dy })
        },
        () => grabbing(false),
      )
      return
    }
    // On a board, a finger on an empty spot moves the view. Held still first, it draws a selection box.
    const editable = items.filter((i) => s.ids.includes(i.id) && !i.locked && !i.hidden)
    const grip = sharedBox(editable) || editable[0]
    if (
      e.pointerType === 'touch' &&
      o.board &&
      tool === 'move' &&
      !(grip && hitHandle(grip, p, v.view.zoom, true)) &&
      !(o.hit ? o.hit(p, v.view.zoom) : pick(items, p, v.view.zoom))
    ) {
      let moving = false,
        box: Gesture | undefined
      const hold = setTimeout(() => {
        if (moving || touches.current.size !== 1) return
        navigator.vibrate?.(8)
        box = dragSelection(p, o, (guide.current = {}))
      }, 420)
      trackPointer(
        e,
        (ev, dx, dy) => {
          if (touches.current.size > 1) return void (moving = true)
          if (box) {
            box.move?.(moved(ev))
            schedule()
            return
          }
          if (!moving && Math.hypot(dx, dy) < 8) return
          moving = true
          v.camera({ ...v.view, x: v.view.x + dx, y: v.view.y + dy })
        },
        (ev) => {
          clearTimeout(hold)
          guide.current = {}
          if (!moving && !box && ev.type === 'pointerup') s.select([])
          schedule()
        },
      )
      return
    }
    const g = (guide.current = {})
    pen.current = isPen
    s.begin()
    const act = o.start?.(p) || (tool === 'move' ? dragSelection(p, o, g) : {})
    const gesture = act === true ? {} : act
    let ended = false,
      last = p
    function end(cancelled: boolean) {
      if (ended) return
      ended = true
      guide.current = {}
      pen.current = false
      cancel.current = undefined
      try {
        gesture.end?.(last, cancelled)
      } finally {
        s.end()
        schedule()
      }
    }
    cancel.current = () => end(true)
    trackPointer(
      e,
      (ev) => {
        if (ended) return
        last = moved(ev)
        gesture.move?.(last)
        schedule()
      },
      (ev) => {
        if (!ended && ref.current) last = point(ev)
        end(ev.type === 'pointercancel')
      },
    )
    schedule()
  }
  function release(e: ReactPointerEvent) {
    if (!touches.current.delete(e.pointerId) || touches.current.size) return
    const t = tap.current
    tap.current = undefined
    if (!o.taps || !t?.still || e.type === 'pointercancel' || e.timeStamp - t.time > 320) return
    if (t.most === 2) s.undo()
    if (t.most === 3) s.redo()
  }
  return (
    <div
      className="s-stage"
      ref={ref}
      style={{
        ...o.style,
        cursor: grab ? 'grabbing' : space || tool === 'pan' ? 'grab' : o.cursor || 'default',
      }}
      aria-label={o.label}
      role="application"
      onPointerDown={start}
      onMouseDown={(e) => {
        if (inText.current) e.preventDefault()
      }}
      onPointerMove={(e) => {
        const p = point(e.nativeEvent)
        pointer.current = p
        s.presence.pointer(p)
        if (touches.current.has(e.pointerId)) {
          const from = tap.current?.from.get(e.pointerId)
          if (from && dist(from, p.screen) > 8) tap.current!.still = false
          touches.current.set(e.pointerId, p.screen)
        }
        o.hover?.(p)
        if (o.overlay) schedule()
        if (tool === 'move' && s.selected && !o.cursor && !grab && !space) {
          const editable = items.filter(
            (i) =>
              s.ids.includes(i.id) && !i.hidden && !i.locked && i.type !== 'adjust' && i.type !== 'audio',
          )
          const selected = sharedBox(editable) || editable[0]
          const h = selected && hitHandle(selected, p, p.z)
          e.currentTarget.style.cursor = h === 'rotate' ? 'crosshair' : h ? h + '-resize' : 'default'
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={() => {
        pointer.current = undefined
        s.presence.pointer()
        o.hover?.()
        schedule()
      }}
      onDoubleClick={(e) => {
        if (!o.dbl) return
        const p = point(e.nativeEvent as PointerEvent)
        o.dbl(p, o.hit ? o.hit(p, p.z) : pick(items, p, p.z))
      }}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        if (o.onDrop) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!o.onDrop) return
        const r = e.currentTarget.getBoundingClientRect()
        e.preventDefault()
        e.stopPropagation()
        o.onDrop(fromScreen(v.view, e.clientX - r.left, e.clientY - r.top), e.dataTransfer)
      }}
    >
      {o.children}
      <canvas key={o.wide ? 'wide' : 'usual'} ref={surface} className="s-surface" />
      <PeerCursors s={s} view={v.view} />
    </div>
  )
}
