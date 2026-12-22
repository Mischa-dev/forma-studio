import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Anchor as Pin,
  Plus,
  Check,
  PenTool,
  Scissors,
  Trash2,
  Split,
  Combine,
  Spline,
  Type,
  FlipHorizontal2,
  Undo2,
  Redo2,
  Route,
  ChevronDown,
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
} from 'lucide-react'
import { type Item, type Point, type Anchor, type Contour, round, accents } from '../suite/model'
import { contains as inside, area, toLocal, toWorld, type View, type Box } from '../suite/geometry'
import type { Workbench } from '../suite/workbench'
import { type Command, IconButton, Slider, Num, Help, Select, Popup, Group, Color } from '../suite/widgets'
import type { StagePoint, Viewport, Gesture } from '../suite/Stage'
import { type Update } from '../suite/Inspector'
import {
  reverseCurve,
  distance,
  point,
  nearest,
  control,
  shiftNode,
  soften,
  smoothed,
  breakAt,
  splitAt,
  trace,
  edges,
  mapCurves,
} from './curves'
import {
  convert,
  isVector,
  fitCurves,
  editable,
  globalCurves,
  curvesOf,
  makeVector,
  pathText,
  textInside,
  bendText,
  bends,
} from './shapes'
import { combine, canCombine, canSeparate, canOutline, type Operation } from './commands'
import { InkTools, StrokeTools } from './InkTools'
import { inkCoords } from './paint'
import { canvas, draw } from '../suite/media'
import { dressed, stretches } from '../suite/richText'
import { typeset } from '../suite/textLayout'
import './vector.css'

