import { type Grade, cubeSize, clamp } from './model'

// .cube files store red as the quickest varying axis. Tetrahedral interpolation
// needs four vertices per pixel. x, y, z are positions in the sample grid.
export function sampleRGB(
  data: Float32Array,
  size: number,
  x: number,
  y: number,
  z: number,
  out: Float32Array,
) {
  const a = Math.min(x | 0, size - 2),
    b = Math.min(y | 0, size - 2),
    c = Math.min(z | 0, size - 2)
  const i = 3 * (a + size * (b + size * c)),
    r = 3,
    g = 3 * size,
    v = g * size
  let u = x - a,
    w = y - b,
    t = z - c,
    du = r,
    dw = g,
    dt = v
  if (u < w) {
    const q = u
    u = w
    w = q
    du = g
    dw = r
  }
  if (w < t) {
    const q = w
    w = t
    t = q
    dt = dw
    dw = v
  }
  if (u < w) {
    const q = u
    u = w
    w = q
    const h = du
    du = dw
    dw = h
  }
  const j = i + du,
    k = j + dw,
    l = k + dt
  for (let ch = 0; ch < 3; ch++)
    out[ch] = (1 - u) * data[i + ch] + (u - w) * data[j + ch] + (w - t) * data[k + ch] + t * data[l + ch]
}
const cache = new Map<string, Float32Array>()
export function unpackLUT({ rgb }: NonNullable<Grade['lut']>) {
  let table = cache.get(rgb)
  if (!table) {
    const bytes = atob(rgb)
    table = new Float32Array(cubeSize ** 3 * 3)
    for (let k = 0; k < table.length; k++)
      table[k] = (bytes.charCodeAt(k * 2) + 256 * bytes.charCodeAt(k * 2 + 1)) / 257
    if (cache.size >= 16) cache.delete(cache.keys().next().value!)
    cache.set(rgb, table)
  }
  return table
}
export const maxCubeBytes = 24 * 1024 * 1024
export function parseCube(text: string, filename: string): NonNullable<Grade['lut']> {
  if (text.length > maxCubeBytes) throw Error('Choose a .cube file under 24 MB.')
  let name = filename.replace(/\.cube$/i, '')
  let size = 0,
    one = false,
    pos = 0
  let low = [0, 0, 0],
    high = [1, 1, 1]
  let values: Float32Array | undefined
  for (const line of text.split(/\r\n|\n|\r/)) {
    const clean = line.split('#', 1)[0].trim()
    if (!clean) continue
    const row = clean.split(/\s+/),
      command = row[0].toUpperCase()
    if (command === 'TITLE') {
      name = clean.slice(5).trim().replace(/^"|"$/g, '') || name
      continue
    }
    if (command === 'LUT_1D_SIZE' || command === 'LUT_3D_SIZE') {
      if (size) throw Error('Choose a single 1D or 3D LUT. Combined shapers are not supported.')
      size = Number(row[1])
      one = command === 'LUT_1D_SIZE'
      if (!Number.isInteger(size) || size < 2 || size > (one ? 65536 : 65))
        throw Error('Supported sizes are 2–65 for 3D tables and 2–65,536 for 1D.')
      values = new Float32Array((one ? size : size ** 3) * 3)
      continue
    }
    if (command === 'DOMAIN_MIN' || command === 'DOMAIN_MAX') {
      if (command === 'DOMAIN_MIN') low = row.slice(1).map(Number)
      else high = row.slice(1).map(Number)
      continue
    }
    if (command === 'LUT_1D_INPUT_RANGE' || command === 'LUT_3D_INPUT_RANGE') {
      low = [+row[1], +row[1], +row[1]]
      high = [+row[2], +row[2], +row[2]]
      continue
    }
    if (!values || row.length !== 3 || pos >= values.length)
      throw Error('Expected a .cube header followed by red, green and blue values.')
    for (const part of row) {
      const v = Number(part)
      if (!Number.isFinite(v) || Math.abs(v) > 1e6) throw Error('This LUT contains invalid colors.')
      values[pos++] = v
    }
  }
  if (!values || pos !== values.length) throw Error('The LUT is missing some samples.')
  if (
    low.length !== 3 ||
    high.length !== 3 ||
    !low.every((v, i) => Number.isFinite(v) && Number.isFinite(high[i]) && v < high[i])
  )
    throw Error('The LUT has an invalid input range.')
  // Keep the same portable, bounded table for every preview, archive and render.
  // Each sample uses 16 bits per channel before interpolation into sRGB canvas data.
  const store = new Uint8Array(cubeSize ** 3 * 6)
  let p = 0
  const color = new Float32Array(3)
  const grid = (i: number, j: number) =>
    clamp((i / (cubeSize - 1) - low[j]) / (high[j] - low[j]), 0, 1) * (size - 1)
  for (let b = 0; b < cubeSize; b++)
    for (let g = 0; g < cubeSize; g++)
      for (let r = 0; r < cubeSize; r++) {
        const x = grid(r, 0),
          y = grid(g, 1),
          z = grid(b, 2)
        if (one) {
          for (let j = 0; j < 3; j++) {
            const a = j === 0 ? x : j === 1 ? y : z,
              i = Math.min(size - 2, Math.floor(a)),
              u = a - i
            color[j] = (1 - u) * values[i * 3 + j] + u * values[(i + 1) * 3 + j]
          }
        } else sampleRGB(values, size, x, y, z, color)
        for (let j = 0; j < 3; j++) {
          const v = Math.round(clamp(color[j], 0, 1) * 65535)
          store[p++] = v & 255
          store[p++] = v >> 8
        }
      }
  return { name: (name || 'Custom LUT').slice(0, 100), rgb: btoa(String.fromCharCode(...store)) }
}
