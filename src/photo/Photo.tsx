import { deepReady, paperOf, setPaper } from '../suite/paper'
import { ColorDepth, PrintColorsPanel, type Proofing, useProof } from './ColorDepth'
import { tone } from '../look/look'
import { LinkedNote } from '../suite/LinkedNote'
import { DockEdge } from '../suite/Dock'
import { lazy, Suspense, useState, useRef, useEffect, useMemo, useReducer } from 'react'
import { useVector } from '../vector/Edit'
import { isVector, fitCurves } from '../vector/shapes'
import { usePixels } from './Selection'
import { useDetail } from './useDetail'
import {
  Camera,
  UserRound,
  Package,
  PackageOpen,
  Replace,
  Sparkles,
  MousePointer,
  ScanLine,
  Spline,
  LassoSelect,
  Bandage,
  MousePointer2,
  Crop,
  Type,
  Shapes,
  Brush,
  Eraser,
  Stamp,
  PenTool,
  Hand,
  Pipette,
  PaintBucket,
  CircleDashed,
  SlidersHorizontal,
  ImagePlus,
  PanelRight,
  PanelRightClose,
  Frame,
  Layers2,
  Eye,
  EyeOff,
  Plus,
  RotateCw,
  RotateCcw,
  Maximize2,
  Trash2,
  Blend,
  ChevronDown,
  Lock,
  Image,
  SplitSquareHorizontal,
} from 'lucide-react'
import {
  allItems,
  type Item,
  type Stroke,
  type StrokePoint,
  type Point,
  accents,
  item,
  nano,
  clamp,
  round,
  errorText,
} from '../suite/model'
import { type WorkProps, useTools, editKey, editCommands } from '../suite/workbench'
import { useFontVersion } from '../suite/fonts'
import { looksOf } from '../suite/richText'
import { letterBoxes } from '../suite/textLayout'
import { TypeCaret, type Typing } from '../suite/TypeCaret'
import { fitText, letterAt, rows, step, typesInPlace } from '../suite/typing'
import { useDoc } from '../suite/session'
import { anyFile } from '../fileKinds'
import { pictureAccept, canvas, draw, sample } from '../suite/media'
import { type Ctx, place } from '../suite/render'
import { LayerEffects } from './Effects'
import { canWrap, releaseItems, replaceContents, sharing, wrapItems } from './smart'
import { type Box, type View, area, bounds, drawnBounds, enclose, dist, hitHandle, pick as layerAt, replaceItems, toLocal, toWorld } from '../suite/geometry'
import { type Gesture, type StagePoint, Stage, useViewport, ZoomControls } from '../suite/Stage'
import {
  type Command,
  IconButton,
  Select,
  Slider,
  Color, WideColors,
  Num,
  Group,
  Popup,
  Help,
  Tabs,
  cx,
  useHotkeys,
} from '../suite/widgets'
import {
  type Update,
  Transform,
  TypeTools,
  type OnPicture,
  ShapeTools,
  Appearance,
  Selection,
  Grading,
} from '../suite/Inspector'
import { Scopes } from '../suite/ColorTools'
import { ImageOutput } from '../suite/ImageOutput'
import { Layers } from '../suite/Layers'
import { visibleBounds } from './trim'
import { BrushPanel, PenPanel, useHand } from './BrushPanel'
import { type BrushSetup, brushes, strokeOf } from './brushes'
import { feel, SpeedPressure, Steady } from '../suite/pen'
import { beyond, extendPicture, findSubject, patiently, refineHair, hairReach } from './assist'
import { applySelection, selectedArea } from './pixels'
import { startCrop, CropOptions, cropOverlay, changeCrop, type Ratio } from './Crop'
import { memeWords } from './meme'
import { addPictures, paintLayer, titleLayer, flatten, flood, cropDoc, rotateDoc } from './operations'

import { isRaw, rawExtensions } from './develop/profile'
import type { OpenSource } from './develop/place'
const Develop = lazy(() => import('./develop/Develop'))

