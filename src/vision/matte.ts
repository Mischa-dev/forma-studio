// Works out how much of each edge pixel belongs to the subject, so single
// hairs and fur come along and the background between them stays behind.
import { expandAlpha } from '../photo/matte'
import type { Raster } from './fill'

/** Takes 4 planes: colors from -1 to 1, then 1 for subject, 0 for background and 0.5 for unsure. */
export type Matter = (planes: Float32Array, width: number, height: number) => Promise<Float32Array>
const cell = 32,
  tile = 768,
  overlap = 96
/** Edges are studied at most this large. Bigger pictures get the result fitted to their own pixels. */
const longest = 1280
const kept = 255,
  unsure = 128

/**
 * Mark what is certain. Everything within `radius` of the selection's edge is
 * in question, along with whatever was brushed in `loose`.
 */
export function certainty(mask: Uint8Array, w: number, h: number, radius: number, loose?: Uint8Array) {
  const wide = expandAlpha(
      mask.map((v) => (v > 12 ? 255 : 0)),
      w,
      h,
      radius,
    ),
    core = expandAlpha(
      mask.map((v) => (v > 242 ? 255 : 0)),
      w,
      h,
      -radius,
    )
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = loose?.[i] ? unsure : core[i] ? kept : wide[i] ? unsure : 0
  // The picture ending is not an edge of the subject.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= radius && x < w - radius && y >= radius && y < h - radius) {
        x = w - radius - 1
        continue
      }
      const i = y * w + x
      if (out[i] !== unsure || loose?.[i]) continue
      const j =
        Math.min(h - 1 - Math.min(radius, h >> 1), Math.max(Math.min(radius, h >> 1), y)) * w +
        Math.min(w - 1 - Math.min(radius, w >> 1), Math.max(Math.min(radius, w >> 1), x))
      if (core[j] && mask[i] > 242) out[i] = kept
    }
  return out
}

type Area = { x: number; y: number; w: number; h: number }
function unsureArea(map: Uint8Array, w: number, h: number): Area | undefined {
  let left = w,
    top = h,
    right = -1,
    bottom = -1
  for (let i = 0; i < map.length; i++) {
    if (map[i] !== unsure) continue
    const x = i % w,
      y = (i / w) | 0
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    bottom = y
  }
  return right < 0 ? undefined : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}
function spans(length: number) {
  const size = Math.min(tile, Math.ceil(length / cell) * cell)
  if (length <= size) return { size, starts: [0] }
  const count = Math.ceil((length - overlap) / (size - overlap))
  return {
    size,
    starts: Array.from({ length: count }, (_, i) => Math.round((i * (length - size)) / (count - 1))),
  }
}

const brightness = (data: Uint8ClampedArray, i: number) =>
  (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255
function stretch(from: Float32Array, sw: number, sh: number, w: number, h: number) {
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const v = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / h - 0.5)),
      a = Math.floor(v),
      b = Math.min(sh - 1, a + 1),
      t = v - a
    for (let x = 0; x < w; x++) {
      const u = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / w - 0.5)),
        l = Math.floor(u),
        r = Math.min(sw - 1, l + 1),
        s = u - l
      out[y * w + x] =
        (from[a * sw + l] * (1 - s) + from[a * sw + r] * s) * (1 - t) +
        (from[b * sw + l] * (1 - s) + from[b * sw + r] * s) * t
    }
  }
  return out
}

/** Follow the edges of the picture inside a coarser answer, wherever it was unsure. */
function fit(rough: Float32Array, light: Float32Array, w: number, h: number, r: number) {
  const n = w * h
  const mean = (a: Float32Array) => {
    const mid = new Float32Array(n),
      out = new Float32Array(n)
    const pass = (
      from: Float32Array,
      to: Float32Array,
      size: number,
      rows: number,
      step: number,
      jump: number,
    ) => {
      for (let row = 0; row < rows; row++) {
        const s = row * jump
        let sum = 0,
          count = 0
        for (let k = 0; k < Math.min(r, size); k++) {
          sum += from[s + k * step]
          count++
        }
        for (let k = 0; k < size; k++) {
          if (k + r < size) {
            sum += from[s + (k + r) * step]
            count++
          }
          if (k > r) {
            sum -= from[s + (k - r - 1) * step]
            count--
          }
          to[s + k * step] = sum / count
        }
      }
    }
    pass(a, mid, w, h, 1, w)
    pass(mid, out, h, w, w, 1)
    return out
  }
  const mi = mean(light),
    mp = mean(rough),
    ii = mean(light.map((v) => v * v)),
    ip = mean(light.map((v, k) => v * rough[k]))
  const slope = new Float32Array(n),
    base = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    slope[k] = (ip[k] - mi[k] * mp[k]) / (ii[k] - mi[k] * mi[k] + 2e-4)
    base[k] = mp[k] - slope[k] * mi[k]
  }
  const a = mean(slope),
    b = mean(base)
  return light.map((v, k) => Math.min(1, Math.max(0, a[k] * v + b[k])))
}

