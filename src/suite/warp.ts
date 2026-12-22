import { paper, paperSettings, readDeep, writeDeep } from './paper'
import { clamp, warpSize as N, type Warp } from './model'
import { graphicsCard, type Card } from './gpu'
import { warpShader } from './shaders'
export type Quad = NonNullable<Warp['corners']>
export type UV = Quad[number]
export type Brush = 'Push' | 'Bloat' | 'Pinch' | 'Twirl' | 'Restore'
export const square = (): Quad => [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]
export function convex(q: Quad) {
  for (let k = 0; k < 4; k++) {
    const a = q[k],
      b = q[(k + 1) % 4],
      c = q[(k + 2) % 4]
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0.0005) return false
  }
  return true
}
export function emptyWarp(w?: Warp) {
  return (
    !w ||
    (!w.lens &&
      !w.field &&
      (w.zoom == null || w.zoom === 1) &&
      (!w.corners || w.corners.every(([x, y], n) => x === square()[n][0] && y === square()[n][1])))
  )
}
// A unit square projected to a four-corner plane. The inverse is used when
// placing a flat graphic onto the plane instead of rectifying a photograph.
export function matrix(w: Warp) {
  const q = w.corners
  if (!q || !convex(q)) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const a = x1 - x2,
    b = x3 - x2,
    c = x0 - x1 + x2 - x3,
    d = y1 - y2,
    e = y3 - y2,
    f = y0 - y1 + y2 - y3
  const den = a * e - b * d
  const g = (c * e - b * f) / den,
    h = (a * f - c * d) / den
  const A = x1 - x0 + g * x1,
    B = x3 - x0 + h * x3,
    D = y1 - y0 + g * y1,
    E = y3 - y0 + h * y3
  if (w.rectify) return [A, B, x0, D, E, y0, g, h, 1]
  // Cofactors preserve the homogeneous coordinates without extra division.
  return [
    E - y0 * h,
    x0 * h - B,
    B * y0 - x0 * E,
    y0 * g - D,
    A - x0 * g,
    x0 * D - A * y0,
    D * h - E * g,
    B * g - A * h,
    A * E - B * D,
  ]
}
export function project(m: number[], x: number, y: number): UV {
  const z = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / z, (m[3] * x + m[4] * y + m[5]) / z]
}
export const fieldSize = N * N * 2
export function packField(v: Float32Array) {
  if (v.length !== fieldSize) throw Error('Invalid warp mesh size.')
  const data = new Uint8Array(fieldSize * 2),
    view = new DataView(data.buffer)
  let any = false
  for (let j = 0; j < v.length; j++) {
    const n = Math.round(clamp(v[j], -1, 1) * 32767)
    if (n) any = true
    view.setInt16(j * 2, n, true)
  }
  if (!any) return
  let text = ''
  for (let j = 0; j < data.length; j += 8192) text += String.fromCharCode(...data.subarray(j, j + 8192))
  return btoa(text)
}
export function unpackField(field?: string) {
  const v = new Float32Array(fieldSize)
  if (!field) return v
  const raw = atob(field)
  if (raw.length !== fieldSize * 2) throw Error('Invalid warp mesh.')
  const view = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer)
  for (let j = 0; j < v.length; j++) v[j] = view.getInt16(j * 2, true) / 32767
  return v
}
export function sample(mesh: Float32Array, x: number, y: number, ch: number) {
  const fx = clamp(x, 0, 1) * (N - 1),
    fy = clamp(y, 0, 1) * (N - 1)
  const ix = Math.min(N - 2, Math.floor(fx)),
    iy = Math.min(N - 2, Math.floor(fy)),
    u = fx - ix,
    v = fy - iy
  const k = (ix + iy * N) * 2 + ch,
    k2 = k + N * 2
  return (1 - v) * (mesh[k] * (1 - u) + mesh[k + 2] * u) + v * (mesh[k2] * (1 - u) + mesh[k2 + 2] * u)
}
// Store a backward displacement field. Compose the old mapping at each
// moved point, so strokes accumulate and the image is only resampled once.
export function liquify(
  field: Float32Array,
  mode: Brush,
  start: UV,
  end: UV,
  aspect: number,
  radius: number,
  strength: number,
  reverse = false,
) {
  const v = field.slice()
  const ax = Math.max(1, aspect),
    ay = Math.max(1, 1 / aspect)
  const [x0, y0] = start,
    deltaX = (end[0] - x0) * ax,
    deltaY = (end[1] - y0) * ay
  const rad = Math.max(0.012, radius)
  const xStart = Math.max(0, Math.floor((x0 - rad / ax) * (N - 1))),
    xEnd = Math.min(N - 1, Math.ceil((x0 + rad / ax) * (N - 1)))
  const yStart = Math.max(0, Math.floor((y0 - rad / ay) * (N - 1))),
    yEnd = Math.min(N - 1, Math.ceil((y0 + rad / ay) * (N - 1)))
  const power = strength * (reverse ? -1 : 1)
  for (let j = yStart; j <= yEnd; j++)
    for (let i = xStart; i <= xEnd; i++) {
      const u = i / (N - 1),
        t = j / (N - 1)
      const x = (u - x0) * ax,
        y = (t - y0) * ay,
        fall = 1 - (x * x + y * y) / (rad * rad)
      if (fall <= 0) continue
      const f = fall * fall
      const k = (j * N + i) * 2
      if (mode === 'Restore') {
        v[k] *= 1 - strength * f
        v[k + 1] *= 1 - strength * f
        continue
      }
      let dx = 0,
        dy = 0
      if (mode === 'Push') {
        dx = -deltaX * f * power
        dy = -deltaY * f * power
      } else if (mode === 'Twirl') {
        const theta = -power * f * 0.45,
          c = Math.cos(theta) - 1,
          s = Math.sin(theta)
        dx = x * c - y * s
        dy = x * s + y * c
      } else {
        const k = (mode === 'Pinch' ? 0.28 : -0.26) * power * f
        dx = x * k
        dy = y * k
      }
      const xx = clamp(u + dx / ax, 0, 1),
        yy = clamp(t + dy / ay, 0, 1)
      v[k] = clamp(xx + sample(field, xx, yy, 0), 0, 1) - u
      v[k + 1] = clamp(yy + sample(field, xx, yy, 1), 0, 1) - t
    }
  return v
}