const choices = [
  ['move', 'Move and resize', 'V', MousePointer2],
  ['pan', 'Pan', 'H', Hand],
  ['pixels', 'Select pixels', 'L', LassoSelect],
  ['crop', 'Crop', 'C', Crop],
  ['pick', 'Eyedropper', 'I', Pipette],
  ['brush', 'Brush', 'B', Brush],
  ['erase', 'Eraser', 'E', Eraser],
  ['clone', 'Clone stamp', 'S', Stamp],
  ['heal', 'Remove and repair', 'R', Bandage],
  ['mask', 'Mask', 'M', CircleDashed],
  ['bucket', 'Color selection', 'G', PaintBucket],
  ['text', 'Text', 'T', Type],
  ['shape', 'Shapes', 'U', Shapes],
  ['pen', 'Pen path', 'P', PenTool],
  ['anchors', 'Edit anchors', 'A', MousePointer],
] as const
type Tool = (typeof choices)[number][0]
type Tab = 'Properties' | 'Adjust'
const shapes = [
  'box',
  'ellipse',
  'triangle',
  'polygon',
  'star',
  'diamond',
  'line',
  'arrow',
  'gradient',
] as const
const isBrush = (tool: Tool) => ['brush', 'erase', 'mask', 'clone'].includes(tool)
export default function Photo({ w }: WorkProps) {
  const { s } = w
  const { doc: d, selection } = useDoc(s)
  const i = w.record
  // Before anything is drawn: every canvas from here on keeps this many colors.
  setPaper(paperOf(d))
  useEffect(() => () => setPaper(), [])
  const v = useViewport(d.width, d.height, 50)
  const [tool, mode] = useState<Tool>('move'),
    [tab, show] = useState<Tab>(i?.type === 'adjust' ? 'Adjust' : 'Properties')
  const [open, panel] = useState(false),
    [hidden, hide] = useState(false)
  const [color, paint] = useState('#ffa071'),
    [second, background] = useState('#342752'),
    [shape, geometry] = useState<(typeof shapes)[number]>('box')
  const [setup, retune] = useState<BrushSetup>(brushes[0]),
    [picked, choose] = useState(brushes[0].id),
    [hand, holdPen] = useHand()
  const brush = setup.size
  const tuneBrush = (change: Partial<BrushSetup>) => retune((b) => ({ ...b, ...change }))
  const radius = (size: number) => tuneBrush({ size })
  const lastEnd = useRef<{ layer: string; at: StrokePoint } | undefined>(undefined)
  const [mask, maskMode] = useState<'Hide' | 'Reveal'>('Hide')
  const [clone, stamp] = useState<Point>()
  const [tolerance, threshold] = useState(23),
    [contiguous, connect] = useState(true),
    [remove, cut] = useState(false)
  const [compare, original] = useState(false),
    [keying, key] = useState(false)
  const [trimmed, trimFrom] = useState<{ doc: typeof d; edges: Box }>()
  const [crop, box] = useState<Box>(() => startCrop(d)),
    [ratio, aspect] = useState<Ratio>('Free'),
    [extending, extend] = useState(false)
  const [success, refresh] = useReducer((n) => n + 1, 0)
  /** Letters picked in the text field, to point them out on the canvas. */
  const [letters, markLetters] = useState<{ id: string; from: number; to: number }>()
  const sketch = useRef<Box | undefined>(undefined)
  const current = useRef<HTMLCanvasElement>(canvas())
  const [loading, busy] = useState(false)
  const panelBody = useRef<HTMLDivElement>(null)
  const source = d.sources.find((q) => q.id === i?.source)
  const isText = i?.type === 'text'
  /** The caret in the text field, shown on the picture too. */
  const [typing, type] = useState<Typing>()
  const began = useRef<{ id: string; h: number; size?: number; shrunk?: number }>(undefined)
  const onPicture: OnPicture = {
    moved: (t) => {
      if (!t || !i) began.current = undefined
      else if (began.current?.id !== i.id) began.current = { id: i.id, h: i.h }
      type(
        t && i
          ? { id: i.id, from: t.selectionStart, to: t.selectionEnd, back: t.selectionDirection === 'backward' }
          : undefined,
      )
    },
    key: (t, e) => {
      if (!i || !typesInPlace(i) || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
      // Lines break differently in the narrow field than on the picture, so follow the picture.
      e.preventDefault()
      const back = t.selectionDirection === 'backward',
        fixed = back ? t.selectionEnd : t.selectionStart,
        at = step(rows(i), back ? t.selectionStart : t.selectionEnd, e.key)
      pickLetters(t, e.shiftKey ? fixed : at, at)
    },
    fit: (next, before, typed) => {
      const b = typed ? began.current : undefined
      // Letters made smaller by typing grow again when words are taken out. A size someone chose stays.
      const full = b?.shrunk !== undefined && b.shrunk === next.size ? b.size : undefined
      const out = fitText(next, w.d, b?.h, before, full)
      if (b && out.size !== undefined) Object.assign(b, { size: full ?? next.size, shrunk: out.size })
      return out
    },
  }
  function pickLetters(t: HTMLTextAreaElement, fixed: number, at: number) {
    t.setSelectionRange(Math.min(fixed, at), Math.max(fixed, at), at < fixed ? 'backward' : 'forward')
    onPicture.moved(t)
  }
  const typingField = () => panelBody.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit text"]')
  function pressText(p: StagePoint): Gesture | undefined {
    const t = typingField()
    if (!t || !i || typing?.id !== i.id || document.activeElement !== t || !typesInPlace(i)) return
    if (hitHandle(i, p, p.z, p.event.pointerType === 'touch')) return
    const q = toLocal(i, p)
    if (q.x < 0 || q.y < 0 || q.x > i.w || q.y > i.h) return
    const list = rows(i),
      at = letterAt(list, q)
    const fixed = p.event.shiftKey ? (typing.back ? typing.to : typing.from) : at
    pickLetters(t, fixed, at)
    return { move: (r) => pickLetters(t, fixed, letterAt(list, toLocal(i, r))) }
  }
  const grade = i?.type === 'adjust'
  const [developer, openDeveloper] = useState<OpenSource>()
  const [unscaled, sourceSize] = useState(false)
  const shapeLabel = shape[0].toUpperCase() + shape.slice(1)
  const info = choices.find((c) => c[0] === tool)!
  const set: Update = (patch, label = 'Edit layer', k = '') => {
    if (i) {
      if (i.lettering && i.contours && (patch.size || patch.styles) && !patch.contours)
        patch = { ...patch, ...fitCurves({ ...i, ...patch }, i.contours) }
      s.patch(i.id, patch, label, k ? i.id + '-' + k : '')
    }
  }
  const pixels = usePixels({
    w,
    brush,
    radius,
    active: tool === 'pixels',
    healing: tool === 'heal',
    color,
    paint,
    done: () => select('move'),
    open: () => select('pixels'),
    adjust: () => {
      select('move')
      show('Adjust')
      hide(false)
      panel(true)
    },
  })
  const vector = useVector({ w, v, tool, pick: select, type: editText, color, paint })
  const pictured = d.items.find((a) => a.type === 'image' && !a.hidden)
  const fonts = useFontVersion()
  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => {
      if (alive) busy(true)
    }, 140)
    w.media
      .ready(d)
      .then(() => {
        if (alive) refresh()
      })
      .catch((e) => alive && s.tell(errorText(e)))
      .finally(() => {
        clearTimeout(timer)
        if (alive) busy(false)
      })
    return () => {
      clearTimeout(timer)
      alive = false
    }
  }, [d.sources, fonts, allItems(d.items).flatMap(looksOf).map((a) => a.font + '-' + a.weight + '-' + a.italic).join('/')])
  useEffect(() => {
    stamp(undefined)
    panelBody.current?.scrollTo(0, 0)
    if (grade) show('Adjust')
    else if (isText || i?.type === 'shape' || i?.type === 'path') show('Properties')
  }, [i?.id])
  useEffect(() => {
    v.show()
  }, [d.width, d.height])
  const preview = useMemo(() => {
    const factor = Math.min(window.devicePixelRatio || 1, 2)
    const z = Math.max(0.005, Math.min(v.view.zoom * factor, Math.sqrt(6e6 / (d.width * d.height)), 2))
    return { width: Math.max(1, Math.round(d.width * z)), height: Math.max(1, Math.round(d.height * z)) }
  }, [v.view.zoom, d.width, d.height])
  const [proofing, preflight] = useState<Proofing>('off'),
    proof = useProof(w, compare ? 'off' : proofing)
  const cache = useRef<unknown[]>([])
  const before =
    compare && pictured
      ? [{ ...pictured, hidden: false, opacity: 1, blend: 'source-over' } as Item]
      : undefined
  const sharp = useDetail({ w, v, preview: preview.width / d.width, stamp: success, original: before, finish: proof })
  function render(ctx: Ctx, view: View) {
    const key = [d, preview, success, compare, pictured]
    if (!key.every((v, k) => cache.current[k] === v)) {
      // Only the document changed, so the picture on screen can be built upon.
      const partial = !compare && [1, 2, 3].every((k) => cache.current[k] === key[k])
      cache.current = key
      const c = w.paint.render(d, {
        ...preview,
        target: current.current,
        preview: true,
        partial,
        ...(before ? { items: before, plain: true } : {}),
      })
      current.current = c
    }
    ctx.save()
    if (d.background === 'transparent') {
      const x = canvas(20, 20),
        t = draw(x)
      t.fillStyle = '#2e3034'
      t.fillRect(0, 0, 20, 20)
      t.fillStyle = '#373a3f'
      t.fillRect(0, 0, 10, 10)
      t.fillRect(10, 10, 10, 10)
      const pattern = ctx.createPattern(x, 'repeat')!
      pattern.setTransform(new DOMMatrix().scale(1 / view.zoom))
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, d.width, d.height)
    }
    ctx.imageSmoothingEnabled = view.zoom < 2
    sharp.paint(ctx, () => ctx.drawImage(proof.show(current.current, cache.current), 0, 0, d.width, d.height))
    ctx.restore()
  }
  function select(t: Tool) {
    trimFrom(undefined)
    if (t === 'crop') {
      box(startCrop(d))
      extend(false)
      aspect('Free')
    }
    if (isBrush(t) && t !== 'brush' && (!i || i.locked || (i.type === 'adjust' && t !== 'mask'))) {
      const candidate = d.items.findLast((q) => !q.locked && !q.hidden && q.type !== 'adjust')
      if (candidate) s.select(candidate.id)
      else s.tell('Unlock or add a layer to edit it.')
    }
    mode(t)
    key(false)
    panel(false)
    if (isBrush(t) || t === 'bucket' || t === 'pen' || t === 'anchors' || t === 'pixels' || t === 'heal')
      show('Properties')
  }
  function putText(p?: Point) {
    w.add([titleLayer(w.d, p)], 'Add text')
    select('move')
    show('Properties')
    editText()
  }
  /** Words for the top and bottom, with the first ready to type over. */
  function addMeme() {
    const words = memeWords(w.d)
    w.add(words, 'Add meme text')
    s.select(words[0].id)
    select('move')
    editText()
  }
  function editText() {
    panel(true)
    hide(false)
    show('Properties')
    // Wait out the click that added the text. Anyone already typing in a field by then keeps it.
    const before = document.activeElement
    window.setTimeout(() => {
      const now = document.activeElement
      if (now !== before && now?.matches('input, textarea, select')) return
      const t = panelBody.current?.querySelector('textarea')
      t?.focus()
      t?.select()
    }, 50)
  }
  function addAdjustment() {
    const { width, height } = d
    const a = item('adjust', 'Color adjustment', {
      w: width,
      h: height,
      x: width / 2,
      y: height / 2,
      grade: {},
    })
    w.add([a], 'Adjustment layer')
    select('move')
    show('Adjust')
    panel(true)
    hide(false)
  }
  function createShape(b?: Box) {
    const n = Math.min(d.width, d.height)
    const q =
      b && b.w > 3 && b.h > 3
        ? b
        : {
            x: (b?.x ?? d.width / 2) - n * 0.19,
            y: (b?.y ?? d.height / 2) - n * 0.15,
            w: n * 0.38,
            h: n * 0.3,
          }
    w.add(
      [
        item('shape', shapeLabel, {
          shape,
          x: q.x + q.w / 2,
          y: q.y + q.h / 2,
          w: q.w,
          h: q.h,
          color,
          strokeColor: shape === 'line' || shape === 'arrow' ? color : second,
          outline: shape === 'line' || shape === 'arrow' ? 5 : 0,
        }),
      ],
      'Add shape',
    )
    select('move')
  }
  /** One step for the most common wish: the subject alone, with the background still there to bring back. */
  function removeBackground() {
    const layer = i
    if (layer?.type !== 'image' || layer.locked) {
      s.tell('Select an unlocked image.')
      return
    }
    void patiently(w, 'Removing the background', async (say, signal) => {
      const found = selectedArea(d, await findSubject(w, layer, say, signal))
      const fine = found && (await refineHair(w, found, hairReach(found, 0), layer, say, signal))
      signal.throwIfAborted()
      if (w.d !== d || w.record?.id !== layer.id) throw Error('The project changed. Please try that again.')
      if (!fine) return
      s.begin()
      try {
        await applySelection(w, fine, 'copy', color, say, signal)
        s.patch(layer.id, { hidden: true }, 'Remove background')
      } finally {
        s.end()
      }
    })
  }
  function trim() {
    void s.task('Finding visible pixels…', async () => {
      await w.media.ready(d)
      if (d !== w.d) throw Error('The image changed. Try Trim again.')
      const image = w.paint.render(d)
      const ctx = draw(image)
      const edges = visibleBounds(d.width, d.height, (y, n) => ctx.getImageData(0, y, d.width, n).data)
      if (!edges) throw Error('Show a layer with visible pixels before trimming.')
      if (edges.w === d.width && edges.h === d.height) throw Error('There are no transparent edges to trim.')
      select('crop')
      trimFrom({ doc: d, edges })
      box(edges)
      v.show()
    })
  }
  function applyCrop() {
    if (trimmed && trimmed.doc !== w.d) {
      s.tell('The image changed. Try Trim again.')
      return
    }
    if (beyond(d, crop)) {
      void patiently(w, 'Continuing the picture', async (say, signal) => {
        await extendPicture(w, crop, say, signal)
        select('move')
        v.show()
      })
      return
    }
    try {
      s.edit(cropDoc(d, crop), 'Crop canvas')
      select('move')
      v.show()
    } catch (e) {
      s.tell(errorText(e))
    }
  }
  const pixelAt = (p: Point) => {
    const c = current.current
    return [(p.x / d.width) * c.width, (p.y / d.height) * c.height] as const
  }
  const pickColor = (p: Point) => sample(current.current, ...pixelAt(p))
  /** Take a color for the brush, unless the canvas is empty there. */
  function borrow(p: Point) {
    const [x, y] = pixelAt(p),
      c = current.current
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) return
    if (draw(c).getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3]) paint(pickColor(p))
  }
  function brushStart(p: StagePoint): Gesture | true {
    let target = i
    // Alt, or a pen's side button, borrows the eyedropper.
    if (tool === 'brush' && (p.event.altKey || p.event.button === 2)) {
      borrow(p)
      return { move: borrow }
    }
    // With nothing selected, carry on with the paint layer on top.
    const top = d.items.at(-1)
    if (tool === 'brush' && !i && top?.type === 'draw' && !top.locked && !top.hidden) {
      target = top
      s.select(top.id)
    } else if (tool === 'brush' && (!i || i.locked || (i.type !== 'draw' && i.type !== 'image'))) {
      target = paintLayer(d)
      w.add([target], 'New paint layer')
    }
    if (!target || target.locked || (target.type === 'adjust' && tool !== 'mask')) {
      s.tell('Unlock or select a layer first.')
      return true
    }
    const layer = target
    const local = (q: StrokePoint): StrokePoint => {
      const a = toLocal(layer, q),
        out: StrokePoint = { x: round(a.x, 2), y: round(a.y, 2) }
      if (q.p !== undefined) out.p = round(q.p, 3)
      if (q.t) {
        const b = toLocal(layer, { x: q.x + Math.cos(q.a || 0), y: q.y + Math.sin(q.a || 0) })
        out.t = round(q.t, 2)
        out.a = round(Math.atan2(b.y - a.y, b.x - a.x), 2)
      }
      return out
    }
    // Speed only stands in for pressure when there is no pen.
    const speed = setup.taper && p.pressure === undefined ? new SpeedPressure(p.screen, p.event.timeStamp) : undefined
    const read = (q: StagePoint): StrokePoint => ({
      x: q.x,
      y: q.y,
      ...(q.pressure !== undefined ? { p: feel(q.pressure, hand.feel) } : speed ? { p: speed.now } : {}),
      ...(setup.style?.tilt && q.lean),
    })
    const first = read(p),
      a = local(first)
    if (tool === 'clone' && (p.event.altKey || !clone)) {
      stamp(a)
      s.tell('Source set. Paint to clone.')
      return true
    }
    if (tool === 'clone' && layer.type !== 'image' && layer.type !== 'draw') {
      s.tell('Rasterize this layer before cloning.')
      return true
    }
    const kind =
      tool === 'mask'
        ? mask === 'Hide'
          ? 'hide'
          : 'show'
        : tool === 'erase' || (tool === 'brush' && p.event.buttons & 32)
          ? 'erase'
          : tool === 'clone'
            ? 'clone'
            : 'paint'
    const stroke: Stroke = {
      id: nano(),
      mode: kind,
      ...strokeOf(setup, layer.scale),
      color,
      points: [a],
      ...(kind === 'clone' && clone ? { offsetX: a.x - clone.x, offsetY: a.y - clone.y } : {}),
    }
    const before = layer.strokes || []
    const record = () =>
      s.patch(
        layer.id,
        {
          strokes: [...before, { ...stroke, points: stroke.points.slice() }],
          ...(tool === 'mask' ? { maskDisabled: false } : {}),
        },
        info[1],
        stroke.id,
      )
    // Shift joins this stroke to the end of the last one with a straight line.
    const joined = p.event.shiftKey && lastEnd.current?.layer === layer.id && lastEnd.current.at
    if (joined) stroke.points = [{ ...joined, ...(a.p === undefined ? {} : { p: a.p }) }, a, { ...a }]
    record()
    const steady = new Steady(first, ((setup.smoothing / 100) ** 1.4 * 120) / p.z)
    const add = (list: StrokePoint[], z: number, all = false) => {
      let added = false
      for (const q of list) {
        const xy = local(q)
        const apart = dist(xy, stroke.points.at(-1)!) * layer.scale
        if (stroke.points.length >= 29990 || (apart * z <= 0.4 && !(all && apart > 0))) continue
        stroke.points.push(xy)
        added = true
      }
      return added
    }
    let far = 0
    return {
      move: (q) => {
        far = Math.max(far, dist(p.screen, q.screen))
        const list = (q.trail || [q]).flatMap((r) => {
          speed?.add(r.screen, r.event.timeStamp)
          return steady.add(read(r))
        })
        if (add(list, q.z)) record()
      },
      end: (q, cancelled) => {
        // A second finger, or a palm the device took back, was never meant to paint.
        const touch = p.event.pointerType === 'touch'
        const brief = far < 24 || q.event.timeStamp - p.event.timeStamp < 250
        if (cancelled && touch && (brief || q.event.type === 'pointercancel')) {
          s.abandon()
          return
        }
        if (add(steady.finish(!!speed && far > brush), q.z, true)) record()
        lastEnd.current = { layer: layer.id, at: stroke.points.at(-1)! }
      },
    }
  }
  function gesture(p: StagePoint): Gesture | true | void {
    const q = { x: round(p.x), y: round(p.y) }
    if (tool === 'pixels' || tool === 'heal') return pixels.begin(p)
    if (tool === 'crop') return changeCrop(p, d, crop, box, ratio, extending)
    if (tool === 'shape') {
      sketch.current = { ...q, w: 0, h: 0 }
      return {
        move: (r) => {
          const dx = r.x - q.x,
            dy = r.y - q.y
          sketch.current = area(
            q,
            r.event.shiftKey ? { x: q.x + dx, y: q.y + (dy < 0 ? -1 : 1) * Math.abs(dx) } : r,
          )
        },
        end: (_, cancelled) => {
          if (!cancelled) createShape(sketch.current)
          sketch.current = undefined
        },
      }
    }
    if (tool === 'pen' || tool === 'anchors') return vector.begin(p)
    if (tool === 'text') {
      const words = layerAt(d.items, p, p.z)
      if (words?.type === 'text' && !words.locked) {
        s.select(words.id)
        select('move')
        editText()
      } else putText(q)
      return true
    }
    if (tool === 'pick') {
      const value = pickColor(p)
      if (keying && i) {
        set({ grade: { ...i.grade, key: value, tolerance: i.grade?.tolerance || 12 } }, 'Sample key')
        select('move')
      } else {
        paint(value)
        s.tell('Sampled ' + value.toUpperCase())
      }
      return true
    }
    if (tool === 'bucket') {
      if (i)
        void s.task(remove ? 'Removing color…' : 'Filling region…', () =>
          flood(w, i, q, color, tolerance, contiguous, remove),
        )
      else s.tell('Select a layer first.')
      return true
    }
    if (isBrush(tool)) return brushStart(p)
  }
  function overlay(c: Ctx, view: View, p?: StagePoint) {
    const z = view.zoom
    if (!d.hideArtboards && d.artboards?.length) {
      c.save()
      c.font = 12 / z + 'px sans-serif'
      c.strokeStyle = c.fillStyle = '#81e8ff'
      c.shadowBlur = 2
      c.shadowColor = '#111'
      c.lineWidth = 1 / z
      c.setLineDash([6 / z, 4 / z])
      for (const a of d.artboards) {
        c.strokeRect(a.x, a.y, a.w, a.h)
        c.fillText(a.name, a.x, a.y - 6 / z)
      }
      c.restore()
    }
    if (tool === 'pixels' || tool === 'heal') pixels.paintOverlay(c, view, p)
    if (tool === 'crop') cropOverlay(c, view, crop, d)
    if (isBrush(tool) && p) {
      c.lineWidth = 1.5 / z
      c.strokeStyle = 'white'
      c.shadowBlur = 2
      c.shadowColor = '#000'
      c.beginPath()
      c.arc(p.x, p.y, brush / 2, 0, Math.PI * 2)
      c.stroke()
      if (clone && tool === 'clone' && i) {
        const a = toWorld(i, clone)
        c.strokeRect(a.x - 5 / z, a.y - 5 / z, 10 / z, 10 / z)
      }
    }
    vector.overlay(c, view, p)
    if (letters && i?.id === letters.id && !i.hidden && typing?.id !== i.id) {
      c.save()
      place(c, i)
      c.fillStyle = accents.photo + '40'
      for (const b of letterBoxes(c, i, letters.from, letters.to)) c.fillRect(b.x, b.y, b.w, b.h)
      c.restore()
    }
    if (sketch.current) {
      const { x, y, w, h } = sketch.current
      c.fillStyle = color + '55'
      c.strokeStyle = '#fff'
      c.lineWidth = 1 / z
      c.fillRect(x, y, w, h)
      c.strokeRect(x, y, w, h)
    }
  }
  function develop() {
    const layer = i?.type === 'image' ? i : pictured
    if (layer) openDeveloper({ layer })
    else w.pick(rawExtensions)
  }
  function wrap() {
    try {
      const { doc, layer } = wrapItems(
        w.d,
        w.movable.map((q) => q.id),
      )
      s.edit(doc, 'Make smart object')
      s.select(layer.id)
      show('Properties')
    } catch (e) {
      s.tell(errorText(e))
    }
  }
  function release() {
    if (!i?.smart) return
    try {
      const { doc, items } = releaseItems(w.d, i)
      s.edit(doc, 'Release smart object')
      s.select(items.map((q) => q.id))
      if (i.effects || i.warp || i.grade || i.maskSource || i.strokes?.length || i.shadow)
        s.tell('Layers released. The object’s own effects, color, warp and mask were left behind.')
    } catch (e) {
      s.tell(errorText(e))
    }
  }
  function swapContents() {
    const layer = i
    if (!layer?.smart) return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = pictureAccept
    input.onchange = () => {
      const file = input.files?.[0]
      if (file)
        void s.task('Reading picture…', async () => {
          const source = await w.media.add(file)
          const now = w.d.items.find((q) => q.id === layer.id)
          if (!now?.smart) throw Error('This smart object is no longer here.')
          s.edit(replaceContents(w.d, now, source), 'Replace contents')
        })
    }
    input.click()
  }
  const add: Command[] = [
    { name: 'Place image…', icon: ImagePlus, run: w.import },
    { name: 'Open camera RAW…', icon: Camera, run: () => w.pick(rawExtensions) },
    { name: 'Text layer', icon: Type, run: () => putText() },
    {
      name: 'Paint layer',
      icon: Brush,
      run: () => {
        w.add([paintLayer(d)])
        select('brush')
      },
    },
    { name: 'Shape layer', icon: Shapes, run: () => createShape() },
    { name: 'Adjustment layer', icon: SlidersHorizontal, run: addAdjustment },
  ]
  const canCut = i?.type === 'image' && !i.locked
  const canWarp = !!i && !i.locked && ['image', 'text', 'shape', 'path', 'smart'].includes(i.type)
  const extra: Command[] = [
    {
      name: 'Remove background',
      icon: UserRound,
      disabled: !canCut,
      hint: 'Puts the subject on its own layer. The original stays underneath, hidden.',
      run: removeBackground,
    },
    {
      name: 'Add meme text',
      icon: Type,
      hint: 'Big outlined words at the top and bottom',
      run: addMeme,
    },
    { name: 'Develop photo', icon: Camera, keys: 'Shift D', run: develop },
    {
      name: 'Cut out subject',
      keys: 'Shift M',
      icon: ScanLine,
      disabled: !canCut,
      run: () => w.show('cutout'),
    },
    { name: 'Warp & liquify', keys: 'W', icon: Spline, disabled: !canWarp, run: () => w.show('warp') },
    {
      name: 'Make smart object',
      icon: Package,
      disabled: !canWrap(w.selected),
      hint: 'Resize, warp and recolor as often as you like without losing quality',
      run: wrap,
    },
    ...(i?.smart
      ? [
          { name: 'Edit contents', icon: PackageOpen, run: () => w.open?.(i) },
          { name: 'Release smart object', icon: Layers2, disabled: i.locked, run: release },
        ]
      : []),
    {
      name: 'Copy effects',
      icon: Sparkles,
      disabled: !i?.effects,
      run: () => {
        w.effects = i?.effects
        s.tell('Effects copied. Select other layers and choose Paste effects.')
      },
    },
    {
      name: 'Paste effects',
      icon: Sparkles,
      disabled: !w.effects || !w.enabled,
      run: () => w.patch({ effects: w.effects }, 'Paste effects'),
    },
    {
      name: 'Clip to layer below',
      active: i?.clipBelow,
      disabled: !i || d.items.indexOf(i) === 0 || grade,
      icon: Layers2,
      run: () => set({ clipBelow: !i?.clipBelow }, 'Clipping mask'),
    },
    {
      name: 'Rasterize / merge selected',
      disabled: !w.enabled || w.movable.some((a) => a.type === 'adjust'),
      icon: Blend,
      run: () => void s.task('Merging…', () => flatten(w)),
    },
    {
      name: 'Flatten visible image',
      disabled: !d.items.length,
      icon: Layers2,
      run: () => void s.task('Flattening…', () => flatten(w, true)),
    },
    { name: 'Rotate canvas left', icon: RotateCcw, run: () => s.edit(rotateDoc(d, true), 'Rotate canvas') },
    { name: 'Rotate canvas right', icon: RotateCw, run: () => s.edit(rotateDoc(d), 'Rotate canvas') },
    {
      name: proofing === 'off' ? 'Preview print colors' : 'Stop previewing print colors',
      run: () => preflight(proofing === 'off' ? 'colors' : 'off'),
    },
    {
      name: 'Trim transparent edges',
      icon: Crop,
      run: trim,
    },
    {
      name: 'Fit canvas to layers',
      icon: Frame,
      disabled: !d.items.length,
      run: () =>
        void s.task('Fitting…', async () =>
          s.edit(cropDoc(d, enclose(d.items.filter((a) => a.type !== 'adjust').map(drawnBounds))), 'Fit canvas'),
        ),
    },
    {
      name: 'Open PSD as one layer',
      icon: Image,
      run: () => {
        sourceSize(true)
        w.pick('.psd')
      },
    },
  ]
  useTools(w, {
    brush: (b) => {
      choose(b.id)
      retune(b)
      select('brush')
    },
    cover: async () => {
      await w.media.ready(d)
      const scale = Math.min(1, 640 / d.width, 448 / d.height)
      return w.paint.render(d, { width: Math.max(1, d.width * scale), height: Math.max(1, d.height * scale) })
    },
    locate: ({ point }) => {
      if (point)
        v.camera({
          zoom: v.view.zoom,
          x: v.size.width / 2 - point.x * v.view.zoom,
          y: v.size.height / 2 - point.y * v.view.zoom,
        })
    },
    commands: [
      ...choices.map(([id, name, keys, icon]) => ({
        name,
        keys,
        group: 'Tools',
        icon,
        run: () => select(id),
      })),
      ...[...add, ...extra].map((c) => ({ ...c, group: 'Layers' })),
      ...vector.commands.map((c) => ({ ...c, group: 'Paths' })),
      ...pixels.commands.map((c) => ({ ...c, group: 'Selection' })),
      ...editCommands(w),
    ],
    accept: anyFile,
    bring: async (files, at) => {
      try {
        if (files.some(isRaw)) {
          if (files.length > 1) throw Error('Camera RAW photos open one at a time. Drop in just one.')
          openDeveloper({ file: files[0], position: at })
          return
        }
        // Layered and vector files each arrive as their own group.
        const whole = files.filter((f) => /\.(psd|svg)$/i.test(f.name)),
          pictures = files.filter((f) => !whole.includes(f))
        for (const f of whole) await addPictures(w, [f], at, unscaled && /\.psd$/i.test(f.name))
        if (pictures.length) await addPictures(w, pictures, at)
      } finally {
        sourceSize(false)
      }
      select('move')
    },
    transferred: (data) => {
      if (data.design === 'meme' && w.d.items.length) addMeme()
    },
    export: () => <ImageOutput w={w} />,
    send: () => <ImageOutput w={w} send />,
  })
  useHotkeys((k, e) => {
    if (k === 'escape' && w.abort) {
      w.abort.abort()
      return true
    }
    if (vector.key(k, e)) return true
    if (pixels.keys(k)) return true
    if (k === 'escape' && tool !== 'move') {
      select('move')
      return true
    }
    if (k === 'enter' && tool === 'crop') {
      applyCrop()
      return true
    }
    if (k === 'shift+d') {
      develop()
      return true
    }
    if (k === 'shift+m') {
      if (canCut) w.show('cutout')
      else s.tell('Select an unlocked image.')
      return true
    }
    if (k === 'w') {
      if (canWarp) w.show('warp')
      else s.tell('Select an unlocked image, text or shape.')
      return true
    }
    if (k === 'mod+0') {
      v.show()
      return true
    }
    if (k === 'mod+1') {
      v.zoom(1)
      return true
    }
    if (k === 'mod+=' || k === 'mod+-') {
      v.zoom(v.view.zoom * (k === 'mod+-' ? 0.8 : 1.25))
      return true
    }
    if (k === 'mod+shift+n') {
      w.add([paintLayer(d)])
      return true
    }
    if ((isBrush(tool) || tool === 'heal') && (k === '[' || k === ']')) {
      radius(clamp(brush * (k === '[' ? 0.83 : 1.2), 1, 2000))
      return true
    }
    // Number keys set the opacity: 4 is 40%, 0 is 100%.
    if (isBrush(tool) && /^[0-9]$/.test(k)) {
      tuneBrush({ opacity: (+k || 10) * 10 })
      return true
    }
    const t = choices.find((c) => c[2].toLowerCase() === k)
    if (t) {
      select(t[0])
      return true
    }
    return editKey(w, k, e)
  })
  const isMask =
    i?.maskSource || i?.strokes?.some((b) => b.mode === 'hide' || b.mode === 'show') || i?.maskInverted
  const chooseTab = (t: Tab) => {
    if (t === 'Adjust' && !i) {
      addAdjustment()
      return
    }
    show(t)
  }
  const prop = i && { i, set }
  const brushUI = isBrush(tool) && (
    <Group title={info[1]} always>
      {tool === 'mask' && (
        <Tabs label="Mask action" options={['Hide', 'Reveal']} value={mask} set={maskMode} />
      )}
      {tool === 'clone' && (
        <button className="s-chip" onClick={() => stamp(undefined)}>
          {clone ? 'Set another source' : 'Click a source on the image'}
        </button>
      )}
      <BrushPanel
        setup={setup}
        set={tuneBrush}
        picked={picked}
        pick={(b) => {
          choose(b.id)
          retune(b)
        }}
        tell={s.tell}
      />
      {tool === 'brush' && <Color label="Paint" value={color} set={paint} />}
      {tool === 'mask' && (
        <Help>Paint to hide or reveal part of a layer. The original pixels stay available.</Help>
      )}
      {tool === 'clone' && <Help>Alt-click to choose a source, then paint elsewhere to copy pixels.</Help>}
    </Group>
  )

  return (
    <WideColors value={!!d.gamut}>
    <div className={cx('s-editor photo-editor', hidden && 'inspector-hidden', open && 'inspector-open')}>
      {developer && (
        <Suspense fallback={null}>
          <Develop
            w={w}
            origin={developer}
            close={() => {
              openDeveloper(undefined)
              select('move')
            }}
          />
        </Suspense>
      )}
      <div className="s-context">
        <div className={cx('s-context-scroll', tool === 'crop' && 'photo-crop')}>
          <span className="s-tool-name">{info[1]}</span>
          <i />
          {tool === 'pixels' || tool === 'heal' ? (
            pixels.context
          ) : tool === 'crop' ? (
            <CropOptions
              value={ratio}
              set={(k) => {
                trimFrom(undefined)
                aspect(k)
                box(startCrop(d, k))
              }}
              box={crop}
              trim={trim}
              preview={trimmed?.doc === d ? trimmed.edges : undefined}
              extend={extending}
              setExtend={(on) => {
                trimFrom(undefined)
                extend(on)
                if (!on) {
                  box(startCrop(d, ratio))
                  v.show()
                  return
                }
                // Leave room around the picture to drag into.
                const { width, height } = v.size
                const zoom = Math.min(width / d.width, height / d.height) * 0.6
                v.camera({ zoom, x: (width - d.width * zoom) / 2, y: (height - d.height * zoom) / 2 })
                s.tell('Drag an edge outward. Forma continues the picture into the new space.')
              }}
              grows={beyond(d, crop)}
              apply={applyCrop}
              exit={() => select('move')}
            />
          ) : tool === 'shape' ? (
            <>
              <Select label="Shape" value={shape} set={geometry} values={shapes} hide />
              <Color label="Shape fill" compact value={color} set={paint} />
              <Color label="Second color" compact value={second} set={background} />
              <button className="s-chip" onClick={() => createShape()}>
                <Plus size={14} /> Add
              </button>
            </>
          ) : vector.context ? (
            vector.context
          ) : isBrush(tool) ? (
            <>
              <Num label="Size" value={brush} unit="px" min={1} max={2000} set={radius} />
              <Num
                label="Opacity"
                unit="%"
                min={1}
                max={100}
                value={setup.opacity}
                set={(opacity) => tuneBrush({ opacity })}
              />
              <Num
                label="Smoothing"
                unit="%"
                min={0}
                max={100}
                value={setup.smoothing}
                set={(smoothing) => tuneBrush({ smoothing })}
              />
              {tool === 'mask' ? (
                <Tabs label="Mask action" options={['Hide', 'Reveal']} value={mask} set={maskMode} />
              ) : tool === 'clone' ? (
                <button className="s-chip" onClick={() => stamp(undefined)}>
                  {!clone ? 'Click to set source' : 'Alt-click to reset'}
                </button>
              ) : (
                <Color compact label="Paint color" value={color} set={paint} />
              )}
            </>
          ) : tool === 'text' ? (
            <button className="s-chip" onClick={() => putText()}>
              <Plus size={14} /> Add text
            </button>
          ) : tool === 'bucket' ? (
            <>
              <Color compact label="Fill color" value={color} set={paint} />
              <Num label="Tolerance" unit="%" value={tolerance} set={threshold} min={0} max={100} />
              <button className="s-chip" aria-pressed={contiguous} onClick={() => connect(!contiguous)}>
                Contiguous
              </button>
              <button className="s-chip" aria-pressed={remove} onClick={() => cut(!remove)}>
                Remove color
              </button>
            </>
          ) : tool === 'pick' ? (
            <>
              <Color label={keying ? 'Key' : 'Sample'} value={color} set={paint} />
              <span>Click a pixel</span>
            </>
          ) : (
            <>
              <IconButton label="Place image" icon={ImagePlus} run={w.import}>
                Place
              </IconButton>
              <IconButton label="Develop photo" icon={Camera} active={!!i?.develop} run={develop}>
                Develop
              </IconButton>
              <IconButton label="Add adjustment layer" icon={SlidersHorizontal} run={addAdjustment}>
                Adjust
              </IconButton>
              <IconButton
                label="Cut out subject"
                disabled={!canCut}
                icon={ScanLine}
                run={() => w.show('cutout')}
              >
                Cutout
              </IconButton>
              <IconButton
                label="Warp & liquify"
                active={!!i?.warp}
                disabled={!canWarp}
                icon={Spline}
                run={() => w.show('warp')}
              >
                Warp
              </IconButton>
              <IconButton label="Resize canvas" icon={Maximize2} run={() => w.show('resize')}>
                Resize
              </IconButton>
              <Popup label="Image actions" commands={extra}>
                Image <ChevronDown size={13} />
              </Popup>
            </>
          )}
        </div>
        <div className="s-strip">
          <IconButton
            icon={SplitSquareHorizontal}
            label="Show original image"
            active={compare}
            disabled={!pictured}
            run={() => original(!compare)}
          >
            <span className="s-optional">Compare</span>
          </IconButton>
          <IconButton
            label="Toggle properties and layers"
            icon={PanelRight}
            run={() => {
              if (matchMedia('(max-width: 860px)').matches) panel(!open)
              else hide(!hidden)
            }}
          />
        </div>
      </div>
      <div className="s-main">
        <div className="s-rail">
          {choices.map(([id, name, k, Icon], index) => (
            <div key={id}>
              {[5, 11].includes(index) && <hr />}
              <IconButton
                label={name + '  ' + k}
                icon={Icon}
                size={18}
                active={tool === id}
                run={() => select(id)}
              />
            </div>
          ))}
          <hr />
          <Color compact label="Foreground color" value={color} set={paint} />
        </div>
        <div className="s-center">
          <Stage
            label="Photo canvas"
            s={s}
            v={v}
            items={d.items}
            tool={tool}
            accent={tone(accents.photo)}
            paint={render}
            overlay={overlay}
            wide={d.gamut === 'display-p3' && deepReady()}
            noSelection={compare}
            start={gesture}
            fingers={isBrush(tool) ? hand.fingers : undefined}
            taps
            sideButton={tool === 'brush'}
            change={(items, label, group) =>
              s.edit(
                (d) =>
                  replaceItems(
                    d,
                    items.map((n) => {
                      // A narrower text box needs more lines, so keep them all in view.
                      const old = n.type === 'text' ? d.items.find((q) => q.id === n.id) : undefined
                      return old && old.w !== n.w ? { ...n, ...fitText(n, d, undefined, old) } : n
                    }),
                  ),
                label,
                group,
              )
            }
            typing={pressText}
            dbl={(p, t) => {
              if (tool !== 'move') return
              const field = typingField()
              if (t?.type === 'text' && field && typing?.id === t.id && typesInPlace(t)) {
                // Already typing here, so pick the word.
                const text = t.text || '',
                  at = letterAt(rows(t), toLocal(t, p))
                const before = /[^\s]*$/.exec(text.slice(0, at))![0].length,
                  after = /^[^\s]*/.exec(text.slice(at))![0].length
                pickLetters(field, at - before, at + after)
              } else if (t?.type === 'text') {
                s.select(t.id)
                editText()
              } else if (t?.smart) w.open?.(t)
              else if (t && isVector(t)) {
                s.select(t.id)
                select('anchors')
              }
            }}
            onDrop={(p, data) => {
              if (data.files.length) void w.bring([...data.files], d.items.length ? p : undefined)
            }}
            cursor={
              tool === 'text' ? 'text' : tool === 'move' ? undefined : tool === 'pan' ? 'grab' : 'crosshair'
            }
          />
          {typing && i?.id === typing.id && <TypeCaret i={i} at={typing} view={v.view} />}
          {!d.items.length && tool === 'move' && (
            <div className="s-empty-stage">
              <button className="s-secondary" onClick={w.import}>
                <ImagePlus size={17} /> Drop or place an image
              </button>
            </div>
          )}
          {pixels.quick}
          {loading && <span className="s-note">Loading artwork…</span>}
          {compare && (
            <button className="s-note" onClick={() => original(false)}>
              Original · Return to edit
            </button>
          )}
          <div className="s-status">
            <span>
              {d.width} × {d.height} <span className="s-optional">px · RGB{d.depth ? ' · 16-bit' : ''}{d.gamut ? ' · P3' : ''}{proofing !== 'off' ? ' · Print preview' : ''}</span>
            </span>
            <span className="grow" />
            <ZoomControls v={v} />
          </div>
        </div>
        {open && <button className="s-dismiss" aria-label="Close inspector" onClick={() => panel(false)} />}
        <div className="s-inspector">
          <DockEdge />
          <div className="s-section-tabs">
            <Tabs value={tab} options={['Properties', 'Adjust']} set={chooseTab} />
            <IconButton
              label="Close panels"
              icon={PanelRightClose}
              run={() => {
                panel(false)
                if (!matchMedia('(max-width: 860px)').matches) hide(true)
              }}
              size={15}
            />
          </div>
          <div ref={panelBody} className="s-scroll">
            {tab === 'Adjust' ? (
              <>
                <Scopes frame={() => ({ source: current.current, stamp: cache.current })} />
                {i && !i.locked ? (
                  <Grading
                    {...prop!}
                    w={w}
                    pick={() => {
                      select('pick')
                      key(true)
                      panel(false)
                    }}
                  />
                ) : (
                  <div className="s-pad">
                    <Help>{i ? 'This layer is locked.' : 'Select a layer to edit its color.'}</Help>
                    <button className="s-chip" onClick={addAdjustment}>
                      <Plus size={15} /> Adjustment layer
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                {vector.status}
                {brushUI}
                {isBrush(tool) && <PenPanel hand={hand} set={holdPen} />}
                {(tool === 'pixels' || tool === 'heal') && pixels.properties}
                {tool === 'bucket' && (
                  <Group title="Color selection" always>
                    <Color label="Fill color" value={color} set={paint} />
                    <Slider label="Tolerance" value={tolerance} set={threshold} />
                    <Help>
                      Click a region to {remove ? 'remove' : 'fill'} matching pixels. This rasterizes the
                      selected layer. Undo restores the original.
                    </Help>
                  </Group>
                )}
                {isMask && i && (
                  <Group
                    title="Layer mask"
                    trail={
                      <div className="s-strip">
                        <IconButton
                          icon={i.maskDisabled ? EyeOff : Eye}
                          label="Toggle mask"
                          size={14}
                          run={() => set({ maskDisabled: !i.maskDisabled }, 'Mask visibility')}
                        />
                        <IconButton
                          label="Remove mask"
                          icon={Trash2}
                          size={14}
                          run={() =>
                            set(
                              {
                                strokes: i.strokes?.filter((b) => b.mode !== 'hide' && b.mode !== 'show'),
                                maskInverted: false,
                                maskDisabled: false,
                                maskSource: undefined,
                                cutout: undefined,
                                maskFeather: 0,
                                maskDensity: 1,
                              },
                              'Remove mask',
                            )
                          }
                        />
                      </div>
                    }
                  >
                    <Slider
                      label="Mask density"
                      value={(i.maskDensity ?? 1) * 100}
                      unit="%"
                      set={(n) => set({ maskDensity: n / 100 }, 'Mask density', 'density')}
                      reset={100}
                    />
                    <Slider
                      label="Feather"
                      value={i.maskFeather || 0}
                      unit="px"
                      max={256}
                      set={(maskFeather) => set({ maskFeather }, 'Feather mask', 'feather')}
                      reset={0}
                    />
                    <div className="s-grid2">
                      <button className="s-chip" onClick={() => select('mask')}>
                        Edit mask
                      </button>
                      <button
                        className="s-chip"
                        aria-pressed={i.maskInverted}
                        onClick={() => set({ maskInverted: !i.maskInverted }, 'Invert mask')}
                      >
                        Invert
                      </button>
                    </div>
                  </Group>
                )}
                {selection.length > 1 ? (
                  <>
                    {vector.many}
                    <Selection w={w} />
                  </>
                ) : i && prop ? (
                  i.locked ? (
                    <div className="s-pad">
                      <Help>“{i.name}” is locked.</Help>
                      <button className="s-secondary" onClick={() => set({ locked: false }, 'Unlock layer')}>
                        <Lock size={14} /> Unlock layer
                      </button>
                    </div>
                  ) : (
                    <>
                      <LinkedNote w={w} />
                      {isText && (
                        <>
                          <TypeTools {...prop} range={markLetters} picture={onPicture} />
                          {vector.text}
                        </>
                      )}
                      {(i.type === 'shape' || i.type === 'path') && (
                        <>
                          <ShapeTools {...prop} />
                          {vector.properties}
                        </>
                      )}
                      {grade ? (
                        <Group title="Adjustment layer" always>
                          <Help>Applies to all visible layers below. Paint a mask to limit the effect.</Help>
                          <button className="s-chip" onClick={() => show('Adjust')}>
                            Adjust color
                          </button>
                        </Group>
                      ) : (
                        <>
                          {i.develop && (
                            <div className="s-strip s-pad">
                              <button className="s-chip grow" onClick={develop}>
                                <Camera size={15} />
                                Edit {i.develop.linear ? '16-bit master' : 'development'}
                              </button>
                            </div>
                          )}
                          {i.warp && (
                            <div className="s-strip s-pad">
                              <button className="s-chip grow" onClick={() => w.show('warp')}>
                                <Spline size={15} />
                                Edit warp
                              </button>
                              <IconButton
                                label="Remove warp"
                                icon={Trash2}
                                run={() => set({ warp: undefined }, 'Remove warp')}
                              />
                            </div>
                          )}
                          {i.smart && (
                            <Group title="Smart object" always>
                              <div className="s-grid2">
                                <button className="s-chip" onClick={() => w.open?.(i)}>
                                  <PackageOpen size={14} /> Edit contents
                                </button>
                                <button className="s-chip" onClick={swapContents}>
                                  <Replace size={14} /> Replace…
                                </button>
                              </div>
                              {sharing(d, i) > 1 && (
                                <button
                                  className="s-chip"
                                  onClick={() =>
                                    set({ smart: { ...i.smart!, id: nano() } }, 'Make independent copy')
                                  }
                                >
                                  Make this copy independent
                                </button>
                              )}
                              <Help>
                                {i.smart.items.length} {i.smart.items.length === 1 ? 'layer' : 'layers'} inside,
                                kept at full quality.
                                {sharing(d, i) > 1
                                  ? ' ' + sharing(d, i) + ' copies share them, so an edit changes every copy.'
                                  : ' Duplicates share the same contents.'}
                              </Help>
                            </Group>
                          )}
                          <Transform {...prop} doc={d} align={w} initial={!isText} />
                          <Appearance {...prop} composite={false} initial={false} />
                          <LayerEffects key={i.id} {...prop} />
                        </>
                      )}
                      {source && (
                        <Group title="Source" initial={false}>
                          <Help>
                            {source.name} · {source.width} × {source.height}
                          </Help>
                          <Select
                            label="Fit"
                            value={i.fit || 'stretch'}
                            values={['stretch', 'contain', 'cover'] as const}
                            set={(fit) => set({ fit }, 'Image fit')}
                          />
                          <button
                            className="s-chip"
                            onClick={() =>
                              set({ w: source.width, h: source.height, scale: 1 }, 'Actual size')
                            }
                          >
                            Actual size
                          </button>
                        </Group>
                      )}
                    </>
                  )
                ) : (
                  <Group title="Canvas" always>
                    <button className="s-chip" onClick={() => w.show('resize')}>
                      {d.width} × {d.height} px <Maximize2 size={13} />
                    </button>
                    <Color
                      label="Background"
                      value={d.background === 'transparent' ? '#ffffff' : d.background}
                      set={(background) => s.update({ background }, 'Background', 'background')}
                    />
                    <button
                      className="s-chip"
                      aria-pressed={d.background === 'transparent'}
                      onClick={() =>
                        s.update(
                          { background: d.background === 'transparent' ? '#ffffff' : 'transparent' },
                          'Transparency',
                        )
                      }
                    >
                      Transparent background
                    </button>
                    <Help>Select an object on the canvas or choose a layer to see its controls.</Help>
                  </Group>
                )}
                {!i && (
                  <Group title="Colors" initial={!!d.depth}>
                    <ColorDepth w={w} />
                  </Group>
                )}
                {!i && (
                  <Group title="Print colors" initial={false}>
                    <PrintColorsPanel w={w} proofing={proofing} show={preflight} />
                  </Group>
                )}
              </>
            )}
          </div>
          <Layers w={w} extra={extra} add={add} focus={(q) => v.show(bounds(q))} />
        </div>
      </div>
    </div>
    </WideColors>
  )
}
