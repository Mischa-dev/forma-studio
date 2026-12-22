import { type BrushStyle, type Item, type Stroke, type StrokePoint } from './model'
import { canvas, draw } from './media'
import { type Ctx, type Image, outline } from './render'
import { type Marks, type Place, brushReach, curve, marksOf, settlePaint, stampDabs, wetEdge } from './brush'

// Brush strokes are vectors in the document. On screen they are kept as pixels:
// a finished picture that only ever gains strokes, and a live one that adds the
// stroke in progress. A brush move then repaints the pixels it touched, however
// many strokes came before it.

/** Whole pixels. */
export type Rect = { x: number; y: number; w: number; h: number }
/** Layer units to pixels. `z` scales blurs, `kx` and `ky` include rounding. */
export type Raster = {
  w: number
  h: number
  kx: number
  ky: number
  z: number
}

export const raster = (i: Item, w: number, h: number, z: number): Raster => ({
  w,
  h,
  kx: w / i.w,
  ky: h / i.h,
  z,
})
export const isMask = (s: Stroke) => s.mode === 'hide' || s.mode === 'show'
const none: Stroke[] = []
export function split(strokes: Stroke[] = none) {
  if (!strokes.some(isMask)) return { paint: strokes, mask: none }
  return {
    paint: strokes.filter((s) => !isMask(s)),
    mask: strokes.filter(isMask),
  }
}
export function union(a?: Rect, b?: Rect): Rect | undefined {
  if (!a || !b) return a || b
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  }
}
export function intersect(a: Rect, b: Rect): Rect | undefined {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y),
    w = Math.min(a.x + a.w, b.x + b.w) - x,
    h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : undefined
}
export const grow = (r: Rect, n: number): Rect => ({
  x: r.x - n,
  y: r.y - n,
  w: r.w + 2 * n,
  h: r.h + 2 * n,
})
export const within = (r: Rect, w: number, h: number) => intersect(r, { x: 0, y: 0, w, h })

const blurOf = (s: Stroke, z: number) =>
  s.brush ? wetEdge(s) * z : s.softness > 0.01 ? Math.max(0.1, z * s.size * s.softness * 0.32) : 0
/** Pixels a stroke can touch, from one of its points onward. */
export function strokeRect(s: Stroke, r: Raster, from = 0) {
  let l = Infinity,
    t = Infinity,
    b = -Infinity,
    e = -Infinity
  for (let j = Math.max(0, from); j < s.points.length; j++) {
    const { x, y } = s.points[j]
    if (x < l) l = x
    if (x > e) e = x
    if (y < t) t = y
    if (y > b) b = y
  }
  if (l > e) return
  const reach = brushReach(s) * Math.max(r.kx, r.ky) + 3 * blurOf(s, r.z) + 2
  const x = Math.floor(l * r.kx - reach),
    y = Math.floor(t * r.ky - reach)
  return within(
    {
      x,
      y,
      w: Math.ceil(e * r.kx + reach) - x,
      h: Math.ceil(b * r.ky + reach) - y,
    },
    r.w,
    r.h,
  )
}
const samePoint = (a: StrokePoint, b: StrokePoint) =>
  a === b || (a.x === b.x && a.y === b.y && a.p === b.p && a.t === b.t && a.a === b.a)
