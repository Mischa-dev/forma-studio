// Selection refinement works on an alpha plane. A monotonic queue keeps the
// rectangular dilation or erosion linear even for large expansion radii.
export function expandAlpha(input: Uint8Array, width: number, height: number, radius: number) {
  const r = Math.min(512, Math.round(Math.abs(radius)))
  if (!r) return input.slice()
  const grow = radius > 0
  const temp = new Uint8Array(input.length),
    out = new Uint8Array(input.length)
  const queue = new Int32Array(Math.max(width, height))
  function scan(src: Uint8Array, dst: Uint8Array, length: number, rows: number, x: number, y: number) {
    for (let row = 0; row < rows; row++) {
      const base = row * y
      let start = 0,
        end = 0
      for (let index = 0; index < length + r; index++) {
        if (index < length) {
          const next = src[base + index * x]
          while (
            end > start &&
            (grow ? src[base + queue[end - 1] * x] <= next : src[base + queue[end - 1] * x] >= next)
          )
            end--
          queue[end++] = index
        }
        const center = index - r
        if (center < 0) continue
        while (end > start && queue[start] < center - r) start++
        dst[base + center * x] = src[base + queue[start] * x]
      }
    }
  }
  scan(input, temp, width, height, 1, width)
  scan(temp, out, height, width, width, 1)
  return out
}

// For products against a simple backdrop choose the most frequent edge
// color, then only remove pixels connected to that edge. Keep enclosed
// details, but never select more coverage than the original alpha.
export function backdrop(pixels: Uint8ClampedArray, w: number, h: number, tolerance: number) {
  const bins = new Map<number, { count: number; rgb: number[] }>()
  const n = w * h
  const edges: number[] = []
  for (let x = 0; x < w; x++) {
    edges.push(x)
    if (h !== 1) edges.push(n - w + x)
  }
  for (let y = 1; y < h - 1; y++) {
    edges.push(y * w)
    if (w !== 1) edges.push(y * w + w - 1)
  }
  let transparent = 0
  for (const k of edges) {
    const i = k * 4,
      r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      a = pixels[i + 3]
    if (a < 100) {
      transparent++
      continue
    }
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    const group = bins.get(key) || { count: 0, rgb: [0, 0, 0] }
    group.count++
    group.rgb[0] += r
    group.rgb[1] += g
    group.rgb[2] += b
    bins.set(key, group)
  }
  const bin = Array.from(bins.values()).sort((a, b) => b.count - a.count)[0]
  const alpha = new Uint8Array(n)
  for (let k = 0; k < n; k++) alpha[k] = pixels[k * 4 + 3]
  // A subject touching an otherwise transparent border can be the only
  // color sampled. The transparency itself is the backdrop in that case.
  if (!bin || transparent > edges.length / 2) return { alpha, quality: transparent / edges.length }
  const [r, g, b] = bin.rgb.map((s) => s / bin.count)
  const queue = new Uint32Array(n)
  let head = 0,
    tail = 0
  const seen = new Uint8Array(n)
  const max = Math.max(1, tolerance * 4.42)
  const visit = (k: number) => {
    if (seen[k]) return
    seen[k] = 1
    const i = k * 4
    if (pixels[i + 3] < 12) {
      queue[tail++] = k
      alpha[k] = 0
      return
    }
    const d = Math.sqrt((pixels[i] - r) ** 2 + (pixels[i + 1] - g) ** 2 + (pixels[i + 2] - b) ** 2)
    if (d <= max) {
      alpha[k] = Math.min(alpha[k], Math.max(0, Math.round((255 * (d / max - 0.78)) / 0.22)))
      queue[tail++] = k
    }
  }
  for (const k of edges) visit(k)
  while (head < tail) {
    const k = queue[head++]
    if (k % w) visit(k - 1)
    if (k % w !== w - 1) visit(k + 1)
    if (k >= w) visit(k - w)
    if (k + w < n) visit(k + w)
  }
  return { alpha, quality: bin.count / edges.length }
}

export function matteBox(values: Uint8Array, width: number, height: number, min = 4) {
  let x0 = width,
    y0 = height,
    x1 = -1,
    y1 = -1
  for (let y = 0; y < height; y++) {
    for (let k = y * width, end = k + width; k < end; k++)
      if (values[k] >= min) {
        const x = k % width
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        y1 = y
      }
  }
  if (x1 < 0) return
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

// Diffuse neighboring colors inward from a known boundary. Coarse levels
// provide a good initial value for wide gaps. Relax the masked pixels at
// finer levels to match the exact source along the edge.
export function repairPixels(source: Uint8ClampedArray, alpha: Uint8Array, w: number, h: number) {
  if (w * h > 2600000 || source.length !== w * h * 4 || alpha.length !== w * h)
    throw Error('Use a smaller repair area.')
  const fixed = new Uint8Array(w * h)
  const data = new Float32Array(w * h * 3)
  let samples = 0
  for (let j = 0; j < w * h; j++) {
    if (alpha[j] < 8 && source[4 * j + 3] > 200) {
      fixed[j] = 1
      samples++
    }
    for (let c = 0; c < 3; c++) data[j * 3 + c] = source[j * 4 + c]
  }
  if (samples < Math.min(8, w * h * 0.04)) throw Error('Select a smaller spot with visible pixels around it.')
  solve(data, fixed, w, h)
  const output = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < alpha.length; i++) {
    if (!alpha[i]) continue
    output[4 * i] = data[3 * i]
    output[4 * i + 1] = data[3 * i + 1]
    output[4 * i + 2] = data[3 * i + 2]
    output[4 * i + 3] = alpha[i]
  }
  return output
}
function solve(data: Float32Array, fixed: Uint8Array, w: number, h: number) {
  const nw = Math.ceil(w / 2),
    nh = Math.ceil(h / 2)
  if (w * h <= 1) return
  const coarse = new Float32Array(nw * nh * 3),
    hits = new Uint8Array(nw * nh)
  for (let j = 0; j < w * h; j++) {
    if (!fixed[j]) continue
    const k = ((j % w) >> 1) + nw * ((j / w) >> 1)
    hits[k]++
    for (let c = 0; c < 3; c++) coarse[k * 3 + c] += data[j * 3 + c]
  }
  for (let j = 0; j < hits.length; j++) {
    if (hits[j]) for (let c = 0; c < 3; c++) coarse[j * 3 + c] /= hits[j]
  }
  solve(coarse, hits, nw, nh)
  const gaps = new Int32Array(w * h)
  let count = 0
  for (let j = 0; j < w * h; j++) {
    if (fixed[j]) continue
    const k = ((j % w) >> 1) + nw * ((j / w) >> 1)
    for (let c = 0; c < 3; c++) data[j * 3 + c] = coarse[k * 3 + c]
    gaps[count++] = j
  }
  // Alternate sweep direction to keep the boundary symmetric.
  for (let iteration = 0; iteration < 16; iteration++) {
    for (let t = 0; t < count; t++) {
      const k = gaps[iteration % 2 ? t : count - 1 - t]
      const a = 3 * (k % w ? k - 1 : k),
        b = 3 * (k % w === w - 1 ? k : k + 1)
      const left = 3 * (k < w ? k : k - w),
        right = 3 * (k >= w * (h - 1) ? k : k + w)
      for (let n = 0; n < 3; n++)
        data[k * 3 + n] = (data[a + n] + data[b + n] + data[left + n] + data[right + n]) * 0.25
    }
  }
}