export async function refineEdges(
  picture: Raster,
  mask: Uint8Array,
  radius: number,
  matter: Matter,
  progress: (done: number) => void = () => {},
  loose?: Uint8Array,
): Promise<Uint8Array> {
  const { width, height, data } = picture
  if (data.length !== width * height * 4 || mask.length !== width * height)
    throw Error('The selection does not match the picture.')
  const sure = certainty(mask, width, height, Math.max(2, Math.round(radius)), loose)
  const found = unsureArea(sure, width, height)
  if (!found) return mask.slice()
  // Some certain picture on every side tells the model what it is looking at.
  const pad = Math.round(Math.max(64, radius * 2))
  const x0 = Math.max(0, found.x - pad),
    y0 = Math.max(0, found.y - pad)
  const w = Math.min(width, found.x + found.w + pad) - x0,
    h = Math.min(height, found.y + found.h + pad) - y0
  const k = Math.min(1, longest / Math.max(w, h))
  const sw = Math.max(1, Math.round(w * k)),
    sh = Math.max(1, Math.round(h * k))
  const colors = new Float32Array(sw * sh * 3),
    map = new Float32Array(sw * sh)
  for (let y = 0; y < sh; y++) {
    const top = y0 + Math.floor((y * h) / sh),
      bottom = Math.max(top + 1, y0 + Math.floor(((y + 1) * h) / sh))
    for (let x = 0; x < sw; x++) {
      const left = x0 + Math.floor((x * w) / sw),
        right = Math.max(left + 1, x0 + Math.floor(((x + 1) * w) / sw))
      const n = 1 / ((bottom - top) * (right - left)),
        i = y * sw + x
      let low = 255,
        high = 0
      for (let v = top; v < bottom; v++)
        for (let u = left; u < right; u++) {
          const j = v * width + u
          for (let c = 0; c < 3; c++) colors[i * 3 + c] += (data[j * 4 + c] * n) / 127.5
          low = Math.min(low, sure[j])
          high = Math.max(high, sure[j])
        }
      map[i] = low === high && low !== unsure ? low / 255 : 0.5
    }
  }
  const across = spans(sw),
    down = spans(sh)
  const jobs = down.starts
    .flatMap((ty) => across.starts.map((tx) => ({ tx, ty })))
    .filter(({ tx, ty }) => {
      for (let y = ty; y < Math.min(sh, ty + down.size); y++)
        for (let x = tx; x < Math.min(sw, tx + across.size); x++) if (map[y * sw + x] === 0.5) return true
      return false
    })
  const total = new Float32Array(sw * sh),
    weight = new Float32Array(sw * sh)
  let done = 0
  for (const { tx, ty } of jobs) {
    const n = across.size * down.size
    const planes = new Float32Array(4 * n)
    for (let y = 0; y < down.size; y++)
      for (let x = 0; x < across.size; x++) {
        const i = Math.min(sh - 1, ty + y) * sw + Math.min(sw - 1, tx + x),
          j = y * across.size + x
        for (let c = 0; c < 3; c++) planes[c * n + j] = colors[i * 3 + c] - 1
        planes[3 * n + j] = map[i]
      }
    const alpha = await matter(planes, across.size, down.size)
    for (let y = 0; y < Math.min(down.size, sh - ty); y++)
      for (let x = 0; x < Math.min(across.size, sw - tx); x++) {
        const fade =
          Math.min(1, (Math.min(x, across.size - 1 - x) + 1) / overlap) *
          Math.min(1, (Math.min(y, down.size - 1 - y) + 1) / overlap)
        const i = (ty + y) * sw + tx + x
        total[i] += alpha[y * across.size + x] * fade
        weight[i] += fade
      }
    progress(++done / (jobs.length + 1))
  }
  for (let i = 0; i < total.length; i++) total[i] = map[i] === 0.5 ? total[i] / (weight[i] || 1) : map[i]
  let answer = total
  if (sw !== w || sh !== h) {
    const light = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) light[y * w + x] = brightness(data, (y + y0) * width + x + x0)
    answer = fit(stretch(total, sw, sh, w, h), light, w, h, Math.max(2, Math.round(1.5 / k)))
  }
  const out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = sure[i] === kept ? 255 : 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + y0) * width + x + x0
      if (sure[i] !== unsure) continue
      const v = Math.round(answer[y * w + x] * 255)
      out[i] = v < 5 ? 0 : v > 250 ? 255 : v
    }
  progress(1)
  return out
}