/** First point whose neighborhood differs, or 0 when the strokes are unrelated. */
export function continues(a: Stroke, b: Stroke) {
  const n = a.points.length
  if (
    a.id !== b.id ||
    a.mode !== b.mode ||
    a.size !== b.size ||
    a.softness !== b.softness ||
    a.opacity !== b.opacity ||
    a.color !== b.color ||
    a.brush !== b.brush ||
    a.offsetX !== b.offsetX ||
    a.offsetY !== b.offsetY ||
    n > b.points.length ||
    n < 4
  )
    return 0
  // The first pen reading with pressure turns the whole line into a ribbon.
  if (a.points.some((p) => p.p !== undefined) !== b.points.some((p) => p.p !== undefined)) return 0
  for (let j = 0; j < n; j++) if (!samePoint(a.points[j], b.points[j])) return 0
  // Curves and ribbon edges near the old end depend on the point after it.
  return n - 3
}
function common(a: Stroke[], b: Stroke[]) {
  const n = Math.min(a.length, b.length)
  let j = 0
  while (j < n && a[j] === b[j]) j++
  return j
}
/** Pixels that can differ between two versions of a stroke list. */
export function changedRect(a: Stroke[], b: Stroke[], r: Raster) {
  const n = common(a, b)
  if (a.length === n + 1 && b.length === n + 1) {
    const from = continues(a[n], b[n])
    if (from) return strokeRect(b[n], r, from)
  }
  let out: Rect | undefined
  for (const s of [...a.slice(n), ...b.slice(n)]) out = union(out, strokeRect(s, r))
  return out
}

const TAU = Math.PI * 2
// Stamping gives a crisp pen line the same edge however much of it is drawn at once.
const penLine: BrushStyle = {
  tip: 'round',
  flow: 1,
  spacing: 0.04,
  scatter: 0,
  vary: 0,
  turn: 0,
  angle: 0,
  roundness: 1,
  pressSize: 0.92,
  pressFlow: 0,
  tilt: 0,
  grainDepth: 0,
  grainSize: 1,
  wet: 0,
}
const pressed = (s: Stroke) => s.points.some((v) => v.p !== undefined)
const stamped = (s: Stroke): Stroke =>
  s.brush || s.softness > 0.01 || !pressed(s) ? s : { ...s, brush: penLine }

