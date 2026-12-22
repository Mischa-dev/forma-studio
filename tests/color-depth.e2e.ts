import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import type { Grade, Warp } from '../src/suite/model'

// Pictures with 16 bits a color and wide color, drawn both ways and compared.
const bundle = await build({
  stdin: {
    contents: `
      export { applyGrade } from './src/suite/grade'
      export { distort } from './src/suite/warp'
      export { graphicsCard } from './src/suite/gpu'
      export { Painter } from './src/suite/render'
      export { Resources, canvas, draw, encode, sample } from './src/suite/media'
      export * from './src/suite/paper'
      export { writeLayers, readLayers } from './src/photo/psd'
      export { Files } from './src/suite/storage'
      export { proof, proofTable, inks } from './src/photo/print/print'
      export { readProfile } from './src/photo/print/icc'
      export { writePdf, writeTiff } from './src/photo/print/files'
      export { blank, item, docSchema } from './src/suite/model'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Forma',
  logLevel: 'error',
})
type Tools = typeof import('../src/suite/grade') &
  typeof import('../src/suite/warp') &
  typeof import('../src/suite/gpu') &
  typeof import('../src/suite/render') &
  typeof import('../src/suite/media') &
  typeof import('../src/suite/paper') &
  typeof import('../src/photo/psd') &
  typeof import('../src/suite/storage') &
  typeof import('../src/photo/print/print') &
  typeof import('../src/photo/print/icc') &
  typeof import('../src/photo/print/files') &
  typeof import('../src/suite/model')
declare const Forma: Tools
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
async function open(choice: string) {
  const page = await browser.newPage()
  page.on('console', (m) => m.type() === 'warning' && console.log(m.text()))
  await page.route('http://forma.test/', (r) => r.fulfill({ contentType: 'text/html', body: '<body>' }))
  await page.goto('http://forma.test/')
  await page.evaluate((v) => localStorage.setItem('forma-renderer', v), choice)
  await page.addScriptTag({ content: 'var __name = (f) => f' })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  return page
}
const grades: Record<string, Grade> = {
  light: {
    exposure: 0.6,
    brightness: 12,
    contrast: 25,
    highlights: -40,
    shadows: 35,
    whites: 20,
    blacks: -15,
  },
  color: { warmth: 30, tint: -20, saturation: 35, vibrance: 40, hue: 70 },
  curves: {
    curve: [
      [0, 0.1],
      [0.4, 0.6],
      [1, 0.9],
    ],
    blueCurve: [
      [0, 0.2],
      [1, 0.8],
    ],
  },
  wheels: { lowTone: [40, -10, 5], midTone: [0, 30, -5], highTone: [-25, 0, 8] },
  families: { hues: { red: [60, -40, 20], blue: [-50, 70, -20], green: [20, 20, 20] } },
  key: { key: '#20c040', tolerance: 25, softness: 40, spill: 60 },
  spatial: { sharpen: 60, split: 4, vignette: 70, grain: 60 },
}
const warps: Record<string, Warp> = {
  lens: { lens: 0.2, zoom: 1.2 },
  plane: {
    corners: [
      [0.1, 0.1],
      [0.9, 0],
      [1, 0.95],
      [0, 1],
    ],
  },
}
try {
  const card = await open('any'),
    processor = await open('processor')
  const run = ({
    grades,
    warps,
    space,
  }: {
    grades: typeof grades
    warps: typeof warps
    space: 'srgb' | 'display-p3'
  }) => {
    const { canvas, draw, setPaper, readDeep, writeDeep } = Forma
    setPaper({ deep: true, space })
    const w = 120,
      h = 90
    const picture = () => {
      const c = canvas(w, h),
        data = new Float32Array(w * h * 4)
      for (let y = 0, j = 0; y < h; y++)
        for (let x = 0; x < w; x++, j += 4)
          data.set([(x * 255) / w, (y * 255) / h, 127 + 127 * Math.sin((x + y) / 9), y > 70 ? 170 : 255], j)
      writeDeep(draw(c, true), { data, width: w, height: h })
      return c
    }
    const out: Record<string, number[]> = {}
    for (const [name, g] of Object.entries(grades)) {
      const c = picture()
      Forma.applyGrade(c, g)
      out[name] = Array.from(readDeep(draw(c), 0, 0, w, h).data)
    }
    for (const [name, g] of Object.entries(warps)) {
      const c = picture()
      Forma.distort(c, g)
      out['warp ' + name] = Array.from(readDeep(draw(c), 0, 0, w, h).data)
    }
    // Prove that the shader really did the work.
    const { gl } = Forma.graphicsCard() || {}
    let calls = 0
    if (gl) {
      const was = gl.drawArrays.bind(gl)
      gl.drawArrays = (...a) => (calls++, was(...a))
      Forma.applyGrade(picture(), grades.light)
    }
    return { out, card: calls === 1 }
  }
  for (const space of ['srgb', 'display-p3'] as const) {
    const a = await card.evaluate(run, { grades, warps, space }),
      b = await processor.evaluate(run, { grades, warps, space })
    assert.deepEqual([a.card, b.card], [true, false])
    for (const name of Object.keys(a.out)) {
      let worst = 0,
        sum = 0
      const p = a.out[name],
        q = b.out[name]
      for (let j = 0; j < p.length; j++) {
        const d = j % 4 === 3 ? Math.abs(p[j] - q[j]) : Math.abs(p[j] * p[j | 3] - q[j] * q[j | 3]) / 255
        worst = Math.max(worst, d)
        sum += d
      }
      console.log(space, name, worst.toFixed(3), (sum / p.length).toFixed(4))
      assert.ok(sum / p.length < 0.05, name + ' differs')
    }
  }
  const result = await processor.evaluate(async () => {
    const {
      Painter,
      Resources,
      blank,
      item,
      docSchema,
      paperOf,
      setPaper,
      draw,
      canvas,
      encode,
      readDeep,
      sample,
      vivid,
      nearest,
      isWide,
    } = Forma
    const media = new Resources({} as never)
    const c = canvas(400, 300),
      g = draw(c)
    for (let n = 0; n < 48; n++) {
      g.fillStyle = 'hsl(' + n * 7.5 + ' 90% ' + (25 + (n % 6) * 10) + '%)'
      g.fillRect((n % 8) * 50, Math.floor(n / 8) * 50, 50, 50)
    }
    const img = new Image()
    img.src = c.toDataURL()
    await img.decode()
    media.images.set('photo', img)
    const place = { x: 200, y: 150, w: 400, h: 300 }
    const items = [
      item('image', 'Photo', { ...place, source: 'photo', warp: { lens: 0.05 } }),
      item('shape', 'Glow', {
        x: 120,
        y: 120,
        w: 120,
        h: 90,
        color: '#ff3300',
        shadow: 12,
        shadowY: 6,
        effects: { outline: { color: '#00ff66', opacity: 1, size: 5, position: 'Outside' }, fill: 1 },
      }),
      item('text', 'Words', { x: 260, y: 220, w: 220, h: 60, text: 'Color', size: 48, color: '#0055ff' }),
    ]
    const doc = { ...blank('photo', 400, 300), background: '#ffcc00', items }
    const painter = new Painter(media)
    const eight = (depth?: 16, gamut?: 'display-p3') => {
      const d = { ...doc, depth, gamut }
      setPaper(paperOf(d))
      const out = painter.render(d)
      setPaper()
      const flat = canvas(400, 300)
      draw(flat).drawImage(out, 0, 0)
      return draw(flat).getImageData(0, 0, 400, 300).data
    }
    const usual = eight(),
      off = (p: Uint8ClampedArray) => {
        let sum = 0
        for (let k = 0; k < p.length; k++) sum += Math.abs(p[k] - usual[k])
        return sum / p.length
      }
    const same = [off(eight(16)), off(eight(16, 'display-p3')), off(eight())]

    // A faint gradient, made much stronger.
    const levels = (depth?: 16) => {
      setPaper(paperOf({ depth }))
      const ramp = item('shape', 'Ramp', {
        x: 1000,
        y: 10,
        w: 2000,
        h: 20,
        shape: 'gradient',
        gradientAngle: 0,
        colors: ['#707070', '#909090'],
        grade: { contrast: 100 },
      })
      const out = painter.render({ ...blank('photo', 2000, 20), depth, items: [ramp] })
      const row = readDeep(draw(out), 0, 10, 2000, 1).data
      setPaper()
      return new Set(Array.from(row).filter((_, j) => j % 4 === 0)).size
    }
    const steps = [levels(), levels(16)]

    const red = vivid('#ff0000')
    const d = docSchema.parse({ ...blank('photo', 40, 40), background: red, depth: 16, gamut: 'display-p3' })
    setPaper(paperOf(d))
    const wide = painter.render(d),
      picked = sample(wide, 5, 5),
      file = new Uint8Array(await (await encode(wide)).arrayBuffer())
    const reused = painter.render({ ...d, gamut: undefined }, { target: wide }) === wide
    setPaper()
    const other = painter.render({ ...d, gamut: undefined, depth: undefined }, { target: wide })
    return {
      same,
      steps,
      red,
      picked,
      near: nearest(red),
      wide: isWide(red),
      grey: vivid('#808080'),
      bits: file[24],
      reused,
      replaced: other !== wide,
      dull: Array.from(draw(other).getImageData(5, 5, 1, 1).data),
    }
  })
  console.log(result)
  assert.ok(
    result.same.every((v) => v < 0.6),
    'Changing the depth must not change how a picture looks',
  )
  assert.equal(result.same[2], 0, 'The usual depth is exactly as before')
  assert.ok(result.steps[1] > 4 * result.steps[0], 'Strong edits stay smooth')
  assert.equal(result.red, 'color(display-p3 1 0 0)')
  assert.equal(result.picked, result.red)
  assert.equal(result.near, '#ff0000')
  assert.equal(result.grey, '#808080')
  assert.equal(result.bits, 16)
  assert.ok(result.replaced)
  assert.deepEqual(result.dull, [255, 0, 0, 255])

  // Photoshop files keep the depth, the wide color and the picture.
  const psd = await processor.evaluate(async () => {
    const {
      Painter,
      Resources,
      Files,
      blank,
      item,
      docSchema,
      paperOf,
      setPaper,
      draw,
      vivid,
      readDeep,
      writeLayers,
      readLayers,
    } = Forma
    const media = new Resources(new Files('test'))
    const d = docSchema.parse({
      ...blank('photo', 300, 200),
      depth: 16,
      gamut: 'display-p3',
      background: 'transparent',
      items: [
        item('shape', 'Ramp', {
          x: 150,
          y: 50,
          w: 280,
          h: 60,
          shape: 'gradient',
          gradientAngle: 0,
          colors: ['#707070', '#808080'],
        }),
        item('text', 'Words', {
          x: 150,
          y: 140,
          w: 220,
          h: 60,
          text: 'Color',
          size: 48,
          color: vivid('#00ff00'),
        }),
      ],
    })
    setPaper(paperOf(d))
    const painter = new Painter(media),
      first = readDeep(draw(painter.render(d)), 0, 0, 300, 200).data
    const file = new File([await writeLayers(d, painter)], 'Deep.psd')
    const head = new DataView(await file.slice(0, 26).arrayBuffer())
    setPaper()
    const { doc } = await readLayers(file, media)
    setPaper(paperOf(doc))
    const again = readDeep(draw(new Painter(media).render(doc)), 0, 0, 300, 200).data
    setPaper()
    let worst = 0
    for (let k = 0; k < first.length; k++)
      worst = Math.max(worst, Math.abs(first[k] * first[k | 3] - again[k] * again[k | 3]) / 255)
    return {
      bits: head.getUint16(22),
      depth: doc.depth,
      gamut: doc.gamut,
      worst,
      color: doc.items.at(-1)!.color,
      kinds: doc.items.map((i) => i.type),
      levels: new Set(Array.from(again.slice(300 * 50 * 4, 300 * 51 * 4)).filter((_, j) => j % 4 === 0)).size,
    }
  })
  console.log('Photoshop', psd)
  assert.equal(psd.bits, 16)
  assert.deepEqual([psd.depth, psd.gamut], [16, 'display-p3'])
  assert.deepEqual(psd.kinds, ['image', 'text'])
  assert.equal(psd.color, 'color(display-p3 0 1 0)')
  assert.ok(psd.levels > 100)
  assert.ok(psd.worst < 1)

  // The print preview is the same on the card and the processor, and matches the inks in the file.
  const icc = (await readFile('public/print/SWOP2006_Coated3v2.icc')).toString('base64')
  const print = async (code: string) => {
    const { readProfile, proofTable, proof, inks, writePdf, writeTiff, canvas, draw, setPaper } = Forma
    setPaper()
    const bytes = Uint8Array.from(atob(code), (c) => c.charCodeAt(0)),
      p = readProfile(bytes),
      setup = { profile: 'swop', intent: 'relative' } as const
    const c = canvas(240, 120),
      g = draw(c)
    for (let x = 0; x < 240; x += 10)
      for (let y = 0; y < 100; y += 10) {
        g.fillStyle = 'hsl(' + x * 1.5 + ' ' + y + '% ' + (20 + y * 0.6) + '%)'
        g.fillRect(x, y, 10, 10)
      }
    const shown = proof(c, proofTable(p, setup, 'srgb', false)),
      mix = await inks(c, p, setup)
    const text = async (b: Blob) => {
      let s = ''
      for (const v of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(v)
      return btoa(s)
    }
    const file = { inks: mix, width: 240, height: 120, dpi: 300, profile: bytes, profileName: p.name }
    return {
      shown: Array.from(draw(shown).getImageData(0, 0, 240, 120).data),
      bare: Array.from(mix.slice(-4)),
      full: Math.max(...mix),
      pdf: await text(await writePdf(file)),
      tiff: await text(await writeTiff(file)),
    }
  }
  const a = await card.evaluate(print, icc),
    b = await processor.evaluate(print, icc)
  const off = a.shown.reduce((n, v, k) => Math.max(n, Math.abs(v - b.shown[k])), 0)
  console.log('Print preview differs by', off, 'at most')
  assert.ok(off <= 2)
  assert.deepEqual(b.bare, [0, 0, 0, 0])
  assert.ok(b.full > 200)
  if (process.env.TEST_SHOTS) {
    await writeFile('/tmp/print.pdf', Buffer.from(b.pdf, 'base64'))
    await writeFile('/tmp/print.tif', Buffer.from(b.tiff, 'base64'))
    await writeFile('/tmp/print.json', JSON.stringify(b.shown))
  }
  console.log(
    'PASS · 16-bit and wide color match on the card and the processor, and old pictures stay the same.',
  )
} finally {
  await browser.close()
}