export type Pixels = { data: Uint8ClampedArray | Float32Array; width: number; height: number }
// The CPU renderer also covers browsers without WebGL. Interpolate in
// premultiplied alpha to avoid fringes on transparent type and cut-outs.
export function warpRows(src: Pixels, dst: Pixels, top: number, settings: Warp, mesh?: Float32Array) {
  const w = src.width,
    h = src.height,
    input = src.data,
    p = dst.data
  const [a, b, c, d, e, f, g, h2, k] = matrix(settings)
  const lens = settings.lens || 0,
    iz = 1 / (settings.zoom || 1)
  const fit = Math.max(w, h),
    sx = (4 * w * w) / (fit * fit),
    sy = (4 * h * h) / (fit * fit)
  let pos = 0
  for (let y = top; y < top + dst.height; y++) {
    const row = (y + 0.5) / h
    for (let x = 0; x < w; x++, pos += 4) {
      const col = (x + 0.5) / w
      let u = col,
        v = row
      if (mesh) {
        u += sample(mesh, col, row, 0)
        v += sample(mesh, col, row, 1)
      }
      if (lens || iz !== 1) {
        const dx = (u - 0.5) * iz,
          dy = (v - 0.5) * iz
        const delta = 1 + lens * (dx * dx * sx + dy * dy * sy)
        u = 0.5 + dx * delta
        v = 0.5 + dy * delta
      }
      const inv = 1 / (g * u + h2 * v + k)
      const tx = (a * u + b * v + c) * inv * w - 0.5,
        ty = (d * u + e * v + f) * inv * h - 0.5
      if (!(tx > -1 && ty > -1 && tx < w && ty < h)) {
        p[pos] = p[pos + 1] = p[pos + 2] = p[pos + 3] = 0
        continue
      }
      const x0 = Math.floor(tx),
        y0 = Math.floor(ty),
        x1 = x0 + 1,
        y1 = y0 + 1
      const s = tx - x0,
        t = ty - y0
      const i = (Math.max(0, x0) + Math.max(0, y0) * w) * 4,
        j = (Math.min(w - 1, x1) + Math.max(0, y0) * w) * 4
      const l = (Math.max(0, x0) + Math.min(h - 1, y1) * w) * 4,
        m = (Math.min(w - 1, x1) + Math.min(h - 1, y1) * w) * 4
      const wi = x0 < 0 || y0 < 0 ? 0 : (1 - s) * (1 - t) * input[i + 3]
      const wj = x1 >= w || y0 < 0 ? 0 : s * (1 - t) * input[j + 3]
      const wl = x0 < 0 || y1 >= h ? 0 : (1 - s) * t * input[l + 3]
      const wm = x1 >= w || y1 >= h ? 0 : s * t * input[m + 3]
      const alpha = wi + wj + wl + wm
      p[pos + 3] = alpha
      if (alpha > 0)
        for (let ch = 0; ch < 3; ch++)
          p[pos + ch] =
            (wi * input[i + ch] + wj * input[j + ch] + wl * input[l + ch] + wm * input[m + ch]) / alpha
      else p[pos] = p[pos + 1] = p[pos + 2] = 0
    }
  }
}
export type WarpSetup = { matrix: number[]; lens: number; zoom: number; mesh?: Float32Array }
const setupWarp = (settings: Warp, mesh?: Float32Array): WarpSetup => ({
  matrix: matrix(settings),
  lens: settings.lens || 0,
  zoom: 1 / (settings.zoom || 1),
  mesh,
})
// Bend a small pattern both ways before trusting the card with a picture.
const tested = new WeakMap<Card, boolean>()
function trusted(card: Card) {
  let ok = tested.get(card)
  if (ok !== undefined) return ok
  const n = 24,
    c = document.createElement('canvas')
  c.width = c.height = n
  const ctx = c.getContext('2d', { ...paperSettings(), willReadFrequently: true })!
  const pixels = ctx.createImageData(n, n)
  for (let j = 0; j < n * n; j++)
    pixels.data.set([(j % n) * 10, Math.floor(j / n) * 10, 90, 255], j * 4)
  const reset = () => ctx.putImageData(pixels, 0, 0)
  reset()
  const settings: Warp = {
    lens: 0.1,
    zoom: 1.1,
    corners: [
      [0.1, 0.05],
      [0.95, 0],
      [0.9, 1],
      [0, 0.9],
    ],
  }
  const field = new Float32Array(fieldSize).map((_, j) => Math.sin(j / 700) * 0.02)
  const expected = ctx.createImageData(n, n)
  warpRows(pixels, expected, 0, settings, field)
  const check = () => {
    if (!card.run(warpShader, c, setupWarp(settings, field))) return false
    const actual = ctx.getImageData(0, 0, n, n).data
    return expected.data.every((v, j) => expected.data[j | 3] < 250 || Math.abs(v - actual[j]) <= 5)
  }
  ok = check()
  if (!ok && card.paper.deep && !card.copies) {
    card.copies = true
    reset()
    ok = check()
  }
  tested.set(card, ok)
  return ok
}
// Video repeats the same warp on every frame. Unpack its mesh once.
const fields = new WeakMap<Warp, Float32Array>()
export function distort(c: HTMLCanvasElement, settings: Warp, mesh?: Float32Array) {
  if (emptyWarp(settings) && !mesh) return c
  let field = mesh
  if (!field && settings.field) {
    field = fields.get(settings)
    if (!field) fields.set(settings, (field = unpackField(settings.field)))
  }
  const card = graphicsCard()
  if (card && trusted(card) && card.run(warpShader, c, setupWarp(settings, field))) return c
  const ctx = c.getContext('2d')!,
    w = c.width,
    h = c.height
  const { deep } = paper()
  const source = deep ? readDeep(ctx, 0, 0, w, h) : ctx.getImageData(0, 0, w, h)
  const step = Math.max(1, Math.floor(2e6 / w))
  for (let top = 0; top < h; top += step) {
    const rows = Math.min(step, h - top)
    if (deep) {
      const out = { width: w, height: rows, data: new Float32Array(w * rows * 4) }
      warpRows(source, out, top, settings, field)
      writeDeep(ctx, out, 0, top)
      continue
    }
    const out = ctx.createImageData(w, rows)
    warpRows(source, out, top, settings, field)
    ctx.putImageData(out, 0, top)
  }
  return c
}
