// A compact, bidirectional field. Search on area-filtered luma, then warp
// full-resolution premultiplied samples. Keep just one display pair at a
// time. Photographic cuts are not a request to morph unrelated scenes.
type Plane = { width: number; height: number; data: Uint8Array }
type Field = { cols: number; rows: number; dx: Float32Array; dy: Float32Array; error: number }
export type FlowRequest = {
  width: number
  height: number
  at: number
  a?: Uint8ClampedArray
  b?: Uint8ClampedArray
}
export type FlowResponse = { pixels?: Uint8ClampedArray; error?: string }
const spacing = 6,
  reach = 6
const bound = (v: number, limit: number) => Math.min(limit - 1, Math.max(0, v))
function plane(input: Uint8ClampedArray, w: number, h: number): Plane {
  const scale = Math.min(1, 216 / Math.max(w, h)),
    width = Math.max(1, Math.round(scale * w)),
    height = Math.max(1, Math.round(scale * h))
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const l = Math.floor((x * w) / width),
        r = Math.floor(((x + 1) * w) / width),
        u = Math.floor((y * h) / height),
        b = Math.floor(((y + 1) * h) / height)
      let sum = 0
      for (let j = u; j < b; j++)
        for (let i = l; i < r; i++) {
          const o = 4 * (j * w + i)
          sum += (input[o] * 54 + input[o + 1] * 183 + input[o + 2] * 19) * input[o + 3]
        }
      data[y * width + x] = Math.round(sum / ((r - l) * (b - u) * 256 * 255))
    }
  return { width, height, data }
}
function field(a: Plane, b: Plane): Field {
  const w = a.width,
    h = a.height
  const cols = Math.ceil((w - 1) / spacing) + 1,
    rows = Math.ceil((h - 1) / spacing) + 1
  const dx = new Float32Array(cols * rows),
    dy = new Float32Array(cols * rows)
  let error = 0
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = col * spacing,
        y = row * spacing,
        index = row * cols + col
      const left = Math.max(0, x - 4),
        right = Math.min(w - 1, x + 4),
        top = Math.max(0, y - 4),
        bottom = Math.min(h - 1, y + 4)
      const n = (right - left + 1) * (bottom - top + 1)
      if (n <= 0) continue
      const cost = (u: number, v: number) => {
        if (left + u < 0 || right + u >= w || top + v < 0 || bottom + v >= h) return Infinity
        let sum = 0
        for (let j = top; j <= bottom; j++) {
          const offset = j * w,
            d = v * w + u
          for (let i = offset + left; i <= offset + right; i++) sum += Math.abs(a.data[i] - b.data[i + d])
        }
        return sum / n + 0.018 * (u * u + v * v)
      }
      let best = cost(0, 0),
        tx = 0,
        ty = 0
      if (best > 1)
        for (let v = -reach; v <= reach; v++)
          for (let u = -reach; u <= reach; u++) {
            const c = cost(u, v)
            if (c < best) {
              best = c
              tx = u
              ty = v
            }
          }
      error += best
      // The quadratic fit only refines a local minimum, not a boundary.
      function peak(lo: number, hi: number) {
        const delta = lo + hi - 2 * best
        return Number.isFinite(delta) && delta > 0.01 && lo >= best && hi >= best
          ? (lo - hi) / (2 * delta)
          : 0
      }
      dx[index] = tx + (best > 0 ? peak(cost(tx - 1, ty), cost(tx + 1, ty)) : 0)
      dy[index] = ty + (best > 0 ? peak(cost(tx, ty - 1), cost(tx, ty + 1)) : 0)
    }
  return { cols, rows, dx, dy, error: error / dx.length }
}
function vector(f: Field, x: number, y: number, values: Float32Array) {
  const l = Math.floor(x),
    u = Math.floor(y),
    r = Math.min(f.cols - 1, l + 1),
    b = Math.min(f.rows - 1, u + 1),
    tx = x - l,
    ty = y - u
  return (
    ((1 - tx) * values[u * f.cols + l] + tx * values[u * f.cols + r]) * (1 - ty) +
    ((1 - tx) * values[b * f.cols + l] + tx * values[b * f.cols + r]) * ty
  )
}
function sample(
  a: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  rgba: Float64Array,
) {
  x = bound(x, width)
  y = bound(y, height)
  const l = Math.floor(x),
    u = Math.floor(y),
    r = Math.min(width - 1, l + 1),
    b = Math.min(height - 1, u + 1)
  const tx = x - l,
    ty = y - u
  const p = (u * width + l) * 4,
    q = (u * width + r) * 4,
    s = (b * width + l) * 4,
    t = (b * width + r) * 4
  const vp = (1 - tx) * (1 - ty) * a[p + 3],
    vq = tx * (1 - ty) * a[q + 3],
    vs = (1 - tx) * ty * a[s + 3],
    vt = tx * ty * a[t + 3]
  rgba[3] = vp + vq + vs + vt
  for (let c = 0; c < 3; c++) rgba[c] = a[p + c] * vp + a[q + c] * vq + a[s + c] * vs + a[t + c] * vt
}
export function opticalPair(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    w * h > 2500000 ||
    a.length !== w * h * 4 ||
    b.length !== a.length
  )
    throw Error('Optical flow accepts matched frames up to 2.5 megapixels.')
  const left = plane(a, w, h),
    right = plane(b, w, h)
  const f = field(left, right),
    g = field(right, left)
  const sx = w / left.width,
    sy = h / left.height
  return (t: number) => {
    if (!Number.isFinite(t) || t < 0 || t > 1) throw Error('Choose a time between two adjacent frames.')
    if (t === 0 || t === 1 || Math.max(f.error, g.error) > 35) return (t < 0.5 ? a : b).slice()
    const out = new Uint8ClampedArray(w * h * 4)
    const before = new Float64Array(4),
      after = new Float64Array(4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = bound(x / sx, left.width) / spacing,
          v = bound(y / sy, left.height) / spacing
        const fx = vector(f, u, v, f.dx),
          fy = vector(f, u, v, f.dy)
        const bx = vector(g, u, v, g.dx),
          by = vector(g, u, v, g.dy)
        sample(a, w, h, x - t * fx * sx, y - t * fy * sy, before)
        sample(b, w, h, x - (1 - t) * bx * sx, y - (1 - t) * by * sy, after)
        const mix = (fx + bx) ** 2 + (fy + by) ** 2 > 12 ? (t < 0.5 ? 0 : 1) : t
        const alpha = before[3] * (1 - mix) + after[3] * mix,
          offset = 4 * (y * w + x)
        out[offset + 3] = alpha
        if (alpha > 0)
          for (let c = 0; c < 3; c++) out[offset + c] = (before[c] * (1 - mix) + after[c] * mix) / alpha
      }
    return out
  }
}