/** Trace a soft line whose width follows the pen, as circles joined by straight sides. */
function ribbon(ctx: Ctx, s: Stroke, near?: Rect) {
  const p = s.points,
    half = (q: StrokePoint) => (s.size * (0.08 + 0.92 * (q.p ?? 1))) / 2
  let from = p[0],
    a = half(from)
  // Circles all turn the same way, so overlaps fill once and stay even.
  const out = (q: StrokePoint, r: number) =>
    near && (q.x + r < near.x || q.y + r < near.y || q.x - r > near.x + near.w || q.y - r > near.y + near.h)
  const dot = (q: StrokePoint, r: number) => {
    if (out(q, r)) return
    ctx.moveTo(q.x + r, q.y)
    ctx.arc(q.x, q.y, r, 0, TAU)
  }
  const join = (to: StrokePoint, end: boolean) => {
    const b = half(to),
      dx = to.x - from.x,
      dy = to.y - from.y,
      d = Math.hypot(dx, dy)
    if (d < Math.min(a, b) * 0.12 && !end) return
    if (d > 1e-6 && !(near && out({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, d / 2 + Math.max(a, b)))) {
      const nx = dy / d,
        ny = -dx / d
      ctx.moveTo(from.x + nx * a, from.y + ny * a)
      ctx.lineTo(to.x + nx * b, to.y + ny * b)
      ctx.lineTo(to.x - nx * b, to.y - ny * b)
      ctx.lineTo(from.x - nx * a, from.y - ny * a)
      ctx.closePath()
    }
    dot(to, b)
    from = to
    a = b
  }
  dot(from, a)
  const step = Math.max(s.size * 0.12, 0.3)
  for (let j = 1; j < p.length; j++) {
    const last = j === p.length - 1
    curve(p, j, last, step, (q) => join(q, last))
  }
}
function paintStroke(ctx: Ctx, s: Stroke, z: number, mask = false, near?: Rect) {
  const p = s.points
  if (!p.length) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalCompositeOperation = compositing(s)
  ctx.strokeStyle = ctx.fillStyle = mask ? '#fff' : s.color
  ctx.globalAlpha = s.opacity
  const blur = blurOf(s, z)
  if (blur) ctx.filter = 'blur(' + blur + 'px)'
  ctx.beginPath()
  if (p.length > 1 && pressed(s)) {
    ribbon(ctx, s, near)
    ctx.fill()
  } else if (p.length === 1) {
    ctx.arc(p[0].x, p[0].y, (s.size * (0.08 + 0.92 * (p[0].p ?? 1))) / 2, 0, TAU)
    ctx.fill()
  } else {
    ctx.lineWidth = s.size
    outline(ctx, p, true)
    ctx.stroke()
  }
  ctx.restore()
}
const compositing = (s: Stroke) =>
  s.mode === 'hide' || s.mode === 'erase' ? ('destination-out' as const) : ('source-over' as const)

/** The marks of the stroke in progress, so a brush move only stamps new ones. */
type Fresh = { marks?: Marks; canvas?: HTMLCanvasElement; drawn: number }
/** Coverage of a textured stroke inside `box`, in white. */
function coverage(s: Stroke, r: Raster, box: Rect, origin?: Point, fresh?: Fresh) {
  const c = canvas(box.w, box.h),
    ctx = draw(c),
    at: Place = { kx: r.kx, ky: r.ky, ...box }
  let marks: Marks
  if (fresh) {
    const before = fresh.marks
    marks = fresh.marks = marksOf(s, before)
    const pad = Math.ceil(3 * wetEdge(s) * r.z),
      w = r.w + 2 * pad,
      h = r.h + 2 * pad
    if (!fresh.canvas || fresh.canvas.width !== w || fresh.canvas.height !== h) {
      fresh.canvas = canvas(w, h)
      fresh.drawn = 0
    } else if (marks !== before) {
      draw(fresh.canvas).clearRect(0, 0, w, h)
      fresh.drawn = 0
    }
    stampDabs(draw(fresh.canvas), s, marks.settled, { ...at, x: -pad, y: -pad, w, h }, fresh.drawn)
    fresh.drawn = marks.settled.length
    ctx.drawImage(fresh.canvas, -box.x - pad, -box.y - pad)
  } else {
    marks = marksOf(s)
    stampDabs(ctx, s, marks.settled, at)
  }
  stampDabs(ctx, s, marks.tail, at)
  settlePaint(c, s, at, r.z, origin)
  return c
}
type Point = { x: number; y: number }
type Adding = {
  clip?: Rect
  /** What a clone stroke copies from. */
  before?: HTMLCanvasElement
  /** Where this picture starts in its layer, in layer units. */
  origin?: Point
  fresh?: Fresh
}
/** Add one stroke to a picture. */
function addStroke(c: HTMLCanvasElement, s: Stroke, r: Raster, mask: boolean, o: Adding = {}) {
  s = stamped(s)
  let box = strokeRect(s, r)
  if (box && o.clip) box = intersect(box, o.clip)
  if (!box) return
  const ctx = draw(c)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.w, box.h)
  ctx.clip()
  // Blurred edges need the paint around the box too.
  const around = grow(box, Math.ceil(3 * blurOf(s, r.z)))
  if (s.mode === 'clone' || s.brush) {
    const temp = s.brush ? coverage(s, r, around, o.origin, o.fresh) : canvas(around.w, around.h),
      t = draw(temp)
    if (!s.brush) {
      t.setTransform(r.kx, 0, 0, r.ky, -around.x, -around.y)
      paintStroke(t, s, r.z, true)
    }
    t.globalCompositeOperation = 'source-in'
    if (s.mode === 'clone') {
      t.setTransform(r.kx, 0, 0, r.ky, -around.x, -around.y)
      t.drawImage(o.before || c, s.offsetX || 0, s.offsetY || 0, r.w / r.kx, r.h / r.ky)
    } else if (!mask) {
      t.setTransform(1, 0, 0, 1, 0, 0)
      t.fillStyle = s.color
      t.fillRect(0, 0, around.w, around.h)
    }
    if (s.brush) {
      ctx.globalAlpha = s.opacity
      ctx.globalCompositeOperation = compositing(s)
    }
    ctx.drawImage(temp, around.x, around.y)
  } else {
    ctx.scale(r.kx, r.ky)
    paintStroke(ctx, s, r.z, mask, {
      x: around.x / r.kx,
      y: around.y / r.ky,
      w: around.w / r.kx,
      h: around.h / r.ky,
    })
  }
  ctx.restore()
}
export function copy(c: HTMLCanvasElement) {
  const out = canvas(c.width, c.height)
  draw(out).drawImage(c, 0, 0)
  return out
}
/** Replace one rectangle of a picture with the same rectangle of another. */
export function replace(to: HTMLCanvasElement, from: HTMLCanvasElement, r: Rect) {
  const ctx = draw(to)
  ctx.clearRect(r.x, r.y, r.w, r.h)
  ctx.drawImage(from, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h)
}

