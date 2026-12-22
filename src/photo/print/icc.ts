import { sampleRGB } from '../../suite/lut'

// Reads the lookup tables of a printer's ICC profile and converts between the
// screen and the four inks. Only what CMYK output profiles use is supported.
export type Space = 'srgb' | 'display-p3'
export type Intent = 'perceptual' | 'relative'
type Table = {
  inputs: number
  outputs: number
  grid: number
  /** Curves before and after the grid, one after another. */
  before: Float32Array
  after: Float32Array
  steps: number
  ends: number
  cells: Float32Array
  /** 16-bit tables write lightness 100 as 0xff00. */
  wide: boolean
}
export type Profile = { name: string; toLab: Table; toInk: Record<Intent, Table> }

function table(view: DataView, at: number): Table {
  const kind = view.getUint32(at),
    wide = kind === 0x6d667432
  if (!wide && kind !== 0x6d667431) throw Error('This print profile is of a kind Forma can’t read yet.')
  const inputs = view.getUint8(at + 8),
    outputs = view.getUint8(at + 9),
    grid = view.getUint8(at + 10)
  const steps = wide ? view.getUint16(at + 48) : 256,
    ends = wide ? view.getUint16(at + 50) : 256
  let pos = at + (wide ? 52 : 48)
  const read = (n: number) => {
    const out = new Float32Array(n)
    for (let k = 0; k < n; k++, pos += wide ? 2 : 1)
      out[k] = wide ? view.getUint16(pos) / 65535 : view.getUint8(pos) / 255
    return out
  }
  const before = read(inputs * steps),
    cells = read(grid ** inputs * outputs),
    after = read(outputs * ends)
  return { inputs, outputs, grid, before, after, steps, ends, cells, wide }
}
export function readProfile(bytes: Uint8Array): Profile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 132 || word(36) !== 'acsp' || word(16) !== 'CMYK' || word(20) !== 'Lab ')
    throw Error('Choose an ICC profile for a CMYK printer.')
  const tags = new Map<string, number>()
  for (let k = 0; k < view.getUint32(128); k++) tags.set(word(132 + k * 12), view.getUint32(136 + k * 12))
  const need = (name: string, other = name) => {
    const at = tags.get(name) ?? tags.get(other)
    if (at === undefined) throw Error('This print profile is missing its color tables.')
    return table(view, at)
  }
  const desc = tags.get('desc')
  const name =
    desc !== undefined && word(desc) === 'desc'
      ? String.fromCharCode(...bytes.subarray(desc + 12, desc + 11 + view.getUint32(desc + 8)))
      : 'Print profile'
  return {
    name: name.replace(/\.icc$/i, ''),
    toLab: need('A2B1', 'A2B0'),
    toInk: { perceptual: need('B2A0'), relative: need('B2A1', 'B2A0') },
  }
}

const curve = (t: Float32Array, start: number, steps: number, v: number) => {
  const p = Math.min(1, Math.max(0, v)) * (steps - 1),
    i = Math.min(steps - 2, p | 0),
    a = t[start + i]
  return a + (t[start + i + 1] - a) * (p - i)
}
const white = [0.9642, 1, 0.8249]
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * (24389 / 27) + 16) / 116)
const g = (t: number) => (t > 6 / 29 ? t * t * t : (116 * t - 16) / (24389 / 27))
// Screen colors, adapted to the light prints are judged in.
const matrices: Record<Space, number[]> = {
  srgb: [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733],
  'display-p3': [
    0.5151187, 0.2919778, 0.1571035, 0.2411892, 0.6922441, 0.0665668, -0.0010505, 0.0418791, 0.7840713,
  ],
}
function inverse(m: number[]) {
  const [a, b, c, d, e, h, i, j, k] = m,
    p = e * k - h * j,
    q = h * i - d * k,
    r = d * j - e * i,
    n = 1 / (a * p + b * q + c * r)
  return [
    p,
    c * j - b * k,
    b * h - c * e,
    q,
    a * k - c * i,
    c * d - a * h,
    r,
    b * i - a * j,
    a * e - b * d,
  ].map((v) => v * n)
}
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const coded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

