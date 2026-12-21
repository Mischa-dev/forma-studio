import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { build } from 'esbuild'
import type { Grade, Warp } from '../src/suite/model'

// Compare the graphics card with the processor on the same pictures. Test
// computers have no card, so this accepts Chromium's software one.
const bundle = await build({
  stdin: {
    contents: `
      export { applyGrade, processPixels } from './src/suite/grade'
      export { distort, warpRows, fieldSize, packField, unpackField } from './src/suite/warp'
      export { graphicsCard } from './src/suite/gpu'
      export { parseCube } from './src/suite/lut'
      export { Painter } from './src/suite/render'
      export { renderDetail, detailBox } from './src/suite/detail'
      export { Resources } from './src/suite/media'
      export { blank, item } from './src/suite/model'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Forma',
  logLevel: 'error',
})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
type Tools = typeof import('../src/suite/grade') &
  typeof import('../src/suite/warp') &
  typeof import('../src/suite/gpu') &
  typeof import('../src/suite/lut') &
  typeof import('../src/suite/render') &
  typeof import('../src/suite/detail') &
  typeof import('../src/suite/media') &
  typeof import('../src/suite/model')
declare const Forma: Tools
async function open(choice?: string) {
  const page = await browser.newPage()
  page.on('console', (m) => m.type() === 'warning' && console.log(m.text()))
  await page.route('http://forma.test/', (r) => r.fulfill({ contentType: 'text/html', body: '<body>' }))
  await page.goto('http://forma.test/')
  if (choice) await page.evaluate((v) => localStorage.setItem('forma-renderer', v), choice)
  // tsx names the functions inside evaluate() with this helper.
  await page.addScriptTag({ content: 'var __name = (f) => f' })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  return page
}
try {
  const normal = await open()
  assert.equal(await normal.evaluate(() => !!Forma.graphicsCard()), false, 'Software cards are not used')
  const page = await open('any')
  assert.equal(await page.evaluate(() => !!Forma.graphicsCard()), true)
  const grades: Record<string, Grade> = {
    light: { exposure: 0.6, brightness: 12, contrast: 25, highlights: -40, shadows: 35, whites: 20, blacks: -15 },
    color: { warmth: 30, tint: -20, saturation: 35, vibrance: 40, hue: 70 },
    mono: { mono: 80, sepia: 50, fade: 20 },
    curves: { curve: [[0, 0.1], [0.4, 0.6], [1, 0.9]], blueCurve: [[0, 0.2], [1, 0.8]] },
    wheels: { lowTone: [40, -10, 5], midTone: [0, 30, -5], highTone: [-25, 0, 8] },
    families: { hues: { red: [60, -40, 20], blue: [-50, 70, -20], green: [20, 20, 20] } },
    key: { key: '#20c040', tolerance: 25, softness: 40, spill: 60 },
    stylized: { posterize: 5, invert: 30, solarize: 25 },
    spatial: { sharpen: 60, split: 4, vignette: 70, grain: 60 },
  }
  const result = await page.evaluate((grades) => {
    const w = 211,
      h = 157
    function picture() {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d', { willReadFrequently: true })!
      const image = g.createImageData(w, h)
      for (let y = 0, j = 0; y < h; y++)
        for (let x = 0; x < w; x++, j += 4)
          image.data.set(
            [(x * 255) / w, (y * 255) / h, 127 + 127 * Math.sin((x + y) / 9), x > 190 ? 0 : y > 130 ? 170 : 255],
            j,
          )
      g.putImageData(image, 0, 0)
      return { c, g }
    }
    const swap = []
    for (let b = 0; b < 3; b++)
      for (let g = 0; g < 3; g++) for (let r = 0; r < 3; r++) swap.push([b / 2, 1 - g / 2, (r * r) / 4].join(' '))
    grades.lut = { lut: Forma.parseCube('LUT_3D_SIZE 3\n' + swap.join('\n'), 'a.cube'), lutMix: 70 }
    // Compare what is visible. The color of a nearly clear pixel is mostly rounding.
    const compare = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let worst = 0,
        off = 0
      for (let j = 0; j < a.length; j++) {
        const d = j % 4 === 3 ? Math.abs(a[j] - b[j]) : Math.abs(a[j] * a[j | 3] - b[j] * b[j | 3]) / 255
        worst = Math.max(worst, d)
        if (d > 3) off++
      }
      return { worst, off: off / a.length }
    }
    const out: Record<string, { worst: number; off: number }> = {}
    for (const [name, grade] of Object.entries(grades)) {
      const { c, g } = picture()
      const raw = g.getImageData(0, 0, w, h)
      Forma.processPixels(raw.data, w, h, grade)
      // Store and read back, as the processor path does.
      const other = picture()
      other.g.putImageData(raw, 0, 0)
      Forma.applyGrade(c, grade)
      out[name] = compare(g.getImageData(0, 0, w, h).data, other.g.getImageData(0, 0, w, h).data)
    }
    const field = new Float32Array(Forma.fieldSize).map((_, j) => 0.03 * Math.sin(j / 900))
    const warps: Record<string, Warp> = {
      lens: { lens: 0.2, zoom: 1.2 },
      plane: { corners: [[0.1, 0.1], [0.9, 0], [1, 0.95], [0, 1]] },
      rectify: { rectify: true, corners: [[0.1, 0.1], [0.9, 0], [1, 0.95], [0, 1]] },
      mesh: { field: Forma.packField(field) },
    }
    for (const [name, warp] of Object.entries(warps)) {
      const { c, g } = picture()
      const raw = g.getImageData(0, 0, w, h),
        next = g.createImageData(w, h)
      Forma.warpRows(raw, next, 0, warp, warp.field ? Forma.unpackField(warp.field) : undefined)
      const other = picture()
      other.g.putImageData(next, 0, 0)
      Forma.distort(c, warp)
      out['warp ' + name] = compare(g.getImageData(0, 0, w, h).data, other.g.getImageData(0, 0, w, h).data)
    }
    // Any crop has to match the same part of the complete picture.
    for (const renderer of ['card', 'processor']) {
      const grade = { vignette: 80, grain: 50 }
      const run = (c: HTMLCanvasElement, area?: { x: number; y: number; width: number; height: number }) => {
        const g = c.getContext('2d')!
        if (renderer === 'card') Forma.applyGrade(c, grade, 1, area)
        else {
          const p = g.getImageData(0, 0, c.width, c.height)
          Forma.processPixels(p.data, c.width, c.height, grade, 1, area)
          g.putImageData(p, 0, 0)
        }
        return g
      }
      const { c } = picture(),
        crop = document.createElement('canvas')
      crop.width = 60
      crop.height = 40
      crop.getContext('2d', { willReadFrequently: true })!.drawImage(c, -70, -50)
      out['crop ' + renderer] = compare(
        run(crop, { x: 70, y: 50, width: w, height: h }).getImageData(0, 0, 60, 40).data,
        run(c).getImageData(70, 50, 60, 40).data,
      )
    }
    return out
  }, grades)
  console.log(result)
  for (const [name, { worst, off }] of Object.entries(result)) {
    if (name.startsWith('crop')) assert.equal(worst, 0, name)
    // Colors on a rounding edge may land in the next step of a posterize.
    else assert.ok(off < 0.002, name + ' differs · ' + JSON.stringify({ worst, off }))
  }
  // The sharp close-up has to be the same picture as the complete render.
  for (const p of [page, normal]) {
    const views = await p.evaluate(async () => {
      const w = 1200,
        h = 900
      const picture = document.createElement('canvas')
      picture.width = w
      picture.height = h
      const g = picture.getContext('2d')!
      for (let y = 0; y < h; y += 20)
        for (let x = 0; x < w; x += 20) {
          g.fillStyle = `hsl(${(x + y * 3) % 360} 60% ${30 + ((x * y) % 40)}%)`
          g.fillRect(x, y, 20, 20)
        }
      const image = new Image()
      image.src = picture.toDataURL()
      await image.decode()
      const media = new Forma.Resources({} as never)
      media.images.set('photo', image)
      const painter = new Forma.Painter(media),
        d = Forma.blank('photo', w, h)
      const layer = (props: object) =>
        Forma.item('image', 'Photo', { source: 'photo', x: w / 2, y: h / 2, w, h, ...props })
      const line = (mode: string, y: number, softness = 0) => ({
        id: 'a' + y, mode, size: 60, softness, opacity: 0.8, color: '#ff2040',
        points: [{ x: 100, y }, { x: 700, y: y + 90 }, { x: 1100, y }],
      })
      const square = { lens: 0.1, zoom: 1.05 }
      const mask = {
        id: 'm', name: 'Mask', effect: 'Blur', shape: 'Ellipse', strength: 0.4, feather: 0.2,
        keys: [{ x: 0.5, y: 0.5, w: 0.5, h: 0.5, at: 0, angle: 10 }],
      }
      const scenes: Record<string, unknown[]> = {
        plain: [layer({})],
        graded: [layer({ grade: { contrast: 20, vignette: 60, sharpen: 30, grain: 30, split: 3 } })],
        blurred: [layer({ grade: { blur: 6, warmth: 20 } })],
        painted: [layer({ strokes: [line('paint', 300), line('erase', 420, 0.4), line('hide', 520, 0.3)] })],
        cloned: [layer({ strokes: [{ ...line('clone', 400), offsetX: 200, offsetY: -120 }] })],
        turned: [layer({ rotation: 20, scale: 0.7, flipX: true, grade: { saturation: 40, vignette: 50 } })],
        shadowed: [layer({ w: 500, h: 400, shadow: 20, shadowX: 15, shadowY: 12, opacity: 0.7 })],
        warped: [layer({ warp: square, windows: [mask] })],
        blended: [layer({}), layer({ blend: 'multiply', opacity: 0.6, rotation: 8 })],
        clipped: [
          layer({ w: 700, h: 500, radius: 60 }),
          layer({ clipBelow: true, blend: 'screen', grade: { mono: 100 } }),
        ],
        adjusted: [layer({}), Forma.item('adjust', 'Color', { x: w / 2, y: h / 2, w, h, opacity: 0.8,
          grade: { contrast: 30, vignette: 70 }, strokes: [line('hide', 450, 0.2)] })],
        softened: [layer({}), Forma.item('adjust', 'Soft', { x: w / 2, y: h / 2, w, h, grade: { blur: 8 } })],
        fringed: [layer({}), Forma.item('adjust', 'Fringe', { x: w / 2, y: h / 2, w, h,
          grade: { split: 12, sharpen: 80 } })],
        'fringed the other way': [layer({}), Forma.item('adjust', 'Fringe', { x: w / 2, y: h / 2, w, h,
          grade: { split: -12 } })],
      }
      const out: Record<string, number> = {}
      for (const [name, items] of Object.entries(scenes)) {
        const doc = { ...d, items } as typeof d
        const box = Forma.detailBox(doc, { x: 410.3, y: 300.7, w: 380, h: 260 }, 1)!
        const detail = Forma.renderDetail(painter, doc, box, 1, { soft: 0.3 })!
        const full = painter.render(doc)
        const a = detail.canvas.getContext('2d')!.getImageData(0, 0, box.w, box.h).data,
          b = full.getContext('2d')!.getImageData(box.x, box.y, box.w, box.h).data
        let off = 0
        for (let j = 0; j < a.length; j++) if (Math.abs(a[j] - b[j]) > 6) off++
        out[name] = off / a.length
      }
      return out
    })
    console.log('Close-up', views)
    for (const [name, off] of Object.entries(views)) assert.ok(off < 0.003, name + ' close-up differs · ' + off)
  }
  // A picture larger than one tile has no seams or flipped tiles.
  const seams = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 4400
    c.height = 4200
    const g = c.getContext('2d', { willReadFrequently: true })!
    const fill = g.createLinearGradient(0, 0, 4400, 4200)
    fill.addColorStop(0, '#000')
    fill.addColorStop(1, '#fff')
    g.fillStyle = fill
    g.fillRect(0, 0, 4400, 4200)
    const spots = [[5, 5], [4094, 20], [4097, 20], [20, 4094], [20, 4097], [4390, 4190], [4095, 4096]]
    const before = spots.map(([x, y]) => g.getImageData(x, y, 1, 1).data[0])
    Forma.applyGrade(c, { invert: 100 })
    return spots.map(([x, y], j) => g.getImageData(x, y, 1, 1).data[0] + before[j])
  })
  assert.ok(seams.every((v) => Math.abs(v - 255) <= 1), 'Tiles line up · ' + seams)
  // Losing it between two tiles must not apply the effect twice to the first.
  const twice = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 4200
    c.height = 50
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.fillStyle = '#204060'
    g.fillRect(0, 0, 4200, 50)
    const { gl } = Forma.graphicsCard()!,
      drawArrays = gl.drawArrays.bind(gl)
    let calls = 0
    gl.drawArrays = (...args) => {
      if (++calls === 2) gl.getExtension('WEBGL_lose_context')!.loseContext()
      drawArrays(...args)
    }
    Forma.applyGrade(c, { invert: 100 })
    return [calls, ...[10, 4190].flatMap((x) => Array.from(g.getImageData(x, 20, 1, 1).data))]
  })
  assert.deepEqual(twice, [2, 223, 191, 159, 255, 223, 191, 159, 255])
  // Losing the card in the middle of the work must not lose the picture.
  const survived = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 40
    const g = c.getContext('2d')!
    g.fillStyle = '#204060'
    g.fillRect(0, 0, 40, 40)
    Forma.graphicsCard()!.gl.getExtension('WEBGL_lose_context')!.loseContext()
    Forma.applyGrade(c, { invert: 100 })
    return Array.from(g.getImageData(20, 20, 1, 1).data)
  })
  assert.deepEqual(survived, [223, 191, 159, 255])
  console.log('Graphics card and processor pictures match')
} finally {
  await browser.close()
}
