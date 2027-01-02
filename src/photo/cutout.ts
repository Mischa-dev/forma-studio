import { expandAlpha } from './matte'

export type Scribble = { keep: boolean; radius: number; path: [number, number][] }
export type Raster = { width: number; height: number; data: Uint8ClampedArray }
export type Subjects = 'all' | 'largest' | 'marked'
export type Settings = {
  marks: Scribble[]
  bias: number
  grow: number
  detail: number
  subjects?: Subjects
  guidedOnly?: boolean
}

// A separate source and sink at the tail of the graph represent keep and
// remove. Residual edges are next to their opposites so a reversal costs O(1).
// Iterative Dinic avoids recursion on long paths through a detailed mask.
class Cut {
  readonly source: number
  readonly sink: number
  private next: Int32Array
  private head: Int32Array
  private to: Int32Array
  private capacity: Int32Array
  private count = 0
  constructor(n: number) {
    this.source = n
    this.sink = n + 1
    this.head = new Int32Array(n + 2).fill(-1)
    this.next = new Int32Array(n * 6)
    this.to = new Int32Array(n * 6)
    this.capacity = new Int32Array(n * 6)
  }
  edge(a: number, b: number, weight: number, both = false) {
    const idx = this.count
    this.next[idx] = this.head[a]
    this.to[idx] = b
    this.capacity[idx] = weight
    this.head[a] = idx
    this.next[idx + 1] = this.head[b]
    this.to[idx + 1] = a
    if (both) this.capacity[idx + 1] = weight
    this.head[b] = idx + 1
    this.count += 2
  }
  solve() {
    const { head, to, next, capacity, source, sink } = this
    const n = head.length
    const depth = new Int32Array(n),
      queue = new Int32Array(n),
      at = new Int32Array(n)
    const path = new Int32Array(n)
    for (;;) {
      depth.fill(-1)
      depth[source] = 0
      queue[0] = source
      let end = 1
      for (let j = 0; j < end; j++) {
        const p = queue[j]
        if (depth[sink] !== -1 && depth[p] >= depth[sink]) break
        for (let e = head[p]; e !== -1; e = next[e]) {
          const target = to[e]
          if (capacity[e] > 0 && depth[target] === -1) {
            depth[target] = depth[p] + 1
            queue[end++] = target
          }
        }
      }
      if (depth[sink] === -1) break
      at.set(head)
      let p = source,
        used = 0
      for (;;) {
        if (p === sink) {
          let amount = 1e9,
            reset = 0
          for (let j = 0; j < used; j++)
            if (capacity[path[j]] < amount) {
              amount = capacity[path[j]]
              reset = j
            }
          for (let j = 0; j < used; j++) {
            const e = path[j]
            capacity[e] -= amount
            capacity[e ^ 1] += amount
          }
          used = reset
          p = to[path[reset] ^ 1]
          continue
        }
        let e = at[p]
        while (e !== -1 && (capacity[e] === 0 || depth[to[e]] !== depth[p] + 1)) e = next[e]
        at[p] = e
        if (e === -1) {
          if (p === source) break
          depth[p] = -1
          p = to[path[--used] ^ 1]
        } else {
          path[used++] = e
          p = to[e]
        }
      }
    }
    const out = new Uint8Array(source)
    for (let i = 0; i < source; i++) if (depth[i] !== -1) out[i] = 255
    return out
  }
}
function difference(a: Uint8ClampedArray, m: number, b: Uint8ClampedArray, n: number) {
  const x = 4 * m,
    y = 4 * n
  const r = a[x] - b[y],
    g = a[x + 1] - b[y + 1],
    blue = a[x + 2] - b[y + 2],
    alpha = a[x + 3] - b[y + 3]
  return r * r + g * g + blue * blue + alpha * alpha
}
export function smallRaster({ width: w, height: h, data }: Raster): Raster {
  if (w < 1 || h < 1 || data.length !== w * h * 4 || w * h > 17e6)
    throw Error('Choose an image up to 16 megapixels for the cutout mask.')
  const s = Math.min(1, 460 / Math.max(w, h), Math.sqrt(115000 / (w * h)))
  if (s === 1) return { width: w, height: h, data }
  const width = Math.max(1, Math.round(w * s)),
    height = Math.max(1, Math.round(h * s))
  const pixel = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * h) / height),
      bottom = Math.floor(((y + 1) * h) / height)
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * w) / width),
        right = Math.floor(((x + 1) * w) / width)
      let red = 0,
        green = 0,
        blue = 0,
        opacity = 0
      for (let i = top; i < bottom; i++) {
        for (let j = (i * w + left) * 4; j < (i * w + right) * 4; j += 4) {
          const a = data[j + 3]
          red += a * data[j]
          green += a * data[j + 1]
          blue += a * data[j + 2]
          opacity += a
        }
      }
      const k = (y * width + x) * 4
      if (opacity) {
        pixel[k] = red / opacity
        pixel[k + 1] = green / opacity
        pixel[k + 2] = blue / opacity
        pixel[k + 3] = opacity / ((bottom - top) * (right - left))
      }
    }
  }
  return { width, height, data: pixel }
}
function seeds(width: number, height: number, marks: Scribble[]) {
  const out = new Int8Array(width * height)
  for (const mark of marks) {
    const r = Math.max(0.8, Math.min(width, height) * mark.radius)
    function dot(x: number, y: number) {
      for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(height - 1, y + r); j++) {
        const l = Math.sqrt(Math.max(0, r * r - (j - y) * (j - y)))
        const start = Math.max(0, Math.ceil(x - l)),
          end = Math.min(width, Math.floor(x + l) + 1)
        out.fill(mark.keep ? 1 : -1, j * width + start, j * width + end)
      }
    }
    let lastX = 0,
      lastY = 0
    mark.path.forEach(([u, v], i) => {
      const x = u * width - 0.5,
        y = v * height - 0.5
      if (!i) dot(x, y)
      else {
        const n = Math.max(1, Math.ceil((Math.hypot(x - lastX, y - lastY) / r) * 1.6))
        for (let j = 1; j <= n; j++) dot(lastX + ((x - lastX) * j) / n, lastY + ((y - lastY) * j) / n)
      }
      lastX = x
      lastY = y
    })
  }
  return out
}