type Three = [number, number, number]
const xyzOf = (l: number, a: number, b: number): Three => {
  const y = (l + 16) / 116
  return [g(y + a / 500) * white[0], g(y) * white[1], g(y - b / 200) * white[2]]
}
/** The color of an ink mix, as lightness and two color axes. */
export function inkLab(p: Profile, ink: ArrayLike<number>): Three {
  const { grid, before, after, steps, ends, cells, wide } = p.toLab
  const at: number[] = [],
    part: number[] = []
  for (let k = 0; k < 4; k++) {
    const v = curve(before, k * steps, steps, ink[k]) * (grid - 1)
    at.push(Math.min(grid - 2, v | 0))
    part.push(v - at[k])
  }
  const out = [0, 0, 0]
  for (let corner = 0; corner < 16; corner++) {
    let weight = 1,
      index = 0
    for (let k = 0; k < 4; k++) {
      const up = (corner >> k) & 1
      weight *= up ? part[k] : 1 - part[k]
      index = index * grid + at[k] + up
    }
    if (weight) for (let k = 0; k < 3; k++) out[k] += weight * cells[index * 3 + k]
  }
  const [l, a, b] = out.map((v, k) => curve(after, k * ends, ends, v))
  return wide
    ? [(l * 65535) / 652.8, (a * 65535) / 256 - 128, (b * 65535) / 256 - 128]
    : [l * 100, a * 255 - 128, b * 255 - 128]
}
export type Conversion = {
  /** Turn a screen color, 0 to 1, into inks, 0 to 1. */
  ink: (r: number, g: number, b: number, out: Float32Array) => void
  /** How inks look on the screen, 0 to 1, with paper shown as white. */
  screen: (ink: ArrayLike<number>) => Three
  /** How far the printed color is from the one asked for. Above 5 or so it is easy to see. */
  miss: (r: number, g: number, b: number) => number
}
/** Prepare a conversion. `plainBlack` prints exact grays with black ink alone. */
export function conversion(p: Profile, intent: Intent, space: Space, plainBlack = false): Conversion {
  const t = p.toInk[intent],
    m = matrices[space],
    back = inverse(m)
  const { grid, before, after, steps, ends, cells, wide } = t
  // The table lists lightness as its slowest axis.
  const turned = [0, 1, 2, 3].map((k) => {
    const out = new Float32Array(grid ** 3 * 3)
    for (let j = 0; j < grid ** 3; j++) out[j * 3] = cells[j * 4 + k]
    return out
  })
  const sheets = [0, 1].map((n) => {
    const out = new Float32Array(grid ** 3 * 3)
    for (let j = 0; j < grid ** 3; j++)
      for (let k = 0; k < 3; k++) out[j * 3 + k] = n * 3 + k < 4 ? turned[n * 3 + k][j * 3] : 0
    return out
  })
  const found = new Float32Array(3)
  const lookup = (l: number, a: number, b: number, out: Float32Array) => {
    const top = grid - 1,
      code = wide
        ? [(l * 652.8) / 65535, ((a + 128) * 256) / 65535, ((b + 128) * 256) / 65535]
        : [l / 100, (a + 128) / 255, (b + 128) / 255]
    const [x, y, z] = code.map((v, k) => curve(before, k * steps, steps, v) * top)
    sampleRGB(sheets[0], grid, z, y, x, found)
    for (let k = 0; k < 3; k++) out[k] = curve(after, k * ends, ends, found[k])
    sampleRGB(sheets[1], grid, z, y, x, found)
    out[3] = curve(after, 3 * ends, ends, found[0])
  }
  // The darkest print is lighter than a dark screen. Fit one range into the other, so shadows keep detail.
  const darkest = new Float32Array(4)
  lookup(0, 0, 0, darkest)
  const black =
      intent === 'relative' ? xyzOf(Math.min(50, Math.max(0, inkLab(p, darkest)[0])), 0, 0) : [0, 0, 0],
    scale = black.map((v, k) => (white[k] - v) / white[k])
  const lab = (r: number, gr: number, b: number): Three => {
    const u = linear(r),
      v = linear(gr),
      w = linear(b)
    const [x, y, z] = [0, 1, 2].map((k) =>
      f(((m[k * 3] * u + m[k * 3 + 1] * v + m[k * 3 + 2] * w) * scale[k] + black[k]) / white[k]),
    )
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
  }
  // How much black ink alone matches each lightness.
  let grays: Float32Array | undefined
  const gray = (v: number) => {
    if (!grays) {
      grays = new Float32Array(256)
      const least = inkLab(p, [0, 0, 0, 1])[0]
      for (let n = 0; n < 256; n++) {
        const y = linear(n / 255),
          l = least + ((100 - least) * (116 * f(y) - 16)) / 100
        let lo = 0,
          hi = 1
        for (let k = 0; k < 14; k++) {
          const mid = (lo + hi) / 2
          if (inkLab(p, [0, 0, 0, mid])[0] > l) lo = mid
          else hi = mid
        }
        grays[n] = n === 0 ? 1 : n === 255 ? 0 : (lo + hi) / 2
      }
    }
    return curve(grays, 0, 256, v)
  }
  const ink: Conversion['ink'] = (r, gr, b, out) => {
    if (r > 0.9999 && gr > 0.9999 && b > 0.9999) {
      // Bare paper stays bare.
      out.fill(0, 0, 4)
      return
    }
    if (plainBlack && Math.abs(r - gr) < 0.002 && Math.abs(gr - b) < 0.002) {
      out[0] = out[1] = out[2] = 0
      out[3] = gray(gr)
      return
    }
    const [l, a, c] = lab(r, gr, b)
    lookup(l, a, c, out)
  }
  const screen: Conversion['screen'] = (mix) => {
    const xyz = xyzOf(...inkLab(p, mix)).map((v, k) => (v - black[k]) / scale[k])
    return [0, 3, 6].map((k) =>
      Math.min(1, Math.max(0, coded(back[k] * xyz[0] + back[k + 1] * xyz[1] + back[k + 2] * xyz[2]))),
    ) as Three
  }
  const mix = new Float32Array(4)
  return {
    ink,
    screen,
    miss(r, gr, b) {
      const want = lab(r, gr, b)
      lookup(...want, mix)
      const got = inkLab(p, mix)
      return Math.hypot(...want.map((v, k) => v - got[k]))
    },
  }
}
