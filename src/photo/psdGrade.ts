import type { AdjustmentLayer } from 'ag-psd'
import { type Grade, clamp, cubeSize } from '../suite/model'
import { hasGrade, processPixels } from '../suite/grade'
import { sampleRGB } from '../suite/lut'
import { readAdjustment, spline } from './psdAdjust'
import { deviceLink } from './psdLink'

// Forma's color settings as Photoshop adjustment layers. Settings that treat
// each channel alone become Curves and plain mixes become a Channel Mixer, which
// can be changed there. Everything else becomes a Color Lookup. Each result is
// compared with Forma's own colors before it is used.
type Change = (r: number, g: number, b: number, out: Float32Array) => void
type Step = { adjustment: AdjustmentLayer; change: Change }
export type Recipe = {
  steps: AdjustmentLayer[]
  /** Looks that Photoshop needs a layer of pixels for. */
  vignette?: number
  grain?: number
}

const levels = (v: number) => clamp(Math.round(v), 0, 255)
/** What the settings do to colors from 0 to 255. */
function graded(g: Grade, colors: Float32Array) {
  const data = colors.slice()
  processPixels(data, data.length / 4, 1, g)
  return data
}
// Colors spread over the whole range, the same ones every time.
const samples = new Float32Array(3000 * 4)
for (let n = 0, seed = 7; n < samples.length; n++) {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
  samples[n] = n % 4 === 3 ? 255 : (seed >>> 8) % 256
}
/** How far off a few steps are: on average, and for the worst fiftieth. */
function error(steps: Step[], want: Float32Array) {
  const off: number[] = [],
    c = new Float32Array(3)
  for (let j = 0; j < samples.length; j += 4) {
    c.set(samples.subarray(j, j + 3))
    for (const s of steps) {
      s.change(c[0], c[1], c[2], c)
      for (let k = 0; k < 3; k++) c[k] = clamp(c[k], 0, 255)
    }
    off.push(Math.max(...[0, 1, 2].map((k) => Math.abs(c[k] - want[j + k]))))
  }
  off.sort((a, b) => a - b)
  return { mean: off.reduce((a, b) => a + b) / off.length, high: off[Math.floor(off.length * 0.98)], most: off.at(-1)! }
}
/** Points for a smooth Photoshop curve that follows a line of 256 values. */
function curvePoints(line: number[]) {
  const at = [0, 255],
    nodes = () => at.map((input) => ({ input, output: levels(line[input]) }))
  while (at.length <= 16) {
    const f = spline(nodes())
    let worst = 1.01,
      where = -1
    for (let n = 0; n < 256; n++) {
      const off = Math.abs(clamp(f(n / 255), 0, 1) * 255 - line[n])
      // Points too close together can't be picked up with the mouse.
      if (off > worst && at.every((p) => Math.abs(p - n) >= 4)) {
        worst = off
        where = n
      }
    }
    if (where < 0) break
    at.push(where)
    at.sort((a, b) => a - b)
  }
  const f = spline(nodes())
  if (at.length <= 16 && line.every((v, n) => Math.abs(clamp(f(n / 255), 0, 1) * 255 - v) < 1.6)) return nodes()
}
function asCurves(g: Grade, want: Float32Array): Step | undefined {
  const grays = Float32Array.from({ length: 1024 }, (_, n) => (n % 4 === 3 ? 255 : n >> 2)),
    out = graded(g, grays)
  const lines = [0, 1, 2].map((k) => Array.from({ length: 256 }, (_, n) => out[n * 4 + k]))
  const change: Change = (r, g, b, c) => {
    c[0] = lines[0][levels(r)]
    c[1] = lines[1][levels(g)]
    c[2] = lines[2][levels(b)]
  }
  const step = { change, adjustment: { type: 'curves' } as AdjustmentLayer }
  if (error([step], want).most > 1.5) return
  const same = lines.slice(1).every((line) => line.every((v, n) => Math.abs(v - lines[0][n]) < 0.5))
  const own = same ? lines.slice(0, 1) : lines,
    points = own.map(curvePoints)
  const inPlace = <T,>(rows: T[], rest: T) => (same ? rows : [rest, ...rows])
  if (points.every((p) => p !== undefined)) {
    step.adjustment = { type: 'curves', channels: inPlace(points, []) }
    const smooth = points.map(spline)
    step.change = (r, g, b, c) => {
      ;[r, g, b].forEach((v, k) => (c[k] = 255 * smooth[same ? 0 : k](v / 255)))
    }
  } else
    // Steps and corners don't fit a smooth line, so these are drawn with the pencil.
    step.adjustment = { type: 'curves', values: inPlace(own.map((line) => line.map(levels)), []) }
  return step
}
function asMixer(g: Grade, want: Float32Array): Step | undefined {
  // The middle of the range is the part that is never cut off.
  const probe = new Float32Array(16).fill(128)
  for (let k = 0; k < 4; k++) probe[k * 4 + 3] = 255
  for (let k = 0; k < 3; k++) probe[k * 5 + 4] += 20
  const out = graded(g, probe)
  const rows = [0, 1, 2].map((k) => {
    const [red, green, blue] = [1, 2, 3].map((n) => Math.round((out[n * 4 + k] - out[k]) * 5))
    return { red, green, blue, constant: Math.round(((out[k] - (128 * (red + green + blue)) / 100) * 100) / 255) }
  })
  if (rows.some((r) => Object.values(r).some((v) => Math.abs(v) > 200))) return
  const change: Change = (r, g, b, c) => {
    rows.forEach((m, k) => (c[k] = (r * m.red + g * m.green + b * m.blue + 255 * m.constant) / 100))
  }
  const [red, green, blue] = rows,
    monochrome = JSON.stringify(red) === JSON.stringify(green) && JSON.stringify(red) === JSON.stringify(blue)
  const none = { red: 0, green: 0, blue: 0, constant: 0 }
  const step: Step = {
    change,
    adjustment: monochrome
      ? { type: 'channel mixer', monochrome, gray: red }
      : { type: 'channel mixer', monochrome, red, green, blue, gray: none },
  }
  if (error([step], want).most <= 2) return step
}
function asLookup(g: Grade): Step {
  // A table that was loaded into Forma keeps its size. Others need finer steps.
  const size = Object.keys(g).every((k) => k === 'lut' || k === 'lutMix') ? cubeSize : 33,
    top = size - 1
  const colors = new Float32Array(size ** 3 * 4)
  for (let n = 0; n < size ** 3; n++)
    colors.set([((n % size) * 255) / top, ((Math.floor(n / size) % size) * 255) / top, (Math.floor(n / size ** 2) * 255) / top, 255], n * 4)
  const out = graded(g, colors),
    table = new Float32Array(size ** 3 * 3)
  for (let n = 0; n < size ** 3; n++) for (let k = 0; k < 3; k++) table[n * 3 + k] = out[n * 4 + k] / 255
  const name = g.lut?.name.replace(/[^\p{L}\p{N} _().-]+/gu, ' ').trim() || 'Forma color'
  const rows = [`TITLE "${name}"`, 'LUT_3D_SIZE ' + size]
  for (let n = 0; n < table.length; n += 3)
    rows.push(table[n].toFixed(5) + ' ' + table[n + 1].toFixed(5) + ' ' + table[n + 2].toFixed(5))
  const found = new Float32Array(3)
  return {
    adjustment: {
      type: 'color lookup',
      lookupType: '3dlut',
      name: name + '.cube',
      dither: false,
      profile: deviceLink(table, size),
      lutFormat: 'cube',
      dataOrder: 'rgb',
      tableOrder: 'rgb',
      lut3DFileData: new TextEncoder().encode(rows.join('\n') + '\n'),
      lut3DFileName: name + '.cube',
    },
    change: (r, g, b, c) => {
      sampleRGB(table, size, (r * top) / 255, (g * top) / 255, (b * top) / 255, found)
      for (let k = 0; k < 3; k++) c[k] = found[k] * 255
    },
  }
}
const close = (e: ReturnType<typeof error>) => e.mean < 1.5 && e.high < 12
function stepsFor(g: Grade): AdjustmentLayer[] | undefined {
  if (!hasGrade(g)) return [{ type: 'curves', channels: [[{ input: 0, output: 0 }, { input: 255, output: 255 }]] }]
  if (g.invert === 100 && Object.keys(g).every((k) => k === 'invert' || !hasGrade({ [k]: g[k as keyof Grade] })))
    return [{ type: 'invert' }]
  const want = graded(g, samples)
  const simple = asCurves(g, want) || asMixer(g, want)
  if (simple) return [simple.adjustment]
  const lookup = asLookup(g)
  if (close(error([lookup], want))) return [lookup.adjustment]
  // A table can't hold hard steps, but curves can. Do one after the other, in Forma's order.
  const { curve, redCurve, greenCurve, blueCurve, fade, invert, solarize, posterize, lut, lutMix, ...first } = g
  const parts: Grade[] = [
    first,
    { curve, redCurve, greenCurve, blueCurve, fade, invert, solarize, posterize },
    lut ? { lut, lutMix } : {},
  ].filter(hasGrade)
  const steps = parts.map((part) => {
    const goal = graded(part, samples)
    return asCurves(part, goal) || asMixer(part, goal) || asLookup(part)
  })
  if (close(error(steps, want))) return steps.map((s) => s.adjustment)
}
/** Settings that look at neighboring pixels or at transparency, as people know them. */
const beyond = { blur: 'blur', pixelate: 'pixelate', sharpen: 'sharpen', split: 'color split', tolerance: 'color removal' } as const
const known = new WeakMap<Grade, Recipe | string>()
/** How to get this look in Photoshop, or in words, what it has no match for. */
export function writeAdjustment(grade: Grade = {}): Recipe | string {
  let found = known.get(grade)
  if (found === undefined) {
    const { vignette, grain, ...colors } = grade
    const not = Object.entries(beyond).filter(([k]) => grade[k as keyof Grade])
    const steps = not.length ? undefined : stepsFor(colors)
    found = not.length
      ? not.map(([, name]) => name).join(' and ')
      : steps
        ? { steps, ...(vignette ? { vignette } : {}), ...(grain ? { grain } : {}) }
        : 'this mix of colors'
    known.set(grade, found)
  }
  return found
}
const same = (a: unknown, b: unknown): boolean => {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  )
}
/** Photoshop's own settings, for as long as nobody changed the colors they gave. */
export function keptAdjustment(settings: Record<string, unknown> | undefined, grade: Grade | undefined) {
  if (!settings || !grade) return
  try {
    const a = settings as unknown as AdjustmentLayer
    if (same(readAdjustment(a), grade)) return a
  } catch {
    // Settings that can't be read are replaced by ones that can.
  }
}
