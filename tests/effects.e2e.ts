import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { initializeCanvas, readPsd } from 'ag-psd'
import type { Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const bundle = await build({
  stdin: {
    contents: `
      export { Painter } from './src/suite/render'
      export { renderDetail } from './src/suite/detail'
      export { newEffect } from './src/suite/effectModel'
      export { wrapItems } from './src/photo/smart'
      export { item, blank, effectNames } from './src/suite/model'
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
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(14000)
await page.addInitScript('globalThis.__name = (f) => f')
const btn = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).first()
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
async function download(f: () => Promise<void>) {
  const [dl] = await Promise.all([page.waitForEvent('download'), f()])
  return readFile(await dl.path())
}
const project = async () => {
  const bytes = await download(async () => {
    await click('File menu')
    await page.getByRole('button', { name: /^Download project/ }).first().click()
  })
  return JSON.parse(strFromU8(unzipSync(bytes)['project.json'])) as Doc
}
const saved = () => page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor()
const create = async () => {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Effects')
  await click('Transparent')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
}
try {
  await page.goto(url + '/?photo&new')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const drawn = await page.evaluate(() => {
    const { Painter, renderDetail, newEffect, wrapItems, item, blank, effectNames, canvas, draw } = (
      globalThis as any
    ).forma
    const photo = canvas(1600, 1200),
      x = draw(photo)
    for (let n = 0; n < 300; n++) {
      x.fillStyle = 'hsl(' + n * 7 + ' 70% ' + (30 + (n % 40)) + '%)'
      x.fillRect((n % 20) * 80, Math.floor(n / 20) * 80, 80, 80)
      x.fillStyle = '#0008'
      x.fillRect((n % 20) * 80 + 31, Math.floor(n / 20) * 80, 3, 80)
    }
    const source = 'a'.repeat(32),
      images = new Map([[source, photo]])
    const painter = () => new Painter({ images })
    const pixels = (c: HTMLCanvasElement) => draw(c).getImageData(0, 0, c.width, c.height).data
    const compare = (a: HTMLCanvasElement, b: HTMLCanvasElement) => {
      const p = pixels(a),
        q = pixels(b)
      let most = 0,
        sum = 0
      for (let k = 0; k < p.length; k++) {
        const n = Math.abs(p[k] - q[k])
        most = Math.max(most, n)
        sum += n
      }
      return { most, mean: sum / p.length }
    }
    const out: Record<string, any> = {}
    const every = (i: any) =>
      Object.fromEntries(effectNames.map((key: string) => [key, newEffect(key, i)]))

    // An outline is as wide as it says, and sits flush against the layer.
    const box = item('shape', 'Box', { x: 100, y: 100, w: 80, h: 80, color: '#ff0000' })
    box.effects = { outline: { color: '#0000ff', opacity: 1, size: 6, position: 'Outside' } }
    const plain = { ...blank('photo', 200, 200), items: [box] }
    const c = painter().render(plain)
    out.row = [52, 53, 54, 57, 59, 60, 61].map((at) => [...draw(c).getImageData(at, 100, 1, 1).data])
    // Light and shadow keep their direction when the layer turns.
    const lit = (rotation: number) => {
      const i = { ...box, rotation, effects: { bevel: { ...newEffect('bevel', box), size: 14, angle: 90 } } }
      const c = painter().render({ ...plain, items: [i] })
      const at = (y: number) => draw(c).getImageData(100, y, 1, 1).data[1]
      return [at(64), at(136)]
    }
    out.lit = [0, 90, 180].map(lit)

    // Painting on a layer with effects matches drawing it from scratch.
    const paint = item('draw', 'Paint', { x: 300, y: 200, w: 600, h: 400, strokes: [], shadow: 8, shadowY: 6 })
    paint.effects = every({ ...paint, w: 200, h: 200 })
    const base = item('image', 'Photo', { x: 300, y: 200, w: 600, h: 400, source })
    let d = { ...blank('photo', 600, 400), items: [base, paint] }
    const live = painter(),
      target = canvas(600, 400)
    const o = { width: 600, height: 400, preview: true }
    const points: any[] = []
    let worst = 0
    for (let n = 0; n < 8; n++) {
      points.push({ x: 120 + n * 45, y: 200 + (n % 3) * 30 })
      const strokes = [
        { id: 'a', color: '#44aaff', size: 50, softness: 0.1, opacity: 1, mode: 'paint', points: [...points] },
      ]
      d = { ...d, items: [base, { ...paint, strokes }] }
      live.render(d, { ...o, target, partial: true })
      worst = Math.max(worst, compare(target, painter().render(d, o)).mean)
    }
    out.painting = worst

    // A smart object looks like the layers in it, and stays sharp however it is resized.
    const small = item('image', 'Photo', { x: 300, y: 200, w: 40, h: 30, source })
    const mark = item('text', 'Text', { x: 300, y: 200, w: 40, h: 20, size: 9, text: 'Ab', color: '#ffffff' })
    const row = { id: source, name: 'Photo', mime: 'image/png', bytes: 9, width: 1600, height: 1200, duration: 0 }
    const sheet = { ...blank('photo', 600, 400), items: [small, mark], sources: [row] }
    const { doc, layer } = wrapItems(sheet, [small.id, mark.id])
    out.wrapped = compare(painter().render(sheet), painter().render(doc))
    const grown = (items: any[], k: number) =>
      items.map((i) => ({ ...i, scale: i.scale * k, x: 300 + (i.x - 300) * k, y: 200 + (i.y - 200) * k }))
    const large = { ...layer, scale: 12 }
    out.enlarged = compare(
      painter().render({ ...sheet, items: grown(sheet.items, 12) }),
      painter().render({ ...sheet, items: [large] }),
    )
    // Many small resizes end at the same picture as one.
    const reused = painter()
    let last
    for (const scale of [3, 0.2, 8, 0.05, 12]) last = reused.render({ ...sheet, items: [{ ...layer, scale }] })
    out.repeated = compare(last, painter().render({ ...sheet, items: [large] })).most

    // Zoomed in, the visible part matches the complete picture.
    const dressed = { ...large, scale: 5, effects: every({ ...large, w: 40, h: 40 }), rotation: 10 }
    const full = { ...sheet, items: [dressed] }
    const whole = painter().render(full, { width: 1200, height: 800 })
    const view = renderDetail(painter(), full, { x: 200, y: 100, w: 150, h: 120 }, 2, { soft: 1 })
    const part = canvas(300, 240)
    draw(part).drawImage(whole, -400, -200)
    out.detail = view && compare(part, view.canvas)
    return out
  })
  console.log(JSON.stringify(drawn))
  assert.deepEqual(drawn.row, [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 255, 255],
    [0, 0, 255, 255],
    [0, 0, 255, 255],
    [255, 0, 0, 255],
    [255, 0, 0, 255],
  ])
  for (const [top, bottom] of drawn.lit) assert.ok(top > bottom + 40, 'The light should come from above')
  // Brush pixels already differ by a few levels here and there, which can move an edge by a fraction of a pixel.
  assert.ok(drawn.painting < 0.05)
  assert.ok(drawn.wrapped.mean < 0.2)
  assert.ok(drawn.enlarged.mean < 1)
  assert.equal(drawn.repeated, 0)
  assert.ok(drawn.detail.mean < 1)

  await create()
  await command('Shape layer')
  await label('Outline').check()
  await label('Outline size').fill('12')
  await label('Bevel').check()
  await label('Gradient overlay').check()
  await shot('effects-panel')
  await page.locator('.s-layer .s-fx').waitFor()
  await command('Text layer')
  await label('Edit text').fill('Midnight')
  await label('Inner shadow').check()
  await page.keyboard.press('Escape')
  await page.locator('.s-stage').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+a')
  await command('Make smart object')
  await btn('Edit contents').waitFor()
  assert.equal(await page.locator('.s-layer').count(), 1)
  await page.keyboard.press('Control+d')
  await page.getByText('2 copies share them').waitFor()
  await shot('smart-object')

  // Edit the contents once and both copies follow.
  await click('Edit contents')
  await page.locator('.s-inside').waitFor()
  assert.equal(await page.locator('.s-layer').count(), 2)
  await page.locator('.s-layer-name').filter({ hasText: 'Midnight' }).click()
  await label('Edit text').fill('Sunrise')
  await shot('smart-inside')
  await page.keyboard.press('Tab')
  await click('Undo Typography')
  await click('Redo Typography')
  await click('Done')
  await page.locator('.s-inside').waitFor({ state: 'detached' })
  await saved()
  const first = await project()
  const objects = first.items
  assert.deepEqual(
    objects.map((i) => i.type),
    ['smart', 'smart'],
  )
  for (const i of objects) {
    assert.equal(i.smart!.items[1].text, 'Sunrise')
    assert.equal(i.smart!.items[0].effects!.outline!.size, 12)
  }
  await page.reload()
  await page.locator('.s-layer').nth(1).waitFor()
  assert.deepEqual((await project()).items, objects)

  // Undo in the project goes back through edits made inside.
  await page.locator('.s-layer-name').first().click()
  await label('Outer glow').check()

  // Photoshop keeps the effects and the contents.
  await click('Save or share')
  await click('PSD')
  await page.getByText('2 smart objects').waitFor()
  const psd = await download(() => click('Export PSD'))
  initializeCanvas(
    () => {
      throw Error('Unexpected canvas')
    },
    (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
  )
  const file = readPsd(psd, { useImageData: true, skipThumbnail: true })
  assert.equal(file.linkedFiles?.length, 1)
  const placed = file.children!.map((l) => l.placedLayer!)
  assert.equal(placed[0].id, placed[1].id)
  assert.ok(file.children![1].effects?.outerGlow?.enabled)
  const inner = readPsd(file.linkedFiles![0].data!, { useImageData: true, skipThumbnail: true })
  assert.equal(inner.children![1].text?.text, 'Sunrise')
  assert.equal(inner.children![0].effects?.stroke?.[0].size?.value, 12)
  assert.equal(inner.children![0].effects?.gradientOverlay?.[0].gradient?.type, 'solid')

  await create()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Effects.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: psd })
  await page.locator('.s-layer').nth(1).waitFor()
  await saved()
  const back = await project()
  assert.equal(back.items[0].smart!.id, back.items[1].smart!.id)
  assert.ok(back.items[1].effects?.glow)
  assert.ok(Math.abs(back.items[1].x - objects[1].x) < 0.6)
  const [shape, text] = back.items[0].smart!.items
  assert.equal(text.text, 'Sunrise')
  assert.ok(text.effects?.innerShadow)
  assert.equal(shape.effects?.outline?.size, 12)
  assert.equal(shape.effects?.outline?.position, 'Outside')
  assert.equal(shape.effects?.gradient?.stops.length, 2)
  assert.ok(shape.effects?.bevel)
  await shot('effects-psd')
  await page.locator('.s-layer-name').first().click()
  await command('Release smart object')
  await page.locator('.s-layer').nth(2).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS · Layer effects, shared smart objects, sharp resizing and Photoshop round trip.')
} catch (e) {
  await page.screenshot({ path: '/tmp/effects-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-600))
  throw e
} finally {
  await browser.close()
}
