import { type BrushGrain, type BrushTip, type Stroke, type StrokePoint, clamp } from './model'
import { canvas, draw } from './media'
import { type Ctx } from './render'

// A textured brush stamps its tip along the stroke. Every stamp follows from the
// stroke alone: the same points always give the same marks, at any zoom, and
// adding a point only ever changes marks after the last one but one. That is what
// lets the screen keep finished marks and draw only the new ones.

/** One mark in layer units: middle, width, angle, roundness, strength, variant. */
export type Dab = { x: number; y: number; d: number; a: number; r: number; o: number; v: number }

const TAU = Math.PI * 2
const lean = 1.6
const flowSteps = 24
/** Farthest a stroke's marks reach from its line, in layer units. */
export const brushReach = ({ size, brush: b }: Stroke) =>
  b ? (size / 2) * (1 + lean * b.tilt) + b.scatter * size : size / 2
/** Blur, in layer units, that gives paint its darker wet edge. */
export const wetEdge = ({ size, brush: b }: Stroke) => (b?.wet ? size * 0.07 : 0)

/** The same smooth line for every kind of brush, cut into short straight steps. */
export function curve(p: StrokePoint[], j: number, last: boolean, step: number, visit: (q: StrokePoint) => void) {
  const mid = (a: StrokePoint, b: StrokePoint) => mix(a, b, 0.5)
  const from = j === 1 ? p[0] : mid(p[j - 1], p[j]),
    via = p[j],
    to = last ? p[j] : mid(p[j], p[j + 1])
  const length = Math.hypot(via.x - from.x, via.y - from.y) + Math.hypot(to.x - via.x, to.y - via.y)
  const n = last ? 1 : clamp(Math.ceil(length / step), 2, flowSteps)
  for (let k = 1; k <= n; k++) {
    const t = k / n
    visit(last ? mix(from, to, t) : mix(mix(from, via, t), mix(via, to, t), t))
  }
}
function mix(a: StrokePoint, b: StrokePoint, t: number): StrokePoint {
  const q: StrokePoint = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  if (a.p !== undefined || b.p !== undefined) q.p = (a.p ?? 1) + ((b.p ?? 1) - (a.p ?? 1)) * t
  if (a.t || b.t) {
    q.t = (a.t || 0) + ((b.t || 0) - (a.t || 0)) * t
    // Turn the short way round. An upright pen has no direction of its own.
    const u = a.a ?? b.a ?? 0,
      v = b.a ?? u
    q.a = u + Math.atan2(Math.sin(v - u), Math.cos(v - u)) * t
  }
  return q
}

