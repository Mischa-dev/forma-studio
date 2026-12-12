import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const page = await browser.newPage({ viewport: { width: 1366, height: 805 }, hasTouch: true })
page.setDefaultTimeout(10000)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const resize = async (width: number, height: number) => {
  await page.setViewportSize({ width, height })
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  )
}
const inspect = () =>
  page.getByLabel('Board overview').evaluate((el) => {
    const board = Array.from(el.querySelectorAll('rect')).map((r) => r.getBBox())
    const view = board.pop()!
    return {
      x: view.x + view.width / 2,
      y: view.y + view.height / 2,
      count: board.length,
      cropped: board.filter(
        (q) =>
          q.x < view.x - 1 ||
          q.y < view.y - 1 ||
          q.x + q.width > view.x + view.width + 1 ||
          q.y + q.height > view.y + view.height + 1,
      ).length,
      zoom: document.querySelector('.s-zoomer [aria-label="Zoom level"]')?.textContent,
    }
  })
try {
  await page.goto(url + '/?board')
  await button('Show minimap').click()
  await button('Fit view').click()
  const initial = await inspect()
  assert.ok(initial.count > 0)
  assert.equal(initial.cropped, 0)
  for (const [w, h] of [
    [390, 844],
    [667, 375],
    [320, 568],
    [1280, 720],
  ]) {
    await resize(w, h)
    const m = await inspect()
    assert.equal(m.cropped, 0, `Fit view cropped ${m.cropped}/${m.count} objects at ${w} × ${h}`)
    assert.ok(Math.abs(m.x - initial.x) < 0.01)
    assert.ok(Math.abs(m.y - initial.y) < 0.01)
  }
  await button('Zoom in').click()
  const map = page.getByLabel('Board overview')
  const box = (await map.boundingBox())!
  await map.click({ position: { x: box.width * 0.7, y: box.height * 0.4 } })
  const custom = await inspect()
  assert.ok(custom.zoom && custom.zoom !== initial.zoom)
  assert.ok(Math.abs(custom.x - initial.x) > 1)
  // A custom view is not Fit. Keep the artist's chosen point in the middle
  // even if the bounds of the visible part of the workspace change.
  for (const [w, h] of [
    [390, 844],
    [667, 375],
    [320, 568],
    [1280, 720],
  ]) {
    await resize(w, h)
    const m = await inspect()
    assert.equal(m.zoom, custom.zoom)
    assert.ok(Math.abs(m.x - custom.x) < 0.01)
    assert.ok(Math.abs(m.y - custom.y) < 0.01)
  }
  await button('Fit view').click()
  await resize(375, 667)
  assert.equal((await inspect()).cropped, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Rotating a fitted board keeps every item visible; custom zoom and minimap focus survive.',
  )
} finally {
  await browser.close()
}
