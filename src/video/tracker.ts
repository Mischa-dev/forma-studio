import { type WindowKey, type MaskWindow, clamp } from '../suite/model'
import { defaultPath } from '../suite/windows'
export type Gray = { w: number; h: number; data: Float32Array }
type Feature = { x: number; y: number; score: number }
type Pair = { x: number; y: number; u: number; v: number; score: number }
export type Motion = 'Position' | 'Scale' | 'Rotation'
type Estimate = { a: number; b: number; x: number; y: number }
export type Match = { key: WindowKey; confidence: number; points: number; error: number }
export function pyramid(input: Uint8ClampedArray, w: number, h: number) {
  if (input.length !== 4 * w * h || w * h > 1280 * 1280) throw Error('Check tracking frame size.')
  const pixels = new Float32Array(w * h)
  for (let i = 0; i < pixels.length; i++) {
    const n = i * 4
    pixels[i] = ((input[n] * 0.25 + input[n + 1] * 0.59 + input[n + 2] * 0.16) * input[n + 3]) / 255
  }
  const levels: Gray[] = [{ data: pixels, w, h }]
  while (Math.min(w, h) >= 48 && levels.length < 4) {
    const prev = levels.at(-1)!
    w = Math.floor(w / 2)
    h = Math.floor(h / 2)
    const buf = new Float32Array(w * h)
    for (let j = 0; j < h; j++)
      for (let k = 0; k < w; k++) {
        const first = 2 * j * prev.w + 2 * k,
          d = prev.data
        buf[j * w + k] = (d[first] + d[first + 1] + d[first + prev.w] + d[first + prev.w + 1]) * 0.25
      }
    levels.push({ data: buf, w, h })
  }
  return levels
}
function inside(x: number, y: number, shape: MaskWindow) {
  if (shape.shape === 'Ellipse') return x * x + y * y <= 1
  if (Math.abs(x) > 1 || Math.abs(y) > 1) return false
  if (shape.shape === 'Box') return true
  const points = shape.points || defaultPath
  const a = x * 0.5 + 0.5,
    b = y * 0.5 + 0.5
  let hit = false
  for (let j = 0, k = points.length - 1; j < points.length; k = j++) {
    const [u, v] = points[j],
      [s, t] = points[k]
    if (v > b !== t > b && a < ((s - u) * (b - v)) / (t - v) + u) hit = !hit
  }
  return hit
}
// Pick spatially distributed corners using the smaller eigenvalue of the
// local structure tensor. Edges alone give an ambiguous tracking direction.
function features(image: Gray, key: WindowKey, mask: MaskWindow) {
  const { w, h, data: p } = image
  const x = key.x * w,
    y = key.y * h,
    rx = (key.w * w) / 2,
    ry = (key.h * h) / 2
  const r = (key.angle * Math.PI) / 180,
    cs = Math.cos(r),
    sn = Math.sin(r)
  const a = Math.abs(cs * rx) + Math.abs(sn * ry),
    b = Math.abs(cs * ry) + Math.abs(sn * rx)
  const candidates: Feature[] = []
  const step = clamp(Math.ceil(Math.min(rx, ry) / 25), 1, 6)
  for (let j = Math.max(5, Math.floor(y - b)); j < Math.min(h - 5, y + b); j += step)
    for (let i = Math.max(5, Math.floor(x - a)); i < Math.min(w - 5, x + a); i += step) {
      const u = cs * (i - x) + sn * (j - y),
        v = -sn * (i - x) + cs * (j - y)
      if (!inside(u / rx, v / ry, mask)) continue
      let xx = 0,
        xy = 0,
        yy = 0
      for (let q = -2; q <= 2; q++)
        for (let k = -2; k <= 2; k++) {
          const n = (j + q) * w + i + k,
            dx = p[n + 1] - p[n - 1],
            dy = p[n + w] - p[n - w]
          xx += dx * dx
          xy += dx * dy
          yy += dy * dy
        }
      const score = xx + yy - Math.hypot(xx - yy, 2 * xy)
      if (score > 360) candidates.push({ x: i, y: j, score })
    }
  candidates.sort((a, b) => b.score - a.score)
  const out: Feature[] = []
  const gap = clamp(Math.min(rx, ry) * 0.17, 6, 26)
  for (const pt of candidates) {
    if (out.every((q) => (pt.x - q.x) ** 2 + (pt.y - q.y) ** 2 > gap * gap)) out.push(pt)
    if (out.length >= 44) break
  }
  return out
}