type Mode = 'anchors' | 'pen' | 'move'
type Props = {
  w: Workbench
  v: Viewport
  tool: string
  pick: (t: Mode) => void
  type: () => void
  color: string
  paint: (v: string) => void
}
const accent = accents.photo
const constrain = (p: Point, origin: Point) => {
  const t = (Math.round((Math.atan2(p.y - origin.y, p.x - origin.x) * 4) / Math.PI) * Math.PI) / 4
  const r = distance(origin, p)
  return point(origin.x + Math.cos(t) * r, origin.y + Math.sin(t) * r)
}
function drawNodes(
  c: CanvasRenderingContext2D,
  contours: Contour[],
  z: number,
  row: number,
  selected: number[],
) {
  c.save()
  c.lineWidth = 1.3 / z
  c.strokeStyle = '#191b1ee0'
  c.beginPath()
  trace(c, contours)
  c.lineWidth = 3.1 / z
  c.stroke()
  c.lineWidth = 1.25 / z
  c.strokeStyle = accent
  c.stroke()
  const n = contours[row]?.nodes || []
  const visible = new Set(selected)
  for (const k of selected) {
    visible.add((k + n.length - 1) % n.length)
    visible.add((k + 1) % n.length)
  }
  for (const k of visible) {
    const a = n[k]
    if (!a) continue
    for (const handle of [a.in, a.out])
      if (handle) {
        c.strokeStyle = '#ffe0c9'
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(handle.x, handle.y)
        c.stroke()
        c.fillStyle = '#191b1e'
        c.strokeStyle = '#ffe8d8'
        c.beginPath()
        c.arc(handle.x, handle.y, 3.8 / z, 0, 2 * Math.PI)
        c.fill()
        c.stroke()
      }
  }
  const ids = new Set(selected)
  for (const [r, path] of contours.entries()) {
    for (const [k, a] of path.nodes.entries()) {
      const active = r === row && ids.has(k)
      c.fillStyle = active ? accent : '#fafafa'
      c.strokeStyle = '#16171b'
      c.beginPath()
      if (a.smooth) c.arc(a.x, a.y, (active ? 4.8 : 4.1) / z, 0, Math.PI * 2)
      else c.rect(a.x - 4.1 / z, a.y - 4.1 / z, 8.2 / z, 8.2 / z)
      c.fill()
      c.stroke()
    }
  }
  c.restore()
}
const dashed = (i: Item) => i.maskSource || i.warp || i.strokes?.length
export function useVector({ w, v, tool, pick, type, color, paint }: Props) {
  const { s } = w
  const [line, setLine] = useState(5),
    [smooth, auto] = useState(false)
  const [pen, points] = useState<Anchor[]>([]),
    [future, again] = useState<Anchor[]>([])
  const [extend, append] = useState('')
  const dragging = useRef(false)
  const [row, choose] = useState(0),
    [focus, select] = useState<number[]>([])
  const [target, adjust] = useState<'ink' | 'strokeInk'>()
  const i = w.selected.length === 1 ? w.record : undefined
  const ok = editable(i) && !dashed(i)
  const layer = ok ? i : undefined
  const curves = useMemo(() => (layer ? curvesOf(layer) : []), [layer])
  const active = curves[row]
  const ids = focus.filter((k) => active?.nodes[k])
  const index = ids.at(-1) ?? -1
  const a = active?.nodes[index]
  const gradient = target && i?.[target]
  const count = curves.reduce((n, c) => n + c.nodes.length, 0)
  const marquee = useRef<Box | undefined>(undefined)
  const penMode = tool === 'pen',
    direct = tool === 'anchors'
  useEffect(() => {
    select([])
    choose(0)
    adjust(undefined)
  }, [i?.id])
  useEffect(() => {
    if (!penMode) {
      points([])
      again([])
      append('')
    }
    if (!direct) adjust(undefined)
  }, [tool])
  function set(patch: Partial<Item>, name = 'Shape', key = '') {
    if (i) s.patch(i.id, patch, name, key ? i.id + '-' + key : '')
  }
  function start() {
    if (i && dashed(i)) return s.tell('Edit the underlying path before adding a warp or mask.')
    pick('anchors')
  }
  function save(contours: Contour[], name: string, key = '') {
    if (!layer || !contours.length) return
    const copy = convert(layer)
    const total = contours.reduce((n, c) => n + c.nodes.length, 0)
    if (total > 12000 || contours.length > 1200)
      return s.tell('Use up to 12,000 anchors and 1,200 subpaths per layer.')
    const data = fitCurves(copy, contours)
    set(
      {
        ...(layer.contours ? {} : copy),
        ...data,
        ...(name === 'Draw subpath' ? { rule: 'evenodd' as const } : {}),
      },
      name,
      key,
    )
  }
  function change(next: Contour, name: string, key = '') {
    save(
      curves.map((c, n) => (n === row ? next : c)),
      name,
      key,
    )
  }
  function smile(on: boolean) {
    if (active && ids.length)
      change(
        { ...active, nodes: active.nodes.map((q, k) => (ids.includes(k) ? soften(active, k, on) : q)) },
        on ? 'Smooth anchors' : 'Corner anchors',
      )
  }
  function remove() {
    if (!ids.length) return
    const nodes = active.nodes.filter((_, k) => !ids.includes(k))
    if (nodes.length < 2) {
      if (curves.length < 2) {
        s.tell('Keep at least two anchors or delete the layer with the Move tool.')
        return
      }
      save(
        curves.filter((_, k) => row !== k),
        'Delete subpath',
      )
      choose(0)
    } else change({ closed: active.closed, nodes }, 'Remove anchors')
    select([])
  }
  function nudge(dx: number, dy: number, key = 'nudge') {
    if (!layer || !ids.length) return
    const p = toLocal(layer, point(0, 0)),
      q = toLocal(layer, point(dx, dy))
    change(
      {
        ...active,
        nodes: active.nodes.map((n, k) => (ids.includes(k) ? shiftNode(n, q.x - p.x, q.y - p.y) : n)),
      },
      'Move anchors',
      key,
    )
  }
  function align(axis: 'x' | 'y') {
    if (!layer || ids.length < 2) return
    const world = ids.map((k) => toWorld(layer, active.nodes[k]))
    const value = world.reduce((s, p) => s + p[axis], 0) / ids.length
    change(
      {
        ...active,
        nodes: active.nodes.map((n, k) => {
          if (!ids.includes(k)) return n
          const next = toLocal(layer, { ...toWorld(layer, n), [axis]: value })
          return shiftNode(n, next.x - n.x, next.y - n.y)
        }),
      },
      'Align anchors',
    )
  }
  function insert(segment: number, t = 0.5, r = row) {
    if (count >= 12000) return s.tell('This layer already has 12,000 anchors.')
    save(
      curves.map((c, j) => (r === j ? splitAt(c, segment, t) : c)),
      'Insert anchor',
    )
    choose(r)
    select([segment + 1])
  }
  function cut() {
    if (!a || !active) return
    save(
      curves.flatMap((c, k) => (k === row ? breakAt(c, index) : [c])),
      'Cut path',
    )
    select([])
  }
  function close() {
    if (!active) return
    change({ ...active, closed: !active.closed }, active.closed ? 'Open path' : 'Close path')
  }
  function flip() {
    if (!active) return
    change(reverseCurve(active), 'Reverse path')
    select(
      ids.map((k) =>
        active.closed ? (active.nodes.length - k) % active.nodes.length : active.nodes.length - k - 1,
      ),
    )
  }
  function undo() {
    if (pen.length) {
      again([pen.at(-1)!, ...future])
      points(pen.slice(0, -1))
    }
  }
  function redo() {
    if (future.length) {
      points([...pen, future[0]])
      again(future.slice(1))
    }
  }
  const penPath = (nodes: Anchor[], closed: boolean) =>
    smooth ? smoothed({ nodes, closed }) : { closed, nodes }
  function finish(closed = false) {
    if (pen.length < 2) return s.tell('Place at least two anchors first.')
    const c = penPath(pen, closed)
    if (extend) {
      if (!ok || extend !== i.id || !isVector(i))
        return s.tell('Select the original vector layer or cancel the path.')
      save([...curves, ...mapCurves([c], (p) => toLocal(i, p))], 'Draw subpath')
      pick('anchors')
      choose(curves.length)
      select([0])
    } else {
      w.add(
        [makeVector([c], 'Pen path', { color, strokeColor: color, outline: line, fill: closed })],
        'Draw path',
      )
      pick('move')
    }
    points([])
    again([])
    append('')
  }
  function snap(p: StagePoint, prev?: Point) {
    const quant = (n: number) =>
      v.grid && v.snap && !p.event.altKey ? Math.round(n / v.unit) * v.unit : round(n)
    const q = point(quant(p.x), quant(p.y))
    return p.event.shiftKey && prev ? constrain(q, prev) : q
  }
  function begin(p: StagePoint): Gesture | true {
    const hit = (p.event.pointerType === 'touch' ? 14 : 8) / p.z
    if (penMode) {
      if (pen.length >= 2 && distance(p, pen[0]) < hit) {
        finish(true)
        return true
      }
      if (pen.length + 1 > 12000) return true
      const anchor = snap(p, pen.at(-1))
      points([...pen, anchor])
      again([])
      dragging.current = true
      return {
        move: (q) => {
          if (distance(q, p) < 2 / p.z || smooth) return
          const target = q.event.shiftKey ? constrain(q, anchor) : q
          points([...pen, control(anchor, 'out', target, q.event.altKey ? 'break' : 'reflect')])
        },
        end: (_p, cancelled) => {
          dragging.current = false
          if (cancelled) points(pen)
        },
      }
    }
    if (target && gradient && layer) {
      const { a, b } = inkCoords(layer, gradient)
      const h =
        distance(toWorld(layer, a), p) < hit ? 'a' : distance(toWorld(layer, b), p) < hit ? 'b' : undefined
      function update(q: StagePoint) {
        const norm = (p: Point) => {
          const r = toLocal(layer!, p)
          return point(r.x / layer!.w, r.y / layer!.h)
        }
        const patch = h
          ? { ...gradient, [h]: norm(q) }
          : { ...gradient, a: norm(p), b: norm(q.event.shiftKey ? constrain(q, p) : q) }
        set({ [target!]: patch }, 'Position gradient')
      }
      return { move: update }
    }
    if (layer) {
      const l = toLocal(layer, p)
      const tol = hit / layer.scale
      // Handles get priority near the focused segment. A handle can be split
      // independently with Alt or reflected at equal length with Shift.
      if (active)
        for (const k of new Set(
          ids.flatMap((k) => [
            k,
            (k - 1 + active.nodes.length) % active.nodes.length,
            (k + 1) % active.nodes.length,
          ]),
        )) {
          const node = active.nodes[k]
          for (const side of ['in', 'out'] as const) {
            const handle = node[side]
            if (!handle || distance(handle, l) > tol || distance(handle, node) < tol * 0.35) continue
            select([k])
            return {
              move: (q) => {
                const loc = toLocal(layer, q)
                const n = control(
                  node,
                  side,
                  loc,
                  q.event.altKey ? 'break' : q.event.shiftKey ? 'reflect' : 'follow',
                )
                change({ ...active, nodes: active.nodes.map((x, j) => (k === j ? n : x)) }, 'Adjust handles')
              },
            }
          }
        }
      for (const [r, c] of curves.entries()) {
        const k = c.nodes.findIndex((x) => distance(l, x) < tol)
        if (k < 0) continue
        const prior = r === row ? ids : []
        const chosen = p.event.shiftKey
          ? prior.includes(k)
            ? prior.filter((j) => j !== k)
            : [...prior, k]
          : prior.includes(k)
            ? prior
            : [k]
        choose(r)
        select(chosen)
        const node = c.nodes[k]
        let moved = false
        return {
          move: (q) => {
            if (distance(p, q) < 1.3 / p.z && !moved) return
            moved = true
            const dest = toLocal(layer, q)
            let dx = dest.x - l.x,
              dy = dest.y - l.y
            if (v.grid && v.snap && !q.event.altKey) {
              const b = toWorld(layer, point(node.x + dx, node.y + dy))
              const snapped = toLocal(
                layer,
                point(Math.round(b.x / v.unit) * v.unit, Math.round(b.y / v.unit) * v.unit),
              )
              dx = snapped.x - node.x
              dy = snapped.y - node.y
            }
            const nodes = c.nodes.map((n, j) =>
              q.event.altKey && j === k
                ? control(node, 'out', dest, 'reflect')
                : chosen.includes(j)
                  ? shiftNode(n, dx, dy)
                  : n,
            )
            save(
              curves.map((path, m) => (m === r ? { ...c, nodes } : path)),
              q.event.altKey ? 'Pull handles' : 'Move anchors',
            )
          },
          end: () => {
            if (!moved && p.event.altKey)
              save(
                curves.map((path, m) =>
                  m === r
                    ? { ...c, nodes: c.nodes.map((q, m) => (m === k ? soften(c, k, !q.in && !q.out) : q)) }
                    : path,
                ),
                'Convert anchor',
              )
          },
        }
      }
      let best = { distance: tol, edge: 0, t: 0, r: -1 }
      for (const [r, c] of curves.entries()) {
        const found = nearest(c, l, Math.max(0.001, tol / 12))
        if (found.distance < best.distance) best = { ...found, r }
      }
      if (best.r >= 0) {
        insert(best.edge, best.t, best.r)
        return true
      }
    }
    // Outside the active curve, click to switch paths or drag to select anchors.
    const additive = p.event.shiftKey
    return {
      move: (q) => {
        if (distance(p, q) > 3 / p.z) marquee.current = area(p, q)
      },
      end: (_q, cancelled) => {
        const box = marquee.current
        marquee.current = undefined
        if (cancelled) return
        if (box && layer) {
          const found = curves.map((c) =>
            c.nodes
              .map((n, k) => {
                const q = toWorld(layer, n)
                return q.x >= box.x && q.x <= box.x + box.w && q.y >= box.y && q.y <= box.y + box.h ? k : -1
              })
              .filter((v) => v >= 0),
          )
          const index = found[row]?.length ? row : found.findIndex((list) => list.length)
          if (index >= 0) {
            choose(index)
            select([...new Set([...(additive && index === row ? ids : []), ...found[index]])])
          } else select([])
        } else {
          const next = w.d.items.findLast((x) => editable(x) && !dashed(x) && inside(x, p))
          if (next) s.select(next.id)
          select([])
          if (!next && !layer) s.tell('Select an unlocked shape or draw a path with P.')
        }
      },
    }
  }
  function overlay(c: CanvasRenderingContext2D, view: View, p?: StagePoint) {
    const z = view.zoom
    if (penMode && pen.length) {
      c.save()
      const path = penPath(p && !dragging.current ? [...pen, snap(p, pen.at(-1))] : pen, false)
      c.strokeStyle = color
      c.lineWidth = line
      c.beginPath()
      trace(c, [path])
      c.stroke()
      drawNodes(c, [penPath(pen, false)], z, 0, [pen.length - 1])
      c.restore()
    }
    if (direct && layer) {
      if (gradient) {
        c.save()
        const { a, b } = inkCoords(layer, gradient)
        const root = toWorld(layer, a),
          tip = toWorld(layer, b)
        c.beginPath()
        c.moveTo(root.x, root.y)
        c.lineTo(tip.x, tip.y)
        c.strokeStyle = '#121215'
        c.lineWidth = 3 / z
        c.stroke()
        c.strokeStyle = 'white'
        c.lineWidth = 1 / z
        c.stroke()
        for (const [p, k] of [
          [root, 0],
          [tip, gradient.stops.length - 1],
        ] as const) {
          c.beginPath()
          c.arc(p.x, p.y, 6 / z, 0, 2 * Math.PI)
          c.fillStyle = gradient.stops[k].color
          c.fill()
          c.stroke()
        }
        c.restore()
      } else drawNodes(c, globalCurves(layer), z, row, ids)
    }
    if (marquee.current) {
      const { x, y, w, h } = marquee.current
      c.strokeStyle = accent
      c.fillStyle = accent + '16'
      c.lineWidth = 1 / z
      c.fillRect(x, y, w, h)
      c.strokeRect(x, y, w, h)
    }
  }
  function key(k: string, e: KeyboardEvent) {
    if (penMode) {
      if (k === 'mod+z' || k === 'backspace' || k === 'delete') {
        undo()
        return true
      }
      if (k === 'mod+shift+z' || k === 'mod+y') {
        redo()
        return true
      }
      if (k === 'enter' || k === 'shift+enter') {
        finish(k === 'shift+enter')
        return true
      }
    }
    if (!direct) return false
    if (k === 'escape' && target) {
      adjust(undefined)
      return true
    }
    if (active && k === 'mod+a') {
      select(active.nodes.map((_, j) => j))
      return true
    }
    if (k === 'delete' || k === 'backspace') {
      remove()
      return true
    }
    if (k === 'enter') {
      pick('move')
      return true
    }
    if (e.key.startsWith('Arrow') && a) {
      const step = e.shiftKey ? 10 : 1
      nudge(
        e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
        e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
      )
      return true
    }
    return false
  }
  const action = (op: Operation) => () => {
    void s
      .task('Building path…', () => combine(w, op))
      .then(() => {
        choose(0)
        select([])
      })
  }
  const multiple = canCombine(w.selected)
  const bools: Command[] = (['Union', 'Subtract', 'Intersect', 'Exclude', 'Compound'] as const).map(
    (name) => ({ name: name + ' paths', icon: Combine, disabled: !multiple, run: action(name) }),
  )
  function lettering() {
    if (!layer || !isVector(layer)) return
    w.add([pathText(layer, color)], 'Type on path')
    pick('move')
    type()
  }
  const closed = !!layer && isVector(layer) && curvesOf(layer).some((c) => c.closed)
  function fillShape() {
    if (!layer || !closed) return
    w.add(
      [textInside(layer, color.toLowerCase() === layer.color.toLowerCase() ? '#ffffff' : color)],
      'Text inside shape',
    )
    pick('move')
    type()
  }
  const toPath = () => {
    if (i)
      void s.task('Outlining type…', async () => {
        await (await import('./typePaths')).outlineText(w, i)
        pick('move')
      })
  }
  const commands: Command[] = [
    { name: 'Convert type to outlines', disabled: i?.type !== 'text' || i.locked, icon: Type, run: toPath },
    ...bools,
    {
      name: 'Convert to editable path',
      disabled: !layer || !!layer.contours,
      icon: PenTool,
      run: () => {
        if (layer) {
          set(convert(layer), 'Convert to path')
          start()
        }
      },
    },
    { name: 'Type on path', disabled: !layer || !isVector(layer), icon: Type, run: lettering },
    { name: 'Text inside shape', disabled: !closed, icon: Type, run: fillShape },
    { name: 'Outline stroke', disabled: !canOutline(layer), icon: Route, run: action('Outline') },
    { name: 'Separate paths', disabled: !canSeparate(layer), icon: Split, run: action('Separate') },
    {
      name: 'Simplify path overlaps',
      disabled: !layer?.contours || !layer.closed || !isVector(layer),
      icon: Spline,
      run: action('Simplify'),
    },
  ]

  const position = layer && a ? toWorld(layer, a) : undefined
  const endpoint = active && !active.closed && a && (index === 0 || index === active.nodes.length - 1)
  const describe =
    layer && editable(layer)
      ? 'Click a segment to add a point. Alt-drag a point to pull handles. Alt-drag a handle to split it.'
      : 'Click a shape to edit its anchors. Draw a path with the Pen tool.'
  const penControls = (
    <>
      <Num label="Line" value={line} unit="px" min={1} max={512} set={setLine} />
      <Color compact label="Pen color" value={color} set={paint} />
      <button className="s-chip" aria-pressed={smooth} onClick={() => auto(!smooth)}>
        Smooth
      </button>
      <IconButton label="Undo point" icon={Undo2} disabled={!pen.length} run={undo} />
      <IconButton label="Redo point" icon={Redo2} disabled={!future.length} run={redo} />
      <button className="s-chip" disabled={pen.length < 2} onClick={() => finish(false)}>
        Finish path
      </button>
      <button className="s-chip" disabled={pen.length < 2} onClick={() => finish(true)}>
        Close path
      </button>
    </>
  )
  const directControls = gradient ? (
    <>
      <span>Drag on the artwork to position the gradient</span>
      <button className="s-chip" onClick={() => adjust(undefined)}>
        Done
      </button>
    </>
  ) : (
    <>
      <button className="s-chip" onClick={() => pick('move')}>
        <Check size={14} /> Done
      </button>
      <button className="s-chip" disabled={!a} onClick={() => smile(false)}>
        Corner
      </button>
      <button className="s-chip" disabled={!a} onClick={() => smile(true)}>
        Smooth
      </button>
      <IconButton label="Remove anchors" icon={Trash2} disabled={!a} run={remove} />
      <IconButton label="Cut at anchor" icon={Scissors} disabled={!a || !!endpoint} run={cut} />
      <IconButton label="Reverse path" icon={FlipHorizontal2} disabled={!active} run={flip} />
      <button className="s-chip" disabled={!active} onClick={close}>
        {active?.closed ? 'Open path' : 'Close path'}
      </button>
      <Popup label="Path actions" commands={commands}>
        Path <ChevronDown size={13} />
      </Popup>
    </>
  )
  const status = penMode ? (
    <Group title={(extend ? 'Subpath' : 'Pen path') + ' · ' + pen.length} always>
      <Help>
        Click for corners or drag for curves. Click the first point to close the shape. Enter finishes an open
        path.
      </Help>
      <div className="s-grid2">
        <button className="s-chip" onClick={() => pick('move')}>
          Cancel
        </button>
        <button disabled={pen.length < 2} className="s-chip" onClick={() => finish(false)}>
          Finish path
        </button>
      </div>
    </Group>
  ) : direct && !gradient ? (
    <Group title={'Anchors' + (layer ? ' · ' + ids.length + ' / ' + count : '')} always>
      {curves.length > 1 && (
        <Select
          label="Subpath"
          value={String(row)}
          values={curves.map((_, k) => String(k))}
          set={(v) => {
            choose(+v)
            select([])
          }}
          format={(k) => 'Path ' + (+k + 1) + ' · ' + curves[+k].nodes.length}
        />
      )}
      {position && (
        <div className="s-grid2">
          <Num
            label="Anchor X"
            compact
            caption="X"
            value={position.x}
            step={0.1}
            set={(x) => nudge(x - position.x, 0, 'anchor-x')}
          />
          <Num
            label="Anchor Y"
            compact
            caption="Y"
            value={position.y}
            step={0.1}
            set={(y) => nudge(0, y - position.y, 'anchor-y')}
          />
        </div>
      )}
      {ids.length > 1 ? (
        <div className="s-grid2">
          <button className="s-chip" onClick={() => align('x')}>
            <AlignHorizontalJustifyCenter size={13} />
            Align X
          </button>
          <button className="s-chip" onClick={() => align('y')}>
            <AlignVerticalJustifyCenter size={13} />
            Align Y
          </button>
        </div>
      ) : active && a ? (
        <div className="s-grid2">
          <button disabled={index >= edges(active)} className="s-chip" onClick={() => insert(index)}>
            <Plus size={13} />
            Midpoint
          </button>
          <button className="s-chip" onClick={() => smile(!a.in && !a.out)}>
            {a.in || a.out ? 'To corner' : 'To smooth'}
          </button>
        </div>
      ) : null}
      {layer && (
        <div className="s-grid2">
          <button
            className="s-chip"
            disabled={!active}
            onClick={() => active && select(active.nodes.map((_, k) => k))}
          >
            Select anchors
          </button>
          {isVector(layer) && (
            <button
              className="s-chip"
              onClick={() => {
                append(layer.id)
                pick('pen')
              }}
            >
              Draw subpath
            </button>
          )}
        </div>
      )}
      <Help>{describe}</Help>
    </Group>
  ) : null
  const properties =
    i && isVector(i) && !i.locked ? (
      <Group title="Vector" always>
        <div className="s-grid2">
          <button
            type="button"
            className="s-chip"
            aria-pressed={direct}
            disabled={!ok}
            onClick={() => (direct ? pick('move') : start())}
          >
            <PenTool size={13} />
            {direct ? 'Finish editing' : 'Edit points'}
          </button>
          <button className="s-chip" disabled={!ok} onClick={lettering}>
            <Type size={13} />
            Type on path
          </button>
          <button className="s-chip" disabled={!closed} onClick={fillShape}>
            <Type size={13} />
            Text inside
          </button>
        </div>
        <InkTools
          i={i}
          set={set}
          target={target}
          position={(part) => {
            if (part) start()
            adjust(part)
          }}
        />
        <StrokeTools i={i} set={set} />
        {!!i.contours && i.contours.length > 1 && (
          <Select
            label="Fill rule"
            values={['evenodd', 'nonzero']}
            value={i.rule || 'nonzero'}
            set={(rule) => set({ rule }, 'Fill rule')}
            format={(q) => (q === 'evenodd' ? 'Alternating' : 'Nonzero')}
          />
        )}
        <div className="s-grid2">
          <button className="s-chip" disabled={!canOutline(i)} onClick={action('Outline')}>
            Outline stroke
          </button>
          <button className="s-chip" disabled={!canSeparate(i)} onClick={action('Separate')}>
            Separate paths
          </button>
        </div>
      </Group>
    ) : null
  const text =
    i?.type === 'text' ? (
      <>
        {i.inside && i.contours ? (
          <Inside i={i} set={set} edit={start} />
        ) : (
          <Lettering i={i} set={set} edit={start} />
        )}
        <div className="s-strip s-pad">
          <button type="button" className="s-chip grow" onClick={toPath}>
            <PenTool size={14} /> Convert type to outlines
          </button>
        </div>
      </>
    ) : null
  const many = multiple ? (
    <Group title="Combine paths" always>
      <div className="s-grid2">
        {bools.slice(0, 4).map((c) => (
          <button key={c.name} className="s-chip" onClick={c.run} aria-label={c.name}>
            <Combine size={14} />
            {c.name.replace(' paths', '')}
          </button>
        ))}
      </div>
      <button className="s-chip" onClick={action('Compound')}>
        Make compound path
      </button>
      <Help>
        Subtract cuts upper shapes out of the lowest one. Compound keeps the original contours editable.
      </Help>
    </Group>
  ) : null
  return {
    commands,
    begin,
    overlay,
    key,
    context: penMode ? penControls : direct ? directControls : null,
    status,
    properties,
    many,
    text,
  }
}