// Multi-source geodesic distance. A stroke influences its neighborhood
// along similar colors. Crossing a distinct boundary has a much higher cost.
function mapCost(seed: Float32Array, w: number, h: number, x: Float32Array, y: Float32Array) {
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < w * h; i++) {
      if (seed[i] === 0) continue
      if (i % w) seed[i] = Math.min(seed[i], seed[i - 1] + x[i])
      if (i >= w) seed[i] = Math.min(seed[i], seed[i - w] + y[i])
    }
    for (let i = w * h - 1; i >= 0; i--) {
      if (seed[i] === 0) continue
      if (i % w < w - 1) seed[i] = Math.min(seed[i], seed[i + 1] + x[i + 1])
      if (i < w * (h - 1)) seed[i] = Math.min(seed[i], seed[i + w] + y[i + w])
    }
  }
}
export function segment(
  { width: w, height: h, data }: Raster,
  marks: Scribble[],
  bias = 0,
  initial?: Uint8Array,
) {
  const n = w * h
  if (n > 120000 || data.length !== 4 * n) throw Error('The cutout guide is too large.')
  const graph = new Cut(n)
  const hints = seeds(w, h, marks)
  const keep = new Float32Array(n).fill(1e7),
    remove = new Float32Array(n).fill(1e7)
  const left = new Float32Array(n),
    up = new Float32Array(n)
  const manualKeep = hints.includes(1),
    manualRemove = hints.includes(-1)
  // A remove-only correction can only subtract from the initial matte. The
  // central prior must not force a removed area back into the cutout.
  const subtract =
    manualRemove && !manualKeep ? initial || segment({ width: w, height: h, data }, [], bias) : undefined
  function link(i: number, j: number) {
    const d = difference(data, i, data, j)
    const amount = Math.round(1 + 1050 / (1 + d / 430))
    graph.edge(i, j, amount, true)
    return 1 + Math.min(550, d * (subtract ? 0.041 : 0.012))
  }
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = (i / w) | 0
    if (x) left[i] = link(i, i - 1)
    if (y) up[i] = link(i, i - w)
    if (data[4 * i + 3] < 6) {
      hints[i] = -1
      if (subtract) continue
    }
    if (hints[i] === 1) keep[i] = 0
    else if (hints[i] === -1) remove[i] = 0
    else {
      if (subtract) continue
      if (!manualKeep && Math.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.49) < 0.11) keep[i] = 0
      if (!x || x === w - 1 || !y || y === h - 1) remove[i] = manualRemove ? Math.min(w, h) * 0.08 : 0
    }
  }
  if (!subtract) mapCost(keep, w, h, left, up)
  mapCost(remove, w, h, left, up)
  for (let i = 0; i < n; i++) {
    const cutoff = 22 + Math.min(w, h) * 0.255
    const score = subtract
      ? Math.min(1, ((remove[i] - cutoff) / cutoff) * 2.5)
      : (remove[i] - keep[i]) / (keep[i] + remove[i] + 1)
    const value = hints[i]
      ? hints[i] * 1e6
      : subtract && !subtract[i]
        ? -1e6
        : Math.round(145 * (score + bias * 0.008))
    if (value > 0) graph.edge(graph.source, i, value)
    else if (value < 0) graph.edge(i, graph.sink, -value)
  }
  return graph.solve()
}

