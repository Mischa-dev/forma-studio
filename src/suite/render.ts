import { paintLyrics } from './karaoke'
import { type Point, type Doc, type Item, allItems, clamp } from './model'
import { colorStyle, strokeStyle, paintType } from '../vector/paint'
import { trace } from '../vector/curves'
import { canvas, draw, fontFor, Resources } from './media'
import { applyWindows, visibleWindows } from './windows'
import { objectStencil } from './objects'
import { distort } from './warp'
import { apart, clipStack, layerColors, ownBlend, putBlended, putColors } from './blend'
import { radians } from './geometry'
import { paper, suits } from './paper'
import { revealParts, revealing } from './reveal'
import { isRich } from './richText'
import { layoutText, typeset } from './textLayout'
import { applyGrade, hasGrade } from './grade'
import { graphicsCard } from './gpu'
import { type Dressed, type EdgeCache, applyEffects, paintedArea } from './effects'
import { hasEffects, shadowPaint } from './effectModel'
import {
  type Raster,
  type Rect,
  StrokePixels,
  applyMask,
  applyStrokes,
  changedRect,
  copy,
  featherReach,
  grow,
  maskBase,
  masked,
  raster,
  split,
  union,
  within,
} from './strokes'

export type Ctx = CanvasRenderingContext2D
export type Image =
  HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas | VideoFrame
