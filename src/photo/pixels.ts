import { type Doc, type Point, type Item, item } from '../suite/model'
import { type Ctx, place, outline } from '../suite/render'
import { type Workbench } from '../suite/workbench'
import { type Box, area } from '../suite/geometry'
import { canvas, draw, sourceItem } from '../suite/media'
import { asSource, cropDoc, selectRegion } from './operations'
import { matteBox, expandAlpha, repairPixels, backdrop } from './matte'
import { type Words, fillGap, ownColor } from './assist'

export type Operation = 'New' | 'Add' | 'Subtract' | 'Intersect'
export type Picker = 'Object' | 'Rectangle' | 'Ellipse' | 'Lasso' | 'Wand' | 'Hair'
export type Area = {
  width: number
  height: number
  mask: HTMLCanvasElement
  box: Box
  edges: Path2D
  tint: HTMLCanvasElement
  /** Hair and soft edges were worked out, so their colors are mixed with the background's. */
  fine?: boolean
}
export type Patch =
  'mask' | 'hide' | 'copy' | 'merged' | 'fill' | 'adjust' | 'repair' | 'fill gap' | 'crop' | 'blur'
export const stamp = (d: Pick<Doc, 'width' | 'height'>) => {
  const k = Math.min(1, Math.sqrt((16 * 1024 * 1024) / (d.width * d.height)))
  return canvas(Math.max(1, Math.round(d.width * k)), Math.max(1, Math.round(d.height * k)))
}
function atScale(c: HTMLCanvasElement, d: Pick<Doc, 'width' | 'height'>) {
  const ctx = draw(c, true)
  ctx.scale(c.width / d.width, c.height / d.height)
  return ctx
}
export function alphaPlane(img: HTMLCanvasElement) {
  const { width: w, height: h } = img
  const values = new Uint8Array(w * h)
  const data = draw(img, true).getImageData(0, 0, w, h).data
  for (let j = 0; j < values.length; j++) values[j] = data[j * 4 + 3]
  return values
}
export function fromAlpha(w: number, h: number, data: Uint8Array) {
  const out = canvas(w, h),
    ctx = draw(out, true)
  const img = ctx.createImageData(w, h)
  img.data.fill(255)
  for (let j = 0; j < data.length; j++) img.data[j * 4 + 3] = data[j]
  ctx.putImageData(img, 0, 0)
  return out
}
function boxScaled(b: Box, width: number, height: number, c: HTMLCanvasElement) {
  const k = width / c.width,
    l = height / c.height,
    x = Math.floor(b.x * k),
    y = Math.floor(b.y * l)
  return { x, y, w: Math.ceil((b.x + b.w) * k) - x, h: Math.ceil((b.y + b.h) * l) - y }
}
export function shape(c: Ctx, type: Picker, points: Point[]) {
  const r = area(points[0], points.at(-1)!)
  c.beginPath()
  if (type === 'Lasso') outline(c, points, false, true)
  else if (type === 'Ellipse') c.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
  else c.rect(r.x, r.y, r.w, r.h)
}
export function drawArea(d: Doc, type: Picker, points: Point[]) {
  const out = stamp(d),
    ctx = atScale(out, d)
  ctx.fillStyle = '#fff'
  shape(ctx, type, points)
  ctx.fill()
  return out
}
function trace(c: HTMLCanvasElement, w: number, h: number) {
  const scale = Math.min(1, Math.sqrt(1e6 / (c.width * c.height)))
  const b = canvas(Math.round(c.width * scale), Math.round(c.height * scale))
  draw(b, true).drawImage(c, 0, 0, b.width, b.height)
  const a = alphaPlane(b),
    kx = w / b.width,
    ky = h / b.height
  const path = new Path2D()
  // Merge straight runs. The path is only for display, the complete alpha
  // plane remains available for a full-resolution extraction or mask.
  let segments = 0
  for (let pass = 0; pass < 2; pass++) {
    const across = pass ? b.height : b.width,
      down = pass ? b.width : b.height
    const stride = pass ? b.width : 1,
      row = pass ? 1 : b.width
    for (let y = 0; y <= down && segments < 90000; y++) {
      let start = -1
      for (let x = 0; x <= across; x++) {
        const k = y * row + x * stride
        const hit = x < across && (y > 0 && a[k - row] >= 128) !== (y < down && a[k] >= 128)
        if (hit && start < 0) start = x
        if (!hit && start >= 0) {
          if (pass) {
            path.moveTo(y * kx, start * ky)
            path.lineTo(y * kx, x * ky)
          } else {
            path.moveTo(start * kx, y * ky)
            path.lineTo(x * kx, y * ky)
          }
          segments++
          start = -1
        }
      }
    }
  }
  const ctx = draw(b)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = '#ff9255'
  ctx.fillRect(0, 0, b.width, b.height)
  return { edges: path, tint: b }
}
export function selectedArea(
  d: Doc,
  c: HTMLCanvasElement,
  previous?: Area,
  mode: Operation = 'New',
): Area | undefined {
  const { width, height } = d
  let mask = c
  if (previous && mode !== 'New') {
    mask = canvas(c.width, c.height)
    const ctx = draw(mask, true)
    ctx.drawImage(previous.mask, 0, 0)
    ctx.globalCompositeOperation =
      mode === 'Subtract' ? 'destination-out' : mode === 'Intersect' ? 'destination-in' : 'source-over'
    ctx.drawImage(c, 0, 0)
  }
  const bounds = matteBox(alphaPlane(mask), mask.width, mask.height)
  if (!bounds) return
  return { mask, width, height, box: boxScaled(bounds, width, height, mask), ...trace(mask, width, height) }
}
export function refine(d: Doc, a: Area, change: 'invert' | 'grow' | 'shrink' | 'soften', amount = 1) {
  const { mask } = a,
    w = mask.width,
    h = mask.height
  let c = canvas(w, h)
  const ctx = draw(c, true)
  if (change === 'invert') {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(mask, 0, 0)
  } else if (change === 'soften') {
    ctx.filter = 'blur(' + (amount * w) / d.width + 'px)'
    ctx.drawImage(mask, 0, 0)
  } else {
    const radius = Math.max(1, (amount * w) / d.width)
    c = fromAlpha(w, h, expandAlpha(alphaPlane(mask), w, h, change === 'grow' ? radius : -radius))
  }
  return selectedArea(d, c)
}
export function raster(
  d: Doc,
  w: Workbench,
  target: Item | undefined,
  merged: boolean,
  width: number,
  height: number,
) {
  if (merged) return w.paint.render(d, { width, height })
  if (!target || target.type === 'adjust') throw Error('Select a source layer or turn on Sample merged.')
  return w.paint.render(
    {
      ...d,
      background: 'transparent',
      items: [{ ...target, opacity: 1, blend: 'source-over', shadow: 0, hidden: false }],
    },
    { width, height },
  )
}
export async function sampleSelection(
  w: Workbench,
  action: 'wand' | 'alpha' | 'subject',
  point: Point,
  tolerance: number,
  contiguous: boolean,
  merged: boolean,
) {
  const d = w.d,
    layer = w.record
  await w.media.ready(d)
  const size = stamp(d)
  const img = raster(d, w, layer, merged, size.width, size.height)
  if (action === 'alpha') return fromAlpha(img.width, img.height, alphaPlane(img))
  const pixels = draw(img).getImageData(0, 0, img.width, img.height).data
  if (action === 'subject') {
    const { alpha, quality } = backdrop(pixels, img.width, img.height, tolerance)
    if (quality < 0.26) w.s.tell('Varied background. Refine with Add or Subtract.')
    return fromAlpha(img.width, img.height, alpha)
  }
  const data = selectRegion(
    pixels,
    img.width,
    img.height,
    (point.x * img.width) / d.width,
    (point.y * img.height) / d.height,
    tolerance,
    contiguous,
  )
  for (let j = 0; j < data.length; j++) data[j] *= 255
  return fromAlpha(img.width, img.height, data)
}

