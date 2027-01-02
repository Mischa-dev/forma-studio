import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// iPhone photos open in a browser that can't read them, upright and in their own colors.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const base = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
const phone = process.env.HEIC ? [process.env.HEIC] : []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => errors.push(e.message))
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await page.addInitScript(() => {
    const make = URL.createObjectURL
    const made: Blob[] = []
    Object.assign(window, { made })
    URL.createObjectURL = (b) => (b instanceof Blob && made.push(b), make(b))
  })
  const fixture = async (name: string, as = name, mimeType = 'image/heic') => ({
    name: as,
    mimeType,
    buffer: await readFile(new URL('fixtures/' + name, import.meta.url)),
  })
  const input = page.locator('.suite>input[type=file]')
  /** The last picture made, read back as Display P3. */
  const last = () =>
    page.evaluate(async () => {
      const blob = (window as unknown as { made: Blob[] }).made.filter((b) => b.type === 'image/jpeg').at(-1)!
      const image = await createImageBitmap(blob)
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d', { colorSpace: 'display-p3' })!
      ctx.drawImage(image, 0, 0)
      const corners = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].map(([x, y]) =>
        [...ctx.getImageData(image.width * x, image.height * y, 1, 1, { colorSpace: 'display-p3' }).data].slice(0, 3),
      )
      return { size: [image.width, image.height], corners }
    })
  const near = (a: number[][], b: number[][]) =>
    assert.ok(a.every((v, i) => v.every((n, j) => Math.abs(n - b[i][j]) < 14)), JSON.stringify(a))
  const layer = (name: string) => page.locator('.p-layers, .suite').getByText(name, { exact: false }).first()

  await page.goto(base + '/?photo&new')
  await page.getByRole('button', { name: 'Create project', exact: true }).first().click()
  assert.ok(!asked.some((u) => /heic/i.test(u)), 'the decoder loads only when needed')
  await input.setInputFiles(await fixture('phone.heic', 'IMG_0001.HEIC', ''))
  await layer('IMG_0001').waitFor({ timeout: 30000 })
  assert.ok(asked.some((u) => /heic/i.test(u)))
  const p = await last()
  assert.deepEqual(p.size, [240, 320])
  // In its own wide color: pure Display P3, which plain sRGB can't reach.
  near(p.corners, [[0, 0, 255], [255, 0, 0], [200, 200, 200], [0, 255, 0]])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '.png' })

  // Without a profile the same numbers mean sRGB.
  await input.setInputFiles(await fixture('plain.heic', 'Plain.heif'))
  await layer('Plain').waitFor({ timeout: 30000 })
  near((await last()).corners, [[234, 51, 35], [117, 251, 76], [0, 0, 245], [200, 200, 200]])

  // A damaged one explains itself and leaves the project alone.
  const whole = await fixture('plain.heic', 'Broken.heic')
  await input.setInputFiles({ ...whole, buffer: whole.buffer.subarray(0, 700) })
  await page.getByText('This HEIC photo is damaged or incomplete.').first().waitFor({ timeout: 15000 })

  // So does one that stopped downloading, which would otherwise open half blank.
  await page.getByText('This HEIC photo is damaged or incomplete.').first().waitFor({ state: 'hidden', timeout: 15000 })
  const tiled = await fixture('tiled.heic', 'Half.heic')
  await input.setInputFiles({ ...tiled, buffer: tiled.buffer.subarray(0, tiled.buffer.length * 0.6) })
  await page.getByText('This HEIC photo is damaged or incomplete.').first().waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.p-layers').getByText('Half').count(), 0)

  // Replace media shows the new photo before using it.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('replace media')
  await page.keyboard.press('Enter')
  await page.getByLabel('Replacement file', { exact: true }).setInputFiles(await fixture('phone.heic', 'New.heic'))
  const preview = page.locator('.lr-view').last()
  await preview.getByText('New.jpg', { exact: true }).waitFor()
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.lr-view img')].at(-1)?.naturalWidth === 240)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-replace.png' })
  await page.getByRole('button', { name: /^Replace (all uses|selection|source)$/ }).click()
  await page.getByText('Media replaced.').first().waitFor()

  // The media shelf keeps one too.
  await page.getByRole('button', { name: 'Media shelf', exact: true }).first().click()
  await page.getByLabel('Import shelf files', { exact: true }).setInputFiles(await fixture('tiled.heic', 'Shelf.heic'))
  await page.locator('.s-sample strong', { hasText: 'Shelf.jpg' }).waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-shelf.png' })

  for (const file of phone) {
    const t = Date.now()
    await input.setInputFiles(file)
    await layer(file.split('/').at(-1)!.replace(/\.\w+$/, '')).waitFor({ timeout: 60000 })
    console.log('real photo', Date.now() - t, 'ms', JSON.stringify(await last()))
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-real.png' })
  }
  assert.deepEqual(errors, [])
  console.log('PASS · iPhone photos open upright, in their own colors, on this device')
} finally {
  await browser.close()
}