// Group foreground pixels once, with one queue and no per-pixel objects.
// Plain silhouettes use eight neighbours so a diagonal hairline stays intact.
// Keep four-way connectivity on the smaller graph for existing project masks.
function filterRegions(
  alpha: Uint8Array,
  w: number,
  hints: Int8Array | undefined,
  mode: Subjects,
  sourcePixels: boolean,
  removeObjects = false,
) {
  const n = alpha.length
  if (sourcePixels && hints && mode !== 'all') {
    // A Remove stroke can separate two touching subjects before region selection.
    for (let p = 0; p < n; p++) if (hints[p] === -1) alpha[p] = 0
  }
  const queue = new Uint32Array(n)
  const seen = hints || new Int8Array(n)
  let end = 0,
    best = 0,
    largest = 0
  for (let start = 0; start < n; start++) {
    if (!alpha[start] || seen[start] === 2) continue
    const first = end
    let keep = false,
      remove = false
    const add = (p: number) => {
      if (!alpha[p] || seen[p] === 2) return
      if (seen[p] === 1) keep = true
      if (seen[p] === -1 && sourcePixels) {
        remove = true
        alpha[p] = 0
      }
      seen[p] = 2
      queue[end++] = p
    }
    add(start)
    for (let j = first; j < end; j++) {
      const p = queue[j]
      if (p >= w) add(p - w)
      if (p + w < n) add(p + w)
      if (p % w) {
        add(p - 1)
        if (sourcePixels && p >= w) add(p - w - 1)
        if (sourcePixels && p + w < n) add(p + w - 1)
      }
      if (p % w < w - 1) {
        add(p + 1)
        if (sourcePixels && p >= w) add(p - w + 1)
        if (sourcePixels && p + w < n) add(p + w + 1)
      }
    }
    if (!keep && (mode === 'marked' || (remove && removeObjects))) {
      for (let j = first; j < end; j++) alpha[queue[j]] = 0
    } else if (mode === 'largest' && end - first > largest) {
      largest = end - first
      best = first
    }
  }
  if (mode === 'largest') {
    for (let j = 0; j < best; j++) alpha[queue[j]] = 0
    for (let j = best + largest; j < end; j++) alpha[queue[j]] = 0
  }
  return alpha
}

