import { strict as assert } from 'node:assert'
import { chromium, type Page } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
const btn = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: true }).first()
async function visit(width = 1440, height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  const p = await context.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url)
  return p
}
const guide = (p: Page, title: string) => p.locator('.tour', { hasText: title }).waitFor()
const names = (p: Page) => p.locator('.s-device-entry span:first-of-type').allInnerTexts()

async function music() {
  const p = await visit()
  // Leaving without making anything leaves nothing behind.
  await btn(p, 'Open Music').click()
  await btn(p, 'Write a song').waitFor()
  await btn(p, 'Cancel').click()
  await p.getByText('Your recent projects will appear here').waitFor()
  await btn(p, 'Open Music').click()
  await btn(p, 'Make a beat').click()
  assert.equal(await p.getByLabel('Project name').inputValue(), 'New beat')
  await p.getByLabel('Project name').fill('First try')
  await btn(p, 'Create project').click()
  await guide(p, 'Hear it.')
  assert.equal(await p.locator('.toolbar .play, button.play').first().isVisible(), true)
  await p.keyboard.press('Space')
  await guide(p, 'Add a sound.')
  await p.keyboard.press('Space')
  await p.locator('.add-sound').first().click()
  await guide(p, 'Make a part longer.')
  await btn(p, 'Next step').click()
  await guide(p, 'You’re making music.')
  await btn(p, 'Done').click()
  await p.locator('.tour').waitFor({ state: 'detached' })
  await p.waitForURL(/#song=/)
  await p.waitForTimeout(600)
  // Switching away and back returns to this song, and the guide stays finished.
  await btn(p, 'Switch workspace').click()
  await p.locator('.switch-row').filter({ hasText: 'Photo' }).click()
  await p.getByRole('heading', { name: 'Start a new picture' }).waitFor()
  await p.goto(url + '/?studio&new')
  await p.getByRole('link', { name: 'Continue First try' }).waitFor()
  assert.equal(await p.getByRole('checkbox', { name: /Show me around/ }).isChecked(), false)
  await p.goto(url)
  await p.locator('.s-device-entry').first().waitFor()
  assert.deepEqual(await names(p), ['First try'])
  console.log('PASS · Music → start screen, template, name, guide and no leftover demo.')
}
async function photo() {
  const p = await visit()
  await btn(p, 'Open Photo').click()
  await btn(p, 'Quote post').dblclick()
  await guide(p, 'Make the words yours.')
  const stage = (await p.locator('.s-stage').boundingBox())!
  const x = stage.x + stage.width / 2,
    y = stage.y + stage.height / 2
  await p.mouse.dblclick(x, y)
  await p.getByLabel('Edit text').fill('Hello')
  await p.keyboard.press('Escape')
  await guide(p, 'Move something.')
  await p.keyboard.press('v')
  await p.mouse.move(x - 60, y - 20)
  await p.mouse.down()
  await p.mouse.move(x - 20, y + 30, { steps: 5 })
  await p.mouse.up()
  await guide(p, 'Paint on it.')
  await p.keyboard.press('b')
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 70, y + 60, { steps: 6 })
  await p.mouse.up()
  await guide(p, 'That’s the idea.')
  console.log('PASS · Photo → template by double-click, then every guide step by hand.')
}
async function photoLink() {
  // A bookmark that names no project used to open the Afterglow demo.
  const p = await visit()
  await p.goto(url + '/?photo')
  await p.getByRole('heading', { name: 'Start a new picture' }).waitFor()
  assert.equal(await p.locator('.s-title').count(), 0)
  await btn(p, 'See an example').click()
  await p.locator('.s-title', { hasText: 'Afterglow · Cover' }).waitFor()
  // A link to one project still opens that project.
  await p.goto(url + '/?photo&new')
  await p.getByLabel('Project name').fill('Kept')
  await btn(p, 'Create project').click()
  await p.waitForURL(/\?photo#photo=/)
  const link = p.url()
  await p.reload()
  await p.locator('.s-title', { hasText: 'Kept' }).waitFor()
  await p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
  // So does picking it from the plain link, where only the end of the address changes.
  await p.goto(url + '/?photo')
  await p.getByRole('link', { name: 'Continue Kept' }).click()
  await p.locator('.s-title', { hasText: 'Kept' }).waitFor()
  assert.equal(p.url(), link)
  await p.goto(url + '/?photo')
  await p.getByRole('heading', { name: 'Start a new picture' }).waitFor()
  await p.evaluate((to) => (location.href = to), link)
  await p.locator('.s-title', { hasText: 'Kept' }).waitFor()
  console.log('PASS · Photo → a plain link opens the start screen, and the example is one button away.')
}
async function video() {
  const p = await visit()
  await btn(p, 'Open Video').click()
  await btn(p, 'Lyric video').click()
  await btn(p, 'Create project').click()
  await guide(p, 'Watch it.')
  await p.keyboard.press('Space')
  await guide(p, 'Change the words.')
  await p.keyboard.press('Space')
  await btn(p, 'Close guide').click()
  await p.locator('.tour').waitFor({ state: 'detached' })
  // It can be asked for again.
  await p.keyboard.press('Shift+?')
  await btn(p, 'Show me around').click()
  await guide(p, 'Watch it.')
  console.log('PASS · Video → template, playback step, close and replay the guide.')
}
async function boards() {
  const p = await visit()
  await btn(p, 'Open Boards').click()
  await btn(p, 'Brainstorm').click()
  await btn(p, 'Create project').click()
  await guide(p, 'Write something down.')
  const stage = (await p.locator('.s-stage').boundingBox())!
  const x = stage.x + stage.width / 2,
    y = stage.y + 60
  await p.keyboard.press('n')
  await p.mouse.click(x, y)
  await guide(p, 'Move it around.')
  await p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
  await btn(p, 'Switch workspace').click()
  await p.locator('.switch-row').filter({ hasText: 'Video' }).click()
  await p.getByRole('heading', { name: 'Start a new video' }).waitFor()
  await btn(p, 'See an example').click()
  await p.locator('.s-title', { hasText: 'Neon Drift · Visualizer' }).waitFor()
  await btn(p, 'Switch workspace').click()
  await p.locator('.switch-row').filter({ hasText: 'Boards' }).click()
  await p.locator('.s-title', { hasText: 'Brainstorm' }).waitFor()
  console.log('PASS · Boards → template, guide, example and returning to the last board.')
}
async function phone() {
  const p = await visit(320, 640)
  for (const app of ['studio', 'photo', 'video', 'board']) {
    await p.goto(url + '/?' + app + '&new')
    await p.getByRole('heading', { level: 1 }).waitFor()
    assert.ok(await p.evaluate(() => document.querySelector('.st')!.scrollWidth <= innerWidth), app)
    assert.equal(await p.locator('.st').evaluate((el) => el.scrollTop), 0)
  }
  await btn(p, 'Moodboard').click()
  await p.waitForTimeout(300)
  assert.ok(await btn(p, 'Create project').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  await btn(p, 'Create project').click()
  await guide(p, 'Write something down.')
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('PASS · Phone → every start screen fits, and choosing brings up the button.')
}
try {
  const runs = await Promise.allSettled([music(), photo(), photoLink(), video(), boards(), phone()])
  for (const run of runs) if (run.status === 'rejected') console.error(run.reason)
  assert.ok(runs.every((run) => run.status === 'fulfilled'))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
