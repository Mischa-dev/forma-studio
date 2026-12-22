import { faded, tone } from './paper'
import { type Item, clamp } from './model'
import { canvas, draw } from './media'
import { radians, rotate } from './geometry'
import { effect, effectSpread, fillOf, outlineReach, shadowPaint } from './effectModel'

// Distance to the nearest edge, using the exact transform of Felzenszwalb and
// Huttenlocher.
const far = 1e20
type Lines = { f: Float64Array; v: Int32Array; z: Float64Array; a: Float32Array }
function pass(grid: Float32Array, near: Float32Array, start: number, step: number, n: number, t: Lines) {
  const { f, v, z, a } = t
  let k = -1
  for (let q = 0; q < n; q++) {
    f[q] = grid[start + q * step]
    a[q] = near[start + q * step]
    if (f[q] >= far) continue
    let s = -Infinity
    while (k >= 0) {
      const r = v[k]
      s = (f[q] - f[r] + q * q - r * r) / (2 * (q - r))
      if (s > z[k]) break
      k--
    }
    if (k < 0) s = -Infinity
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  if (k < 0) return
  for (let q = 0, j = 0; q < n; q++) {
    while (z[j + 1] < q) j++
    const r = v[j]
    grid[start + q * step] = f[r] + (q - r) * (q - r)
    near[start + q * step] = a[r]
  }
}
/** Distance from every pixel to the edge of the shape, or from inside it to the space around. */
export function distances(alpha: Uint8Array | Uint8ClampedArray, w: number, h: number, inside: boolean) {
  const grid = new Float32Array(w * h).fill(far),
    near = new Float32Array(w * h)
  const at = (k: number) => (inside ? 255 - alpha[k] : alpha[k])
  for (let y = 0, k = 0; y < h; y++)
    for (let x = 0; x < w; x++, k++) {
      const a = at(k)
      if (!a) continue
      // The edge runs where the shape is half solid. How fast it fades there
      // says how far that is, so soft brushes get as steady an edge as type.
      let slope = 0
      if (x) slope = Math.abs(a - at(k - 1))
      if (x < w - 1) slope = Math.max(slope, Math.abs(a - at(k + 1)))
      if (y) slope = Math.max(slope, Math.abs(a - at(k - w)))
      if (y < h - 1) slope = Math.max(slope, Math.abs(a - at(k + w)))
      const past = (127.5 - a) / Math.max(slope, 0.01)
      if (past > 0.5) continue
      grid[k] = 0
      near[k] = Math.max(-0.5, past)
    }
  const n = Math.max(w, h)
  const lines = {
    f: new Float64Array(n),
    v: new Int32Array(n),
    z: new Float64Array(n + 1),
    a: new Float32Array(n),
  }
  for (let x = 0; x < w; x++) pass(grid, near, x, w, h, lines)
  for (let y = 0; y < h; y++) pass(grid, near, y * w, 1, w, lines)
  for (let k = 0; k < grid.length; k++) grid[k] = Math.max(0, Math.sqrt(grid[k]) + near[k])
  return grid
}
/** Three box blurs, close to a Gaussian one. */
function soften(a: Float32Array, w: number, h: number, radius: number) {
  const r = Math.round(radius)
  if (r < 1) return a
  let from: Float32Array = a,
    to: Float32Array = new Float32Array(a.length)
  const run = (step: number, line: number, n: number, lines: number) => {
    for (let l = 0; l < lines; l++) {
      const at = l * line
      let sum = from[at] * (r + 1)
      for (let k = 1; k <= r; k++) sum += from[at + Math.min(k, n - 1) * step]
      for (let k = 0; k < n; k++) {
        to[at + k * step] = sum / (2 * r + 1)
        sum += from[at + Math.min(n - 1, k + r + 1) * step] - from[at + Math.max(0, k - r) * step]
      }
    }
    ;[from, to] = [to, from]
  }
  for (let n = 0; n < 3; n++) {
    run(1, w, w, h)
    run(w, 1, h, w)
  }
  return from
}

/** Edge distances of one picture, kept while its effects are adjusted. */
export type EdgeCache = { w: number; h: number; outer?: Float32Array; inner?: Float32Array }
/** The complete layer that `content` is part of, in the same pixels. */
export type Frame = { x: number; y: number; width: number; height: number }
/** `x` and `y` are where the pixels start in the layer, when empty space around them was left out. */
export type Dressed = { canvas: HTMLCanvasElement; pad: number; x?: number; y?: number }

/** The part of a paint layer that has paint on it. Most of one is usually empty. */
export function paintedArea(c: HTMLCanvasElement) {
  const { width: w, height: h } = c,
    data = new Uint32Array(draw(c).getImageData(0, 0, w, h).data.buffer)
  const row = (y: number) => {
    for (let k = y * w, end = k + w; k < end; k++) if (data[k]) return true
  }
  let top = 0,
    bottom = h - 1
  while (top < h && !row(top)) top++
  if (top === h) return
  while (!row(bottom)) bottom--
  let left = w,
    right = 0
  for (let y = top; y <= bottom; y++) {
    const at = y * w
    for (let x = 0; x < left; x++) if (data[at + x]) left = x
    for (let x = w - 1; x > right; x--) if (data[at + x]) right = x
  }
  right = Math.max(right, left)
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}

/** A layer's pixels with its effects and drop shadow, on a canvas with `pad` more pixels on each side. */
export function applyEffects(
  content: HTMLCanvasElement,
  i: Item,
  z: number,
  options: { frame?: Frame; preview?: boolean; edges?: Map<string, EdgeCache> } = {},
): Dressed {
  const e = i.effects,
    fill = fillOf(i)
  const outline = effect(e, 'outline'),
    glow = effect(e, 'glow'),
    innerGlow = effect(e, 'innerGlow'),
    innerShadow = effect(e, 'innerShadow'),
    bevel = effect(e, 'bevel'),
    gradient = effect(e, 'gradient')
  // Round the margin up in steps, so that dragging a size keeps the edges found before.
  const needed = Math.ceil(effectSpread(i) * z) + 2,
    step = 2 ** Math.max(2, Math.floor(Math.log2(needed)) - 2)
  const pad = Math.min(
    Math.ceil(needed / step) * step,
    Math.max(2, Math.floor((16384 - Math.max(content.width, content.height)) / 2)),
  )
  const w = content.width + 2 * pad,
    h = content.height + 2 * pad
  const layer = () => canvas(w, h)
  const shape = layer()
  draw(shape).drawImage(content, pad, pad)
  // Light and shadow point the same way on the canvas, however the layer is turned.
  const local = (x: number, y: number) => {
    const p = rotate(x, y, -i.rotation)
    return { x: p.x * (i.flipX ? -1 : 1), y: p.y * (i.flipY ? -1 : 1) }
  }

  // Finding edges is the slow part, so very large pictures use a smaller copy.
  const limit = options.preview ? 2e6 : 24e6
  const q = Math.min(1, Math.sqrt(limit / (w * h))),
    qw = Math.max(1, Math.round(w * q)),
    qh = Math.max(1, Math.round(h * q))
  const key = pad + '/' + qw + '/' + qh
  let edges = options.edges?.get(key)
  let alpha: Uint8Array | undefined
  const edge = (inside: boolean) => {
    edges ??= { w: qw, h: qh }
    options.edges?.set(key, edges)
    const name = inside ? 'inner' : 'outer'
    if (!edges[name]) {
      if (!alpha) {
        const c = canvas(qw, qh),
          ctx = draw(c, true)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(shape, 0, 0, qw, qh)
        const { data } = ctx.getImageData(0, 0, qw, qh)
        alpha = new Uint8Array(qw * qh)
        for (let k = 0; k < alpha.length; k++) alpha[k] = data[k * 4 + 3]
      }
      edges[name] = distances(alpha, qw, qh, inside)
    }
    return edges[name]!
  }
  const enlarge = (c: HTMLCanvasElement) => {
    if (q === 1) return c
    const out = layer(),
      ctx = draw(out)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(c, 0, 0, w, h)
    return out
  }
  /** Everything within `reach` pixels of the edge. */
  const band = (inside: boolean, reach: number, color: string) => {
    const field = edge(inside),
      c = canvas(qw, qh),
      ctx = draw(c, true),
      pixels = ctx.createImageData(qw, qh),
      data = new Uint32Array(pixels.data.buffer)
    const [r, g, b] = tone(color).map(Math.round),
      tint = (b << 16) | (g << 8) | r,
      // A band thinner than a pixel fades instead of vanishing.
      size = reach * q
    for (let k = 0; k < data.length; k++) {
      const a = clamp(size + 0.5 - field[k], 0, Math.min(1, size))
      if (a > 0) data[k] = (Math.round(a * 255) << 24) | tint
    }
    ctx.putImageData(pixels, 0, 0)
    return enlarge(c)
  }
  /** A blurred copy of a silhouette in one color. Works without canvas filters. */
  const haze = (c: HTMLCanvasElement, color: string, size: number, x = 0, y = 0) => {
    const out = layer(),
      ctx = draw(out),
      away = 2 * w + 2 * Math.ceil(size)
    ctx.shadowColor = color
    ctx.shadowBlur = size
    ctx.shadowOffsetX = away + x
    ctx.shadowOffsetY = y
    ctx.drawImage(c, -away, 0)
    return out
  }

  // Beneath the layer: shadow, glow, then the outer part of an outline.
  const reach = outlineReach(e)
  const out = layer(),
    under = draw(out)
  const ring = outline && reach.out ? band(false, reach.out * z, outline.color) : undefined
  if (i.shadow) {
    const cast = ring ? layer() : shape
    if (ring) {
      const ctx = draw(cast)
      ctx.globalAlpha = outline!.opacity
      ctx.drawImage(ring, 0, 0)
      ctx.globalAlpha = 1
      ctx.drawImage(shape, 0, 0)
    }
    const p = local((i.shadowX || 0) * z, (i.shadowY || 0) * z)
    under.drawImage(haze(cast, shadowPaint(i), i.shadow * z, p.x, p.y), 0, 0)
  }
  if (glow) {
    const size = glow.size * z,
      spread = size * glow.spread
    const from = spread > 0.25 ? band(false, spread, glow.color) : shape
    under.globalAlpha = glow.opacity
    under.drawImage(haze(from, glow.color, size - spread), 0, 0)
  }
  if (ring) {
    under.globalAlpha = outline!.opacity
    under.drawImage(ring, 0, 0)
  }
  under.globalAlpha = 1
  // Cut the shape out, then add the layer back. The two halves of each soft
  // edge pixel sum to one, so no seam shows between a layer and its outline.
  under.globalCompositeOperation = 'destination-out'
  under.drawImage(shape, 0, 0)

  const body = layer(),
    top = draw(body)
  top.globalAlpha = fill
  top.drawImage(shape, 0, 0)
  /** Cover the shape, without changing how solid it is unless its fill is lowered. */
  const cover = (c: HTMLCanvasElement, opacity: number) => {
    top.globalAlpha = opacity
    if (fill === 1) {
      top.globalCompositeOperation = 'source-atop'
      top.drawImage(c, 0, 0)
      return
    }
    const cut = layer(),
      ctx = draw(cut)
    ctx.drawImage(c, 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(shape, 0, 0)
    top.globalCompositeOperation = 'source-over'
    top.drawImage(cut, 0, 0)
  }
  if (gradient) {
    const { x, y, width, height } = options.frame || { x: 0, y: 0, width: content.width, height: content.height }
    const cx = pad - x + width / 2,
      cy = pad - y + height / 2
    const c = layer(),
      ctx = draw(c)
    if (gradient.blend !== 'source-over') ctx.drawImage(body, 0, 0)
    // Angles follow the usual design tools: 0 runs left to right, 90 upward.
    const u = Math.cos(radians(gradient.angle)),
      v = -Math.sin(radians(gradient.angle)),
      r = (Math.abs(width * u) + Math.abs(height * v)) / 2
    const ramp =
      gradient.kind === 'Radial'
        ? ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(width, height) / 2)
        : ctx.createLinearGradient(cx - u * r, cy - v * r, cx + u * r, cy + v * r)
    for (const { pos, color, alpha } of [...gradient.stops].sort((a, b) => a.pos - b.pos))
      ramp.addColorStop(pos, faded(color, alpha))
    ctx.globalCompositeOperation = gradient.blend
    ctx.fillStyle = ramp
    ctx.fillRect(0, 0, w, h)
    cover(c, gradient.opacity)
  }
  if (innerGlow || innerShadow) {
    // The space around the shape, blurred so that it falls into the shape.
    const outside = layer(),
      ctx = draw(outside)
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(shape, 0, 0)
    if (innerGlow) cover(haze(outside, innerGlow.color, innerGlow.size * z), innerGlow.opacity)
    if (innerShadow) {
      const p = local(innerShadow.x * z, innerShadow.y * z)
      cover(haze(outside, innerShadow.color, innerShadow.size * z, p.x, p.y), innerShadow.opacity)
    }
  }
  if (outline && reach.in) cover(band(true, reach.in * z, outline.color), outline.opacity)
  if (bevel && bevel.size > 0) {
    const size = Math.max(1, bevel.size * z * q)
    const field = edge(true),
      height = new Float32Array(field.length)
    for (let k = 0; k < height.length; k++)
      height[k] = field[k] >= size ? size : size * Math.sin((field[k] / size) * (Math.PI / 2))
    const smooth = soften(height, qw, qh, size * 0.08 + (bevel.soften * z * q) / 2)
    const angle = radians(bevel.angle),
      tilt = radians(bevel.altitude),
      flat = Math.sin(tilt),
      side = local(Math.cos(angle), -Math.sin(angle)),
      lx = side.x * Math.cos(tilt),
      ly = side.y * Math.cos(tilt),
      depth = bevel.depth * (bevel.sunken ? -1 : 1)
    const c = canvas(qw, qh),
      ctx = draw(c, true),
      pixels = ctx.createImageData(qw, qh),
      { data } = pixels
    const light = tone(bevel.light),
      shade = tone(bevel.shade)
    for (let y = 1; y < qh - 1; y++)
      for (let x = 1; x < qw - 1; x++) {
        const k = y * qw + x
        const dx = ((smooth[k + 1] - smooth[k - 1]) / 2) * depth,
          dy = ((smooth[k + qw] - smooth[k - qw]) / 2) * depth
        if (!dx && !dy) continue
        const lit = (flat - dx * lx - dy * ly) / Math.sqrt(1 + dx * dx + dy * dy)
        const up = lit > flat,
          a = up
            ? ((lit - flat) / Math.max(0.05, 1 - flat)) * bevel.lightOpacity
            : ((flat - lit) / (flat + Math.cos(tilt))) * bevel.shadeOpacity * 1.6
        const color = up ? light : shade,
          at = k * 4
        data[at] = color[0]
        data[at + 1] = color[1]
        data[at + 2] = color[2]
        data[at + 3] = Math.round(clamp(a, 0, 1) * 255)
      }
    ctx.putImageData(pixels, 0, 0)
    cover(enlarge(c), 1)
  }
  under.globalCompositeOperation = 'lighter'
  under.drawImage(body, 0, 0)
  return { canvas: out, pad }
}
