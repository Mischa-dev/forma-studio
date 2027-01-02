import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { writePsd, initializeCanvas, type AdjustmentLayer, type Layer } from 'ag-psd'
import type { Doc } from '../src/suite/model'

// Opens Photoshop files whose look depends on adjustments, blend modes and
// group settings, and compares every square with the color Photoshop's own
// formulas give.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
type RGB = [number, number, number]
const cell = 20,
  across = 12,
  W = cell * across,
  H = cell * 6
function pixels(width: number, height: number, color: number[] = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let j = 0; j < data.length; j += 4) data.set(color, j)
  return { width, height, data } as ImageData
}
initializeCanvas(() => {
  throw Error('Unexpected canvas')
}, pixels)
const base: RGB = [180, 120, 60],
  top: RGB = [90, 200, 40]
const layers: Layer[] = [{ name: 'Base', left: 0, top: 0, imageData: pixels(W, H, [...base, 255]) }]
const expected: { name: string; x: number; y: number; color: RGB; near: number }[] = []
let used = 0
/** The next free square, and the color its middle should end up with. */
function square(name: string, color: number[], near = 2) {
  const left = (used % across) * cell,
    y = Math.floor(used / across) * cell
  used++
  expected.push({ name, x: left + 10, y: y + 10, color: color.map((v) => Math.min(255, Math.max(0, v))) as RGB, near })
  return { left, top: y }
}
const block = (at: { left: number; top: number }, color: RGB, o: Partial<Layer> = {}): Layer => ({
  name: 'Block',
  ...at,
  imageData: pixels(cell, cell, [...color, 255]),
  ...o,
})
const only = (at: { left: number; top: number }) => ({
  mask: { ...at, right: at.left + cell, bottom: at.top + cell, defaultColor: 0, imageData: pixels(cell, cell, [255, 255, 255, 255]) },
})
const adjust = (adjustment: AdjustmentLayer, color: number[], near?: number) => {
  const at = square(adjustment.type, color, near)
  layers.push({ name: adjustment.type, adjustment, ...only(at) })
}
const each = (f: (v: number) => number) => base.map((v) => 255 * f(v / 255))
const lum = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
const plain = { shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }

adjust({ type: 'invert' }, [75, 135, 195])
adjust({ type: 'levels', channels: [{ ...plain, shadowInput: 20, highlightInput: 200, midtoneInput: 1.5 }] }, each((v) => ((v * 255 - 20) / 180) ** (1 / 1.5)))
adjust({ type: 'levels', channels: [plain, { ...plain, highlightOutput: 128 }] }, [(180 * 128) / 255, 120, 60])
adjust({ type: 'curves', channels: [[{ input: 0, output: 0 }, { input: 120, output: 180 }, { input: 255, output: 255 }]] }, [226.3, 180, 100])
adjust({ type: 'threshold', level: 128 }, [255, 255, 255])
adjust({ type: 'posterize', levels: 4 }, [170, 85, 0])
adjust({ type: 'exposure', exposure: 1, offset: 0, gamma: 1 }, each((v) => (2 * v ** 2.2) ** (1 / 2.2)))
adjust({ type: 'brightness/contrast', brightness: 20, contrast: 0, meanValue: 127, useLegacy: true }, [200, 140, 80])
adjust({ type: 'hue/saturation', master: { hue: 0, saturation: -100, lightness: 0 } }, [120, 120, 120])
adjust({ type: 'hue/saturation', master: { hue: 120, saturation: 0, lightness: 0 } }, [60, 180, 120])
adjust({ type: 'hue/saturation', master: { hue: 0, saturation: 0, lightness: 50 } }, [217.5, 187.5, 157.5])
adjust({ type: 'black & white', reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 }, [120, 120, 120])
adjust({ type: 'channel mixer', red: { red: 0, green: 0, blue: 100, constant: 0 }, green: { red: 0, green: 100, blue: 0, constant: 0 }, blue: { red: 100, green: 0, blue: 0, constant: 0 } }, [60, 120, 180])
adjust(
  {
    type: 'gradient map',
    gradientType: 'solid',
    colorStops: [
      { color: { r: 0, g: 0, b: 255 }, location: 0, midpoint: 0.5 },
      { color: { r: 255, g: 255, b: 0 }, location: 4096, midpoint: 0.5 },
    ],
    opacityStops: [
      { opacity: 1, location: 0, midpoint: 0.5 },
      { opacity: 1, location: 4096, midpoint: 0.5 },
    ],
  } as AdjustmentLayer,
  [lum(base), lum(base), 255 - lum(base)],
  3,
)