export type RenderOptions = {
  width?: number
  height?: number
  target?: HTMLCanvasElement
  items?: Item[]
  time?: number
  plain?: boolean
  background?: Doc['background']
  preview?: boolean
  /** Reuse what `target` already shows. Only for a target nothing else draws on. */
  partial?: boolean
  media?: Map<string, Image>
  special?: (ctx: Ctx, item: Item) => void
  transform?: (ctx: Ctx, item: Item) => void
  /** Take over drawing an item. `paint` draws it as usual on any context. */
  compose?: (ctx: Ctx, item: Item, paint: (ctx: Ctx, item?: Item) => void) => boolean
  /** What an adjustment changes, when that isn't on the canvas it draws to. */
  below?: HTMLCanvasElement
}
const TAU = Math.PI * 2
export function place(ctx: Ctx, i: Item) {
  ctx.translate(i.x, i.y)
  ctx.rotate(radians(i.rotation))
  ctx.scale(i.scale * (i.flipX ? -1 : 1), i.scale * (i.flipY ? -1 : 1))
  ctx.translate(-i.w / 2, -i.h / 2)
}
export function outline(ctx: Ctx, p: Point[], smooth = false, close = false) {
  if (!p.length) return
  ctx.moveTo(p[0].x, p[0].y)
  for (let j = 1; j < p.length; j++) {
    const a = p[j],
      b = p[j + 1]
    if (!smooth || !b) ctx.lineTo(a.x, a.y)
    else ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
  }
  if (close) ctx.closePath()
}
export function shapePath(ctx: Ctx, i: Item) {
  const w = i.w,
    h = i.h,
    p = (i.outline || 0) / 2
  ctx.beginPath()
  if (i.contours) trace(ctx, i.contours)
  else if (i.type === 'path' && i.path) outline(ctx, i.path, i.smooth, i.closed)
  else if (i.shape === 'ellipse')
    ctx.ellipse(w / 2, h / 2, Math.max(0.001, w / 2 - p), Math.max(0.001, h / 2 - p), 0, 0, TAU)
  else if (i.shape === 'star' || i.shape === 'polygon' || i.shape === 'triangle' || i.shape === 'diamond') {
    const count = i.shape === 'star' ? 10 : i.shape === 'polygon' ? 6 : i.shape === 'triangle' ? 3 : 4
    for (let k = 0; k < count; k++) {
      const r = i.shape === 'star' && k % 2 ? 0.45 : 1
      const t = (k / count) * TAU - Math.PI / 2
      ctx.lineTo(w / 2 + (w / 2 - p) * r * Math.cos(t), h / 2 + (h / 2 - p) * r * Math.sin(t))
    }
    ctx.closePath()
  } else if (i.shape === 'line' || i.shape === 'arrow') {
    ctx.moveTo(0, h / 2)
    ctx.lineTo(w, h / 2)
    if (i.shape === 'arrow') {
      const head = Math.min(w / 3, h * 0.7)
      ctx.moveTo(w - head, h / 2 - head * 0.6)
      ctx.lineTo(w - p, h / 2)
      ctx.lineTo(w - head, h / 2 + head * 0.6)
    }
  } else ctx.roundRect(p, p, Math.max(0.1, w - p * 2), Math.max(0.1, h - p * 2), i.radius || 0)
}
export function drawShape(ctx: Ctx, i: Item) {
  ctx.save()
  shapePath(ctx, i)
  const line = i.shape === 'line' || i.shape === 'arrow' || (i.type === 'path' && !i.closed)
  if (i.ink) ctx.fillStyle = colorStyle(ctx, i)
  else if (i.shape === 'gradient') {
    const t = radians(i.gradientAngle ?? 45),
      u = Math.cos(t),
      v = Math.sin(t),
      w = i.w / 2,
      h = i.h / 2
    const r = Math.abs(w * u) + Math.abs(h * v)
    const g = ctx.createLinearGradient(w - r * u, h - r * v, w + r * u, h + r * v)
    const colors = i.colors?.length ? i.colors : [i.color, i.strokeColor || '#000000']
    colors.forEach((color, index) => g.addColorStop(index / Math.max(1, colors.length - 1), color))
    ctx.fillStyle = g
  } else ctx.fillStyle = colorStyle(ctx, i)
  if (i.fill !== false && (!line || (i.contours && i.fill))) {
    if (i.contours?.some((c) => !c.closed) && i.contours.some((c) => c.closed)) {
      ctx.beginPath()
      trace(
        ctx,
        i.contours.filter((c) => c.closed),
      )
      ctx.fill(i.rule || 'nonzero')
      shapePath(ctx, i)
    } else ctx.fill(i.rule || 'nonzero')
  }
  if (i.outline || (line && (!i.contours || i.outline === undefined))) {
    strokeStyle(ctx, i)
    ctx.stroke()
  }
  ctx.restore()
}
export function wrap(ctx: Ctx, text: string, width: number) {
  const lines: string[] = []
  for (const line of text.split('\n')) {
    if (line.length < 160 && ctx.measureText(line).width <= width) {
      lines.push(line)
      continue
    }
    let s = ''
    for (const word of line.split(/(\s+)/)) {
      if (ctx.measureText(s + word).width > width && s.trim()) {
        lines.push(s.trimEnd())
        s = ''
      }
      if (word.length > 1 && ctx.measureText(word).width > width) {
        for (const ch of word) {
          if (s && ctx.measureText(s + ch).width > width) {
            lines.push(s)
            s = ''
          }
          s += ch
        }
      } else s += word
    }
    lines.push(s)
  }
  return lines
}
export function textLayer(ctx: Ctx, i: Item, time?: number) {
  ctx.save()
  const size = i.size || 48,
    spacing = size * (i.leading || 1.14)
  ctx.font = fontFor(i)
  if (i.lettering && i.contours) {
    ctx.textBaseline = 'alphabetic'
    paintType(ctx, i)
    ctx.restore()
    return
  }
  if (isRich(i)) {
    richLayer(ctx, i, time)
    ctx.restore()
    return
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = (i.tracking || 0) + 'px'
  ctx.textAlign = i.align || 'center'
  ctx.textBaseline = 'alphabetic'
  const inset = i.textBox ? size * 0.32 : 0
  const x = i.align === 'left' ? inset : i.align === 'right' ? i.w - inset : i.w / 2
  const lines = wrap(ctx, i.text || '', Math.max(1, i.w - 2 * inset) + 0.5)
  const lyrics = i.type === 'caption' ? paintLyrics(ctx, i, time ?? i.start, lines, size) : undefined
  const measure = ctx.measureText('Hj')
  const center = (measure.actualBoundingBoxAscent - measure.actualBoundingBoxDescent) / 2
  if (i.textBox) {
    ctx.fillStyle = i.textBox
    ctx.beginPath()
    ctx.roundRect(0, 0, i.w, i.h, i.radius || 0)
    ctx.fill()
  }
  ctx.fillStyle = colorStyle(ctx, i)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = i.strokeColor || '#000000'
  ctx.lineWidth = i.outline || 1
  // Without a timeline, as in Photo and Boards, a title shows in full.
  const parts = i.type === 'text' && time !== undefined ? revealParts(ctx, i, time, lines) : undefined
  for (let j = 0; j < lines.length; j++) {
    const y = (i.h - (lines.length - 1) * spacing) / 2 + j * spacing + center
    if (y < 0 || y > i.h + size) continue
    const l = lines[j]
    if (parts) {
      const w = ctx.measureText(l).width
      parts(l, i.align === 'left' ? x : i.align === 'right' ? x - w : x - w / 2, y)
    } else if (!lyrics || i.lyrics?.mode !== 'Reveal') {
      if (i.outline) ctx.strokeText(l, x, y)
      ctx.fillText(l, x, y)
    }
    lyrics?.(l, j, x, y)
    if (i.underline && !parts) {
      const w = ctx.measureText(l).width
      ctx.fillRect(
        i.align === 'left' ? x : i.align === 'right' ? x - w : x - w / 2,
        y + size * 0.09,
        w,
        size * 0.055,
      )
    }
  }
  ctx.restore()
}
/** Text that mixes styles or fills a shape. */
function richLayer(ctx: Ctx, i: Item, time?: number) {
  const lines = layoutText(ctx, i)
  if (i.textBox) {
    ctx.fillStyle = i.textBox
    ctx.beginPath()
    if (i.inside && i.contours) trace(ctx, i.contours)
    else ctx.roundRect(0, 0, i.w, i.h, i.radius || 0)
    ctx.fill(i.inside ? 'evenodd' : 'nonzero')
  }
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = i.strokeColor || '#000000'
  ctx.lineWidth = i.outline || 1
  const pieces = lines.flatMap((l) => l.pieces.map((p) => p.text))
  const parts = time === undefined ? undefined : revealParts(ctx, i, time, pieces)
  const visible = lines.filter((l) => l.y >= 0 && l.y <= i.h + l.size)
  // Outlines go under every letter, so one never cuts into its neighbor.
  for (const pass of i.outline && !parts ? ['outline', 'fill'] : ['fill'])
    for (const { y, pieces } of parts ? lines : visible)
      for (const p of pieces) {
        const size = p.look.size || 48
        typeset(ctx, p.look)
        if (pass === 'outline') {
          ctx.strokeText(p.text, p.x, y)
          continue
        }
        ctx.fillStyle = colorStyle(ctx, p.look)
        if (parts) parts(p.text, p.x, y)
        else {
          ctx.fillText(p.text, p.x, y)
          if (p.look.underline) ctx.fillRect(p.x, y + size * 0.09, p.width, size * 0.055)
        }
      }
}
export function mediaSize(src: Image) {
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight }
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight }
  if ('displayWidth' in src) return { w: src.displayWidth, h: src.displayHeight }
  return { w: src.width, h: src.height }
}
export function drawSource(ctx: Ctx, i: Item, src: Image) {
  const { w, h } = mediaSize(src)
  if (!w || !h) return
  const [sx, sy, sw, sh] = i.sourceRect || [0, 0, 1, 1]
  const x = sx * w,
    y = sy * h,
    a = sw * w,
    b = sh * h
  if (a < 0.0001 || b < 0.0001) return
  const m = (i.fit === 'cover' ? Math.max : Math.min)(i.w / a, i.h / b)
  const dw = !i.fit || i.fit === 'stretch' ? i.w : m * a,
    dh = !i.fit || i.fit === 'stretch' ? i.h : m * b
  ctx.drawImage(src, x, y, a, b, (i.w - dw) / 2, (i.h - dh) / 2, dw, dh)
}
export function raw(ctx: Ctx, i: Item, src?: Image, special?: RenderOptions['special'], time?: number) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, i.w, i.h)
  ctx.clip()
  if (i.type === 'image' || i.type === 'video' || i.type === 'adjust' || i.type === 'smart') {
    if (src) {
      if (i.radius) {
        ctx.beginPath()
        ctx.roundRect(0, 0, i.w, i.h, i.radius)
        ctx.clip()
      }
      drawSource(ctx, i, src)
    }
  } else if (i.type === 'text' || i.type === 'caption') textLayer(ctx, i, time)
  else if (i.type === 'shape' || i.type === 'path') drawShape(ctx, i)
  else special?.(ctx, i)
  ctx.restore()
}