// Undo repaints at most this many strokes, and only where they changed.
const undoDepth = 24
export class StrokePixels {
  /** Everything, including the stroke in progress. */
  live: HTMLCanvasElement
  private shown: Stroke[]
  private done?: HTMLCanvasElement
  private finished: Stroke[] = none
  private back?: HTMLCanvasElement
  private earlier: Stroke[] = none
  private fresh?: Fresh
  /** `ready` may supply pixels that already hold some of the strokes. */
  constructor(
    private r: Raster,
    private mask: boolean,
    private base: () => HTMLCanvasElement,
    strokes: Stroke[],
    ready?: { canvas: HTMLCanvasElement; strokes: Stroke[] },
  ) {
    if (ready && ready.strokes.length && common(ready.strokes, strokes) === ready.strokes.length) {
      this.shown = this.finished = this.earlier = ready.strokes
      this.done = copy(ready.canvas)
      this.back = copy(ready.canvas)
      this.live = copy(ready.canvas)
      this.update(strokes)
    } else {
      this.shown = strokes
      this.live = this.build(strokes)
    }
  }
  get pixels() {
    return ((this.done ? 3 : 1) + (this.fresh?.canvas ? 1 : 0)) * this.r.w * this.r.h
  }
  private add(c: HTMLCanvasElement, s: Stroke, clip?: Rect, before?: HTMLCanvasElement) {
    const drawing = this.fresh?.marks?.stroke.id === s.id
    addStroke(c, s, this.r, this.mask, { clip, before, fresh: drawing ? this.fresh : undefined })
  }
  private build(strokes: Stroke[]) {
    const c = this.base()
    if (!strokes.length) {
      this.done = this.back = undefined
      this.finished = this.earlier = none
      return c
    }
    const last = strokes.length - 1,
      first = Math.max(0, last - undoDepth)
    for (let j = 0; j < first; j++) this.add(c, strokes[j])
    this.back = c
    this.earlier = strokes.slice(0, first)
    this.done = copy(c)
    for (let j = first; j < last; j++) this.add(this.done, strokes[j])
    this.finished = strokes.slice(0, last)
    const live = copy(this.done)
    this.add(live, strokes[last])
    return live
  }
  /** Drop finished strokes that are gone. False when it has to start over. */
  private rewind(next: Stroke[]) {
    const { done, back, earlier } = this,
      keep = common(this.finished, next)
    if (!done || !back || earlier.length > keep) return false
    if (keep === this.finished.length) return true
    const again = this.finished.slice(earlier.length, keep)
    let clip: Rect | undefined
    for (const s of this.finished.slice(keep)) clip = union(clip, strokeRect(s, this.r))
    // A clone stroke may copy from anywhere, so its surroundings must be exact.
    if (again.some((s) => s.mode === 'clone')) clip = { x: 0, y: 0, w: this.r.w, h: this.r.h }
    if (clip) {
      replace(done, back, clip)
      for (const s of again) this.add(done, s, clip)
    }
    this.finished = this.finished.slice(0, keep)
    return true
  }
  update(next: Stroke[]) {
    const dirty = changedRect(this.shown, next, this.r)
    this.shown = next
    if (!this.rewind(next)) {
      this.live = this.build(next)
      return
    }
    const done = this.done!,
      back = this.back!
    if (this.finished.length < next.length - 1) {
      for (const s of next.slice(this.finished.length, -1)) this.add(done, s)
      this.finished = next.slice(0, -1)
      const n = this.finished.length - undoDepth
      if (n > this.earlier.length) {
        for (const s of next.slice(this.earlier.length, n)) this.add(back, s)
        this.earlier = next.slice(0, n)
      }
    }
    if (!dirty) return
    replace(this.live, done, dirty)
    if (this.finished.length === next.length) return
    const last = stamped(next.at(-1)!)
    if (last.brush) {
      const fresh = (this.fresh ??= { drawn: 0 })
      addStroke(this.live, last, this.r, this.mask, { clip: dirty, before: done, fresh })
    } else this.add(this.live, last, dirty, done)
  }
}