function Inside({ i, set, edit }: { i: Item; set: Update; edit: () => void }) {
  return (
    <Group title="Text inside shape" always>
      <Slider
        label="Margin"
        unit="px"
        max={Math.max(100, i.inside!.pad)}
        value={i.inside!.pad}
        set={(pad) => set({ inside: { pad } }, 'Text margin', 'pad')}
        reset={0}
      />
      <div className="s-grid2">
        <button className="s-chip" onClick={edit}>
          <PenTool size={13} />
          Edit shape
        </button>
        <button
          className="s-chip"
          onClick={() =>
            set({ inside: undefined, contours: undefined, closed: undefined }, 'Straighten text')
          }
        >
          Use a plain box
        </button>
      </div>
    </Group>
  )
}
function lengthOf(i: Item) {
  const ctx = draw(canvas())
  return stretches(i).reduce((n, s) => {
    typeset(ctx, dressed(i, s))
    return n + ctx.measureText(i.text!.slice(s.from, s.to).replace(/\s*\n\s*/g, ' ')).width
  }, 0)
}
function Lettering({ i, set, edit }: { i: Item; set: Update; edit: () => void }) {
  const data = i.lettering && i.contours && i.lettering
  const bend = (
    <div className="s-grid2" role="group" aria-label="Bend text">
      {bends.map((b) => (
        <button key={b} className="s-chip" onClick={() => set(bendText(i, b, lengthOf(i)), 'Bend text')}>
          {b}
        </button>
      ))}
    </div>
  )
  if (!data) return <Group title="Bend text">{bend}</Group>
  function change(p: Partial<NonNullable<typeof data>>, key = '') {
    if (!data) return
    const lettering = { ...data, ...p }
    set({ lettering, ...fitCurves({ ...i, lettering }, i.contours!) }, 'Type on path', key)
  }
  return (
    <Group title="Type on path" always>
      {bend}
      <div className="s-grid2">
        <button className="s-chip" onClick={edit}>
          <PenTool size={13} />
          Edit baseline
        </button>
        <button
          className="s-chip"
          onClick={() =>
            set({ lettering: undefined, contours: undefined, closed: undefined }, 'Straighten text')
          }
        >
          Straighten
        </button>
      </div>
      <Slider
        label="Path offset"
        unit="%"
        value={data.offset * 100}
        set={(v) => change({ offset: v / 100 }, 'offset')}
        reset={0}
      />
      <Slider
        label="Baseline"
        unit="px"
        min={Math.min(-500, data.rise)}
        max={Math.max(500, data.rise)}
        value={data.rise}
        set={(rise) => change({ rise }, 'rise')}
        reset={0}
      />
      <div className="s-grid2">
        <button
          className="s-chip"
          aria-pressed={data.reverse}
          onClick={() => change({ reverse: !data.reverse })}
        >
          Reverse
        </button>
        <button className="s-chip" aria-pressed={data.fit} onClick={() => change({ fit: !data.fit })}>
          Fit to path
        </button>
      </div>
    </Group>
  )
}