function seedOf(id: string) {
  let h = 2166136261
  for (let j = 0; j < id.length; j++) h = Math.imul(h ^ id.charCodeAt(j), 16777619)
  return h >>> 0
}
/** Repeatable noise from 0 to 1. */
function chance(seed: number, n: number, k: number) {
  let h = (seed + Math.imul(n, 0x9e3779b1) + Math.imul(k + 1, 0x85ebca6b)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

type Walk = { at: StrokePoint; left: number; n: number; dir?: number }
function stamp(s: Stroke, seed: number, q: StrokePoint, n: number, dir: number): Dab {
  const b = s.brush!,
    p = q.p ?? 1,
    t = (q.t || 0) * b.tilt
  let d = s.size * Math.max(0.05, 1 - b.pressSize * (1 - p)) * (1 + lean * t)
  d *= 1 - b.vary * chance(seed, n, 0)
  const off = b.scatter * s.size * Math.sqrt(chance(seed, n, 1)),
    way = TAU * chance(seed, n, 2)
  let a = (b.angle * Math.PI) / 180 + (b.follow ? dir : 0) + b.turn * TAU * (chance(seed, n, 3) - 0.5)
  if (t && !b.follow) a += (q.a || 0) * Math.min(1, t * 2)
  return {
    x: q.x + Math.cos(way) * off,
    y: q.y + Math.sin(way) * off,
    d,
    a,
    r: b.roundness * (1 - 0.45 * t),
    o: b.flow * (1 - b.pressFlow * (1 - p)) * (1 - 0.55 * t),
    v: Math.floor(chance(seed, n, 4) * 256),
  }
}
function gap(s: Stroke, q: StrokePoint) {
  const b = s.brush!,
    d = s.size * Math.max(0.05, 1 - b.pressSize * (1 - (q.p ?? 1)))
  // Very thin lines don't need a mark for every hundredth of a pixel.
  return Math.max(b.spacing * d, Math.min(0.35, s.size * 0.2), 0.01)
}
function advance(s: Stroke, seed: number, w: Walk, q: StrokePoint, out: Dab[]) {
  const from = w.at,
    dx = q.x - from.x,
    dy = q.y - from.y,
    length = Math.hypot(dx, dy)
  if (length > 1e-6) {
    const now = Math.atan2(dy, dx)
    // Ease into turns, or a shaky hand would spin the bristles.
    const turn = w.dir === undefined ? 0 : Math.atan2(Math.sin(now - w.dir), Math.cos(now - w.dir))
    w.dir = w.dir === undefined ? now : w.dir + turn * Math.min(1, length / (s.size * 0.25 + 0.01))
    let at = w.left
    while (at <= length) {
      const here = mix(from, q, at / length)
      out.push(stamp(s, seed, here, w.n++, w.dir))
      at += gap(s, here)
    }
    w.left = at - length
  }
  w.at = q
}

/** The marks of a stroke, kept while it is being drawn. */
export type Marks = {
  stroke: Stroke
  /** Marks that no later point can change. */
  settled: Dab[]
  /** Marks at the free end. */
  tail: Dab[]
  walk: Walk
  /** Next point to settle. */
  next: number
}
const fresh = (s: Stroke): Marks => ({
  stroke: s,
  settled: [],
  tail: [],
  walk: { at: s.points[0], left: 0, n: 0 },
  next: 1,
})
const look = (a: Stroke, b: Stroke) =>
  a.id === b.id && a.brush === b.brush && a.size === b.size && a.softness === b.softness
/** `last` may be the marks of the same stroke before it grew. */
export function marksOf(s: Stroke, last?: Marks): Marks {
  const p = s.points,
    seed = seedOf(s.id),
    step = Math.max(s.size * s.brush!.spacing * 0.5, s.size * 0.02, 0.2)
  let m = last
  // Everything settled so far leaned on the points up to and including `next`.
  if (!m || !look(m.stroke, s) || (m.next > 1 && m.next >= p.length)) m = fresh(s)
  else if (m.stroke !== s)
    for (let j = 0; j <= (m.next > 1 ? m.next : 0); j++)
      if (m.stroke.points[j] !== p[j]) {
        m = fresh(s)
        break
      }
  m.stroke = s
  for (; m.next < p.length - 1; m.next++) {
    const { walk, settled } = m
    curve(p, m.next, false, step, (q) => advance(s, seed, walk, q, settled))
  }
  m.tail = []
  if (p.length > 1) curve(p, p.length - 1, true, step, (q) => advance(s, seed, { ...m.walk }, q, m.tail))
  // A tap leaves one full mark.
  if (!m.settled.length && !m.tail.length) m.tail.push(stamp(s, seed, p[0], 0, 0))
  return m
}

// Tips and grains are worked out here rather than shipped as pictures, so they
// are identical in every browser and work offline.
function cell(x: number, y: number, seed: number) {
  return chance(seed, Math.imul(x, 7919) + y, 5)
}
/** Smooth noise. With `wrap`, it repeats after that many cells. */
function noise(x: number, y: number, seed: number, wrap = 0) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j
  const at = (a: number, b: number) =>
    wrap ? cell(((a % wrap) + wrap) % wrap, ((b % wrap) + wrap) % wrap, seed) : cell(a, b, seed)
  const p = u * u * (3 - 2 * u),
    q = v * v * (3 - 2 * v)
  const top = at(i, j) * (1 - p) + at(i + 1, j) * p,
    low = at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p
  return top * (1 - q) + low * q
}
const ramp = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const spots = (seed: number, count: number, least: number, most: number, spread: number) =>
  Array.from({ length: count }, (_, k) => {
    const a = TAU * chance(seed, k, 0),
      r = least + (most - least) * chance(seed, k, 2) ** 3,
      out = Math.min(1 - r, chance(seed, k, 1) ** spread)
    return { x: Math.cos(a) * out, y: Math.sin(a) * out, r, o: 0.45 + 0.55 * chance(seed, k, 3) }
  })
const bins = 16
/** Strongest of many round spots, looking only at those nearby. */
function dots(list: ReturnType<typeof spots>, edge: number) {
  const near: (typeof list)[] = Array.from({ length: bins * bins }, () => []),
    bin = (n: number) => clamp(Math.floor(((n + 1) / 2) * bins), 0, bins - 1)
  for (const q of list)
    for (let y = bin(q.y - q.r); y <= bin(q.y + q.r); y++)
      for (let x = bin(q.x - q.r); x <= bin(q.x + q.r); x++) near[y * bins + x].push(q)
  return (u: number, v: number) => {
    let most = 0
    for (const q of near[bin(v) * bins + bin(u)]) {
      const d = Math.hypot(u - q.x, v - q.y)
      if (d < q.r) most = Math.max(most, q.o * ramp(q.r, q.r - edge, d))
    }
    return most
  }
}
/** How much paint a tip leaves at a spot inside a circle of radius 1. */
const tips: Record<BrushTip, (seed: number) => (u: number, v: number, r: number) => number> = {
  round: () => () => 1,
  flat: () => (u, v) => ramp(0.95, 0.91, Math.abs(u)) * ramp(0.27, 0.23, Math.abs(v)),
  bristle: () => (u, v) => {
    // The brush travels along u, so hairs side by side in v leave long streaks.
    const hair = ramp(0.3, 0.62, noise(v * 17 + 40, 3, 11) * 0.65 + noise(v * 41 + 90, 7, 12) * 0.35)
    return hair * ramp(0.96, 0.8, Math.abs(v)) * ramp(0.26, 0.08, Math.abs(u + 0.1 * noise(v * 9 + 20, 1, 13)))
  },
  pencil: (n) => (u, v, r) => ramp(1, 0.35, r) * ramp(0.2, 0.75, noise(u * 11 + 30, v * 11 + 30, 21 + n)),
  chalk: (n) => (u, v, r) => {
    const edge = 0.72 + 0.26 * noise(u * 3 + 9, v * 3 + 9, 31 + n)
    return ramp(edge, edge - 0.12, r) * ramp(0.3, 0.55, noise(u * 13 + 50, v * 13 + 50, 32 + n))
  },
  charcoal: (n) => (u, v, r) =>
    ramp(1, 0.55, r) *
    ramp(0.36, 0.7, noise(u * 5 + 20, v * 19 + 60, 41 + n) * 0.6 + noise(u * 23 + 70, v * 23 + 70, 42 + n) * 0.4),
  spray: (n) => dots(spots(seedOf('spray' + n), 150, 0.012, 0.045, 0.75), 0.012),
  splatter: (n) => {
    const at = dots(spots(seedOf('splatter' + n), 26, 0.02, 0.34, 0.8), 0.03)
    return (u, v) => Math.min(1, at(u, v) * 2.2)
  },
  sponge: (n) => (u, v, r) => {
    const f = noise(u * 5 + 12, v * 5 + 12, 51 + n) * 0.6 + noise(u * 12 + 33, v * 12 + 33, 52 + n) * 0.4
    return ramp(0.98, 0.7, r) * ramp(0.44, 0.56, f)
  },
  star: () => (u, v, r) => {
    const a = Math.atan2(u, -v),
      k = TAU / 5,
      f = Math.abs(((((a + k / 2) % k) + k) % k) - k / 2)
    // Distance along the straight edge between a point and the notch beside it.
    const inner = 0.42,
      x = r * Math.cos(f),
      y = r * Math.sin(f),
      nx = inner * Math.cos(k / 2) - 1,
      ny = inner * Math.sin(k / 2)
    return ramp(-0.012, 0.012, ((x - 1) * ny - y * nx) / -Math.hypot(nx, ny))
  },
  leaf: () => (u, v) => {
    const half = 0.44 * Math.sin((Math.PI * clamp(u + 0.9, 0, 1.8)) / 1.8) ** 0.8
    const rib = ramp(0.012, 0.034, Math.abs(v)) || (u < -0.75 ? 1 : 0)
    const vein = ramp(0.1, 0.24, Math.abs(((((u - Math.abs(v) * 0.9) * 6) % 1) + 1.5) % 1 - 0.5))
    const stalk = u > -0.99 && u < -0.6 ? ramp(0.034, 0.02, Math.abs(v)) : 0
    return Math.max(ramp(half, half - 0.03, Math.abs(v)) * rib * (0.35 + 0.65 * vein), stalk)
  },
}
const variants: Partial<Record<BrushTip, number>> = {
  pencil: 3,
  chalk: 3,
  charcoal: 3,
  spray: 4,
  splatter: 5,
  sponge: 3,
}
const tipSize = 256
/** White pictures of a tip at 256, 128, 64… pixels, so small marks stay smooth. */
type TipSet = HTMLCanvasElement[]
const tipCache = new Map<string, TipSet>()
function white(size: number, alpha: Float32Array) {
  const c = canvas(size, size),
    ctx = draw(c),
    data = ctx.createImageData(size, size)
  for (let j = 0; j < alpha.length; j++) {
    data.data[j * 4] = data.data[j * 4 + 1] = data.data[j * 4 + 2] = 255
    data.data[j * 4 + 3] = Math.round(alpha[j] * 255)
  }
  ctx.putImageData(data, 0, 0)
  return c
}
function tipPictures(tip: BrushTip, softness: number, variant: number): TipSet {
  const soft = Math.round(softness * 20) / 20,
    v = variant % (variants[tip] || 1),
    key = tip + soft + '/' + v
  const kept = tipCache.get(key)
  if (kept) return kept
  const at = tips[tip](v * 100)
  let size = tipSize,
    alpha = new Float32Array(size * size)
  // Leave a clear border so a turned mark keeps a smooth edge.
  const reach = size / 2 - 1.5
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5 - size / 2) / reach,
        w = (y + 0.5 - size / 2) / reach,
        r = Math.hypot(u, w)
      if (r < 1) alpha[y * size + x] = at(u, w, r) * ramp(1, Math.min(0.985, 1 - soft), r)
    }
  const set = [white(size, alpha)]
  while (size > 4) {
    const half = size / 2,
      next = new Float32Array(half * half)
    for (let y = 0; y < half; y++)
      for (let x = 0; x < half; x++) {
        const a = 2 * y * size + 2 * x
        next[y * half + x] = (alpha[a] + alpha[a + 1] + alpha[a + size] + alpha[a + size + 1]) / 4
      }
    size = half
    alpha = next
    set.push(white(size, alpha))
  }
  tipCache.set(key, set)
  if (tipCache.size > 40) tipCache.delete(tipCache.keys().next().value!)
  return set
}