export function maskInLayer(i: Item, a: Area) {
  // Convert the selection from canvas coordinates into the transformed
  // layer's local UVs, so rotations, flips and later moves keep registration.
  const k = Math.min(1, 16384 / Math.max(i.w, i.h), Math.sqrt((16 * 1024 * 1024) / (i.w * i.h)))
  const mask = canvas(Math.round(i.w * k), Math.round(i.h * k)),
    ctx = draw(mask)
  place(ctx, i)
  const inverse = ctx.getTransform().inverse()
  ctx.setTransform(mask.width / i.w, 0, 0, mask.height / i.h, 0, 0)
  ctx.transform(inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f)
  ctx.drawImage(a.mask, 0, 0, a.width, a.height)
  return mask
}

function extract(w: Workbench, d: Doc, a: Area, op: Patch, color: string, target?: Item) {
  let { x, y, w: width, h: height } = a.box
  if (op === 'repair') {
    const pad = Math.min(85, Math.ceil(Math.max(width, height) * 0.34 + 8))
    const right = Math.min(d.width, x + width + pad),
      bottom = Math.min(d.height, y + height + pad)
    x = Math.max(0, x - pad)
    y = Math.max(0, y - pad)
    width = right - x
    height = bottom - y
    if (width * height > 2600000)
      throw Error('Repair smaller areas at a time, up to 2.6 megapixels with padding.')
  }
  const c = canvas(width, height),
    ctx = draw(c, true)
  const paint = () => ctx.drawImage(a.mask, -x, -y, a.width, a.height)
  if (op === 'fill') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, width, height)
  } else {
    const source = raster(d, w, target, op !== 'copy', d.width, d.height)
    ctx.drawImage(source, -x, -y)
  }
  if (op === 'repair') {
    const src = ctx.getImageData(0, 0, width, height)
    ctx.clearRect(0, 0, width, height)
    paint()
    src.data.set(repairPixels(src.data, alphaPlane(c), width, height))
    ctx.putImageData(src, 0, 0)
  } else {
    ctx.globalCompositeOperation = 'destination-in'
    paint()
  }
  return { c, x: x + width / 2, y: y + height / 2 }
}

