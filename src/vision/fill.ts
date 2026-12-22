// Fills a hole in a picture from what surrounds it. A small network decides
// what belongs there at a low resolution. The detail it can't draw is then
// copied, patch by patch, from places in the same picture that look alike.

export type Raster = { width: number; height: number; data: Uint8ClampedArray }
/** Takes planar colors from 0 to 1 and a mask that is 1 inside the hole. Returns planar 0 to 255. */
export type Painter = (colors: Float32Array, hole: Float32Array) => Promise<Float32Array>
export const view = 512
// The largest part of the network's view a hole may take up before its middle turns to mush.
const share = 0.42
type Plane = { w: number; h: number; rgb: Float32Array }

/** The area around a hole worth looking at, in whole pixels inside the picture. */
export function surroundings(
  hole: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
) {
  const side = Math.max(view, Math.ceil(Math.max(hole.w, hole.h) / share))
  const along = (at: number, size: number, limit: number) => {
    const n = Math.min(limit, side)
    return [Math.min(Math.max(0, Math.round(at + size / 2 - n / 2)), limit - n), n]
  }
  const [x, w] = along(hole.x, hole.w, width),
    [y, h] = along(hole.y, hole.h, height)
  return { x, y, w, h }
}

function resize({ w, h, rgb }: Plane, width: number, height: number): Plane {
  if (w === width && h === height) return { w, h, rgb: rgb.slice() }
  const out = new Float32Array(width * height * 3)
  const kx = w / width,
    ky = h / height
  if (kx > 1 || ky > 1) {
    // Average whole source pixels when shrinking.
    for (let y = 0; y < height; y++) {
      const top = Math.floor(y * ky),
        bottom = Math.max(top + 1, Math.floor((y + 1) * ky))
      for (let x = 0; x < width; x++) {
        const left = Math.floor(x * kx),
          right = Math.max(left + 1, Math.floor((x + 1) * kx))
        const k = (y * width + x) * 3,
          n = 1 / ((bottom - top) * (right - left))
        for (let j = top; j < bottom; j++)
          for (let i = (j * w + left) * 3, end = (j * w + right) * 3; i < end; i += 3) {
            out[k] += rgb[i] * n
            out[k + 1] += rgb[i + 1] * n
            out[k + 2] += rgb[i + 2] * n
          }
      }
    }
    return { w: width, h: height, rgb: out }
  }
  for (let y = 0; y < height; y++) {
    const v = Math.min(h - 1, Math.max(0, (y + 0.5) * ky - 0.5)),
      y0 = Math.floor(v),
      y1 = Math.min(h - 1, y0 + 1),
      b = v - y0
    for (let x = 0; x < width; x++) {
      const u = Math.min(w - 1, Math.max(0, (x + 0.5) * kx - 0.5)),
        x0 = Math.floor(u),
        x1 = Math.min(w - 1, x0 + 1),
        a = u - x0
      const p = (y0 * w + x0) * 3,
        q = (y0 * w + x1) * 3,
        r = (y1 * w + x0) * 3,
        s = (y1 * w + x1) * 3,
        k = (y * width + x) * 3
      for (let c = 0; c < 3; c++)
        out[k + c] =
          (rgb[p + c] * (1 - a) + rgb[q + c] * a) * (1 - b) + (rgb[r + c] * (1 - a) + rgb[s + c] * a) * b
    }
  }
  return { w: width, h: height, rgb: out }
}
/** Any hole pixel makes the smaller pixel a hole, so nothing of the object leaks in. */
function shrinkHole(hole: Uint8Array, w: number, h: number, width: number, height: number) {
  const out = new Uint8Array(width * height)
  const kx = w / width,
    ky = h / height
  for (let y = 0; y < height; y++) {
    const top = Math.floor(y * ky),
      bottom = Math.max(top + 1, Math.floor((y + 1) * ky))
    for (let x = 0; x < width; x++) {
      const left = Math.floor(x * kx),
        right = Math.max(left + 1, Math.floor((x + 1) * kx))
      for (let j = top; j < bottom && !out[y * width + x]; j++)
        for (let i = j * w + left; i < j * w + right; i++)
          if (hole[i]) {
            out[y * width + x] = 1
            break
          }
    }
  }
  return out
}
const mirror = (i: number, n: number) => {
  if (n === 1) return 0
  const k = i % (2 * n - 2)
  return k < n ? k : 2 * n - 2 - k
}