// Zero-mean normalized correlation tolerates gradual exposure changes.
// A pyramid lets the top search cover fast movements, then the peak is
// refined at native detail with sub-pixel quadratic interpolation.
function probe(a: Gray, b: Gray, x: number, y: number, u: number, v: number, radius: number, last: boolean) {
  const patch = last ? 4 : 3
  const { w, h, data: f } = a,
    g = b.data
  if (x < patch || x >= w - patch || y < patch || y >= h - patch) return
  const count = (patch * 2 + 1) ** 2
  let sum = 0,
    squares = 0
  for (let j = -patch; j <= patch; j++) {
    const o = (j + y) * w + x
    for (let i = -patch; i <= patch; i++) {
      const s = f[o + i]
      sum += s
      squares += s * s
    }
  }
  const power = squares - (sum * sum) / count
  if (power < 10 * count) return
  function score(cx: number, cy: number) {
    if (cx < patch || cx >= w - patch || cy < patch || cy >= h - patch) return -2
    let cross = 0,
      bias = 0,
      energy = 0
    for (let j = -patch; j <= patch; j++) {
      const first = (j + y) * w + x,
        second = (j + cy) * w + cx
      for (let i = -patch; i <= patch; i++) {
        const t = g[second + i]
        cross += f[first + i] * t
        bias += t
        energy += t * t
      }
    }
    return (cross - (sum * bias) / count) / Math.sqrt(power * Math.max(1, energy - (bias * bias) / count))
  }
  let best = -2,
    cx = u,
    cy = v
  for (let j = v - radius; j <= v + radius; j++)
    for (let i = u - radius; i <= u + radius; i++) {
      const s = score(i, j) - 0.0005 * ((j - v) ** 2 + (i - u) ** 2)
      if (s > best) {
        best = s
        cx = i
        cy = j
      }
    }
  if (best < 0.35) return
  const top = score(cx, cy)
  const peak = (a: number, b: number) =>
    a === -2 || b === -2 ? 0 : clamp((0.5 * (a - b)) / Math.min(-0.00001, a + b - 2 * top), -0.5, 0.5)
  return {
    x: cx + (last ? peak(score(cx - 1, cy), score(cx + 1, cy)) : 0),
    y: cy + (last ? peak(score(cx, cy - 1), score(cx, cy + 1)) : 0),
    score: top,
  }
}
function follow(a: Gray[], b: Gray[], pt: Feature, depth: number) {
  let dx = 0,
    dy = 0,
    found = false
  for (let j = depth; j >= 0; j--) {
    const k = 2 ** j,
      x = Math.round(pt.x / k),
      y = Math.round(pt.y / k)
    const best = probe(
      a[j],
      b[j],
      x,
      y,
      x + Math.round(dx / k),
      y + Math.round(dy / k),
      found ? 2 : j === 0 ? 9 : 6,
      j === 0,
    )
    if (!best || best.score < (j === 0 ? 0.66 : 0.46)) continue
    dx = (best.x - x) * k
    dy = (best.y - y) * k
    found = true
    if (!j) return { x: pt.x, y: pt.y, u: best.x, v: best.y, score: best.score }
  }
}
function transform(a: number, b: number, c: Pair): Estimate {
  return { a, b, x: c.u - c.x * a + c.y * b, y: c.v - c.x * b - c.y * a }
}
function residual(point: Pair, f: Estimate) {
  const x = point.x * f.a - point.y * f.b + f.x - point.u,
    y = point.x * f.b + point.y * f.a + f.y - point.v
  return x * x + y * y
}
function fit(list: Pair[], mode: Motion) {
  let x = 0,
    y = 0,
    u = 0,
    v = 0
  for (const p of list) {
    x += p.x
    y += p.y
    u += p.u
    v += p.v
  }
  const n = list.length
  x /= n
  y /= n
  u /= n
  v /= n
  let a = 0,
    b = 0,
    c = 0
  for (const p of list) {
    a += (p.x - x) * (p.u - u) + (p.y - y) * (p.v - v)
    b += (p.x - x) * (p.v - v) - (p.y - y) * (p.u - u)
    c += (p.x - x) ** 2 + (p.y - y) ** 2
  }
  if (c < 1 || mode === 'Position') {
    a = 1
    b = 0
  } else {
    a /= c
    b = mode === 'Rotation' ? b / c : 0
  }
  return transform(a, b, { x, y, u, v, score: 1 })
}
function consensus(list: Pair[], mode: Motion, limit: number) {
  let score = 0,
    best: Estimate | undefined
  function tryFit(f: Estimate) {
    if (Math.abs(f.b) > 0.41 || Math.abs(Math.hypot(f.a, f.b) - 1) > 0.22) return
    let count = 0
    for (const q of list) count += q.score * Math.max(0, 1 - residual(q, f) / limit)
    if (count > score) {
      score = count
      best = f
    }
  }
  for (let j = 0; j < list.length; j++) {
    tryFit(transform(1, 0, list[j]))
    if (mode !== 'Position') for (let k = 0; k < j; k++) tryFit(fit([list[j], list[k]], mode))
  }
  if (!best) return
  const good = list.filter((q) => residual(q, best!) < limit)
  if (good.length < 3) return
  const estimate = fit(good, mode)
  const error = Math.sqrt(good.reduce((sum, q) => sum + residual(q, estimate), 0) / good.length)
  return { estimate, good, error }
}
export function trackStep(
  a: Gray[],
  b: Gray[],
  mask: MaskWindow,
  key: WindowKey,
  at: number,
  mode: Motion,
): Match | undefined {
  const { w, h } = a[0]
  const points = features(a[0], key, mask)
  if (w !== b[0].w || h !== b[0].h) return
  const fallback = () => wholePattern(a, b, mask, key, at)
  if (points.length < 3) return fallback()
  const diameter = Math.max(1, Math.min(key.w * w, key.h * h))
  const depth = clamp(Math.floor(Math.log2(diameter / 20)), 0, Math.min(a.length, b.length) - 1)
  const list = points.map((p) => follow(a, b, p, depth)).filter((m): m is Pair => !!m)
  const tracked = consensus(list, mode, clamp(diameter * 0.026, 2.2, 6) ** 2)
  if (!tracked) return fallback()
  const { estimate: f, good, error } = tracked
  const size = Math.hypot(f.a, f.b),
    confidence = good.reduce((v, k) => v + k.score, 0) / Math.max(6, points.length)
  if (confidence < 0.27 || size < 0.8 || size > 1.2) return fallback()
  const x = (key.x * w * f.a - key.y * h * f.b + f.x) / w
  const y = (key.x * w * f.b + key.y * h * f.a + f.y) / h
  if (x < 0 || x > 1 || y < 0 || y > 1) return
  const angle = clamp(key.angle + (Math.atan2(f.b, f.a) * 180) / Math.PI, -36000, 36000)
  return {
    key: { at, x, y, w: clamp(size * key.w, 0.001, 4), h: clamp(size * key.h, 0.001, 4), angle },
    confidence,
    points: good.length,
    error,
  }
}

