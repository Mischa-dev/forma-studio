import type { LinearImage, Proof, Histogram, Tone, Settings, UV } from './profile'
import { detail } from './detail'
import { field } from './mask'

const bound = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
const curve = (n: number) => n * n * (3 - 2 * n)
const srgb = Uint16Array.from({ length: 65536 }, (_, k) => {
  const v = k / 65535
  return Math.round(65535 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
})
const linear = Uint16Array.from({ length: 256 }, (_, k) => {
  const v = k / 255
  return Math.round(65535 * (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
})
export function linearize({ width, height, data }: ImageData): LinearImage {
  const rgb = new Uint16Array(width * height * 3),
    alpha = new Uint8ClampedArray(width * height)
  let opaque = true
  for (let i = 0, j = 0, k = 0; i < data.length; i += 4, k++) {
    rgb[j++] = linear[data[i]]
    rgb[j++] = linear[data[i + 1]]
    rgb[j++] = linear[data[i + 2]]
    alpha[k] = data[i + 3]
    if (alpha[k] !== 255) opaque = false
  }
  return { width, height, rgb, ...(!opaque ? { alpha } : {}) }
}
export function scale(image: LinearImage, limit = 1280) {
  const { width: w, height: h, rgb, alpha } = image
  const factor = Math.min(1, limit / Math.max(w, h))
  if (factor === 1) return image
  const width = Math.max(1, Math.round(w * factor)),
    height = Math.max(1, Math.round(h * factor))
  const pixel = new Uint16Array(width * height * 3),
    mask = alpha ? new Uint8ClampedArray(width * height) : undefined
  for (let y = 0, n = 0; y < height; y++)
    for (let x = 0; x < width; x++, n++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        m = 0
      const endY = Math.round(((y + 1) * h) / height),
        endX = Math.round(((x + 1) * w) / width)
      for (let j = Math.round((y * h) / height); j < endY; j++)
        for (let i = Math.round((x * w) / width); i < endX; i++) {
          const p = j * w + i,
            t = alpha ? alpha[p] / 255 : 1
          r += t * rgb[p * 3]
          g += t * rgb[p * 3 + 1]
          b += t * rgb[p * 3 + 2]
          a += t
          m++
        }
      pixel[n * 3] = Math.round(r / (a || 1))
      pixel[n * 3 + 1] = Math.round(g / (a || 1))
      pixel[n * 3 + 2] = Math.round(b / (a || 1))
      if (mask) mask[n] = (255 * a) / m
    }
  return { width, height, rgb: pixel, alpha: mask }
}
export function autoBalance({ width, height, rgb, alpha }: LinearImage): Partial<Tone> {
  const freq = new Uint32Array(4096)
  let n = 0
  for (let j = 0, k = 0; j < width * height; j++, k += 3) {
    if (alpha && alpha[j] < 128) continue
    freq[Math.min(4095, Math.round((rgb[k] * 0.2126 + rgb[k + 1] * 0.7152 + rgb[k + 2] * 0.0722) / 16))]++
    n++
  }
  if (!n) return {}
  function at(p: number) {
    let total = 0
    for (let j = 0; j < 4096; j++) {
      total += freq[j]
      if (total >= n * p) return (j + 0.5) / 4096
    }
    return 1
  }
  const white = at(0.993),
    mid = at(0.5),
    dark = at(0.02)
  const ev = bound(Math.min(Math.log2(0.19 / mid), Math.log2(1.28 / white)) * 0.88, -2.4, 3)
  const gain = 2 ** ev
  return {
    exposure: Math.round(ev * 20) / 20,
    highlights: -Math.round(bound((white * gain - 0.72) * 95, 0, 80)),
    shadows: Math.round(bound((0.15 - mid * gain) * 300, 0, 58)),
    blacks: -Math.round(bound(dark * gain * 520, 0, 20)),
    vibrance: 10,
  }
}
// Sample the neutral point from the undeveloped thumbnail to avoid iterating
// on already corrected colours. Inverts the gains used by whiteBalance().
export function neutralPoint(proof: Proof, at: UV) {
  const { width, height, pixels } = proof
  const x = Math.floor(bound(at[0]) * (width - 1)),
    y = Math.floor(bound(at[1]) * (height - 1))
  let r = 0,
    g = 0,
    b = 0,
    n = 0
  for (let j = Math.max(0, y - 3); j <= Math.min(height - 1, y + 3); j++)
    for (let i = Math.max(0, x - 3); i <= Math.min(width - 1, x + 3); i++) {
      const k = (j * width + i) * 4
      if (
        pixels[k + 3] < 128 ||
        Math.min(pixels[k], pixels[k + 1], pixels[k + 2]) < 10 ||
        Math.max(pixels[k], pixels[k + 1], pixels[k + 2]) > 250
      )
        continue
      r += linear[pixels[k]]
      g += linear[pixels[k + 1]]
      b += linear[pixels[k + 2]]
      n++
    }
  if (!n) throw Error('Sample a midtone without clipped highlights or deep shadows.')
  return {
    warmth: Math.round(bound(Math.log2(b / r) / 0.022, -100, 100)),
    tint: Math.round(bound(Math.log2(g / Math.sqrt(r * b)) / 0.012, -100, 100)),
  }
}
export function whiteBalance(exposure: number, warmth: number, tint: number) {
  const a = 2 ** (0.011 * warmth + 0.004 * tint),
    b = 2 ** (-0.008 * tint),
    c = 2 ** (-0.011 * warmth + 0.004 * tint)
  const gain = 2 ** exposure / (0.2126 * a + 0.7152 * b + 0.0722 * c)
  return [a * gain, b * gain, c * gain]
}
export function strip(image: LinearImage, s: Settings, y = 0, rows = image.height - y) {
  const { width, height, rgb } = image
  const out = new Uint16Array(rows * width * 3)
  const lift = detail(image, s, y, rows)
  const pins = s.pins
    .filter((p) => !p.off && (p.exposure || p.warmth || p.tint || p.saturation || p.contrast))
    .map((p) => ({
      color: whiteBalance(p.exposure, p.warmth, p.tint),
      strength: field(p, width, height, y, rows),
      sat: p.saturation * 0.01,
      contrast: p.contrast * 0.01,
    }))
  const [red, green, blue] = whiteBalance(s.exposure, s.warmth, s.tint)
  const contrast = s.contrast * 0.01,
    haze = s.dehaze * 0.0013,
    shadow = s.shadows * 0.008,
    light = s.highlights * 0.0085
  const white = s.whites * 0.0033,
    black = s.blacks * 0.0018,
    sat = s.saturation * 0.01,
    vib = s.vibrance * 0.012
  for (let k = 0, j = 0, a = y * width * 3; k < rows * width; k++, j += 3, a += 3) {
    let r = rgb[a] / 65535,
      g = rgb[a + 1] / 65535,
      b = rgb[a + 2] / 65535
    if (lift) {
      const z = lift.amount[k]
      r += z + (lift.colors[0]?.[k] || 0)
      g += z + (lift.colors[1]?.[k] || 0)
      b += z + (lift.colors[2]?.[k] || 0)
    }
    r *= red
    g *= green
    b *= blue
    let extra = 0,
      punch = contrast
    for (let n = 0; n < pins.length; n++) {
      const f = pins[n],
        t = f.strength[k]
      if (!t) continue
      r *= 1 + (f.color[0] - 1) * t
      g *= 1 + (f.color[1] - 1) * t
      b *= 1 + (f.color[2] - 1) * t
      extra += t * f.sat
      punch += t * f.contrast
    }
    if (haze > 0) {
      // Bound the estimated atmospheric veil by the dark channel. A single
      // fixed black-point subtraction would crush dusk and indoor shadows.
      const air = Math.min(haze, 0.57 * Math.max(0, Math.min(r, g, b)) * (1 - Math.exp(-haze * 16)))
      r = (r - air * 0.7) / (1 - air)
      g = (g - air * 0.76) / (1 - air)
      b = (b - air * 0.87) / (1 - air)
    } else if (haze < 0) {
      r = (r - haze * 0.7) / (1 - haze)
      g = (g - haze * 0.76) / (1 - haze)
      b = (b - haze * 0.87) / (1 - haze)
    }
    const luma = Math.max(0, r * 0.2126 + g * 0.7152 + b * 0.0722)
    // Shape light in approximately perceptual space; apply the gain back to
    // linear RGB to keep a saturated edge from changing hue.
    const base = Math.sqrt(luma),
      v = bound(base)
    const low = 1 - curve(bound((v - 0.02) / 0.57)),
      high = curve(bound((v - 0.36) / 0.59))
    let tone = base + (base - 0.424) * punch * 0.76 * (punch > 0 ? 4 * v * (1 - v) : 1)
    tone += base * low * shadow + base * high * light * 0.55
    tone += black * (1 - curve(bound(v / 0.4))) + white * curve(bound((v - 0.67) / 0.33))
    if (light < 0 && tone > 0.74) {
      const amount = -light,
        over = tone - 0.74
      tone -= amount * over * (1 - 1 / (1 + over * 3))
    }
    const aim = Math.max(0, tone) ** 2
    const liftBlack = Math.max(0, black * (1 - curve(bound(v / 0.4)))) ** 2
    const add = Math.min(aim, liftBlack)
    const factor = luma > 1e-8 ? (aim - add) / luma : 0
    const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b, 0.002)
    const color = s.mono ? 0 : bound(1 + sat + extra + vib * (1 - bound(chroma)), 0, 4)
    out[j] = Math.round(65535 * bound(aim + (r - luma) * color * factor))
    out[j + 1] = Math.round(65535 * bound(aim + (g - luma) * color * factor))
    out[j + 2] = Math.round(65535 * bound(aim + (b - luma) * color * factor))
  }
  return out
}
export function gamma(rgb: Uint16Array) {
  for (let k = 0; k < rgb.length; k++) rgb[k] = srgb[rgb[k]]
  return rgb
}
export function proof(image: LinearImage, s: Settings, mask?: string, clip = false): Proof {
  const { width, height, alpha } = image
  const pixels = new Uint8ClampedArray(width * height * 4)
  const hist: Histogram = {
    channels: [Array(256).fill(0), Array(256).fill(0), Array(256).fill(0)],
    shadows: 0,
    highlights: 0,
  }
  const pin = s.pins.find((p) => p.id === mask)
  const weights = pin ? field(pin, width, height) : undefined
  let count = 0
  for (let y = 0; y < height; y += 192) {
    const chunk = gamma(strip(image, s, y, Math.min(height - y, 192)))
    for (let k = 0, n = y * width; k < chunk.length; k += 3, n++) {
      const r = Math.round(chunk[k] / 257),
        g = Math.round(chunk[k + 1] / 257),
        b = Math.round(chunk[k + 2] / 257)
      const a = alpha?.[n] ?? 255
      const shadow = Math.max(r, g, b) <= 1,
        light = Math.max(r, g, b) >= 254
      if (a) {
        count++
        hist.channels[0][r]++
        hist.channels[1][g]++
        hist.channels[2][b]++
        if (light) hist.highlights++
        if (shadow) hist.shadows++
      }
      const t = (weights?.[n] || 0) * 0.54
      pixels[n * 4] = clip && light ? 255 : clip && shadow ? 51 : r * (1 - t) + 255 * t
      pixels[n * 4 + 1] = clip && (shadow || light) ? 42 : g * (1 - t) + 81 * t
      pixels[n * 4 + 2] = clip && shadow ? 255 : clip && light ? 32 : b * (1 - t) + 77 * t
      pixels[n * 4 + 3] = a
    }
  }
  hist.shadows /= count || 1
  hist.highlights /= count || 1
  return { pixels, width, height, hist }
}