/** Whole pixels to layer units, and where the picture starts. */
export type Place = { kx: number; ky: number; x: number; y: number; w: number; h: number }
/** Stamp marks in white. `at.x` and `at.y` are the pixel the picture starts at. */
export function stampDabs(ctx: Ctx, s: Stroke, dabs: Dab[], at: Place, from = 0) {
  const b = s.brush!,
    k = Math.max(at.kx, at.ky),
    many = variants[b.tip] || 1
  const sets: TipSet[] = []
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'low'
  for (let j = from; j < dabs.length; j++) {
    const q = dabs[j],
      x = q.x * at.kx - at.x,
      y = q.y * at.ky - at.y,
      // A mark thinner than a pixel fades instead of disappearing.
      d = Math.max(q.d * k, 0.8),
      half = d / 2 + 1
    if (x + half < 0 || y + half < 0 || x - half > at.w || y - half > at.h) continue
    const v = q.v % many
    const set = (sets[v] ??= tipPictures(b.tip, s.softness, v))
    let level = 0
    while (level < set.length - 1 && set[level + 1].width >= d * 1.1) level++
    ctx.globalAlpha = q.o * Math.min(1, (q.d * k) / 0.8)
    const c = Math.cos(q.a),
      n = Math.sin(q.a),
      // The picture has a small clear border; draw it slightly larger to match.
      full = (d * tipSize) / (tipSize - 3)
    const sx = (at.kx / k) * full,
      sy = (at.ky / k) * full
    ctx.setTransform(c * sx, n * sy, -n * sx * q.r, c * sy * q.r, x, y)
    ctx.drawImage(set[level], -0.5, -0.5, 1, 1)
  }
  ctx.restore()
}