// On a glossy or out-of-focus object the individual corner motions may
// disagree even though the whole pattern has a clear translation. Compare
// the lower-frequency signal over the entire mask. Reject a flat response,
// weak matches, and competing peaks caused by repeated patterns.
function wholePattern(a: Gray[], b: Gray[], mask: MaskWindow, key: WindowKey, at: number): Match | undefined {
  const { w, h } = a[0]
  const diameter = Math.min(w * key.w, h * key.h)
  const level = clamp(Math.floor(Math.log2(diameter / 27)), 0, Math.min(a.length, b.length) - 1)
  let dx = 0,
    dy = 0,
    confidence = 0,
    hits = 0
  const rad = (key.angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad)
  for (let k = level; k >= 0; k--) {
    const { data: p, w: cols, h: rows } = a[k],
      q = b[k].data
    const x = key.x * cols,
      y = key.y * rows,
      rx = (key.w * cols) / 2,
      ry = (key.h * rows) / 2
    const sample: number[] = []
    let sum = 0,
      sum2 = 0,
      minX = cols,
      minY = rows,
      maxX = 0,
      maxY = 0
    const stride = Math.max(1, Math.floor(Math.sqrt(rx * ry) / 17))
    for (let v = -ry; v <= ry; v += stride)
      for (let u = -rx; u <= rx; u += stride) {
        if (!inside(u / rx, v / ry, mask)) continue
        const i = Math.round(x + c * u - s * v),
          j = Math.round(y + s * u + c * v)
        if (i < 2 || j < 2 || i >= cols - 2 || j >= rows - 2) continue
        const n = i + j * cols
        sample.push(n)
        sum += p[n]
        sum2 += p[n] ** 2
        minX = Math.min(i, minX)
        maxX = Math.max(i, maxX)
        minY = Math.min(j, minY)
        maxY = Math.max(j, maxY)
      }
    const n = sample.length,
      energy = sum2 - (sum * sum) / n
    if (n < 40 || energy / n < 48) return
    const score = (x: number, y: number) => {
      if (minX + x < 0 || minY + y < 0 || maxX + x >= cols || maxY + y >= rows) return -2
      let cross = 0,
        mean = 0,
        variance = 0
      const shift = x + y * cols
      for (let j = 0; j < n; j++) {
        const idx = sample[j],
          v = q[idx + shift]
        cross += p[idx] * v
        mean += v
        variance += v * v
      }
      return (cross - (mean * sum) / n) / Math.sqrt(energy * Math.max(1, variance - (mean * mean) / n))
    }
    const range = level === k ? 7 : 2,
      x0 = dx * 2,
      y0 = dy * 2
    let best = -2
    for (let y = y0 - range; y <= y0 + range; y++)
      for (let x = x0 - range; x <= x0 + range; x++) {
        const match = score(x, y)
        if (match > best) {
          best = match
          dx = x
          dy = y
        }
      }
    if (best < (level === k ? 0.77 : 0.63)) return
    if (k === level) {
      for (let y = -range; y <= range; y++)
        for (let x = -range; x <= range; x++) {
          if (Math.max(Math.abs(x - dx), Math.abs(y - dy)) > 2 && score(x, y) > best - 0.018) return
        }
    }
    if (k === 0) {
      const peak = (u: number, v: number) =>
        Math.min(u, v) < -1 ? 0 : clamp(((u - v) * 0.5) / Math.min(-0.0001, u + v - 2 * best), -0.5, 0.5)
      const fineX = peak(score(dx - 1, dy), score(dx + 1, dy))
      const fineY = peak(score(dx, dy - 1), score(dx, dy + 1))
      dx += fineX
      dy += fineY
      hits = n
    } else if (level === k) confidence = best
    if (k === level && level === 0) confidence = best
    if (k === 0) confidence = Math.min(confidence, best)
  }
  const x = key.x + dx / w,
    y = key.y + dy / h
  if (x < 0 || x > 1 || y < 0 || y > 1) return
  return { key: { ...key, at, x, y }, confidence: confidence * 0.8, points: hits, error: 1 - confidence }
}