export function maskBase(i: Item, w: number, h: number, base?: Image) {
  const c = canvas(w, h),
    ctx = draw(c)
  if (base) ctx.drawImage(base, 0, 0, w, h)
  else if (!i.maskSource) {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, w, h)
  }
  return c
}
export const masked = (i: Item, strokes: Stroke[]) =>
  !i.maskDisabled && !!(strokes.length || i.maskInverted || i.maskSource)
/** How far a mask change spreads once it is feathered. */
export const featherReach = (i: Item, z: number) => (i.maskFeather ? Math.ceil(3 * i.maskFeather * z) + 2 : 0)
/** Cut `c` by a mask. With `area`, `c` holds only that rectangle of the layer. */
export function applyMask(c: HTMLCanvasElement, mask: HTMLCanvasElement, i: Item, z: number, area?: Rect) {
  const density = i.maskDensity ?? 1
  if (density === 0) return
  const all = { x: 0, y: 0, w: mask.width, h: mask.height }
  const a = area || all
  const box = intersect(grow(a, featherReach(i, z)), all)
  if (!box) return
  let from = mask
  // Reduce the mask's strength without changing the underlying image.
  if (density < 1 || box.w < mask.width || box.h < mask.height) {
    from = canvas(box.w, box.h)
    const ctx = draw(from)
    ctx.drawImage(mask, -box.x, -box.y)
    if (density < 1) {
      ctx.globalAlpha = 1 - density
      ctx.fillStyle = 'white'
      if (i.maskInverted) ctx.globalCompositeOperation = 'destination-out'
      ctx.fillRect(0, 0, box.w, box.h)
    }
  }
  const out = draw(c)
  out.save()
  out.setTransform(1, 0, 0, 1, 0, 0)
  out.globalCompositeOperation = i.maskInverted ? 'destination-out' : 'destination-in'
  if (i.maskFeather) out.filter = 'blur(' + i.maskFeather * z + 'px)'
  out.drawImage(from, box.x - a.x, box.y - a.y)
  out.restore()
}
/** Paint a whole layer's strokes, or cut it by its mask, in one go. */
export function applyStrokes(
  c: HTMLCanvasElement,
  i: Item,
  z: number,
  mask: boolean,
  base?: Image,
  origin?: Point,
) {
  const strokes = split(i.strokes)[mask ? 'mask' : 'paint']
  if (mask ? !masked(i, strokes) : !strokes.length) return
  const r = raster(i, c.width, c.height, z)
  const target = mask ? maskBase(i, c.width, c.height, base) : c
  for (const s of strokes) addStroke(target, s, r, mask, { origin })
  if (mask) applyMask(c, target, i, z)
}