async function sketch(small: Plane, hole: Uint8Array, paint: Painter) {
  const { w, h, rgb } = small,
    n = view * view
  const colors = new Float32Array(3 * n),
    mask = new Float32Array(n)
  const left = (view - w) >> 1,
    top = (view - h) >> 1
  for (let y = 0; y < view; y++)
    for (let x = 0; x < view; x++) {
      const k = y * view + x
      const i = mirror(Math.abs(y - top), h) * w + mirror(Math.abs(x - left), w)
      mask[k] = hole[i]
      if (!hole[i]) for (let c = 0; c < 3; c++) colors[k + c * n] = rgb[i * 3 + c] / 255
    }
  const made = await paint(colors, mask)
  for (let i = 0; i < w * h; i++) {
    if (!hole[i]) continue
    const k = (Math.floor(i / w) + top) * view + (i % w) + left
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.min(255, Math.max(0, made[k + c * n]))
  }
}

const reach = 3
type Matches = { w: number; h: number; from: Int32Array }

/** Give a softly enlarged hole the fine detail of matching places outside it. */
function addDetail(
  soft: Plane,
  sharp: Plane,
  hole: Uint8Array,
  random: () => number,
  before?: Matches,
): Matches | undefined {
  const { w, h, rgb: a } = soft
  const b = sharp.rgb
  // Patches may be copied from places where every pixel is known.
  const blocked = new Uint8Array(w * h)
  const sums = new Int32Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += hole[y * w + x]
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row
    }
  const free: number[] = [],
    wanted: number[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const x0 = Math.max(0, x - reach),
        x1 = Math.min(w, x + reach + 1),
        y0 = Math.max(0, y - reach) * (w + 1),
        y1 = Math.min(h, y + reach + 1) * (w + 1)
      const touches = sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0] > 0
      blocked[i] = +(touches || x < reach || y < reach || x >= w - reach || y >= h - reach)
      if (!blocked[i]) free.push(i)
      if (touches) wanted.push(i)
    }
  if (free.length < 200) return before
  const from = new Int32Array(w * h).fill(-1),
    cost = new Float32Array(w * h)
  const compare = (i: number, j: number, best: number) => {
    const x = i % w,
      y = (i / w) | 0
    let sum = 0,
      seen = 0
    for (let v = -reach; v <= reach; v++) {
      if (y + v < 0 || y + v >= h) continue
      for (let u = -reach; u <= reach; u++) {
        if (x + u < 0 || x + u >= w) continue
        const p = (i + v * w + u) * 3,
          q = (j + v * w + u) * 3
        const r = a[p] - a[q],
          g = a[p + 1] - a[q + 1],
          l = a[p + 2] - a[q + 2]
        sum += r * r + g * g + l * l
        seen++
      }
      if (sum > best * 49) return Infinity
    }
    return sum / seen
  }
  const attempt = (i: number, j: number) => {
    if (j < 0 || j >= w * h || blocked[j] || j === from[i]) return
    const d = compare(i, j, cost[i])
    if (d < cost[i]) {
      cost[i] = d
      from[i] = j
    }
  }
  for (const i of wanted) {
    cost[i] = Infinity
    let at = -1
    if (before) {
      // Carry on from where the coarser picture found its match.
      const x = i % w,
        y = (i / w) | 0,
        kx = w / before.w,
        ky = h / before.h
      const px = Math.min(before.w - 1, Math.floor(x / kx)),
        py = Math.min(before.h - 1, Math.floor(y / ky))
      const j = before.from[py * before.w + px]
      if (j >= 0) {
        const u = Math.round(x + ((j % before.w) - px) * kx),
          v = Math.round(y + (Math.floor(j / before.w) - py) * ky)
        if (u >= 0 && u < w && v >= 0 && v < h && !blocked[v * w + u]) at = v * w + u
      }
    }
    from[i] = at < 0 ? free[Math.floor(random() * free.length)] : at
    cost[i] = compare(i, from[i], Infinity)
  }
  for (let pass = 0; pass < (before ? 2 : 5); pass++) {
    const step = pass % 2 ? -1 : 1
    for (let k = 0; k < wanted.length; k++) {
      const i = wanted[step > 0 ? k : wanted.length - 1 - k]
      for (const near of [i - step, i - step * w])
        if (near >= 0 && near < w * h && from[near] >= 0) attempt(i, from[near] + i - near)
      const x = from[i] % w,
        y = (from[i] / w) | 0
      for (let r = before ? 16 : Math.max(w, h); r >= 1; r >>= 1) {
        const u = x + Math.round((random() * 2 - 1) * r),
          v = y + Math.round((random() * 2 - 1) * r)
        if (u >= 0 && u < w && v >= 0 && v < h) attempt(i, v * w + u)
      }
    }
  }
  // Neighboring patches vote on each pixel. A steep falloff keeps the votes from blurring texture.
  const total = new Float32Array(w * h),
    extra = new Float32Array(w * h * 3)
  const falloff = Array.from({ length: 49 }, (_, k) => {
    const u = (k % 7) - reach,
      v = Math.floor(k / 7) - reach
    return Math.exp(-(u * u + v * v) / 1.1)
  })
  for (const i of wanted) {
    const j = from[i],
      x = i % w,
      y = (i / w) | 0,
      trust = 1 / (12 + cost[i])
    for (let v = -reach; v <= reach; v++) {
      if (y + v < 0 || y + v >= h) continue
      for (let u = -reach; u <= reach; u++) {
        if (x + u < 0 || x + u >= w) continue
        const k = i + v * w + u
        if (!hole[k]) continue
        const q = (j + v * w + u) * 3,
          much = falloff[(v + reach) * 7 + u + reach] * trust
        total[k] += much
        for (let c = 0; c < 3; c++) extra[k * 3 + c] += (b[q + c] - a[q + c]) * much
      }
    }
  }
  for (const i of wanted) {
    if (!hole[i] || !total[i]) continue
    for (let c = 0; c < 3; c++)
      b[i * 3 + c] = Math.min(255, Math.max(0, a[i * 3 + c] + extra[i * 3 + c] / total[i]))
  }
  return { w, h, from }
}