type CacheEntry = {
  item: Item
  source: Image | undefined
  canvas: HTMLCanvasElement
  w: number
  h: number
  dressed?: Dressed
}
function unchanged(a: Item, b: Item) {
  if (a === b) return true
  // Moving or changing layer opacity doesn't invalidate pixels.
  if (a.type !== b.type) return false
  if (a.type !== 'image' && a.type !== 'draw') return a.strokes === b.strokes && repainted(a, b, true)
  return (
    a.source === b.source &&
    a.windows === b.windows &&
    a.warp === b.warp &&
    a.grade === b.grade &&
    a.w === b.w &&
    a.h === b.h &&
    a.sourceRect === b.sourceRect &&
    a.strokes === b.strokes &&
    a.fit === b.fit &&
    a.maskInverted === b.maskInverted &&
    a.maskDisabled === b.maskDisabled &&
    a.maskFeather === b.maskFeather &&
    a.maskDensity === b.maskDensity &&
    a.maskSource === b.maskSource &&
    a.radius === b.radius
  )
}
// Fields that place a layer without changing the pixels inside it.
const placing = new Set<string>([
  'x',
  'y',
  'rotation',
  'scale',
  'flipX',
  'flipY',
  'opacity',
  'blend',
  'name',
  'locked',
  'hidden',
  'group',
  'groupName',
  'nest',
  'clipBelow',
  'effects',
  'shadow',
  'shadowColor',
  'shadowOpacity',
  'shadowX',
  'shadowY',
])
/** Same layer apart from its strokes and, optionally, its placement. */
function repainted(a: Item, b: Item, placed = false) {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Item>) {
    if (key === 'strokes' || (placed && placing.has(key))) continue
    if (key === 'maskDisabled' ? !a[key] !== !b[key] : a[key] !== b[key]) return false
  }
  return true
}
/** Pixels of context a grade needs around an area, if it can work on one. */
function gradeMargin(g: Item['grade'], z: number) {
  // These mix pixels from far apart.
  if (g?.blur || g?.pixelate) return
  return Math.max(g?.sharpen ? 1 : 0, Math.ceil(Math.abs(g?.split || 0) * z) + (g?.split ? 1 : 0))
}
/** The layer being painted, kept so the next brush move only adds to it. */
type Brushwork = {
  item: Item
  source?: Image
  base?: Image
  w: number
  h: number
  paint?: StrokePixels
  mask?: StrokePixels
  graded?: HTMLCanvasElement
  out?: HTMLCanvasElement
}
const ordinary = (o: RenderOptions) =>
  !!o.preview && !o.plain && o.background === undefined && !o.media && !o.special && !o.transform
