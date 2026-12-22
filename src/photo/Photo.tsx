import { DockEdge } from '../suite/Dock'
import { lazy, Suspense, useState, useRef, useEffect, useMemo, useReducer } from 'react'
import { useVector } from '../vector/Edit'
import { isVector, fitCurves } from '../vector/shapes'
import { usePixels } from './Selection'
import { useDetail } from './useDetail'
import {
  Camera,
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
import { useDoc } from '../suite/session'
import { anyFile } from '../fileKinds'
import { pictureAccept, canvas, draw, sample } from '../suite/media'
import { type Ctx } from '../suite/render'
import { LayerEffects } from './Effects'
import { canWrap, releaseItems, replaceContents, sharing, wrapItems } from './smart'
import { type Box, type View, area, bounds, drawnBounds, enclose, dist, toLocal, toWorld } from '../suite/geometry'
import { type Gesture, type StagePoint, Stage, useViewport, ZoomControls } from '../suite/Stage'
import {
  type Command,
  IconButton,
  Select,
  Slider,
  Color,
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
  ShapeTools,
  Appearance,
  Selection,
  Grading,
} from '../suite/Inspector'
import { Scopes } from '../suite/ColorTools'
import { ImageOutput } from '../suite/ImageOutput'
import { Layers } from '../suite/Layers'
import { visibleBounds } from './trim'
import { startCrop, CropOptions, cropOverlay, changeCrop, type Ratio } from './Crop'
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
  ['heal', 'Spot repair', 'R', Bandage],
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
const brushPresets = [
  ['Ink', 8, 0, 100],
  ['Soft', 100, 80, 60],
  ['Airbrush', 240, 100, 24],
  ['Marker', 34, 0, 50],
  ['Pencil', 3, 8, 90],
] as const
export default function Photo({ w }: WorkProps) {
  const { s } = w
  const { doc: d, selection } = useDoc(s)
  const i = w.record
  const v = useViewport(d.width, d.height, 50)
  const [tool, mode] = useState<Tool>('move'),
    [tab, show] = useState<Tab>(i?.type === 'adjust' ? 'Adjust' : 'Properties')
  const [open, panel] = useState(false),
    [hidden, hide] = useState(false)
  const [color, paint] = useState('#ffa071'),
    [second, background] = useState('#342752'),
    [shape, geometry] = useState<(typeof shapes)[number]>('box')
  const [brush, radius] = useState(42),
    [softness, soft] = useState(20),
    [opacity, fade] = useState(100),
    [mask, maskMode] = useState<'Hide' | 'Reveal'>('Hide')
  const [clone, stamp] = useState<Point>()
  const [tolerance, threshold] = useState(23),
    [contiguous, connect] = useState(true),
    [remove, cut] = useState(false)
  const [compare, original] = useState(false),
    [keying, key] = useState(false)
  const [trimmed, trimFrom] = useState<{ doc: typeof d; edges: Box }>()
  const [crop, box] = useState<Box>(() => startCrop(d)),
    [ratio, aspect] = useState<Ratio>('Free')
  const [success, refresh] = useReducer((n) => n + 1, 0)
  const sketch = useRef<Box | undefined>(undefined)
  const current = useRef<HTMLCanvasElement>(canvas())
  const [loading, busy] = useState(false)
  const panelBody = useRef<HTMLDivElement>(null)
  const source = d.sources.find((q) => q.id === i?.source)
  const isText = i?.type === 'text'
  const grade = i?.type === 'adjust'
  const [developer, openDeveloper] = useState<OpenSource>()
  const [unscaled, sourceSize] = useState(false)
  const shapeLabel = shape[0].toUpperCase() + shape.slice(1)
  const info = choices.find((c) => c[0] === tool)!
  const set: Update = (patch, label = 'Edit layer', k = '') => {
    if (i) {
      if (i.lettering && i.contours && patch.size && !patch.contours)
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
  }, [d.sources, fonts, allItems(d.items).map((a) => a.font + '-' + a.weight + '-' + a.italic).join('/')])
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
  const cache = useRef<unknown[]>([])
  const before =
    compare && pictured
      ? [{ ...pictured, hidden: false, opacity: 1, blend: 'source-over' } as Item]
      : undefined
  const sharp = useDetail({ w, v, preview: preview.width / d.width, stamp: success, original: before })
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
    sharp.paint(ctx, () => ctx.drawImage(current.current, 0, 0, d.width, d.height))
    ctx.restore()
  }
  function select(t: Tool) {
    trimFrom(undefined)
    if (t === 'crop') {
      box(startCrop(d))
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
    try {
      s.edit(cropDoc(d, crop), 'Crop canvas')
      select('move')
      v.show()
    } catch (e) {
      s.tell(errorText(e))
    }
  }
  function brushStart(p: StagePoint): Gesture | true {
    let target = i
    if (tool === 'brush' && (!i || i.locked || (i.type !== 'draw' && i.type !== 'image'))) {
      target = paintLayer(d)
      w.add([target], 'New paint layer')
    }
    if (!target || target.locked || (target.type === 'adjust' && tool !== 'mask')) {
      s.tell('Unlock or select a layer first.')
      return true
    }
    const layer = target
    const local = (p: StagePoint) => {
      const a = toLocal(layer, p)
      return { x: round(a.x, 2), y: round(a.y, 2), p: p.pressure ? round(p.pressure, 2) : undefined }
    }
    const a = local(p)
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
        : tool === 'erase'
          ? 'erase'
          : tool === 'clone'
            ? 'clone'
            : 'paint'
    const stroke: Stroke = {
      id: nano(),
      mode: kind,
      size: clamp(brush / layer.scale, 0.05, 4000),
      softness: softness / 100,
      opacity: opacity / 100,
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
    record()
    return {
      move: (q) => {
        const xy = local(q)
        if (stroke.points.length < 29990 && dist(xy, stroke.points.at(-1)!) > 0.4 / q.z) {
          stroke.points.push(xy)
          record()
        }
      },
    }
  }
  function gesture(p: StagePoint): Gesture | true | void {
    const q = { x: round(p.x), y: round(p.y) }
    if (tool === 'pixels' || tool === 'heal') return pixels.begin(p)
    if (tool === 'crop') return changeCrop(p, d, crop, box, ratio)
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
      putText(q)
      return true
    }
    if (tool === 'pick') {
      const c = current.current
      const value = sample(c, (p.x / d.width) * c.width, (p.y / d.height) * c.height)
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
    export: () => <ImageOutput w={w} />,
    send: () => <ImageOutput w={w} send />,
  })
  useHotkeys((k, e) => {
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
      <div className="s-looks">
        {brushPresets.map(([name, n, blur, a]) => (
          <button
            key={name}
            className="s-chip"
            onClick={() => {
              radius(n)
              soft(blur)
              fade(a)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <Slider
        label="Brush size"
        value={brush}
        min={1}
        max={Math.max(500, brush)}
        set={radius}
        reset={42}
        unit="px"
      />
      <Slider label="Softness" value={softness} set={soft} reset={20} unit="%" />
      <Slider label="Flow" value={opacity} set={fade} reset={100} unit="%" />
      {tool === 'brush' && <Color label="Paint" value={color} set={paint} />}
      {tool === 'mask' && (
        <Help>Paint to hide or reveal part of a layer. The original pixels stay available.</Help>
      )}
      {tool === 'clone' && <Help>Alt-click to choose a source, then paint elsewhere to copy pixels.</Help>}
    </Group>
  )

  return (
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
              <Num label="Flow" unit="%" min={1} max={100} value={opacity} set={fade} />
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
            accent={accents.photo}
            paint={render}
            overlay={overlay}
            noSelection={compare}
            start={gesture}
            dbl={(_, t) => {
              if (tool !== 'move') return
              if (t?.type === 'text') {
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
              {d.width} × {d.height} <span className="s-optional">px · RGB</span>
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
                      {isText && (
                        <>
                          <TypeTools {...prop} />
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
              </>
            )}
          </div>
          <Layers w={w} extra={extra} add={add} focus={(q) => v.show(bounds(q))} />
        </div>
      </div>
    </div>
  )
}
