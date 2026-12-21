import { paintLyrics } from './karaoke'
import { type Point, type Doc, type Item, type Stroke, clamp } from './model'
import { colorStyle, strokeStyle, paintType } from '../vector/paint'
import { trace } from '../vector/curves'
import { canvas, draw, fontFor, Resources } from './media'
import { applyWindows, visibleWindows } from './windows'
import { distort } from './warp'
import { radians } from './geometry'
import { applyGrade, hasGrade } from './grade'
import { graphicsCard } from './gpu'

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
  media?: Map<string, Image>
  special?: (ctx: Ctx, item: Item) => void
  transform?: (ctx: Ctx, item: Item) => void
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
function paintStroke(ctx: Ctx, s: Stroke, z: number, mask = false) {
  const p = s.points
  if (!p.length) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalCompositeOperation = s.mode === 'hide' || s.mode === 'erase' ? 'destination-out' : 'source-over'
  ctx.strokeStyle = ctx.fillStyle = mask ? '#fff' : s.color
  ctx.globalAlpha = s.opacity
  if (s.softness > 0.01) ctx.filter = 'blur(' + Math.max(0.1, z * s.size * s.softness * 0.32) + 'px)'
  const pressure = p.some((v) => v.p !== undefined)
  if (pressure && p.length > 1) {
    // A solid ribbon avoids seams in low-opacity strokes.
    const left: Point[] = [],
      right: Point[] = []
    for (let j = 0; j < p.length; j++) {
      const a = p[Math.max(0, j - 1)],
        b = p[Math.min(j + 1, p.length - 1)]
      const w = (s.size * (0.08 + 0.92 * (p[j].p ?? 1))) / 2,
        angle = Math.atan2(b.y - a.y, b.x - a.x)
      const dx = Math.sin(angle) * w,
        dy = -Math.cos(angle) * w
      left.push({ x: p[j].x + dx, y: p[j].y + dy })
      right.push({ x: p[j].x - dx, y: p[j].y - dy })
    }
    ctx.beginPath()
    outline(ctx, [...left, ...right.reverse()], false, true)
    ctx.fill()
  } else if (p.length === 1) {
    ctx.beginPath()
    ctx.arc(p[0].x, p[0].y, s.size / 2, 0, TAU)
    ctx.fill()
  } else {
    ctx.lineWidth = s.size
    ctx.beginPath()
    outline(ctx, p, true)
    ctx.stroke()
  }
  ctx.restore()
}
export function applyStrokes(c: HTMLCanvasElement, i: Item, z: number, mask: boolean, base?: Image) {
  const strokes = i.strokes?.filter((s) =>
    mask ? s.mode === 'hide' || s.mode === 'show' : s.mode !== 'hide' && s.mode !== 'show',
  )
  if (
    (!strokes?.length && !mask) ||
    (mask && (i.maskDisabled || (!strokes?.length && !i.maskInverted && !i.maskSource)))
  )
    return
  const target = mask ? canvas(c.width, c.height) : c
  const ctx = draw(target)
  ctx.save()
  ctx.scale(c.width / i.w, c.height / i.h)
  if (mask) {
    if (base) ctx.drawImage(base, 0, 0, i.w, i.h)
    else if (!i.maskSource) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, i.w, i.h)
    }
  }
  for (const stroke of strokes || []) {
    if (stroke.mode === 'clone') {
      const temp = canvas(c.width, c.height),
        t = draw(temp)
      t.scale(c.width / i.w, c.height / i.h)
      paintStroke(t, stroke, z, true)
      t.globalCompositeOperation = 'source-in'
      t.drawImage(c, stroke.offsetX || 0, stroke.offsetY || 0, i.w, i.h)
      ctx.drawImage(temp, 0, 0, i.w, i.h)
    } else paintStroke(ctx, stroke, z, mask)
  }
  ctx.restore()
  if (mask) {
    const out = draw(c)
    const density = i.maskDensity ?? 1
    if (density === 0) return
    // Reduce the mask's strength without changing the underlying image.
    if (density < 1) {
      ctx.save()
      ctx.globalAlpha = 1 - density
      ctx.fillStyle = 'white'
      if (i.maskInverted) ctx.globalCompositeOperation = 'destination-out'
      ctx.fillRect(0, 0, target.width, target.height)
      ctx.restore()
    }
    out.save()
    out.globalCompositeOperation = i.maskInverted ? 'destination-out' : 'destination-in'
    if (i.maskFeather) out.filter = 'blur(' + i.maskFeather * z + 'px)'
    out.drawImage(target, 0, 0)
    out.restore()
  }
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
export function textLayer(ctx: Ctx, i: Item, time = i.start) {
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
  if ('letterSpacing' in ctx) ctx.letterSpacing = (i.tracking || 0) + 'px'
  ctx.textAlign = i.align || 'center'
  ctx.textBaseline = 'alphabetic'
  const inset = i.textBox ? size * 0.32 : 0
  const x = i.align === 'left' ? inset : i.align === 'right' ? i.w - inset : i.w / 2
  const lines = wrap(ctx, i.text || '', Math.max(1, i.w - 2 * inset) + 0.5)
  const lyrics = i.type === 'caption' ? paintLyrics(ctx, i, time, lines, size) : undefined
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
  for (let j = 0; j < lines.length; j++) {
    const y = (i.h - (lines.length - 1) * spacing) / 2 + j * spacing + center
    if (y < 0 || y > i.h + size) continue
    const l = lines[j]
    if (!lyrics || i.lyrics?.mode !== 'Reveal') {
      if (i.outline) ctx.strokeText(l, x, y)
      ctx.fillText(l, x, y)
    }
    lyrics?.(l, j, x, y)
    if (i.underline) {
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
  if (i.type === 'image' || i.type === 'video' || i.type === 'adjust') {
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

type CacheEntry = { item: Item; source: Image | undefined; canvas: HTMLCanvasElement; w: number; h: number }
function unchanged(a: Item, b: Item) {
  if (a === b) return true
  // Moving or changing layer opacity doesn't invalidate pixels.
  if (a.type !== 'image' || b.type !== 'image') return false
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
export class Painter {
  private cache = new Map<string, CacheEntry>()
  private pixels = 0
  constructor(readonly resources: Resources) {}
  clear() {
    this.cache.clear()
    this.pixels = 0
  }
  private keep(id: string, entry: CacheEntry) {
    // Repainting many layers at once must not rebuild and scan a complete
    // cache array on every insertion. Map order is oldest insertion first.
    const drop = (key: string) => {
      const old = this.cache.get(key)
      if (old) {
        this.pixels -= old.w * old.h
        this.cache.delete(key)
      }
    }
    drop(id)
    const size = entry.w * entry.h
    if (size > 28e6) return
    while (this.pixels + size > 28e6 && this.cache.size) drop(this.cache.keys().next().value!)
    this.cache.set(id, entry)
    this.pixels += size
  }
  layer(i: Item, z: number, source?: Image, options: RenderOptions = {}) {
    const scale = Math.min(
      z,
      Math.sqrt((options.preview ? 5e6 : 64 * 1024 * 1024) / (i.w * i.h)),
      16384 / Math.max(i.w, i.h),
    )
    const w = Math.max(1, Math.round(i.w * scale)),
      h = Math.max(1, Math.round(i.h * scale))
    const base = i.maskSource ? this.resources.images.get(i.maskSource) : undefined
    const cacheable =
      !visibleWindows(i) &&
      (!i.maskSource || !!base) &&
      !options.plain &&
      (i.type === 'image' ||
        i.type === 'draw' ||
        i.type === 'text' ||
        i.type === 'shape' ||
        i.type === 'path')
    const cached = cacheable ? this.cache.get(i.id) : undefined
    if (cached && cached.w === w && cached.h === h && cached.source === source && unchanged(cached.item, i))
      return cached.canvas
    const c = canvas(w, h),
      // Keep the layer on the graphics card when the effects run there too.
      ctx = draw(c, (hasGrade(i.grade) || !!i.warp) && !graphicsCard())
    ctx.save()
    ctx.scale(w / i.w, h / i.h)
    ctx.imageSmoothingQuality = options.preview ? 'low' : 'high'
    raw(ctx, i, source, options.special, options.time)
    ctx.restore()
    if (!options.plain) {
      if (i.warp) distort(c, i.warp)
      if (i.strokes?.length) applyStrokes(c, i, scale, false)
      if (i.grade && hasGrade(i.grade)) applyGrade(c, i.grade, scale)
      if (i.windows && visibleWindows(i))
        applyWindows(c, i.windows, clamp((options.time ?? i.start) - i.start, 0, i.duration))
      if (i.strokes?.length || i.maskInverted || i.maskSource) applyStrokes(c, i, scale, true, base)
    }
    if (cacheable) this.keep(i.id, { item: i, w, h, source, canvas: c })
    return c
  }
  single(ctx: Ctx, i: Item, options: RenderOptions = {}, force = false) {
    if (i.hidden || i.opacity <= 0 || i.type === 'audio') return
    const src =
      i.type === 'adjust'
        ? ctx.canvas
        : options.media?.get(i.id) || (i.source ? this.resources.images.get(i.source) : undefined)
    if ((i.type === 'image' || i.type === 'video') && !src) return
    ctx.save()
    ctx.globalAlpha *= i.opacity
    ctx.globalCompositeOperation = i.blend
    options.transform?.(ctx, i)
    place(ctx, i)
    const m = ctx.getTransform(),
      z = Math.hypot(m.a, m.b)
    if (i.shadow) {
      ctx.shadowColor = i.shadowColor || '#000000'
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
    if (isolate && !options.plain) ctx.drawImage(this.layer(i, z, src, options), 0, 0, i.w, i.h)
    else raw(ctx, i, src, options.special, options.time)
    ctx.restore()
  }
  render(d: Doc, options: RenderOptions = {}) {
    const w = Math.round(options.width || d.width),
      h = Math.round(options.height || d.height)
    const out = options.target || canvas(w, h)
    if (out.width !== w) out.width = w
    if (out.height !== h) out.height = h
    const ctx = draw(out)
    ctx.clearRect(0, 0, w, h)
    const bg = options.background ?? d.background
    if (bg !== 'transparent') {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
    }
    ctx.save()
    ctx.scale(w / d.width, h / d.height)
    ctx.imageSmoothingQuality = options.preview ? 'low' : 'high'
    const items = options.items || d.items
    let base: Item | undefined
    for (const i of items) {
      if (!i.clipBelow) base = i
      if (i.hidden || (i.type === 'adjust' && (options.plain || !hasGrade(i.grade)))) continue
      if (i.clipBelow && base && base.type !== 'adjust') {
        const mask = canvas(w, h),
          m = draw(mask)
        m.save()
        m.scale(w / d.width, h / d.height)
        this.single(m, { ...base, blend: 'source-over', shadow: 0 }, options)
        m.restore()
        const content = canvas(w, h),
          cc = draw(content)
        cc.save()
        cc.scale(w / d.width, h / d.height)
        this.single(cc, { ...i, blend: 'source-over' }, options)
        cc.restore()
        cc.globalCompositeOperation = 'destination-in'
        cc.drawImage(mask, 0, 0)
        ctx.save()
        ctx.globalCompositeOperation = i.blend
        ctx.drawImage(content, 0, 0, d.width, d.height)
        ctx.restore()
      } else this.single(ctx, i, options)
    }
    ctx.restore()
    return out
  }
}