const grainSize = 256
/** 0 where the surface takes paint, 1 where it stays bare. Each repeats without a seam. */
const grains: Record<BrushGrain, (x: number, y: number) => number> = {
  paper: (x, y) =>
    ramp(0.4, 0.72, noise(x * 64, y * 64, 61, 64) * 0.6 + noise(x * 128, y * 128, 62, 128) * 0.4),
  canvas: (x, y) => {
    const u = Math.sin(TAU * x * 32),
      v = Math.sin(TAU * y * 32),
      over = Math.sin(TAU * x * 16) * Math.sin(TAU * y * 16) > 0
    return clamp(0.5 - 0.5 * (over ? u : v) + 0.35 * (noise(x * 64, y * 64, 63, 64) - 0.5), 0, 1) ** 1.5
  },
  grit: (x, y) =>
    ramp(0.47, 0.57, noise(x * 40, y * 40, 64, 40) * 0.55 + noise(x * 110, y * 110, 65, 110) * 0.45),
  wash: (x, y) =>
    noise(x * 5, y * 5, 66, 5) * 0.55 + noise(x * 13, y * 13, 67, 13) * 0.3 + noise(x * 60, y * 60, 68, 60) * 0.15,
}
const grainCache = new Map<BrushGrain, HTMLCanvasElement>()
function grainPicture(g: BrushGrain) {
  let c = grainCache.get(g)
  if (!c) {
    const alpha = new Float32Array(grainSize ** 2)
    for (let y = 0; y < grainSize; y++)
      for (let x = 0; x < grainSize; x++) alpha[y * grainSize + x] = grains[g](x / grainSize, y / grainSize)
    grainCache.set(g, (c = white(grainSize, alpha)))
  }
  return c
}
/**
 * Dry the stamped marks: paint gathers at wet edges and skips the hollows of the
 * surface. The surface belongs to the layer, whose corner is at `origin`.
 */
export function settlePaint(c: HTMLCanvasElement, s: Stroke, at: Place, z: number, origin = { x: 0, y: 0 }) {
  const b = s.brush!,
    ctx = draw(c)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'destination-out'
  const blur = wetEdge(s) * z
  if (b.wet && blur > 0.2) {
    const inside = canvas(c.width, c.height),
      t = draw(inside)
    t.filter = 'blur(' + blur + 'px)'
    t.drawImage(c, 0, 0)
    ctx.globalAlpha = b.wet * 0.75
    ctx.drawImage(inside, 0, 0)
  }
  if (b.grain && b.grainDepth) {
    const pattern = ctx.createPattern(grainPicture(b.grain), 'repeat')!
    const k = b.grainSize / grainSize
    pattern.setTransform(
      new DOMMatrix([at.kx * k, 0, 0, at.ky * k, -at.x - origin.x * at.kx, -at.y - origin.y * at.ky]),
    )
    ctx.imageSmoothingQuality = 'high'
    ctx.globalAlpha = b.grainDepth
    ctx.fillStyle = pattern
    ctx.fillRect(0, 0, c.width, c.height)
  }
  ctx.restore()
}