type Shown = Pick<Doc, 'width' | 'height' | 'items' | 'background'> & { w: number; h: number }
const paintable = new Set<Item['type']>(['image', 'draw', 'text', 'shape', 'path', 'adjust', 'smart'])

export class Painter {
  private cache = new Map<string, CacheEntry>()
  private pixels = 0
  private brush?: Brushwork
  private shown = new WeakMap<HTMLCanvasElement, Shown>()
  private edges = new WeakMap<HTMLCanvasElement, { strokes: Item['strokes']; found: Map<string, EdgeCache> }>()
  /** Draws what is inside smart objects, apart from the layers on the canvas. */
  private within?: Painter
  constructor(
    readonly resources: Resources,
    private limit = 28e6,
  ) {
    if (limit === 28e6) resources.fontsChanged = () => this.clear()
  }
  private paper = paper()
  /** Start over when the project changed how many colors it keeps. */
  private settle() {
    if (this.paper === paper()) return
    this.clear()
    this.paper = paper()
  }
  clear() {
    this.within?.clear()
    this.cache.clear()
    this.pixels = 0
    this.brush = undefined
    this.shown = new WeakMap()
  }
  private keep(id: string, entry: CacheEntry) {
    // Repainting many layers at once must not rebuild and scan a complete
    // cache array on every insertion. Map order is oldest insertion first.
    const weight = this.paper.deep ? 2 : 1
    const drop = (key: string) => {
      const old = this.cache.get(key)
      if (old) {
        this.pixels -= old.w * old.h * weight
        this.cache.delete(key)
      }
    }
    drop(id)
    const size = entry.w * entry.h * weight
    if (size > this.limit) return
    while (this.pixels + size > this.limit && this.cache.size) drop(this.cache.keys().next().value!)
    this.cache.set(id, entry)
    this.pixels += size
  }
  private size(i: Item, z: number, preview?: boolean) {
    const scale = Math.min(
      z,
      Math.sqrt((preview ? 6e6 : 64 * 1024 * 1024) / (i.w * i.h)),
      16384 / Math.max(i.w, i.h),
    )
    return {
      scale,
      w: Math.max(1, Math.round(i.w * scale)),
      h: Math.max(1, Math.round(i.h * scale)),
    }
  }
  private maskImage(i: Item) {
    return i.maskSource ? this.resources.images.get(i.maskSource) : undefined
  }
  /** A layer's own pixels, before strokes, color and masks. */
  private content(i: Item, w: number, h: number, source?: Image, options: RenderOptions = {}) {
    const c = canvas(w, h),
      // Keep the layer on the graphics card when the effects run there too.
      ctx = draw(c, (hasGrade(i.grade) || !!i.warp) && !graphicsCard())
    ctx.save()
    ctx.scale(w / i.w, h / i.h)
    ctx.imageSmoothingQuality = options.preview ? 'low' : 'high'
    raw(ctx, i, source, options.special, options.time)
    ctx.restore()
    if (!options.plain && i.warp) distort(c, i.warp)
    return c
  }
  /** The picture that a layer shows, before anything is done to it. */
  source(i: Item, z: number, options: RenderOptions = {}): Image | undefined {
    if (i.smart) return this.inside(i, z, options.preview)
    return options.media?.get(i.id) || (i.source ? this.resources.images.get(i.source) : undefined)
  }
  /**
   * The contents of a smart object, drawn from its own layers at the size
   * they are needed. Enlarging one again and again never loses detail.
   */
  private inside(i: Item, z: number, preview?: boolean) {
    const smart = i.smart!,
      { width, height, items } = smart
    const { scale } = this.size(i, z, preview)
    let k = Math.max((i.w * scale) / width, (i.h * scale) / height)
    // On screen, resizing reuses a picture up to a quarter larger than needed.
    if (preview) k = 1.25 ** Math.ceil(Math.log(k) / Math.log(1.25) - 1e-6)
    k = Math.min(
      k,
      Math.sqrt((preview ? 9e6 : 64 * 1024 * 1024) / (width * height)),
      16384 / Math.max(width, height),
    )
    const w = Math.max(1, Math.round(width * k)),
      h = Math.max(1, Math.round(height * k))
    const id = i.id + ' inside',
      old = this.cache.get(id)
    if (old && old.item.smart === smart && old.w === w && old.h === h) return old.canvas
    this.within ??= this.limit === 28e6 ? new Painter(this.resources, 9e6) : this
    const c = this.within.render(
      { width, height, items, background: smart.background ?? 'transparent' },
      { width: w, height: h, preview },
    )
    // Try again when the rest of its pictures have loaded.
    const loaded = allItems(items).every((q) =>
      [q.source, q.maskSource].every((s) => !s || this.resources.images.has(s)),
    )
    if (loaded) this.keep(id, { item: i, source: undefined, canvas: c, w, h })
    return c
  }
  /** Draw a layer with its effects. The context is already in the layer's units. */
  dressed(ctx: Ctx, i: Item, z: number, source?: Image, options: RenderOptions = {}) {
    const content = this.layer(i, z, source, options),
      id = i.id + ' effects',
      old = this.cache.get(id)
    let done: Dressed
    if (old && old.source === content && old.item.strokes === i.strokes && sameEffects(old.item, i))
      done = old.dressed!
    else {
      let edges = this.edges.get(content)
      if (!edges || edges.strokes !== i.strokes)
        this.edges.set(content, (edges = { strokes: i.strokes, found: new Map() }))
      // One margin at a time is enough while a size is dragged.
      if (edges.found.size > 2) edges.found.clear()
      const part = i.type === 'draw' ? paintedArea(content) : undefined
      if (i.type === 'draw' && !part) return
      let shown = content
      if (part) {
        shown = canvas(part.w, part.h)
        draw(shown).drawImage(content, -part.x, -part.y)
      }
      const { x, y } = part || { x: 0, y: 0 }
      done = applyEffects(shown, i, content.width / i.w, {
        preview: options.preview,
        edges: edges.found,
        frame: { x, y, width: content.width, height: content.height },
      })
      done = { ...done, x, y }
      const { width: w, height: h } = done.canvas
      this.keep(id, { item: i, source: content, canvas: done.canvas, w, h, dressed: done })
    }
    putEffects(ctx, done, i.w / content.width, i.h / content.height, done.x, done.y)
  }
  layer(i: Item, z: number, source?: Image, options: RenderOptions = {}) {
    this.settle()
    const { scale, w, h } = this.size(i, z, options.preview)
    const base = this.maskImage(i)
    const cacheable =
      !visibleWindows(i) &&
      (!i.maskSource || !!base) &&
      !options.plain &&
      // A title on its way in looks different on every frame.
      !(options.time !== undefined && revealing(i, options.time)) &&
      (i.type === 'image' ||
        i.type === 'draw' ||
        i.type === 'text' ||
        i.type === 'shape' ||
        i.type === 'smart' ||
        i.type === 'path')
    const cached = cacheable ? this.cache.get(i.id) : undefined
    if (cached && cached.w === w && cached.h === h && cached.source === source && unchanged(cached.item, i))
      return cached.canvas
    const live = cacheable && options.preview ? this.brush : undefined
    if (
      live?.out &&
      live.item.id === i.id &&
      live.w === w &&
      live.h === h &&
      live.source === source &&
      live.base === base &&
      live.item.strokes === i.strokes &&
      repainted(live.item, i, true)
    )
      // The next brush move draws on this canvas, so only the screen may hold it.
      return options.partial ? live.out : copy(live.out)
    const c = this.content(i, w, h, source, options)
    if (!options.plain) {
      if (i.strokes?.length) applyStrokes(c, i, scale, false)
      if (i.grade && hasGrade(i.grade)) applyGrade(c, i.grade, scale)
      if (i.windows && visibleWindows(i))
        applyWindows(
          c,
          i.windows,
          clamp((options.time ?? i.start) - i.start, 0, i.duration),
          undefined,
          (mask, w, h) => objectStencil(this.resources, i, mask, options.time ?? i.start, w, h),
        )
      if (i.type === 'adjust' && options.preview && (!i.maskSource || base)) {
        if (masked(i, split(i.strokes).mask)) applyMask(c, this.adjustMask(i, w, h, scale), i, scale)
      } else if (i.strokes?.length || i.maskInverted || i.maskSource) applyStrokes(c, i, scale, true, base)
    }
    if (cacheable) this.keep(i.id, { item: i, w, h, source, canvas: c })
    return c
  }
  /**
   * Bring the painted layer from `before` to `i`, touching only what changed.
   * Returns that area in layer pixels, or nothing when it can't be isolated.
   */
  private stroke(before: Item, i: Item, z: number, options: RenderOptions) {
    const { scale, w, h } = this.size(i, z, options.preview)
    const source = this.source(i, z, options),
      base = this.maskImage(i)
    if (visibleWindows(i) || (i.maskSource && !base) || (i.type === 'image' && !source)) return
    const r = raster(i, w, h, scale),
      now = split(i.strokes),
      was = split(before.strokes)
    const adjust = i.type === 'adjust'
    let b = this.brush
    const same =
      b &&
      b.item.id === i.id &&
      b.w === w &&
      b.h === h &&
      b.source === source &&
      b.base === base &&
      repainted(b.item, i, true)
    const old = same && b ? split(b.item.strokes) : now
    if (!same || !b) this.brush = b = { item: i, source, base, w, h }
    const cut = masked(i, now.mask),
      graded = !adjust && hasGrade(i.grade) ? i.grade : undefined
    const spread = featherReach(i, scale)
    const area = (from: typeof now) => {
      const m = changedRect(from.mask, now.mask, r)
      const p = changedRect(from.paint, now.paint, r)
      const margin = graded ? gradeMargin(graded, scale) : 0
      const all = p && margin === undefined
      return {
        paint: all ? { x: 0, y: 0, w, h } : p && within(grow(p, margin!), w, h),
        mask: m && within(grow(m, spread), w, h),
      }
    }
    if (cut) {
      const make = () => maskBase(i, w, h, base)
      if (b.mask) b.mask.update(now.mask)
      else b.mask = new StrokePixels(r, true, make, now.mask)
    } else b.mask = undefined
    if (!adjust) {
      if (b.paint) b.paint.update(now.paint)
      else {
        // The picture already on screen has every earlier stroke in it.
        const last = this.cache.get(i.id)
        const ready =
          last &&
          last.w === w &&
          last.h === h &&
          last.source === source &&
          !graded &&
          repainted(last.item, i, true) &&
          !masked(last.item, split(last.item.strokes).mask)
            ? { canvas: last.canvas, strokes: split(last.item.strokes).paint }
            : undefined
        b.paint = new StrokePixels(r, false, () => this.content(i, w, h, source, options), now.paint, ready)
      }
      this.finish(b, i, scale, same && b.out ? area(old) : undefined, graded, cut)
    }
    b.item = i
    const change = area(was)
    // A feathered mask also softens the layer's edges, far from its first stroke.
    if (spread && cut !== masked(before, was.mask)) return { r, area: { x: 0, y: 0, w, h } }
    return { r, area: union(change.paint, change.mask) }
  }
  /** Color and mask the painted pixels, in one area or everywhere. */
  private finish(
    b: Brushwork,
    i: Item,
    z: number,
    change: { paint?: Rect; mask?: Rect } | undefined,
    grade: Item['grade'],
    cut: boolean,
  ) {
    const { w, h } = b,
      all = { x: 0, y: 0, w, h },
      paint = b.paint!.live
    let content = paint
    if (grade) {
      const fresh = !b.graded
      b.graded ??= canvas(w, h)
      const area = fresh || !change ? all : change.paint
      if (area) {
        const box = within(grow(area, gradeMargin(grade, z) ?? 0), w, h)!
        const c = canvas(box.w, box.h)
        draw(c, !graphicsCard()).drawImage(paint, -box.x, -box.y)
        applyGrade(c, grade, z, { x: box.x, y: box.y, width: w, height: h })
        const ctx = draw(b.graded)
        ctx.clearRect(area.x, area.y, area.w, area.h)
        const x = area.x - box.x,
          y = area.y - box.y
        ctx.drawImage(c, x, y, area.w, area.h, area.x, area.y, area.w, area.h)
      }
      content = b.graded
    } else b.graded = undefined
    if (!cut) {
      b.out = content
      return
    }
    const own = b.out && b.out !== paint && b.out !== b.graded
    if (!own) b.out = canvas(w, h)
    const area = own && change ? union(change.paint, change.mask) : all
    if (!area) return
    const c = canvas(area.w, area.h)
    draw(c).drawImage(content, -area.x, -area.y)
    applyMask(c, b.mask!.live, i, z, area)
    const ctx = draw(b.out!)
    ctx.clearRect(area.x, area.y, area.w, area.h)
    ctx.drawImage(c, area.x, area.y)
  }
  /** The mask of an adjustment that covers the whole canvas. */
  private adjustMask(i: Item, w: number, h: number, z: number) {
    const base = this.maskImage(i),
      b = this.brush
    if (b?.mask && b.item === i && b.w === w && b.h === h) return b.mask.live
    const id = i.id + ' mask',
      old = this.cache.get(id)
    if (
      old &&
      old.w === w &&
      old.h === h &&
      old.source === base &&
      old.item.strokes === i.strokes &&
      repainted(old.item, i, true)
    )
      return old.canvas
    const strokes = split(i.strokes).mask
    const c = new StrokePixels(raster(i, w, h, z), true, () => maskBase(i, w, h, base), strokes).live
    this.keep(id, { item: i, source: base, canvas: c, w, h })
    return c
  }
  /** Whether an adjustment can color part of the canvas on its own. */
  private local(i: Item, d: Pick<Doc, 'width' | 'height'>, w: number, h: number) {
    const size = this.size(i, w / d.width, true)
    return (
      !i.clipBelow &&
      i.x === d.width / 2 &&
      i.y === d.height / 2 &&
      i.w === d.width &&
      i.h === d.height &&
      i.scale === 1 &&
      !i.rotation &&
      !i.flipX &&
      !i.flipY &&
      !i.warp &&
      !i.shadow &&
      !i.radius &&
      !i.sourceRect &&
      !visibleWindows(i) &&
      !split(i.strokes).paint.length &&
      (!i.maskSource || !!this.maskImage(i)) &&
      size.w === w &&
      size.h === h &&
      gradeMargin(i.grade, size.scale) === 0
    )
  }
  private adjustArea(ctx: Ctx, i: Item, r: Rect, target: Ctx) {
    const { width: w, height: h } = target.canvas,
      x = ctx === target ? r.x : 0,
      y = ctx === target ? r.y : 0,
      z = this.size(i, w / i.w, true).scale
    const c = canvas(r.w, r.h)
    draw(c, !graphicsCard()).drawImage(ctx.canvas, -x, -y)
    applyGrade(c, i.grade!, z, { x: r.x, y: r.y, width: w, height: h })
    if (masked(i, split(i.strokes).mask)) applyMask(c, this.adjustMask(i, w, h, z), i, z, r)
    if (ownBlend(i.blend)) {
      const faint = canvas(r.w, r.h),
        to = draw(faint)
      to.globalAlpha = i.opacity
      to.drawImage(c, 0, 0)
      putBlended(ctx, faint, i.blend, x, y)
      return
    }
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = i.opacity
    ctx.globalCompositeOperation = i.blend as GlobalCompositeOperation
    ctx.drawImage(c, x, y)
    ctx.restore()
  }
  single(ctx: Ctx, i: Item, options: RenderOptions = {}, force = false) {
    if (i.hidden || i.opacity <= 0 || i.type === 'audio') return
    if (i.type === 'image' || i.type === 'video') if (!this.source(i, 1, options)) return
    if (ownBlend(i.blend)) {
      const below = options.below || ctx.canvas
      apart(ctx, i.blend, (to) => this.single(to, { ...i, blend: 'source-over' }, { ...options, below }, force))
      return
    }
    const dressed = !options.plain && hasEffects(i)
    ctx.save()
    ctx.globalAlpha *= i.opacity
    ctx.globalCompositeOperation = i.blend as GlobalCompositeOperation
    options.transform?.(ctx, i)
    place(ctx, i)
    const m = ctx.getTransform(),
      z = Math.hypot(m.a, m.b)
    const src = i.type === 'adjust' ? options.below || ctx.canvas : this.source(i, z, options)
    if (i.shadow && !dressed) {
      ctx.shadowColor = shadowPaint(i)
      ctx.shadowBlur = i.shadow * z
      ctx.shadowOffsetX = (i.shadowX || 0) * z
      ctx.shadowOffsetY = (i.shadowY || 0) * z
    }
    const isolate =
      force ||
      visibleWindows(i) ||
      i.type === 'adjust' ||
      i.warp ||
      i.shadow ||
      i.strokes?.length ||
      i.maskInverted ||
      i.maskSource ||
      hasGrade(i.grade)
    if (dressed) this.dressed(ctx, i, z, src, options)
    else if (isolate && !options.plain) ctx.drawImage(this.layer(i, z, src, options), 0, 0, i.w, i.h)
    else raw(ctx, i, src, options.special, options.time)
    ctx.restore()
  }
  render(
    d: Pick<Doc, 'width' | 'height' | 'items' | 'background'> & { kind?: Doc['kind'] },
    options: RenderOptions = {},
  ) {
    const w = Math.round(options.width || d.width),
      h = Math.round(options.height || d.height)
    this.settle()
    let out = options.target || canvas(w, h)
    if (options.target && !suits(draw(out))) out = canvas(w, h)
    if (out.width !== w) out.width = w
    if (out.height !== h) out.height = h
    const ctx = draw(out)
    const area = this.changed(ctx, d, options)
    // Forget the old picture first, so a failed draw is never built upon.
    this.shown.delete(out)
    const { width, height, background } = d
    const shown = { width, height, background, items: options.items || d.items, w, h }
    if (area === null) {
      this.shown.set(out, shown)
      return out
    }
    ctx.save()
    if (area) {
      ctx.beginPath()
      ctx.rect(area.x, area.y, area.w, area.h)
      ctx.clip()
    }
    ctx.clearRect(0, 0, w, h)
    const bg = options.background ?? d.background
    if (bg !== 'transparent') {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
    }
    ctx.scale(w / d.width, h / d.height)
    ctx.imageSmoothingQuality = options.preview ? 'low' : 'high'
    const items = options.items || d.items
    // A clipped layer is composed apart. An area only needs that much canvas.
    const box = area || { x: 0, y: 0, w, h }
    const layerApart = () => {
      const c = canvas(box.w, box.h),
        ctx = draw(c)
      ctx.translate(-box.x, -box.y)
      ctx.scale(w / d.width, h / d.height)
      return { c, ctx }
    }
    let below: HTMLCanvasElement | undefined
    const composed = (ctx: Ctx, i: Item) =>
      !!options.compose?.(ctx, i, (to, q = i) => {
        if (q.type !== 'adjust' || hasGrade(q.grade)) this.single(to, q, below ? { ...options, below } : options)
      })
    const alone = (ctx: Ctx, i: Item) => composed(ctx, i) || this.single(ctx, i, below ? { ...options, below } : options)
    // Nested smart objects have their own Photo stack without a document kind.
    const photo = !d.kind || d.kind === 'photo'
    const transparentPhoto = bg === 'transparent' && photo
    let base: Item | undefined
    for (let n = 0; n < items.length; n++) {
      const i = items[n]
      if (!i.clipBelow) base = i
      if (!i.hidden && !i.clipBelow && composed(ctx, i)) continue
      if (i.hidden || (photo && i.opacity <= 0)) continue
      if (i.type === 'adjust' && (options.plain || !hasGrade(i.grade))) continue
      if (photo && !i.clipBelow && items[n + 1]?.clipBelow) {
        const end = clipStack(ctx, items, n, () => layerApart().ctx, alone, area)
        if (end > n) {
          n = end
          continue
        }
      }
      let to = ctx
      if (i.clipBelow && base && base.type !== 'adjust') {
        const mask = layerApart()
        alone(mask.ctx, { ...base, blend: 'source-over', shadow: 0, effects: undefined })
        if (transparentPhoto) to = layerColors(ctx, area, mask.ctx)
        const content = layerApart()
        // An adjustment changes the picture so far, but only where the layer below it is.
        below = i.type === 'adjust' ? to.canvas : undefined
        alone(content.ctx, { ...i, blend: 'source-over' })
        below = undefined
        content.ctx.setTransform(1, 0, 0, 1, 0, 0)
        content.ctx.globalCompositeOperation = 'destination-in'
        content.ctx.drawImage(mask.c, 0, 0)
        putBlended(to, content.c, i.blend, to === ctx ? box.x : 0, to === ctx ? box.y : 0)
      } else {
        if (transparentPhoto && i.type === 'adjust') to = layerColors(ctx, area)
        if (area && i.type === 'adjust') this.adjustArea(to, i, area, ctx)
        else this.single(to, i, options)
      }
      if (to !== ctx) putColors(ctx, to, area)
    }
    ctx.restore()
    if (options.target && ordinary(options)) this.shown.set(out, shown)
    return out
  }
  /**
   * The part of `target` that a brush move changed. Undefined means all of it,
   * null means none. Also brings the painted layer up to date.
   */
  private changed(ctx: Ctx, d: Pick<Doc, 'width' | 'height' | 'items' | 'background'>, options: RenderOptions): Rect | null | undefined {
    const { width: w, height: h } = ctx.canvas,
      old = this.shown.get(ctx.canvas),
      items = options.items || d.items
    if (
      !options.partial ||
      !ordinary(options) ||
      !old ||
      old.w !== w ||
      old.h !== h ||
      old.width !== d.width ||
      old.height !== d.height ||
      old.background !== d.background ||
      old.items.length !== items.length
    )
      return
    const differ = items.flatMap((i, n) => (i === old.items[n] ? [] : [n]))
    if (!differ.length) return null
    if (differ.length > 1) return
    const before = old.items[differ[0]],
      i = items[differ[0]]
    if (before.id !== i.id || !paintable.has(i.type) || !repainted(before, i)) return
    if (i.hidden || i.opacity <= 0) return null
    if (i.type === 'adjust' && !hasGrade(i.grade)) return null
    ctx.save()
    ctx.scale(w / d.width, h / d.height)
    place(ctx, i)
    const m = ctx.getTransform()
    ctx.restore()
    const z = Math.hypot(m.a, m.b)
    const adjusts = items.filter((q) => q.type === 'adjust' && !q.hidden && hasGrade(q.grade))
    const local = adjusts.every((q) => this.local(q, d, w, h))
    const result = this.stroke(before, i, z, options)
    // Effects can spread a change anywhere in the layer. Its strokes are already up to date.
    if (!result || !local || hasEffects(i)) return
    if (!result.area) return null
    return screenArea(i, m, z, result.r, result.area, w, h) || null
  }
}
/** Whether two layers with the same pixels also have the same effects around them. */
function sameEffects(a: Item, b: Item) {
  return (
    a.effects === b.effects &&
    a.shadow === b.shadow &&
    a.shadowColor === b.shadowColor &&
    a.shadowOpacity === b.shadowOpacity &&
    a.shadowX === b.shadowX &&
    a.shadowY === b.shadowY &&
    a.rotation === b.rotation &&
    !a.flipX === !b.flipX &&
    !a.flipY === !b.flipY
  )
}
/** Draw a layer's effects around it. `kx` and `ky` are its units per pixel. */
export function putEffects(ctx: Ctx, { canvas: c, pad }: Dressed, kx: number, ky: number, x = 0, y = 0) {
  ctx.drawImage(c, (x - pad) * kx, (y - pad) * ky, c.width * kx, c.height * ky)
}
/** Where an area of a layer lands on the canvas, with room for smoothing. */
function screenArea(i: Item, m: DOMMatrix, z: number, r: Raster, a: Rect, w: number, h: number) {
  const x: number[] = [],
    y: number[] = []
  for (const u of [a.x / r.kx, (a.x + a.w) / r.kx])
    for (const v of [a.y / r.ky, (a.y + a.h) / r.ky]) {
      x.push(m.a * u + m.c * v + m.e)
      y.push(m.b * u + m.d * v + m.f)
    }
  const pad = 2 + 2 * Math.max(1, z / r.z)
  const l = Math.floor(Math.min(...x) - pad),
    t = Math.floor(Math.min(...y) - pad)
  let box: Rect | undefined = {
    x: l,
    y: t,
    w: Math.ceil(Math.max(...x) + pad) - l,
    h: Math.ceil(Math.max(...y) + pad) - t,
  }
  if (i.shadow) {
    const shade = grow(box, Math.ceil(2 * i.shadow * z) + 2)
    box = union(box, {
      ...shade,
      x: Math.floor(shade.x + (i.shadowX || 0) * z),
      y: Math.floor(shade.y + (i.shadowY || 0) * z),
      w: shade.w + 1,
      h: shade.h + 1,
    })
  }
  return box && within(box, w, h)
}
