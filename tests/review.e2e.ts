import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1340, height: 830 } })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
page.setDefaultTimeout(15000)
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e.message)
})
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/review-' + name + '.png' })
}
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const text = (name: string) => page.getByText(name, { exact: true }).first()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const canvas = page.locator('.rv-screen canvas')
const desk = page.locator('.rv-modal')
async function mark(x: number, y: number, toX = x, toY = y) {
  const r = (await canvas.boundingBox())!
  await page.mouse.move(r.x + r.width * x, r.y + r.height * y)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width * toX, r.y + r.height * toY, { steps: 8 })
  await page.mouse.up()
}
async function open(kind: string) {
  await page.goto(url + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
  await page
    .locator(kind === 'studio' ? '.region' : '.suite .s-bar')
    .first()
    .waitFor()
  if (kind === 'studio') await page.locator('.saved[title^="Autosaved"]').waitFor()
  await page.keyboard.press('Control+Alt+m')
  await canvas.waitFor()
  await page.waitForFunction(
    () =>
      document.querySelector('.rv-screen canvas')?.clientWidth! > 150 &&
      !document.querySelector('.rv-loading'),
  )
  await page.waitForTimeout(kind === 'video' ? 700 : 280)
}
async function post(message: string) {
  await label('Project note').fill(message)
  await click('Post note')
  await text(message).waitFor()
}
try {
  await open('photo')
  await click('Ellipse annotation')
  await mark(0.3, 0.22, 0.72, 0.68)
  await click('Arrow annotation')
  await mark(0.18, 0.7, 0.31, 0.53)
  await btn('Clear markup').waitFor()
  assert.equal(await btn('Clear markup').isDisabled(), false)
  await post('Keep the shine here')
  await click('Reply')
  await label('Reply').fill('I can add a rim light.')
  await click('Send reply')
  await text('I can add a rim light.').waitFor()
  await shot('photo')
  await click('Resolve')
  await text('All caught up').waitFor()
  await page.reload()
  await page.locator('.suite .s-bar').waitFor()
  await click('Project notes')
  await text('Keep the shine here').waitFor()
  await click('Reopen')
  await text('Keep the shine here').click()
  await click('Go to edit')
  await desk.waitFor({ state: 'hidden' })
  await open('video')
  await click('Next review frame')
  await page.waitForTimeout(800)
  await mark(0.52, 0.38)
  await post('Hold for one extra frame')
  await shot('video')
  const time = await label('Review frame').inputValue()
  assert.ok(+time > 0)
  await click('Go to edit')
  await desk.waitFor({ state: 'hidden' })
  await open('board')
  await mark(0.55, 0.44)
  await post('Can this scene follow the drop?')
  await shot('board')
  await page.setViewportSize({ width: 355, height: 758 })
  await shot('board-mobile')
  assert.ok(await desk.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.setViewportSize({ width: 1340, height: 830 })
  await open('studio')
  await click('Bar')
  await mark(0.34, 0.16, 0.58, 0.16)
  await post('Try a counter melody over these bars')
  await click('Listen to passage')
  await page.waitForFunction(
    () => document.querySelector<HTMLAudioElement>('.rv-hear audio')?.readyState! >= 2,
  )
  assert.ok(await page.locator('.rv-hear audio').evaluate((el: HTMLAudioElement) => el.duration > 0.5))
  await shot('music')
  await page.setViewportSize({ width: 320, height: 640 })
  await shot('music-mobile')
  assert.ok(await desk.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('Go to edit')
  await desk.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Private local notes, canvas drawing, replies, persistence and resolution, video frame, board pin and playable Music selection.',
  )
} catch (e) {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: process.env.TEST_SHOTS })
  console.log((await page.locator('body').innerText()).slice(-420))
  throw e
} finally {
  await browser.close()
}
