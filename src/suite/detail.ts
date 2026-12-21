import { type Doc, type Item } from './model'
import { type Box } from './geometry'
import { type Ctx, type Image, type Painter, place, raw } from './render'
import { applyStrokes } from './strokes'
import { canvas, draw } from './media'
import { applyGrade, hasGrade } from './grade'
import { applyWindows, visibleWindows } from './windows'
import { distort } from './warp'
import { graphicsCard } from './gpu'

// The editor keeps one picture of the whole document, limited in size so
// edits stay quick. Zoomed into a large photo, that picture is too coarse.
// This draws only the visible part, at the full resolution of the screen.
export type Detail = { canvas: HTMLCanvasElement; box: Box }
type Options = {
  items?: Item[]
  plain?: boolean
  // Scale of the complete preview. Its cached layers fill in for those that
  // would take too long to draw again.
  soft: number
}
const maxPixels = 16e6
const maxStrokes = 60

// Only part of a layer, in its own units and as whole pixels.
type Part = { x: number; y: number; w: number; h: number; scale: number }
function needsAll(i: Item) {
  return !!i.warp || !!visibleWindows(i) || !!i.grade?.pixelate || !!i.strokes?.some((s) => s.mode === 'clone')
}
// The screen area in the units of a layer, with room for effects that reach
// past their own pixel.
function visiblePart(ctx: Ctx, i: Item, scale: number): Part | undefined {
  const m = ctx.getTransform().inverse(),
    { width, height } = ctx.canvas
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([x, y]) => m.transformPoint({ x, y }))
  let pad = 3 / scale
  if (i.shadow) pad += i.shadow * 2 + Math.max(Math.abs(i.shadowX || 0), Math.abs(i.shadowY || 0))
  if (i.grade) pad += (i.grade.blur || 0) * 3 + Math.abs(i.grade.split || 0)
  if (i.maskFeather) pad += i.maskFeather * 3
  const x = Math.max(0, Math.floor((Math.min(...corners.map((p) => p.x)) - pad) * scale)),
    y = Math.max(0, Math.floor((Math.min(...corners.map((p) => p.y)) - pad) * scale))
  const right = Math.min(Math.round(i.w * scale), Math.ceil((Math.max(...corners.map((p) => p.x)) + pad) * scale)),
    bottom = Math.min(Math.round(i.h * scale), Math.ceil((Math.max(...corners.map((p) => p.y)) + pad) * scale))
  if (right <= x || bottom <= y) return
  return { x, y, w: right - x, h: bottom - y, scale }
}
function strokesIn(i: Item, part: Part) {
  const { scale } = part
  return i.strokes?.filter((s) => {
    const reach = s.size * (0.5 + s.softness)
    let l = Infinity,
      t = Infinity,
      r = -Infinity,
      b = -Infinity
    for (const p of s.points) {
      l = Math.min(l, p.x)
      r = Math.max(r, p.x)
      t = Math.min(t, p.y)
      b = Math.max(b, p.y)
    }
    return (
      (r + reach) * scale > part.x &&
      (b + reach) * scale > part.y &&
      (l - reach) * scale < part.x + part.w &&
      (t - reach) * scale < part.y + part.h
    )
  })
}
function drawPart(painter: Painter, i: Item, part: Part, source: Image | undefined, below?: HTMLCanvasElement) {
  const { x, y, w, h, scale } = part,
    whole = { x, y, width: Math.round(i.w * scale), height: Math.round(i.h * scale) }
  // Work in rounded pixels, exactly like a complete layer of this size.
  const sx = whole.width / i.w,
    sy = whole.height / i.h
  const c = canvas(w, h),
    ctx = draw(c, (hasGrade(i.grade) || !!i.warp) && !graphicsCard())
  if (below) ctx.drawImage(below, 0, 0)
  else {
    ctx.save()
    ctx.translate(-x, -y)
    ctx.scale(sx, sy)
    ctx.imageSmoothingQuality = 'high'
    raw(ctx, i, source)
    ctx.restore()
  }
  if (i.warp) distort(c, i.warp)
  // Strokes and masks draw into an item the size of this part.
  const local: Item = {
    ...i,
    w: w / sx,
    h: h / sy,
    strokes: strokesIn(i, part)?.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p, x: p.x - x / sx, y: p.y - y / sy })),
    })),
  }
  if (local.strokes?.length) applyStrokes(c, local, scale, false)
  if (i.grade && hasGrade(i.grade)) applyGrade(c, i.grade, scale, whole)
  if (i.windows && visibleWindows(i)) applyWindows(c, i.windows, 0)
  const image = i.maskSource ? painter.resources.images.get(i.maskSource) : undefined
  if (i.strokes?.some((s) => s.mode === 'hide' || s.mode === 'show') || i.maskInverted || i.maskSource) {
    let base: HTMLCanvasElement | undefined
    if (image) {
      base = canvas(w, h)
      draw(base).drawImage(image, -x, -y, whole.width, whole.height)
    }
    applyStrokes(c, local, scale, true, base)
  }
  return c
}
function covers(d: Doc, i: Item) {
  return (
    i.w === d.width &&
    i.h === d.height &&
    i.x === d.width / 2 &&
    i.y === d.height / 2 &&
    i.scale === 1 &&
    !i.rotation &&
    !i.flipX &&
    !i.flipY
  )
}
function single(painter: Painter, ctx: Ctx, d: Doc, i: Item, options: Options) {
  if (i.hidden || i.opacity <= 0 || i.type === 'audio') return
  const source = i.source ? painter.resources.images.get(i.source) : undefined
  if (i.type === 'image' && !source) return
  ctx.save()
  try {
    ctx.globalAlpha *= i.opacity
    ctx.globalCompositeOperation = i.blend
    const isolate =
      visibleWindows(i) ||
      i.type === 'adjust' ||
      i.warp ||
      i.shadow ||
      i.strokes?.length ||
      i.maskInverted ||
      i.maskSource ||
      hasGrade(i.grade)
    const outer = ctx.getTransform().a
    place(ctx, i)
    if (!isolate || options.plain) {
      raw(ctx, i, source)
      return
    }
    const z = outer * i.scale
    if (i.shadow) {
      ctx.shadowColor = i.shadowColor || '#000000'
      ctx.shadowBlur = i.shadow * z
      ctx.shadowOffsetX = (i.shadowX || 0) * z
      ctx.shadowOffsetY = (i.shadowY || 0) * z
    }
    const all = needsAll(i)
    const visible = visiblePart(ctx, i, z)
    if (!visible) return
    const part = all ? { x: 0, y: 0, w: Math.round(i.w * z), h: Math.round(i.h * z), scale: z } : visible
    const slow =
      part.w * part.h > (all && !graphicsCard() ? 4e6 : 2 * maxPixels) ||
      Math.max(part.w, part.h) > 16384 ||
      (strokesIn(i, part)?.length || 0) > maxStrokes
    if (i.type === 'adjust') {
      // The picture so far is only this part of the document.
      const box = { x: -ctx.getTransform().e, y: -ctx.getTransform().f, w: ctx.canvas.width, h: ctx.canvas.height }
      if (slow || all) throw new TooSlow()
      const c = drawPart(painter, i, { ...box, scale: z }, undefined, ctx.canvas)
      ctx.resetTransform()
      ctx.drawImage(c, 0, 0)
    } else if (slow)
      ctx.drawImage(painter.layer(i, options.soft * i.scale, source, { preview: true }), 0, 0, i.w, i.h)
    else {
      const sx = i.w / Math.round(i.w * z),
        sy = i.h / Math.round(i.h * z)
      ctx.drawImage(drawPart(painter, i, part, source), part.x * sx, part.y * sy, part.w * sx, part.h * sy)
    }
  } finally {
    ctx.restore()
  }
}
class TooSlow extends Error {}
// Whole pixels of the document at this scale that cover the visible box.
export function detailBox(d: Doc, visible: Box, scale: number): Box | undefined {
  const x = Math.max(0, Math.floor(visible.x * scale)),
    y = Math.max(0, Math.floor(visible.y * scale)),
    right = Math.min(Math.floor(d.width * scale), Math.ceil((visible.x + visible.w) * scale)),
    bottom = Math.min(Math.floor(d.height * scale), Math.ceil((visible.y + visible.h) * scale))
  if (right <= x || bottom <= y || (right - x) * (bottom - y) > maxPixels) return
  return { x: x / scale, y: y / scale, w: (right - x) / scale, h: (bottom - y) / scale }
}
// Adjustment layers read the picture below them, so it has to reach past the
// screen as far as their effects do. The extra border is cut off at the end.
export function renderDetail(
  painter: Painter,
  d: Doc,
  box: Box,
  scale: number,
  options: Options,
): Detail | undefined {
  let reach = 0
  if (!options.plain)
    for (const { type, hidden, grade: g, maskFeather } of options.items || d.items)
      if (type === 'adjust' && !hidden && hasGrade(g))
        reach += (g?.blur || 0) * 3 + Math.abs(g?.split || 0) + (maskFeather || 0) * 3 + (g?.sharpen ? 1 / scale : 0)
  if (!reach) return renderBox(painter, d, box, scale, options)
  reach = Math.ceil(reach * scale + 1) / scale
  const wide = detailBox(
    d,
    { x: box.x - reach, y: box.y - reach, w: box.w + 2 * reach, h: box.h + 2 * reach },
    scale,
  )
  const full = wide && renderBox(painter, d, wide, scale, options)
  if (!full) return
  const c = canvas(box.w * scale, box.h * scale)
  draw(c).drawImage(full.canvas, Math.round((wide.x - box.x) * scale), Math.round((wide.y - box.y) * scale))
  return { canvas: c, box }
}
function renderBox(painter: Painter, d: Doc, box: Box, scale: number, options: Options): Detail | undefined {
  const w = Math.round(box.w * scale),
    h = Math.round(box.h * scale)
  const layer = () => {
    const c = canvas(w, h),
      ctx = draw(c)
    ctx.imageSmoothingQuality = 'high'
    ctx.setTransform(scale, 0, 0, scale, -Math.round(box.x * scale), -Math.round(box.y * scale))
    return ctx
  }
  const ctx = layer()
  if (d.background !== 'transparent') {
    ctx.fillStyle = d.background
    ctx.fillRect(box.x, box.y, box.w, box.h)
  }
  try {
    let base: Item | undefined
    for (const i of options.items || d.items) {
      if (!i.clipBelow) base = i
      if (i.hidden || (i.type === 'adjust' && (options.plain || !hasGrade(i.grade)))) continue
      if (i.type === 'adjust' && !covers(d, i)) return
      if (i.clipBelow && base && base.type !== 'adjust') {
        const mask = layer(),
          content = layer()
        single(painter, mask, d, { ...base, blend: 'source-over', shadow: 0 }, options)
        single(painter, content, d, { ...i, blend: 'source-over' }, options)
        content.resetTransform()
        content.globalCompositeOperation = 'destination-in'
        content.drawImage(mask.canvas, 0, 0)
        ctx.save()
        ctx.resetTransform()
        ctx.globalCompositeOperation = i.blend
        ctx.drawImage(content.canvas, 0, 0)
        ctx.restore()
      } else single(painter, ctx, d, i, options)
    }
  } catch (e) {
    if (e instanceof TooSlow) return
    throw e
  }
  return { canvas: ctx.canvas, box }
}
