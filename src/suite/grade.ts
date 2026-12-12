import { type Grade, clamp, cubeSize, hueFamilies, toneBands } from './model'
import { sampleRGB, unpackLUT } from './lut'
import { draw, rgb, canvas } from './media'

export const looks: Record<string, Grade> = {
  Original: {},
  'Soft light': { exposure: 0.22, warmth: 12, highlights: -25, shadows: 16, contrast: 5, fade: 8 },
  Daybreak: { warmth: 32, tint: 7, saturation: 13, blacks: -9, highlights: -23, grain: 4 },
  Cobalt: {
    warmth: -25,
    tint: 4,
    contrast: 13,
    highlights: 12,
    shadows: 8,
    blueCurve: [
      [0, 0.09],
      [0.3, 0.4],
      [1, 0.96],
    ],
  },
  'Super 8': { grain: 23, warmth: 25, fade: 12, sepia: 26, contrast: 13, vignette: 43, sharpen: 14 },
  Noir: { mono: 100, contrast: 28, exposure: -0.2, grain: 16, vignette: 34 },
  Heat: {
    warmth: 30,
    saturation: 29,
    redCurve: [
      [0, 0.13],
      [0.44, 0.47],
      [1, 1],
    ],
    contrast: 17,
    blacks: -16,
  },
  Spectra: { saturation: 42, contrast: 10, split: 6, grain: 12, tint: 23 },
  Porcelain: {
    saturation: -50,
    blueCurve: [
      [0, 0.05],
      [0.5, 0.55],
      [1, 0.96],
    ],
    fade: 8,
    brightness: 13,
    shadows: 12,
  },
  Infrared: { hue: 142, contrast: 32, saturation: 38, fade: 6, warmth: 20 },
  'Night print': {
    mono: 100,
    redCurve: [
      [0, 0.08],
      [0.65, 0.25],
      [1, 0.97],
    ],
    greenCurve: [
      [0, 0.05],
      [0.65, 0.33],
      [1, 0.83],
    ],
    blueCurve: [
      [0, 0.19],
      [0.65, 0.98],
      [1, 1],
    ],
  },
  Risograph: { posterize: 5, contrast: 24, grain: 30, split: 4, saturation: -24, warmth: 20 },
}
export function curveTable(points?: [number, number][]) {
  const table = new Uint8ClampedArray(256)
  if (!points?.length) {
    for (let v = 0; v < 256; v++) table[v] = v
    return table
  }
  const line = points.slice().sort((a, b) => a[0] - b[0])
  let j = 0
  for (let v = 0; v < 256; v++) {
    const x = v / 255
    while (j < line.length - 1 && line[j + 1][0] <= x) j++
    const a = line[j],
      b = line[j + 1] || a
    const t = clamp((x - a[0]) / (b[0] - a[0] || 1), 0, 1)
    table[v] = 255 * (a[1] + t * (b[1] - a[1]))
  }
  return table
}
const byte = (n: number) => (n <= 0 ? 0 : n >= 255 ? 255 : (n + 0.5) | 0)
const blend = (a: number, b: number, k: number) => a + (b - a) * k
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
export const hueCenters = [0, 30, 60, 120, 180, 240, 270, 315, 360]
function secondaryTable(g: Grade) {
  const value = g.hues
  if (!value || !Object.values(value).some((v) => v?.some(Boolean))) return
  const table = new Float32Array(361 * 3)
  let j = 0
  for (let n = 0; n <= 360; n++) {
    if (n > hueCenters[j + 1]) j++
    const a = value[hueFamilies[j]] || [0, 0, 0],
      b = value[hueFamilies[(j + 1) % 8]] || [0, 0, 0]
    const t = smooth((n - hueCenters[j]) / (hueCenters[j + 1] - hueCenters[j]))
    const angle = (blend(a[0], b[0], t) * Math.PI) / 300
    const sat = 1 + blend(a[1], b[1], t) / 100
    table[n * 3] = Math.cos(angle) * sat
    table[n * 3 + 1] = Math.sin(angle) * sat
    table[n * 3 + 2] = blend(a[2], b[2], t) * 1.3
  }
  return table
}
function balanceTable(g: Grade) {
  if (!toneBands.some((b) => g[b]?.some(Boolean))) return
  const table = new Float32Array(256 * 3)
  for (let i = 0; i < 256; i++) {
    const low = 1 - smooth(i / 150),
      high = smooth((i - 105) / 150)
    const weights = [low, 1 - low - high, high]
    for (let k = 0; k < 3; k++) {
      const band = g[toneBands[k]]
      if (!band) continue
      const [x, y, v] = band
      const r = x,
        a = -0.5 * x - 0.866025 * y,
        b = -0.5 * x + 0.866025 * y
      const neutral = 0.2126 * r + 0.7152 * a + 0.0722 * b
      table[i * 3] += weights[k] * ((r - neutral) * 0.65 + v)
      table[i * 3 + 1] += weights[k] * ((a - neutral) * 0.65 + v)
      table[i * 3 + 2] += weights[k] * ((b - neutral) * 0.65 + v)
    }
  }
  return table
}
export function hasGrade(g?: Grade) {
  return (
    !!g &&
    Object.entries(g).some(
      ([k, v]) =>
        !['key', 'spill', 'softness', 'lutMix'].includes(k) && (Array.isArray(v) ? v.some(Boolean) : !!v),
    )
  )
}
export function processPixels(data: Uint8ClampedArray, width: number, height: number, g: Grade, scale = 1) {
  const exposure = 2 ** ((g.exposure || 0) * 0.55),
    brightness = (g.brightness || 0) * 1.5,
    contrast = 2 ** ((g.contrast || 0) / 55)
  const warm = (g.warmth || 0) * 0.48,
    tint = (g.tint || 0) * 0.4,
    sepia = (g.sepia || 0) / 100
  const sat = 1 + (g.saturation || 0) / 100,
    vib = (g.vibrance || 0) / 100,
    mono = (g.mono || 0) / 100
  const hue = ((g.hue || 0) * Math.PI) / 180,
    cs = Math.cos(hue),
    sn = Math.sin(hue)
  const tone = curveTable(g.curve),
    rr = curveTable(g.redCurve),
    gg = curveTable(g.greenCurve),
    bb = curveTable(g.blueCurve)
  const applyCurve = !!(g.curve || g.redCurve || g.greenCurve || g.blueCurve)
  const fade = (g.fade || 0) / 100,
    grain = (g.grain || 0) * 0.8,
    inv = (g.invert || 0) / 100
  const solarize = (g.solarize || 0) / 100,
    steps = g.posterize && g.posterize >= 2 ? 255 / (g.posterize - 1) : 0
  const [kr, kg, kb] = rgb(g.key || '#00ff00')
  const keyed = !!g.tolerance,
    tolerance = (g.tolerance || 0) * 4.42,
    softness = (g.softness ?? 20) * 1.6,
    spill = (g.spill ?? 40) / 100
  const vignette = (g.vignette || 0) * 0.012
  const base = new Float32Array(256),
    light = new Float32Array(256)
  for (let n = 0; n < 256; n++) {
    const f = n / 255
    base[n] = (n * exposure + brightness - 127.5) * contrast + 127.5
    light[n] =
      (g.shadows || 0) * 0.94 * (1 - smooth(f / 0.65)) +
      (g.highlights || 0) * 0.94 * smooth((f - 0.35) / 0.65) +
      (g.blacks || 0) * 0.9 * (1 - smooth(f / 0.36)) +
      (g.whites || 0) * 0.9 * smooth((f - 0.64) / 0.36)
  }
  const sharp = (g.sharpen || 0) * 0.008,
    split = Math.round((g.split || 0) * scale)
  const balance = balanceTable(g),
    mix = secondaryTable(g)
  const lutMix = (g.lutMix ?? 100) / 100
  const lut = g.lut && lutMix ? unpackLUT(g.lut) : undefined,
    output = new Float32Array(3),
    step = (cubeSize - 1) / 255
  const original = sharp || split ? new Uint8ClampedArray(data) : data
  let seed = 112358
  const stride = width * 4
  for (let y = 0, j = 0; y < height; y++) {
    const v = ((2 * y) / height - 1) ** 2
    for (let x = 0; x < width; x++, j += 4) {
      if (!data[j + 3]) continue
      let r = original[j],
        b = original[j + 2],
        green = original[j + 1]
      if (keyed) {
        const delta = Math.sqrt((r - kr) ** 2 + (green - kg) ** 2 + (b - kb) ** 2)
        const amount = smooth((delta - tolerance) / Math.max(1, softness))
        data[j + 3] *= amount
        if (!data[j + 3]) continue
        if (spill) {
          const k = spill * (1 - smooth((delta - tolerance) / (softness + 175)))
          if (kg > kr && kg > kb) green -= Math.max(0, green - Math.max(r, b)) * k
          if (kb > kr && kb > kg) b -= Math.max(0, b - Math.max(r, green)) * k
          if (kr > kg && kr > kb) r -= Math.max(0, r - Math.max(green, b)) * k
        }
      }
      if (split) {
        r = original[j + (clamp(x - split, 0, width - 1) - x) * 4]
        b = original[j + (clamp(x + split, 0, width - 1) - x) * 4 + 2]
      }
      if (sharp && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        r +=
          sharp *
          (4 * original[j] - original[j - 4] - original[j + 4] - original[j - stride] - original[j + stride])
        green +=
          sharp *
          (4 * original[j + 1] -
            original[j - 3] -
            original[j + 5] -
            original[j - stride + 1] -
            original[j + stride + 1])
        b +=
          sharp *
          (4 * original[j + 2] -
            original[j - 2] -
            original[j + 6] -
            original[j - stride + 2] -
            original[j + stride + 2])
      }
      const l = light[byte(0.2126 * r + 0.7152 * green + 0.0722 * b)]
      r = base[byte(r)] + l + warm + tint * 0.5
      green = base[byte(green)] + l - tint
      b = base[byte(b)] + l - warm + tint * 0.5
      if (balance) {
        const j = byte(0.2126 * r + 0.7152 * green + 0.0722 * b) * 3
        r += balance[j]
        green += balance[j + 1]
        b += balance[j + 2]
      }
      const luminance = 0.2126 * r + 0.7152 * green + 0.0722 * b
      const mult =
        (sat + vib * (1 - clamp((Math.max(r, green, b) - Math.min(r, green, b)) / 255, 0, 1))) * (1 - mono)
      r = luminance + (r - luminance) * mult
      green = luminance + (green - luminance) * mult
      b = luminance + (b - luminance) * mult
      if (hue) {
        const u = (2 * r - green - b) / 3,
          w = (green - b) * 0.577350269
        const a = u * cs - w * sn,
          k = u * sn + w * cs,
          mean = (r + green + b) / 3
        r = mean + a
        green = mean - 0.5 * a + 0.8660254 * k
        b = mean - 0.5 * a - 0.8660254 * k
      }
      if (mix) {
        const hi = Math.max(r, green, b),
          lo = Math.min(r, green, b),
          d = hi - lo
        if (d > 0.5) {
          let h = hi === r ? (green - b) / d : hi === green ? 2 + (b - r) / d : 4 + (r - green) / d
          if (h < 0) h += 6
          const ix = Math.round(h * 60) * 3
          const u = (2 * r - green - b) / 3,
            w = (green - b) * 0.577350269
          const a = u * mix[ix] - w * mix[ix + 1],
            k = u * mix[ix + 1] + w * mix[ix]
          const light = mix[ix + 2] * smooth(d / 45)
          const tr = a,
            tg = -0.5 * a + 0.8660254 * k,
            tb = -0.5 * a - 0.8660254 * k
          const m = 0.2126 * (r - tr) + 0.7152 * (green - tg) + 0.0722 * (b - tb) + light
          r = tr + m
          green = tg + m
          b = tb + m
        }
      }
      if (sepia) {
        r = blend(r, luminance * 1.27 + 16, sepia)
        green = blend(green, luminance * 1.1 + 7, sepia)
        b = blend(b, luminance * 0.87, sepia)
      }
      if (applyCurve) {
        r = rr[tone[byte(r)]]
        green = gg[tone[byte(green)]]
        b = bb[tone[byte(b)]]
      }
      if (fade) {
        r = blend(r, 124, fade * 0.8)
        green = blend(green, 125, fade * 0.8)
        b = blend(b, 137, fade * 0.8)
      }
      if (inv) {
        r = blend(r, 255 - r, inv)
        green = blend(green, 255 - green, inv)
        b = blend(b, 255 - b, inv)
      }
      if (solarize) {
        r = blend(r, Math.abs(2 * r - 255), solarize)
        green = blend(green, Math.abs(2 * green - 255), solarize)
        b = blend(b, Math.abs(2 * b - 255), solarize)
      }
      if (steps) {
        r = Math.round(r / steps) * steps
        green = Math.round(green / steps) * steps
        b = Math.round(b / steps) * steps
      }
      if (lut) {
        sampleRGB(
          lut,
          cubeSize,
          clamp(r * step, 0, cubeSize - 1),
          clamp(green * step, 0, cubeSize - 1),
          clamp(b * step, 0, cubeSize - 1),
          output,
        )
        r = blend(r, output[0], lutMix)
        green = blend(green, output[1], lutMix)
        b = blend(b, output[2], lutMix)
      }
      if (vignette) {
        const k = 1 - vignette * smooth((((2 * x) / width - 1) ** 2 + v - 0.12) * 0.58)
        r *= k
        green *= k
        b *= k
      }
      if (grain) {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        const d = grain * (seed / 4294967296)
        r += d
        green += d
        b += d
      }
      data[j] = r
      data[j + 1] = green
      data[j + 2] = b
    }
  }
}
export function applyGrade(c: HTMLCanvasElement, g: Grade, scale = 1) {
  const ctx = draw(c),
    w = c.width,
    h = c.height
  if (g.pixelate || g.blur) {
    const k = Math.max(1, (g.pixelate || 1) * scale)
    const t = canvas(w / k, h / k)
    draw(t).drawImage(c, 0, 0, t.width, t.height)
    ctx.save()
    ctx.clearRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = !g.pixelate
    if (g.blur) ctx.filter = 'blur(' + g.blur * scale + 'px)'
    ctx.drawImage(t, 0, 0, w, h)
    ctx.restore()
  }
  if (!hasGrade({ ...g, blur: 0, pixelate: 0 })) return
  const a = ctx.getImageData(0, 0, w, h)
  processPixels(a.data, w, h, g, scale)
  ctx.putImageData(a, 0, 0)
}