export async function applySelection(
  w: Workbench,
  a: Area,
  op: Patch,
  color: string,
  say: Words = () => {},
  signal?: AbortSignal,
) {
  const d = w.d,
    i = w.record
  // Also stops a result that was still being stored when the person canceled.
  const check = () => {
    signal?.throwIfAborted()
    if (w.d !== d) throw Error('The document changed. Retry the selection edit.')
  }
  if (a.width !== d.width || a.height !== d.height) throw Error('The canvas size changed. Reselect the area.')
  if (op === 'crop') {
    w.s.edit(cropDoc(d, a.box), 'Crop to selection')
    return
  }
  if (d.sources.length >= 500) throw Error('Reduce the number of sources first.')
  if (op === 'mask' || op === 'hide') {
    if (!i || i.locked) throw Error('Select an unlocked layer to mask.')
    const src = await asSource(w, maskInLayer(i, a), 'Mask · ' + i.name)
    check()
    const items = d.items.map((q) =>
      q === i
        ? {
            ...q,
            cutout: undefined,
            maskSource: src.id,
            maskInverted: op === 'hide',
            maskDisabled: false,
            maskDensity: 1,
            maskFeather: 0,
            strokes: q.strokes?.filter((row) => row.mode !== 'hide' && row.mode !== 'show'),
          }
        : q,
    )
    w.s.update({ sources: [...d.sources, src], items }, 'Replace layer mask')
    return
  }
  if (op === 'adjust' || op === 'blur') {
    const src = await asSource(w, a.mask, 'Selection mask')
    const name = op === 'blur' ? 'Background blur' : 'Local adjustment'
    const layer = item('adjust', name, {
      x: d.width / 2,
      y: d.height / 2,
      w: d.width,
      h: d.height,
      maskSource: src.id,
      maskInverted: op === 'blur',
      maskFeather: op === 'blur' ? 6 : 0,
      grade: op === 'blur' ? { blur: 12 } : { exposure: 0.25 },
    })
    check()
    w.add([layer], name, { sources: [...d.sources, src] })
    return
  }
  await w.media.ready(d)
  check()
  const { c, x, y } = op === 'fill gap' ? await fillGap(w, d, a, say, signal) : extract(w, d, a, op, color, i)
  if (a.fine && (op === 'merged' || op === 'copy'))
    await ownColor(w, d, a, c, op === 'merged' ? undefined : i, signal)
  check()
  const name =
    op === 'fill'
      ? 'Color fill'
      : op === 'fill gap'
        ? 'Filled gap'
        : op === 'repair'
          ? 'Spot repair'
          : op === 'merged'
            ? 'Composite selection'
            : 'Cutout'
  const src = await asSource(w, c, name)
  check()
  w.add([sourceItem(src, d, { x, y, w: c.width, h: c.height, name })], name, { sources: [...d.sources, src] })
}