export function selectSubjects(mask: Uint8Array, width: number, marks: Scribble[], mode: Subjects = 'all') {
  if (mode === 'all') return mask
  if (!Number.isInteger(width) || width < 1 || mask.length % width) throw Error('Invalid guide dimensions.')
  const hints = mode === 'marked' ? seeds(width, mask.length / width, marks) : undefined
  return filterRegions(mask.slice(), width, hints, mode, false)
}

// Joint bilateral upsampling uses the source pixels at the final resolution
// to recover thin edges that were averaged away in the smaller graph.
export function refineCutout(source: Raster, guide: Raster, mask: Uint8Array, detail: number, grow: number) {
  const { data, width: w, height: h } = source,
    { data: low, width, height } = guide
  const alpha = new Uint8Array(w * h)
  const boundary = new Uint8Array(width * height)
  if (mask.length !== boundary.length) throw Error('Mask size does not match the image.')
  const sx = width / w,
    sy = height / h
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      for (let b = Math.max(0, y - 2); b <= Math.min(height - 1, y + 2) && !boundary[i]; b++)
        for (let a = Math.max(0, x - 2); a <= Math.min(width - 1, x + 2); a++)
          if (mask[b * width + a] !== mask[i]) {
            boundary[i] = 1
            break
          }
    }
  const strength = detail * 0.01
  const spatial = 1.3 + 0.6 * strength,
    color = 0.00025 + strength * strength * 0.0013
  for (let y = 0; y < h; y++) {
    const py = (y + 0.5) * sy - 0.5,
      cy = Math.round(py)
    for (let x = 0; x < w; x++) {
      const px = (x + 0.5) * sx - 0.5,
        cx = Math.round(px)
      const i = y * w + x,
        k = cy * width + cx
      if (data[i * 4 + 3] === 0) continue
      if (!boundary[k]) {
        alpha[i] = mask[k]
        continue
      }
      let weights = 0,
        total = 0
      for (let b = Math.max(0, cy - 2); b <= Math.min(height - 1, cy + 2); b++)
        for (let a = Math.max(0, cx - 2); a <= Math.min(width - 1, cx + 2); a++) {
          const j = b * width + a
          const d = (px - a) * (px - a) + (py - b) * (py - b)
          const dist = 1 + d * spatial,
            range = 1 + difference(data, i, low, j) * color
          const weight = 1 / (dist * dist * range * range)
          total += mask[j] * weight
          weights += weight
        }
      alpha[i] = Math.min(
        255,
        Math.max(0, Math.round((total / Math.max(1e-12, weights) - 127.5) * (1 + strength * 1.55) + 127.5)),
      )
    }
  }
  return finishMask(alpha, data, w, h, grow)
}

// A sparse silhouette can leave the graph with nothing but background at its
// centre. Only use colour as a matte when the rim AND a substantial part of
// the picture agree. Keep the graph for mixed, textured and low-contrast scenes.
export function plainBackground({ width: w, height: h, data }: Raster) {
  if (w < 3 || h < 3) return
  const edge: number[] = []
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) edge.push(y * w, (y + 1) * w - 1)
  if (edge.filter((p) => data[p * 4 + 3] === 0).length >= edge.length * 0.9) return 'transparent' as const
  const [r, g, b] = [0, 1, 2].map((channel) => {
    const values = edge.map((p) => data[p * 4 + channel]).sort((a, b) => a - b)
    return values[values.length >> 1]
  })
  const delta = (i: number) =>
    Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b))
  if (edge.filter((p) => data[p * 4 + 3] === 255 && delta(p * 4) <= 6).length < edge.length * 0.9) return
  let matching = 0,
    distinct = 0
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const d = delta(i)
    if (d <= 6) matching++
    if (d > 64) distinct++
  }
  if (matching >= w * h * 0.25 && distinct >= w * h * 0.001) return { r, g, b }
}

// Walk every row, then every column, of a picture in one typed array.
function sweep(w: number, h: number, visit: (start: number, step: number, length: number) => void) {
  for (let y = 0; y < h; y++) visit(y * w, 1, w)
  for (let x = 0; x < w; x++) visit(x, w, h)
}