/**
 * Fill the hole. `mask` is the coverage to replace: anything above zero is
 * treated as gone, so the soft edge of a brush can't leave a ghost behind.
 */
export async function fillHole(
  picture: Raster,
  mask: Uint8Array,
  paint: Painter,
  progress: (done: number) => void = () => {},
): Promise<Raster> {
  const { width: w, height: h, data } = picture
  if (data.length !== w * h * 4 || mask.length !== w * h) throw Error('The area does not match the picture.')
  const hole = new Uint8Array(w * h)
  const full: Plane = { w, h, rgb: new Float32Array(w * h * 3) }
  let known = 0
  for (let i = 0; i < hole.length; i++) {
    // See-through pixels hold no usable color.
    hole[i] = +(mask[i] > 0 || data[i * 4 + 3] < 250)
    if (!hole[i]) known++
    for (let c = 0; c < 3; c++) full.rgb[i * 3 + c] = hole[i] ? 0 : data[i * 4 + c]
  }
  if (known < Math.max(64, w * h * 0.02))
    throw Error('There isn’t enough of the picture around this area to fill it. Choose a smaller one.')
  let k = Math.min(1, view / Math.max(w, h))
  const size = (k: number) => [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] as const
  const at = (k: number) => {
    const [x, y] = size(k)
    return { plane: resize(full, x, y), hole: k === 1 ? hole : shrinkHole(hole, w, h, x, y) }
  }
  let { plane, hole: gap } = at(k)
  await sketch(plane, gap, paint)
  progress(0.7)
  let state = 1
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  let matches: Matches | undefined
  while (k < 1) {
    k = k * 2.2 > 1 ? 1 : k * 2
    const next = at(k),
      { w: x, h: y } = next.plane
    // Both sides of the comparison have to be soft in the same way.
    const soft = resize(plane, x, y)
    // Start from the soft sketch, which stays where nothing around has detail to lend.
    for (let i = 0; i < x * y; i++)
      if (next.hole[i]) for (let c = 0; c < 3; c++) next.plane.rgb[i * 3 + c] = soft.rgb[i * 3 + c]
    matches = addDetail(soft, next.plane, next.hole, random, matches)
    plane = next.plane
    gap = next.hole
    progress(0.7 + 0.3 * k * k)
  }
  const out = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < hole.length; i++) {
    if (!mask[i]) continue
    for (let c = 0; c < 3; c++) out[i * 4 + c] = plane.rgb[i * 3 + c]
    out[i * 4 + 3] = 255
  }
  progress(1)
  return { width: w, height: h, data: out }
}
