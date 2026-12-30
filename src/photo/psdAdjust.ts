import type { AdjustmentLayer, Color, HueSaturationAdjustmentChannel } from 'ag-psd'
import { type Grade, clamp, cubeSize } from '../suite/model'
import { parseCube } from '../suite/lut'

// Photoshop's adjustment layers as Forma color settings. The ones that treat
// red, green and blue separately become curves. The rest become a color table,
// worked out from Photoshop's own settings.
type RGB = [number, number, number]
type Line = (v: number) => number
const unit = (v: number) => (Number.isFinite(v) ? clamp(v, 0, 1) : 0)
const lum = ([r, g, b]: RGB) => 0.3 * r + 0.59 * g + 0.11 * b
/** Give a color another brightness, the way Photoshop's color modes do. */
function setLum(c: RGB, to: number): RGB {
  const d = to - lum(c),
    out = c.map((v) => v + d) as RGB
  const low = Math.min(...out),
    high = Math.max(...out)
  if (low < 0) return out.map((v) => to + ((v - to) * to) / (to - low)) as RGB
  if (high > 1) return out.map((v) => to + ((v - to) * (1 - to)) / (high - to)) as RGB
  return out
}
function hue([r, g, b]: RGB) {
  const high = Math.max(r, g, b),
    d = high - Math.min(r, g, b)
  if (!d) return 0
  const h = high === r ? (g - b) / d : high === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return (h * 60 + 360) % 360
}
function fromHSL(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l)
  const at = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [at(0), at(8), at(4)]
}
/** A Photoshop color from 0 to 1. Settings are saved in several color models. */
function rgb(c: Color | undefined): RGB | undefined {
  if (!c) return
  if ('r' in c) return [c.r / 255, c.g / 255, c.b / 255]
  if ('fr' in c) return [c.fr, c.fg, c.fb]
  if ('h' in c) {
    // Hue, saturation and brightness, all from 0 to 1.
    const l = c.b * (1 - c.s / 2),
      m = Math.min(l, 1 - l)
    return fromHSL(c.h * 360, m ? (c.b - l) / m : 0, l)
  }
  if ('l' in c) {
    const y = (c.l * 100 + 16) / 116,
      wide = (v: number) => (v < 0 ? v * 128 : v * 127)
    const f = (t: number) => (t > 6 / 29 ? t ** 3 : (3 * 36 * (t - 4 / 29)) / 841)
    const X = 0.9642 * f(y + wide(c.a) / 500),
      Y = f(y),
      Z = 0.8251 * f(y - wide(c.b) / 200)
    return [
      3.1339 * X - 1.6169 * Y - 0.4906 * Z,
      -0.9788 * X + 1.9161 * Y + 0.0335 * Z,
      0.0719 * X - 0.229 * Y + 1.4052 * Z,
    ].map((v) => unit(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) as RGB
  }
  if ('k' in c && !('c' in c)) return [1 - c.k / 255, 1 - c.k / 255, 1 - c.k / 255]
}
/** The fewest points, 32 at most, that follow a line drawn at every step. */
function points(line: Line): [number, number][] {
  const v = Array.from({ length: 256 }, (_, n) => unit(line(n / 255)))
  const at = [0, 255]
  while (at.length < 32) {
    let worst = 0.0008,
      where = -1
    for (let k = 1; k < at.length; k++)
      for (let n = at[k - 1] + 1; n < at[k]; n++) {
        const t = (n - at[k - 1]) / (at[k] - at[k - 1]),
          off = Math.abs(v[n] - v[at[k - 1]] - t * (v[at[k]] - v[at[k - 1]]))
        if (off > worst) {
          worst = off
          where = n
        }
      }
    if (where < 0) break
    at.push(where)
    at.sort((a, b) => a - b)
  }
  return at.map((n) => [n / 255, v[n]])
}
/** All channels first go through their own line, then the shared one. */
function curves(all: Line, own: Line[] = []): Grade {
  const [redCurve, greenCurve, blueCurve] = [0, 1, 2].map((n) => points((v) => all(own[n] ? unit(own[n](v)) : v)))
  return { redCurve, greenCurve, blueCurve }
}
function table(name: string, change: (c: RGB) => RGB): Grade {
  const bytes = new Uint8Array(cubeSize ** 3 * 6),
    top = cubeSize - 1
  let p = 0
  for (let b = 0; b < cubeSize; b++)
    for (let g = 0; g < cubeSize; g++)
      for (let r = 0; r < cubeSize; r++)
        for (const v of change([r / top, g / top, b / top])) {
          const n = Math.round(unit(v) * 65535)
          bytes[p++] = n & 255
          bytes[p++] = n >> 8
        }
  return { lut: { name, rgb: btoa(String.fromCharCode(...bytes)) } }
}
/** The smooth line that Photoshop draws through the points of a curve. */
export function spline(nodes: { input: number; output: number }[]): Line {
  const p = nodes
    .map((n) => [n.input / 255, n.output / 255])
    .sort((a, b) => a[0] - b[0])
    .filter((n, k, all) => !k || n[0] > all[k - 1][0])
  if (!p.length) return (v) => v
  const last = p.length - 1,
    bend = new Array<number>(p.length).fill(0),
    u = [...bend]
  for (let k = 1; k < last; k++) {
    const s = (p[k][0] - p[k - 1][0]) / (p[k + 1][0] - p[k - 1][0]),
      q = s * bend[k - 1] + 2
    bend[k] = (s - 1) / q
    const d = (p[k + 1][1] - p[k][1]) / (p[k + 1][0] - p[k][0]) - (p[k][1] - p[k - 1][1]) / (p[k][0] - p[k - 1][0])
    u[k] = ((6 * d) / (p[k + 1][0] - p[k - 1][0]) - s * u[k - 1]) / q
  }
  bend[last] = 0
  for (let k = last - 1; k >= 0; k--) bend[k] = bend[k] * bend[k + 1] + u[k]
  return (v) => {
    if (v <= p[0][0]) return p[0][1]
    if (v >= p[last][0]) return p[last][1]
    let k = 1
    while (p[k][0] < v) k++
    const h = p[k][0] - p[k - 1][0],
      a = (p[k][0] - v) / h,
      b = 1 - a
    return a * p[k - 1][1] + b * p[k][1] + (((a ** 3 - a) * bend[k - 1] + (b ** 3 - b) * bend[k]) * h * h) / 6
  }
}
const saturate = (c: RGB, s: number, l: number): RGB => {
  const high = Math.max(...c),
    low = Math.min(...c),
    mid = (high + low) / 2
  let k = 1 + s
  if (s > 0 && high > low) {
    const now = (high - low) / (mid < 0.5 ? high + low : 2 - high - low)
    k = 1 / (s + now >= 1 ? Math.max(now, 0.001) : 1 - s)
  }
  return c.map((v) => {
    const n = unit(mid + (v - mid) * k)
    return l > 0 ? n + (1 - n) * l : n * (1 + l)
  }) as RGB
}
/** How much of a color range a hue belongs to. `b` to `c` is all of it. */
function within({ a, b, c, d }: HueSaturationAdjustmentChannel, h: number) {
  const from = (n: number) => (((n - a) % 360) + 360) % 360
  const x = from(h),
    full = from(b),
    fade = from(c),
    end = from(d)
  if (x > end) return 0
  return x < full ? x / full : x <= fade ? 1 : (end - x) / (end - fade || 1)
}
const families = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const

/** Forma's version of an adjustment, or nothing when it has none. */
export function readAdjustment(a: AdjustmentLayer): Grade | undefined {
  if (a.type === 'invert') return curves((v) => 1 - v)
  if (a.type === 'threshold') {
    const level = clamp(a.level ?? 128, 1, 255) / 255
    return { mono: 100, ...curves((v) => (v > level - 0.001 ? 1 : 0)) }
  }
  if (a.type === 'posterize') {
    const n = clamp(a.levels ?? 4, 2, 255)
    // Two points a step fit in a curve up to 16 levels.
    if (n > 16) return n > 32 ? curves((v) => v) : { posterize: n }
    return curves((v) => Math.min(n - 1, Math.floor((Math.round(v * 255) * n) / 256)) / (n - 1))
  }
  if (a.type === 'levels') {
    const line = (c?: NonNullable<typeof a.channels>[number]): Line => {
      if (!c) return (v) => v
      const low = c.shadowInput / 255,
        high = Math.max(c.highlightInput / 255, low + 1 / 255),
        from = c.shadowOutput / 255,
        to = c.highlightOutput / 255
      return (v) => from + (to - from) * unit((v - low) / (high - low)) ** (1 / (c.midtoneInput || 1))
    }
    const [all, ...own] = a.channels || []
    return curves(line(all), own.slice(0, 3).map(line))
  }
  if (a.type === 'curves') {
    const rows: Line[] = a.values
      ? a.values.map((t) => (v: number) => (t.length ? (t[Math.round(v * 255)] ?? 0) / 255 : v))
      : (a.channels || []).map(spline)
    const [all = (v: number) => v, ...own] = rows
    return curves(all, own.slice(0, 3))
  }
  if (a.type === 'exposure') {
    const gain = 2 ** (a.exposure || 0),
      power = 1 / Math.max(0.01, a.gamma ?? 1)
    return curves((v) => Math.max(0, v ** 2.2 * gain + (a.offset || 0)) ** (power / 2.2))
  }
  if (a.type === 'brightness/contrast') {
    const b = (a.brightness || 0) / 255,
      c = (a.contrast || 0) / 100,
      mean = (a.meanValue ?? 127) / 255
    if (a.useLegacy) {
      const k = c < 0 ? 1 + c : 1 / Math.max(0.004, 1 - c)
      return curves((v) => (v - mean) * k + mean + b)
    }
    // Photoshop doesn't publish its newer version. It keeps black and white
    // where they are and bends the middle, so this does too, by about as much.
    const bright = 2 ** (-(a.brightness || 0) / 100)
    const soft: Line = (v) => v + 0.9 * c * Math.sin(2 * Math.PI * v) * -0.11
    return curves((v) => soft(v ** bright))
  }
  if (a.type === 'vibrance') return { vibrance: clamp(a.vibrance || 0, -100, 100), saturation: clamp(a.saturation || 0, -100, 100) }
  if (a.type === 'hue/saturation') {
    const { colorization: tint, master } = a
    if (a.colorize && tint)
      return table('Colorize', (c) => {
        const l = lum(c),
          k = tint.lightness / 100
        return fromHSL(tint.hue, tint.saturation / 100, unit(k > 0 ? l + (1 - l) * k : l * (1 + k)))
      })
    const ranges = families.map((f) => a[f]).filter((r) => r && (r.hue || r.saturation || r.lightness)) as HueSaturationAdjustmentChannel[]
    return table('Hue and saturation', (c) => {
      let h = 0,
        s = 0,
        l = 0
      const spread = Math.max(...c) - Math.min(...c)
      if (spread)
        for (const r of ranges) {
          const k = within(r, hue(c))
          h += k * r.hue
          s += k * r.saturation
          l += k * r.lightness * spread
        }
      const all = master || { hue: 0, saturation: 0, lightness: 0 }
      const high = Math.max(...c),
        low = Math.min(...c),
        mid = (high + low) / 2,
        rich = high > low ? (high - low) / (1 - Math.abs(2 * mid - 1)) : 0
      let out = h || all.hue ? fromHSL(hue(c) + h + all.hue, unit(rich), mid) : c
      if (s || l) out = saturate(out, clamp(s / 100, -1, 1), clamp(l / 100, -1, 1))
      return saturate(out, all.saturation / 100, all.lightness / 100)
    })
  }
  if (a.type === 'color balance') {
    const keys = ['cyanRed', 'magentaGreen', 'yellowBlue'] as const
    return table('Color balance', (c) => {
      const l = (Math.max(...c) + Math.min(...c)) / 2,
        low = unit((0.333 - l) / 0.25 + 0.5) * 0.7,
        high = unit((l - 0.667) / 0.25 + 0.5) * 0.7,
        mid = unit((l - 0.333) / 0.25 + 0.5) * unit((0.667 - l) / 0.25 + 0.5) * 0.7
      const out = c.map((v, n) => {
        const k = keys[n]
        return unit(
          v + ((a.shadows?.[k] || 0) * low + (a.midtones?.[k] || 0) * mid + (a.highlights?.[k] || 0) * high) / 100,
        )
      }) as RGB
      return a.preserveLuminosity ? setLum(out, lum(c)) : out
    })
  }
  if (a.type === 'black & white') {
    const w = families.map((f) => (a[f] || 0) / 100),
      tint = a.useTint ? rgb(a.tintColor) : undefined
    return table('Black and white', (c) => {
      const [low, mid, high] = [...c].sort((p, q) => p - q),
        h = hue(c)
      // Every color is some gray, some of a main color and some of a mix.
      const main = (Math.round(h / 120) % 3) * 2,
        mix = Math.floor(h / 120) * 2 + 1
      const g = unit(low + (mid - low) * w[mix] + (high - mid) * w[main])
      return tint ? setLum(tint, g) : [g, g, g]
    })
  }
  if (a.type === 'photo filter') {
    const color = rgb(a.color)
    if (!color) return
    const amount = a.density ?? 0.25,
      k = unit(amount > 1 ? amount / 100 : amount)
    return table('Photo filter', (c) => {
      const out = c.map((v, n) => v * (1 - k + k * color[n])) as RGB
      return a.preserveLuminosity ? setLum(out, lum(c)) : out
    })
  }
  if (a.type === 'channel mixer') {
    const rows = a.monochrome ? [a.gray, a.gray, a.gray] : [a.red, a.green, a.blue]
    return table('Channel mixer', (c) =>
      rows.map((m, n) => (m ? (c[0] * m.red + c[1] * m.green + c[2] * m.blue + m.constant) / 100 : c[n])) as RGB,
    )
  }
  if (a.type === 'gradient map') {
    if (a.gradientType === 'noise' || !a.colorStops?.length) return
    const far = a.colorStops.some((s) => s.location > 1) ? 4096 : 1
    const stops = a.colorStops
      .map((s) => ({ at: s.location / far, color: rgb(s.color) }))
      .sort((p, q) => p.at - q.at)
    if (stops.some((s) => !s.color)) return
    return table('Gradient map', (c) => {
      const v = a.reverse ? 1 - lum(c) : lum(c),
        n = stops.findIndex((s) => s.at >= v)
      if (n <= 0) return stops.at(n)!.color!
      const p = stops[n - 1],
        q = stops[n],
        t = (v - p.at) / (q.at - p.at || 1)
      return p.color!.map((from, k) => from + (q.color![k] - from) * t) as RGB
    })
  }
  if (a.type === 'selective color') {
    const keys = ['c', 'm', 'y'] as const
    return table('Selective color', (c) => {
      const [low, mid, high] = [...c].sort((p, q) => p - q),
        h = hue(c)
      const share = {
        [families[(Math.round(h / 120) % 3) * 2]]: high - mid,
        [families[Math.floor(h / 120) * 2 + 1]]: mid - low,
        whites: low > 0.5 ? (low - 0.5) * 2 : 0,
        neutrals: 1 - Math.abs(high - 0.5) - Math.abs(low - 0.5),
        blacks: high < 0.5 ? (0.5 - high) * 2 : 0,
      } as Partial<Record<(typeof families)[number] | 'whites' | 'neutrals' | 'blacks', number>>
      return c.map((v, n) => {
        let change = 0
        for (const [name, amount] of Object.entries(share)) {
          const set = a[name as keyof typeof share]
          if (!set || !amount) continue
          const ink = set[keys[n]] / 100,
            black = set.k / 100
          const add = -(1 + ink) * black - ink
          change += clamp(a.mode === 'absolute' ? add : add * (1 - v), -v, 1 - v) * amount
        }
        return v + change
      }) as RGB
    })
  }
  if (a.type === 'color lookup') {
    if (a.lutFormat !== 'cube' || !a.lut3DFileData) return
    try {
      return { lut: parseCube(new TextDecoder().decode(a.lut3DFileData), a.lut3DFileName?.replace(/^.*[\\/]/, '') || 'Color lookup.cube') }
    } catch {
      return
    }
  }
}