// The strongest value within two pixels.
function peaks(input: Uint8Array, w: number, h: number) {
  const out = input.slice()
  sweep(w, h, (start, step, length) => {
    let a = 0,
      b = 0,
      c = out[start],
      d = length > 1 ? out[start + step] : 0
    for (let k = 0, p = start; k < length; k++, p += step) {
      const e = k + 2 < length ? out[p + 2 * step] : 0
      let v = c
      if (a > v) v = a
      if (b > v) v = b
      if (d > v) v = d
      if (e > v) v = e
      out[p] = v
      a = b
      b = c
      c = d
      d = e
    }
  })
  return out
}

// Trace in source pixels, including hairlines too narrow to appear on the guide.
// Partial source alpha belongs to the layer, not the mask (otherwise it squares).
export function tracePlain(
  { width: w, height: h, data }: Raster,
  bg: ReturnType<typeof plainBackground>,
  { marks, detail, bias, grow, subjects }: Settings,
) {
  if (!bg) return
  const n = w * h
  const hints = marks.length ? seeds(w, h, marks) : undefined
  const alpha = new Uint8Array(n)
  // Balance moves the transition toward or away from the background. Detail
  // tightens the transition without turning a perfectly flat backdrop opaque.
  const threshold = 8 + (100 - detail) * 0.2 + Math.max(0, -bias) * 0.45
  const ramp = Math.min(96 - threshold, (112 - detail * 0.64) * (1 - bias * 0.007))
  let touched = false
  const distance = bg === 'transparent' ? undefined : new Uint8Array(n)
  if (distance && bg !== 'transparent')
    for (let p = 0, i = 0; p < n; p++, i += 4)
      if (data[i + 3])
        distance[p] = Math.max(
          Math.abs(data[i] - bg.r),
          Math.abs(data[i + 1] - bg.g),
          Math.abs(data[i + 2] - bg.b),
        )
  // A pixel on the rim mixes the subject with the backdrop. Measure it against
  // the subject's own color beside it, or dark twigs keep a pale outline.
  // Look no further than two pixels. A pale border on the subject can turn partly
  // clear when it is up to about four pixels wide, and stays solid beyond that.
  const near = (limit: number) =>
    distance &&
    peaks(
      distance.map((d) => (d <= limit ? 1 : 0)),
      w,
      h,
    )
  const peak = distance && peaks(distance, w, h),
    empty = near(threshold + 24),
    bare = hints?.includes(1) ? near(threshold) : undefined
  const share = (1 - Math.max(0, detail - 65) / 50) * (1 - Math.max(0, bias) * 0.007)
  for (let p = 0; p < n; p++) {
    if (!data[p * 4 + 3]) continue
    if (!distance) alpha[p] = 255
    else if (distance[p] > threshold) {
      const reach = empty![p] ? Math.max(ramp, share * (peak![p] - threshold)) : ramp
      alpha[p] = Math.min(255, Math.round((255 * (distance[p] - threshold)) / reach))
    }
    if (hints?.[p] === 1 && alpha[p]) {
      touched = true
      // Keep makes faint parts solid, even with specks of backdrop color in them.
      // Only a half-white pixel beside something much stronger stays half clear.
      alpha[p] =
        bare?.[p] && peak![p] > threshold + ramp
          ? Math.max(alpha[p], Math.min(255, Math.round((270 * distance![p]) / peak![p])))
          : 255
    }
  }
  // A deliberate Keep on the background asks for a different interpretation.
  if (bg !== 'transparent' && hints?.includes(1) && !touched) return
  if (hints?.includes(-1) || subjects === 'largest' || subjects === 'marked')
    filterRegions(alpha, w, hints, subjects ?? 'all', true, touched)
  return finishMask(alpha, data, w, h, grow)
}

function finishMask(alpha: Uint8Array, data: Uint8ClampedArray, w: number, h: number, grow: number) {
  if (!grow) return alpha
  const expanded = expandAlpha(alpha, w, h, grow)
  if (grow > 0) for (let i = 0; i < expanded.length; i++) if (!data[4 * i + 3]) expanded[i] = 0
  return expanded
}
