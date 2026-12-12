import type { LinearImage, Tone } from './profile'

// A sliding separable box blur with edge extension, in linear light.
function blur(src: Float32Array, w: number, h: number, r: number, top: number, rows: number) {
  const plane = new Float32Array(src.length),
    out = new Float32Array(rows * w),
    k = 1 / (2 * r + 1)
  for (let y = 0; y < h; y++) {
    const a = y * w
    let sum = 0
    for (let j = -r; j <= r; j++) sum += src[a + Math.min(w - 1, Math.max(0, j))]
    for (let x = 0; x < w; x++) {
      plane[a + x] = sum * k
      sum += src[a + Math.min(w - 1, x + r + 1)] - src[a + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let j = top - r; j <= top + r; j++) sum += plane[Math.min(h - 1, Math.max(0, j)) * w + x]
    for (let y = 0; y < rows; y++) {
      out[y * w + x] = sum * k
      sum += plane[Math.min(h - 1, y + top + r + 1) * w + x] - plane[Math.max(0, y + top - r) * w + x]
    }
  }
  return out
}
export function detail(image: LinearImage, s: Tone, y: number, rows: number) {
  if (!s.denoise && !s.clarity && !s.sharpen) return
  const { width: w, height: h, rgb } = image
  const clarityRadius = Math.max(2, Math.round(Math.max(w, h) * 0.0042))
  const smallRadius = Math.max(1, Math.round(Math.max(w, h) * 0.00043))
  const radius = s.clarity ? clarityRadius : smallRadius
  const start = Math.max(0, y - radius),
    end = Math.min(h, y + rows + radius)
  const offset = (y - start) * w
  const lum = new Float32Array((end - start) * w)
  for (let k = 0, p = start * w * 3; k < lum.length; k++, p += 3)
    lum[k] = (rgb[p] * 0.2126 + rgb[p + 1] * 0.7152 + rgb[p + 2] * 0.0722) / 65535
  const edges = s.sharpen || s.denoise ? blur(lum, w, end - start, smallRadius, y - start, rows) : undefined
  const large = s.clarity ? blur(lum, w, end - start, clarityRadius, y - start, rows) : undefined
  const amount = new Float32Array(rows * w),
    noise = s.denoise * 0.01
  const colors: Float32Array[] = []
  if (noise) {
    for (let channel = 0; channel < 3; channel++) {
      const plane = new Float32Array(lum.length)
      for (let k = 0, p = start * w * 3; k < lum.length; k++, p += 3) plane[k] = rgb[p + channel] / 65535
      colors.push(blur(plane, w, end - start, smallRadius, y - start, rows))
    }
  }
  for (let k = 0; k < amount.length; k++) {
    const v = lum[offset + k]
    const high = v - (edges?.[k] ?? v),
      mid = v - (large?.[k] ?? v)
    const smooth = noise / (1 + (high * high) / (0.00004 + noise * noise * (0.00016 + 0.004 * v)))
    const edge = high * (1 - smooth) * s.sharpen * 0.024
    const clarity = mid * s.clarity * 0.011 * (1 - Math.abs(v - 0.45))
    amount[k] = Math.max(-0.15, -0.62 * v, Math.min(0.15, edge + clarity))
    if (noise) {
      for (let c = 0; c < 3; c++) {
        const value = rgb[(y * w + k) * 3 + c] / 65535
        const diff = colors[c][k] - value
        colors[c][k] = (diff * smooth) / (1 + (diff * diff) / (0.00016 + noise * noise * (0.001 + 0.008 * v)))
      }
    }
  }
  return { amount, colors }
}
