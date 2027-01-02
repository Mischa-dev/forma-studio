import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import type { Doc, Item } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const bundle = await build({
  stdin: {
    contents: `
      export { Painter } from './src/suite/render'
      export { item, blank } from './src/suite/model'
      export { withPath, pathOf } from './src/suite/groups'
      export { layoutText } from './src/suite/textLayout'
      export { textInside, bendText, bends, ellipse } from './src/vector/shapes'
      export { writeLayers, readLayers } from './src/photo/psd'
      export { canvas, draw, Resources, fontFor } from './src/suite/media'
      export { Files } from './src/suite/storage'`,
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
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(14000)
await page.addInitScript('globalThis.__name = (f) => f')
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const command = async (name: string) => {
  await page.keyboard.press('Control+k')
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}
async function project() {
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await click('File menu')
      await page
        .getByRole('button', { name: /^Download project/ })
        .first()
        .click()
    })(),
  ])
  return JSON.parse(strFromU8(unzipSync(await readFile(await dl.path()))['project.json'])) as Doc
}
try {
  await page.goto(url + '/?photo&new')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const drawn = await page.evaluate(async () => {
    const {
      Painter,
      item,
      blank,
      withPath,
      pathOf,
      textInside,
      bendText,
      bends,
      ellipse,
      writeLayers,
      readLayers,
      draw,
      Resources,
      Files,
    } = (globalThis as any).forma
    for (const weight of [400, 700, 900])
      for (const style of ['', 'italic '])
        await document.fonts.load(style + weight + ' 40px "Inter Variable"').catch(() => [])
    await document.fonts.load('700 40px "Space Grotesk Variable"')
    await document.fonts.load('400 40px Anton')
    const paint = (items: Item[], w = 900, h = 600) =>
      new Painter({ images: new Map() }).render({ ...blank('photo', w, h), background: '#101216', items })
    const difference = (a: HTMLCanvasElement, b: HTMLCanvasElement) => {
      const p = draw(a).getImageData(0, 0, a.width, a.height).data,
        q = draw(b).getImageData(0, 0, b.width, b.height).data
      let most = 0,
        sum = 0
      for (let k = 0; k < p.length; k++) {
        most = Math.max(most, Math.abs(p[k] - q[k]))
        sum += Math.abs(p[k] - q[k])
      }
      return { most, mean: sum / p.length }
    }
    const words = 'Midnight picnic on the hill\n\nBring a blanket and a long book, unbelievably'
    const same = []
    for (const w of [420, 440])
      for (const align of ['left', 'center', 'right'])
        for (const more of [
          {},
          { underline: true, tracking: 3 },
          { outline: 4, textBox: '#334455', radius: 20 },
        ]) {
          const i = item('text', 'T', {
            x: 450,
            y: 300,
            w,
            h: 380,
            text: words,
            size: 44,
            align,
            color: '#ffcc88',
            ...more,
          })
          // One look, but laid out by the code for many.
          const forced = { ...i, styles: [{ from: 0, to: 8, color: '#ffcc88' }] }
          same.push(difference(paint([i]), paint([forced])))
        }

    // Mixed text and nested groups survive a Photoshop file.
    const mixed = item('text', 'Mixed', {
      x: 300,
      y: 220,
      w: 460,
      h: 300,
      rotation: 8,
      size: 40,
      align: 'left',
      color: '#ffffff',
      leading: 1.2,
      text: 'Summer NIGHT market opens at nine tonight',
      styles: [
        { from: 7, to: 12, size: 72, font: 'Anton', color: '#ff5533' },
        { from: 13, to: 19, italic: true, weight: 700 },
        { from: 29, to: 33, underline: true, color: '#55ddaa', tracking: 4 },
      ],
    })
    const g = (name: string) => ({ id: name.toLowerCase(), name })
    const box = (name: string, x: number, path: any[]) =>
      withPath(item('shape', name, { x, y: 500, w: 60, h: 60, color: '#4477ff' }), path)
    const items = [
      box('Floor', 80, []),
      box('Left eye', 200, [g('Face'), g('Eyes')]),
      box('Right eye', 280, [g('Face'), g('Eyes')]),
      withPath(mixed, [g('Face')]),
      box('Hat', 440, [g('Face'), g('Clothes'), g('Hat')]),
      box('Sky', 600, []),
    ]
    const doc = { ...blank('photo', 900, 600), items }
    const resources = new Resources(new Files('test'))
    const painter = new Painter(resources)
    const file = new File([await writeLayers(doc, painter, true)], 'Test.psd')
    const { doc: back } = await readLayers(file, resources)
    const again = new Painter(resources).render(back)
    const first = new Painter(resources).render(doc)

    // Everything on one sheet, to look at.
    const circle = item('path', 'Circle', {
      x: 720,
      y: 150,
      w: 240,
      h: 240,
      color: '#ffcc44',
      contours: [ellipse(0, 0, 240, 240)],
    })
    const inside = {
      ...textInside(circle, '#221100'),
      text: 'Text can fill any closed shape, and each line finds the room it has',
    }
    const sheet = [circle, inside, mixed]
    bends.forEach((b: string, n: number) => {
      const i = item('text', b, {
        x: 130 + n * 215,
        y: 500,
        w: 200,
        h: 60,
        text: b + ' this text',
        size: 26,
        color: '#99ddff',
        styles: [{ from: 0, to: b.length, color: '#ff88aa', weight: 800 }],
      })
      sheet.push({ ...i, ...bendText(i, b, 190) })
    })
    return {
      same,
      paths: back.items.map((i: Item) =>
        [i.name, ...pathOf(i).map((g: { name: string }) => g.name)].join(' < '),
      ),
      text: back.items.find((i: Item) => i.type === 'text'),
      psd: difference(first, again),
      before: first.toDataURL(),
      after: again.toDataURL(),
      sheet: paint(sheet).toDataURL(),
    }
  })
  if (process.env.TEST_SHOTS) {
    const { writeFile } = await import('node:fs/promises')
    for (const name of ['before', 'after', 'sheet'] as const)
      await writeFile('/tmp/text-' + name + '.png', Buffer.from(drawn[name].split(',')[1], 'base64'))
  }
  console.log('Same look, two ways', drawn.same)
  console.log('Photoshop round trip', drawn.psd, drawn.paths)
  assert.ok(
    drawn.same.every((d) => d.mean < 0.05),
    'Text with one look must not move',
  )
  assert.deepEqual(drawn.paths, [
    'Floor',
    'Left eye < Face < Eyes',
    'Right eye < Face < Eyes',
    'Mixed < Face',
    'Hat < Face < Clothes < Hat',
    'Sky',
  ])
  assert.equal(drawn.text?.styles?.length, 3)
  assert.ok(drawn.psd.mean < 0.6, 'Text comes back where it was')

  // The same through the interface.
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Letters')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await page.keyboard.press('t')
  await page.mouse.click(500, 450)
  const field = label('Edit text')
  await field.fill('Hello bright world')
  await field.press('Control+Home')
  for (let n = 0; n < 6; n++) await field.press('ArrowRight')
  for (let n = 0; n < 6; n++) await field.press('Shift+ArrowRight')
  await page.getByText('Styling “bright”').waitFor()
  await label('Font size').fill('150')
  await label('Font size').press('Enter')
  await click('Italic')
  await shot('letters')
  const one = (await project()).items[0]
  assert.deepEqual(one.styles, [{ from: 6, to: 12, size: 150, italic: true }])
  await click('Style all')
  await click('Bold')
  await click('Arch')
  const bent = (await project()).items[0]
  assert.equal(bent.weight, 400, 'New text starts bold')
  assert.ok(bent.lettering && bent.contours && bent.styles)
  await shot('letters-bent')
  await click('Make all the same')
  assert.equal((await project()).items[0].styles, undefined)
  await page.keyboard.press('Escape')
  await page.keyboard.press('u')
  await page.mouse.move(620, 520)
  await page.mouse.down()
  await page.mouse.move(860, 800, { steps: 5 })
  await page.mouse.up()
  await command('Text inside shape')
  await label('Edit text').fill('These words fill the shape and stay inside its edges')
  await shot('letters-inside')
  const filled = (await project()).items.at(-1)!
  assert.ok(filled.inside && filled.contours?.[0].closed)
  assert.deepEqual(errors, [])
  console.log('PASS · Mixed styles, bent text, text in shapes, nested groups and their Photoshop round trip.')
} catch (e) {
  await page.screenshot({ path: '/tmp/photo-text-fail.png' })
  throw e
} finally {
  await browser.close()
}