const modes: Record<string, (b: number, s: number) => number> = {
  multiply: (b, s) => b * s,
  'linear burn': (b, s) => b + s - 1,
  'linear dodge': (b, s) => b + s,
  'linear light': (b, s) => b + 2 * s - 1,
  'vivid light': (b, s) => (s < 0.5 ? 1 - (1 - b) / (2 * s) : b / (2 - 2 * s)),
  'pin light': (b, s) => (s < 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
  'hard mix': (b, s) => (b + s >= 1 ? 1 : 0),
  subtract: (b, s) => b - s,
  divide: (b, s) => b / s,
}
const mixed = (mode: string, below: number[], c: number[]) =>
  below.map((b, k) => Math.min(255, Math.max(0, 255 * modes[mode](b / 255, c[k] / 255))))
const half = (a: number[], b: number[]) => a.map((v, k) => (v + b[k]) / 2)
for (const mode of Object.keys(modes))
  layers.push(block(square(mode, mixed(mode, base, top)), top, { name: mode, blendMode: mode as Layer['blendMode'] }))
layers.push(block(square('darker color', base), top, { blendMode: 'darker color' }))
layers.push(block(square('lighter color', top), top, { blendMode: 'lighter color' }))
layers.push(
  block(square('subtract at half', half(base, mixed('subtract', base, top))), top, { blendMode: 'subtract', opacity: 0.5 }),
)

const red: RGB = [255, 0, 0]
let at = square('faint group', half(base, top))
layers.push({ name: 'Faint', blendMode: 'normal', opacity: 0.5, children: [block(at, red), block(at, top)] })
at = square('faint pass-through group', half(base, top))
layers.push({ name: 'Through', blendMode: 'pass through', opacity: 0.5, children: [block(at, red), block(at, top)] })
at = square('multiplied group', mixed('multiply', base, top))
layers.push({ name: 'Multiplied', blendMode: 'multiply', children: [block(at, red), block(at, top)] })
at = square('masked group', base)
layers.push({
  name: 'Masked',
  blendMode: 'normal',
  mask: { ...at, right: at.left + 5, bottom: at.top + cell, defaultColor: 0, imageData: pixels(5, cell, [255, 255, 255, 255]) },
  children: [block(at, top)],
})
at = square('group that keeps its blending inside', top)
layers.push({ name: 'Alone', blendMode: 'normal', children: [block(at, top, { blendMode: 'multiply' })] })
at = square('group that blends through', mixed('multiply', base, top))
layers.push({ name: 'Open', blendMode: 'pass through', children: [block(at, top, { blendMode: 'multiply' })] })
at = square('faint group that blends through', half(base, mixed('multiply', base, top)))
layers.push({ name: 'Open and faint', blendMode: 'pass through', opacity: 0.5, children: [block(at, top, { blendMode: 'multiply' })] })
at = square('adjustment inside a group', [165, 55, 215])
square('beside that group', base)
layers.push({ name: 'Inside', blendMode: 'normal', children: [block(at, top), { name: 'Invert', adjustment: { type: 'invert' } }] })
at = square('clipped adjustment', [165, 55, 215])
square('beside the clipped adjustment', base)
layers.push(block(at, top), { name: 'Clipped', clipping: true, adjustment: { type: 'invert' } })
at = square('layer clipped to a group', red)
layers.push({ name: 'Below', blendMode: 'pass through', children: [block(at, top)] }, { ...block({ left: at.left - 4, top: at.top - 4 }, red), clipping: true })
square('above the clipped layer', base)
at = square('color fill', [12, 34, 200])
layers.push({ name: 'Fill', vectorFill: { type: 'color', color: { r: 12, g: 34, b: 200 } }, ...only(at) })
at = square('gradient fill', [255 * ((at.left + cell + 10) / W), 0, 0], 3)
layers.push({
  name: 'Ramp',
  vectorFill: {
    type: 'solid',
    name: 'Ramp',
    style: 'linear',
    angle: 0,
    colorStops: [
      { color: { r: 0, g: 0, b: 0 }, location: 0, midpoint: 0.5 },
      { color: { r: 255, g: 0, b: 0 }, location: 1, midpoint: 0.5 },
    ],
    opacityStops: [
      { opacity: 1, location: 0, midpoint: 0.5 },
      { opacity: 1, location: 1, midpoint: 0.5 },
    ],
  },
  ...only(at),
})
layers.push({ name: 'Unknown', adjustment: { type: 'color lookup', name: 'Nothing' }, hidden: true })
const file = Buffer.from(writePsd({ width: W, height: H, imageData: pixels(W, H), children: layers }))

const bundle = await build({
  stdin: {
    contents: `
      export { Painter } from './src/suite/render'
      export { renderDetail } from './src/suite/detail'
      export { item, blank } from './src/suite/model'
      export { canvas, draw } from './src/suite/media'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'forma',
  target: 'es2022',
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 890 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(14000)
await page.addInitScript('globalThis.__name = (f) => f')
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function download(f: () => Promise<void>) {
  const [dl] = await Promise.all([page.waitForEvent('download'), f()])
  return readFile(await dl.path())
}
const colors = (encoded: string, spots: { x: number; y: number }[], size: number[]) =>
  page.evaluate(
    async ({ encoded, spots, size }) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))]))
      const c = document.createElement('canvas')
      ;[c.width, c.height] = [image.width, image.height]
      const x = c.getContext('2d')!
      x.drawImage(image, 0, 0)
      return spots.map((p) => [
        ...x.getImageData((p.x / size[0]) * image.width, (p.y / size[1]) * image.height, 1, 1).data.slice(0, 3),
      ])
    },
    { encoded, spots, size },
  )
function check(where: string, got: number[][], more = 0) {
  const wrong = expected.flatMap((e, n) =>
    got[n].every((v, k) => Math.abs(v - e.color[k]) <= e.near + more)
      ? []
      : [`${where} · ${e.name}: ${got[n]} instead of ${e.color.map(Math.round)}`],
  )
  assert.equal(wrong.length, 0, '\n' + wrong.join('\n'))
}
try {
  await page.goto(url + '/?photo&new')
  await page.getByLabel('Project name', { exact: true }).fill('Looks')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles({ name: 'Looks.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: file })
  await page.getByText('left out: the color lookup adjustment').first().waitFor()
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor()
  const png = await download(async () => {
    await click('Save or share')
    await click('PNG')
    await click('Export PNG')
  })
  check('exported', await colors(png.toString('base64'), expected, [W, H]))
  await page.keyboard.press('Escape')
  const saved = await download(async () => {
    await click('File menu')
    await click('Download project')
  })
  const doc = JSON.parse(strFromU8(unzipSync(saved)['project.json'])) as Doc
  assert.equal(doc.items.find((i) => i.name === 'curves')?.type, 'adjust')
  assert.equal(doc.items.find((i) => i.name === 'Faint')?.smart?.items.length, 2)
  assert.equal(doc.items.find((i) => i.groupName === 'Open')?.blend, 'multiply')
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/psd-looks.png' })

  // The zoomed-in view and the quick update while painting draw the same picture.
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const same = await page.evaluate(() => {
    const { Painter, renderDetail, item, blank, canvas, draw } = (globalThis as any).forma
    const painter = () => new Painter({ images: new Map() })
    const mean = (a: HTMLCanvasElement, b: HTMLCanvasElement) => {
      const [p, q] = [a, b].map((c) => draw(c).getImageData(0, 0, c.width, c.height).data)
      return p.reduce((sum: number, v: number, k: number) => sum + Math.abs(v - q[k]), 0) / p.length
    }
    const page = { x: 300, y: 200, w: 600, h: 400 }
    const back = item('shape', 'Back', { ...page, shape: 'box', color: '#b4783c' })
    const round = item('shape', 'Round', { x: 300, y: 200, w: 200, h: 200, shape: 'ellipse', color: '#5ac828' })
    const turned = item('shape', 'Turned', { x: 330, y: 230, w: 160, h: 90, shape: 'box', color: '#c83c78', rotation: 20 })
    const adjust = item('adjust', 'Invert', { ...page, grade: { invert: 100 } })
    const paint = item('draw', 'Paint', { ...page, strokes: [] })
    const out: Record<string, number> = {}
    const zoom = (name: string, items: any[]) => {
      const d = { ...blank('photo', 600, 400), items }
      const whole = painter().render(d, { width: 1200, height: 800 })
      const view = renderDetail(painter(), d, { x: 200, y: 100, w: 150, h: 120 }, 2, { soft: 1 })
      const part = canvas(300, 240)
      draw(part).drawImage(whole, -400, -200)
      out[name] = view ? mean(part, view.canvas) : -1
    }
    zoom('clipped', [back, round, { ...adjust, clipBelow: true }])
    zoom('clipped blend', [back, round, { ...turned, clipBelow: true, blend: 'linear-light' }])
    zoom('blend', [back, round, { ...turned, blend: 'subtract', opacity: 0.6 }])
    zoom('blended adjustment', [back, round, { ...adjust, blend: 'divide', opacity: 0.4 }])
    const d0 = { ...blank('photo', 600, 400), items: [back, round, { ...paint, blend: 'subtract' }, adjust] }
    const live = painter(),
      target = canvas(600, 400),
      o = { width: 600, height: 400, preview: true },
      points: any[] = []
    out.painting = 0
    for (let n = 0; n < 6; n++) {
      points.push({ x: 150 + n * 50, y: 180 + (n % 3) * 30 })
      const strokes = [{ id: 'a', color: '#44aaff', size: 50, softness: 0.1, opacity: 1, mode: 'paint', points: [...points] }]
      const d = { ...d0, items: d0.items.map((i: any) => (i.type === 'draw' ? { ...i, strokes } : i)) }
      live.render(d, { ...o, target, partial: true })
      out.painting = Math.max(out.painting, mean(target, painter().render(d, o)))
    }
    return out
  })
  console.log(JSON.stringify(same))
  for (const [name, off] of Object.entries(same)) assert.ok(off >= 0 && off < 0.5, name + ' differs: ' + off)
  assert.deepEqual(errors, [])
  console.log(`PASS · ${expected.length} Photoshop adjustments, blend modes and group settings look right.`)
} finally {
  await browser.close()
}
