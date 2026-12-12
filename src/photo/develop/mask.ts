import type { Pin, UV } from './profile'
const clamp = (n: number) => Math.max(0, Math.min(1, n))
function smooth(x: number) {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const fade = (distance: number, feather: number) =>
  distance >= 1 ? 0 : distance <= 1 - feather ? 1 : smooth((1 - distance) / feather)

// Couples every mask to the dimensions of the original picture. Strip-based
// processing and navigator crops must sample the same pin at each pixel.
export function strength(pin: Pin, width: number, height: number, x: number, y: number) {
  const xx = pin.a[0] * width,
    yy = pin.a[1] * height
  const dx = (pin.b[0] - pin.a[0]) * width,
    dy = (pin.b[1] - pin.a[1]) * height
  const n = Math.max(1e-8, dx * dx + dy * dy)
  const u = ((x - xx) * dx + (y - yy) * dy) / n
  if (pin.shape === 'Linear') return smooth(0.5 + (0.5 - u) / Math.max(0.001, pin.feather))
  const v = ((x - xx) * dy - (y - yy) * dx) / n / pin.ratio
  return fade(Math.sqrt(u * u + v * v), pin.feather)
}

export function field(pin: Pin, width: number, height: number, top = 0, rows = height - top) {
  const out = new Float32Array(width * rows)
  if (pin.shape !== 'Brush') {
    for (let y = top, k = 0; y < top + rows; y++)
      for (let x = 0; x < width; x++) out[k++] = strength(pin, width, height, x + 0.5, y + 0.5)
  } else {
    // Rasterise the maximum coverage of a stroke before applying its opacity,
    // so resampling pointer samples does not change the strength of a mask.
    const weights = new Float32Array(width * rows)
    let dirty: number[] = []
    function segment(a: UV, b: UV, r: number) {
      const x0 = a[0] * width,
        y0 = a[1] * height - top
      const x1 = b[0] * width,
        y1 = b[1] * height - top,
        dx = x1 - x0,
        dy = y1 - y0
      const firstX = Math.max(0, Math.floor(Math.min(x0, x1) - r))
      const lastX = Math.min(width, Math.ceil(Math.max(x0, x1) + r))
      const firstY = Math.max(0, Math.floor(Math.min(y0, y1) - r))
      const lastY = Math.min(rows, Math.ceil(Math.max(y0, y1) + r))
      const line = Math.max(1e-9, dx * dx + dy * dy)
      for (let y = firstY; y < lastY; y++)
        for (let x = firstX; x < lastX; x++) {
          const u = x + 0.5 - x0,
            v = y + 0.5 - y0
          const at = clamp((u * dx + v * dy) / line)
          const p = u - at * dx,
            q = v - at * dy
          const d = p * p + q * q
          if (d >= r * r) continue
          const k = y * width + x
          const w = fade(Math.sqrt(d) / r, pin.feather)
          if (!weights[k] && w > 0) dirty.push(k)
          weights[k] = Math.max(w, weights[k])
        }
    }
    for (const stroke of pin.brush) {
      const pts = stroke.points
      const r = Math.max(0.7, stroke.radius * Math.min(width, height))
      for (let j = 0; j < pts.length; j++) segment(pts[Math.max(0, j - 1)], pts[j], r)
      for (const k of dirty) {
        const w = weights[k]
        out[k] = out[k] * (1 - w) + (stroke.erase ? 0 : w)
        weights[k] = 0
      }
      dirty.length = 0
    }
  }
  if (pin.invert) for (let j = 0; j < out.length; j++) out[j] = 1 - out[j]
  return out
}