// Export only operations that map a single color to another color. A .cube
// cannot describe spatial filters, alpha keying or random noise.
export function cubeText(g: Grade, name: string, size = 33) {
  const pixels = new Uint8ClampedArray(4 * size ** 3)
  let j = 0
  for (let b = 0; b < size; b++)
    for (let a = 0; a < size; a++)
      for (let r = 0; r < size; r++) {
        pixels[j++] = (r * 255) / (size - 1)
        pixels[j++] = (a * 255) / (size - 1)
        pixels[j++] = (b * 255) / (size - 1)
        pixels[j++] = 255
      }
  processPixels(pixels, size ** 3, 1, { ...g, tolerance: 0, vignette: 0, grain: 0, sharpen: 0, split: 0 })
  const rows = [
    'TITLE "' + name.replace(/["\r\n#]/g, ' ').slice(0, 90) + '"',
    'LUT_3D_SIZE ' + size,
    'DOMAIN_MIN 0 0 0',
    'DOMAIN_MAX 1 1 1',
  ]
  const index = Array.from({ length: 256 }, (_, i) => (i / 255).toFixed(6))
  for (let j = 0; j < pixels.length; j += 4)
    rows.push(index[pixels[j]] + ' ' + index[pixels[j + 1]] + ' ' + index[pixels[j + 2]])
  return rows.join('\n') + '\n'
}
