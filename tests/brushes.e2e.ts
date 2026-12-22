import { chromium, type CDPSession, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'

// Draws with a pen, fingers and a mouse in the real editor.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const context = await browser.newContext({ viewport: { width: 1330, height: 900 }, hasTouch: true })
const errors: string[] = []
const shot = async (page: Page, name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
async function open() {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.goto(url + '/?photo&new')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page.locator('.s-stage').waitFor()
  await page.keyboard.press('b')
  const box = (await page.locator('.s-stage').boundingBox())!
  return { page, cdp: await context.newCDPSession(page), x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first()
async function read(page: Page) {
  await button(page, 'File menu').click()
  const [dl] = await Promise.all([page.waitForEvent('download'), button(page, 'Download project').click()])
  return JSON.parse(strFromU8(unzipSync(await readFile(await dl.path()))['project.json'])) as Doc
}
const strokes = async (page: Page) => (await read(page)).items.flatMap((i) => i.strokes || [])
type Sample = { x: number; y: number; force?: number; tiltX?: number }
async function pen(cdp: CDPSession, list: Sample[], button: 'left' | 'right' = 'left') {
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', q: Sample) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      ...q,
      button,
      buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2,
      clickCount: 1,
      pointerType: 'pen',
    })
  await send('mousePressed', list[0])
  for (const q of list.slice(1)) await send('mouseMoved', q)
  await send('mouseReleased', list.at(-1)!)
}
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })

try {
  {
    const { page, cdp, x, y } = await open()
    // Fingers first, before Forma has seen a pen.
    await touch(cdp, 'touchStart', [[x - 80, y]])
    for (let k = 1; k < 12; k++) await touch(cdp, 'touchMove', [[x - 80 + k * 14, y]])
    await touch(cdp, 'touchEnd', [])
    assert.equal((await strokes(page)).length, 1, 'a finger paints')
    await touch(cdp, 'touchStart', [[x, y + 60]])
    await touch(cdp, 'touchStart', [
      [x, y + 60],
      [x + 70, y + 60],
    ])
    await touch(cdp, 'touchMove', [
      [x - 40, y + 60],
      [x + 130, y + 60],
    ])
    await touch(cdp, 'touchEnd', [])
    assert.equal((await strokes(page)).length, 1, 'a pinch leaves no paint behind')
    const tap = async (n: number) => {
      const at = Array.from({ length: n }, (_, k) => [x + k * 50, y + 90] as [number, number])
      await touch(cdp, 'touchStart', at)
      await touch(cdp, 'touchEnd', [])
    }
    await tap(2)
    assert.equal((await strokes(page)).length, 0, 'two fingers undo')
    await tap(3)
    assert.equal((await strokes(page)).length, 1, 'three fingers redo')

    await button(page, 'Sketch').click()
    await button(page, 'Pencil').click()
    await pen(
      cdp,
      Array.from({ length: 30 }, (_, k) => ({ x: x - 150 + k * 10, y: y - 90, force: k / 29, tiltX: k > 15 ? 65 : 0 })),
    )
    let all = await strokes(page)
    const drawn = all.at(-1)!
    assert.equal(all.length, 2)
    assert.equal((await read(page)).items.length, 1, 'the pen stays on the paint layer it finds')
    assert.equal(drawn.brush?.tip, 'pencil')
    assert.ok(drawn.points[2].p! < 0.2 && drawn.points.at(-1)!.p! > 0.8, 'pressure is kept')
    assert.ok(!drawn.points[2].t && drawn.points.at(-1)!.t! > 0.5, 'tilt is kept')

    // From here a finger moves the canvas.
    await touch(cdp, 'touchStart', [[x, y]])
    for (let k = 1; k < 8; k++) await touch(cdp, 'touchMove', [[x + k * 10, y]])
    await touch(cdp, 'touchEnd', [])
    assert.equal((await strokes(page)).length, 2, 'a palm does not paint once a pen is in use')

    // The side button picks up a color instead of painting.
    await pen(cdp, [{ x, y }, { x: x + 2, y }], 'right')
    assert.equal((await strokes(page)).length, 2)
    const swatch = page.locator('.s-context').getByLabel('Paint color').first()
    const before = await swatch.inputValue()
    assert.notEqual(before.toLowerCase(), '#000000', 'an empty spot has no color to pick')
    await shot(page, 'brushes-pen')
    await page.close()
  }
  {
    const { page, x, y } = await open()
    const line = async (dx: number, dy: number, keys: string[] = []) => {
      for (const k of keys) await page.keyboard.down(k)
      await page.mouse.move(x - 200 + dx, y - 150 + dy)
      await page.mouse.down()
      if (!keys.length)
        for (let k = 1; k <= 20; k++)
          await page.mouse.move(x - 200 + dx + k * 18, y - 150 + dy + Math.sin(k / 3) * 14)
      await page.mouse.up()
      for (const k of keys) await page.keyboard.up(k)
    }
    let n = 0
    for (const [group, names] of Object.entries({
      Ink: ['Ink pen', 'Dry ink'],
      Sketch: ['Charcoal', 'Chalk'],
      Paint: ['Watercolor', 'Oil bristle'],
      Effects: ['Spray paint', 'Leaves'],
    })) {
      await button(page, group).click()
      for (const name of names) {
        await button(page, name).click()
        await line(0, n++ * 42)
      }
    }
    await shot(page, 'brushes-all')
    let all = await strokes(page)
    assert.equal(all.length, n)
    assert.ok(all[0].points[1].p! < all[0].points[Math.floor(all[0].points.length / 2)].p!, 'ink starts thin')
    // Smoothing trails the mouse, but the line still ends where it stopped.
    const last = all[2].points.at(-1)!,
      from = all[2].points[0]
    const zoom = parseFloat((await page.locator('.s-zoomer').innerText()).match(/[\d.]+(?=%)/)![0]) / 100
    assert.ok(Math.abs((last.x - from.x) * zoom - 360) < 3, 'the line stops short')

    await line(100, 350, ['Shift'])
    all = await strokes(page)
    assert.deepEqual(
      [all.at(-1)!.points[0].x, all.at(-1)!.points[0].y],
      [all.at(-2)!.points.at(-1)!.x, all.at(-2)!.points.at(-1)!.y],
      'Shift joins strokes',
    )
    await page.keyboard.press('4')
    await button(page, 'Customize brush').click()
    await page.getByLabel('Surface', { exact: true }).selectOption('canvas')
    await page.getByLabel('Brush name', { exact: true }).fill('My canvas leaf')
    await button(page, 'Save brush').click()
    await line(0, 200)
    const own = (await strokes(page)).at(-1)!
    assert.equal(own.opacity, 0.4)
    assert.equal(own.brush?.grain, 'canvas')
    await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
    await page.reload()
    await page.locator('.s-stage').waitFor()
    await page.keyboard.press('b')
    await button(page, 'Mine').click()
    await button(page, 'My canvas leaf').click()
    assert.equal((await strokes(page)).length, n + 2, 'the painting is saved')
    await shot(page, 'brushes-mine')
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Textured brushes, smoothing, pen pressure and tilt, palm and finger gestures, saved brushes.')
} catch (e) {
  for (const [k, p] of context.pages().entries()) await p.screenshot({ path: '/tmp/brushes-fail-' + k + '.png' })
  throw e
} finally {
  await browser.close()
}