/**
 * Work out the subject's own color where it is mixed with the background, so
 * a cutout doesn't bring a rim of the old background along. From coarse to
 * fine, each pixel's two colors are pulled toward their neighbors' while still
 * adding up to the picture (Germer et al., "Fast Multi-Level Foreground Estimation").
 */
export function ownColors(picture: Raster, alpha: Uint8Array): Uint8ClampedArray {
  const { width: w, height: h, data } = picture
  let fw = 1,
    fh = 1
  let front = new Float32Array(3),
    back = new Float32Array(3)
  const levels = Math.max(1, Math.ceil(Math.log2(Math.max(w, h))))
  for (let level = 0; level <= levels; level++) {
    const nw = Math.max(1, Math.round(w ** (level / levels))),
      nh = Math.max(1, Math.round(h ** (level / levels)))
    const f = new Float32Array(nw * nh * 3),
      b = new Float32Array(nw * nh * 3)
    const xs = Int32Array.from({ length: nw }, (_, x) => Math.min(w - 1, Math.floor(((x + 0.5) * w) / nw)))
    const ys = Int32Array.from({ length: nh }, (_, y) => Math.min(h - 1, Math.floor(((y + 0.5) * h) / nh)))
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        const i = (y * nw + x) * 3,
          j = (Math.floor((y * fh) / nh) * fw + Math.floor((x * fw) / nw)) * 3
        for (let c = 0; c < 3; c++) {
          f[i + c] = front[j + c]
          b[i + c] = back[j + c]
        }
      }
    const rounds = Math.max(nw, nh) <= 32 ? 10 : 2
    for (let round = 0; round < rounds; round++)
      for (let y = 0; y < nh; y++)
        for (let x = 0; x < nw; x++) {
          const at = ys[y] * w + xs[x],
            a = alpha[at] / 255,
            r = 1 - a,
            i = y * nw + x
          let a00 = a * a,
            a11 = r * r
          const a01 = a * r
          const p = [0, 0, 0],
            q = [0, 0, 0]
          for (let side = 0; side < 4; side++) {
            const u = Math.min(nw - 1, Math.max(0, x + (side === 0 ? -1 : side === 1 ? 1 : 0))),
              v = Math.min(nh - 1, Math.max(0, y + (side === 2 ? -1 : side === 3 ? 1 : 0)))
            const j = v * nw + u,
              pull = 1e-5 + Math.abs(a - alpha[ys[v] * w + xs[u]] / 255)
            a00 += pull
            a11 += pull
            for (let c = 0; c < 3; c++) {
              p[c] += pull * f[j * 3 + c]
              q[c] += pull * b[j * 3 + c]
            }
          }
          const d = 1 / (a00 * a11 - a01 * a01)
          for (let c = 0; c < 3; c++) {
            const seen = data[at * 4 + c],
              m = p[c] + a * seen,
              n = q[c] + r * seen
            f[i * 3 + c] = Math.min(255, Math.max(0, (a11 * m - a01 * n) * d))
            b[i * 3 + c] = Math.min(255, Math.max(0, (a00 * n - a01 * m) * d))
          }
        }
    front = f
    back = b
    fw = nw
    fh = nh
  }
  const out = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = alpha[i] === 255 ? data[i * 4 + c] : front[i * 3 + c]
    out[i * 4 + 3] = alpha[i]
  }
  return out
}

/** Stretch a square answer from 0 to 1 over the picture and settle its edges on the picture's own. */
export function overPicture(answer: Float32Array, side: number, { width, height, data }: Raster) {
  const rough = stretch(answer, side, side, width, height)
  const light = new Float32Array(width * height)
  for (let i = 0; i < light.length; i++) light[i] = brightness(data, i)
  const near = fit(rough, light, width, height, Math.max(2, Math.round(Math.max(width, height) / side) + 1))
  return Uint8Array.from(rough, (v, i) => {
    const level = v > 0.99 ? 255 : v < 0.01 ? 0 : Math.round(near[i] * 255)
    return level < 5 ? 0 : level > 250 ? 255 : level
  })
}
