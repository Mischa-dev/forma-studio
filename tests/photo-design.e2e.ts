import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, type Doc } from '../src/suite/model'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1340, height: 820 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(7500)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const menu = async (name: string) => {
  await click('File menu')
  await click(name)
}
const field = (name: string) => page.getByLabel(name, { exact: true }).first()
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await file.path())
}
async function archive() {
  await click('File menu')
  const bytes = await download('Download project')
  const d = JSON.parse(strFromU8(unzipSync(bytes)['project.json'])) as Doc
  return { d, bytes }
}
const input = page.locator('.suite>input[type=file]')
async function load(buffer: Buffer) {
  await input.setInputFiles({ name: 'Print.forma.zip', mimeType: 'application/zip', buffer })
  await page.locator('.s-title').filter({ hasText: 'Print test' }).waitFor({ state: 'attached' })
}
try {
  const d = blank('photo', 320, 180)
  d.name = 'Print test'
  const box = { x: 160, y: 90, w: 320, h: 180, shape: 'box' as const }
  d.items = [
    item('shape', 'Coral', { ...box, color: '#ef4466' }),
    item('shape', 'Ink', { ...box, color: '#102040' }),
    item('text', 'Caption', {
      x: 140,
      y: 52,
      w: 240,
      h: 60,
      font: 'Bodoni Moda Variable',
      weight: 700,
      size: 26,
      text: 'Spring',
    }),
  ]
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?photo&new')
  await click('Create project')
  await load(Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })))
  await menu('Linked components')
  await field('Component source').selectOption(d.items[2].id)
  await click('Make linked copy')
  await field('Edit text').fill('Summer')
  await field('Weight').fill('500')
  await field('Weight').press('Enter')
  await menu('Linked components')
  await page.getByRole('checkbox', { name: /Caption/ }).check()
  await click('Update selected (1)')
  const a = (await archive()).d
  assert.equal(a.items[2].component, a.items[3].component)
  assert.ok(a.items[2].component)
  assert.deepEqual(
    a.items.slice(2).map((i) => [i.text, i.weight]),
    [
      ['Spring', 500],
      ['Summer', 500],
    ],
  )
  await page.keyboard.press('Control+z')
  assert.equal((await archive()).d.items[2].weight, 700)
  await page.keyboard.press('Control+Shift+z')
  await menu('Artboards')
  await click('+ Canvas')
  await field('Artboard name').fill('Ink')
  await click('Duplicate board')
  await field('Artboard name').fill('Coral')
  const chosen = await field('Artboard layer').inputValue()
  await field('Offset X').fill('29')
  await click('Selection only')
  assert.equal(await field('Artboard layer').inputValue(), chosen)
  assert.equal(await field('Offset X').inputValue(), '0')
  await click('Use canvas order')
  await click('Customize layers')
  await field('Artboard layer').selectOption(d.items[0].id)
  await click('Raise')
  const dx = field('Offset X')
  await dx.selectText()
  await dx.pressSequentially('-12')
  assert.equal(await dx.inputValue(), '-12')
  await dx.fill('8')
  await page.locator('img[alt="Artboard preview"]').waitFor()
  await page.setViewportSize({ width: 360, height: 760 })
  assert.ok(await page.locator('.cr-pane').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  const files = unzipSync(await download('ZIP all'))
  assert.deepEqual(Object.keys(files), ['01-Ink.png', '02-Coral.png'])
  for (const [index, file] of Object.values(files).entries()) {
    const rgb = await page.evaluate(async (s) => {
      const i = new Image()
      i.src = 'data:image/png;base64,' + s
      await i.decode()
      const c = document.createElement('canvas')
      c.width = i.width
      c.height = i.height
      const g = c.getContext('2d')!
      g.drawImage(i, 0, 0)
      return [3, 30].map((x) => Array.from(g.getImageData(x, 160, 1, 1).data))
    }, Buffer.from(file).toString('base64'))
    assert.deepEqual(rgb, [[16, 32, 64, 255], index ? [239, 68, 102, 255] : [16, 32, 64, 255]])
  }
  await click('Apply artboards')
  await page.setViewportSize({ width: 1340, height: 820 })
  const saved = await archive()
  assert.equal(saved.d.artboards![1].stack![1].dx, 8)
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?photo&new')
  await click('Create project')
  await load(saved.bytes)
  const imported = (await archive()).d
  assert.deepEqual(imported.artboards, saved.d.artboards)
  assert.deepEqual(imported.items, saved.d.items)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · linked font updates, single Undo, exact independent PNG stack pixels, 360px and portable re-import.',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-760))
  throw e
} finally {
  await browser.close()
}
