import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
import { barSize } from '../src/board/media'

// Board cards that stay live, moodboard tools, the one-step rough cut and presenting.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required'],
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const context = await browser.newContext({ viewport: { width: 1400, height: 880 } })
const page = await context.newPage()
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const dialog = page.locator('dialog[open]')
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}
async function archive() {
  await saved()
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  return JSON.parse(strFromU8(unzipSync(await readFile(await dl.path()))['project.json'])) as Doc
}
const paste = (text: string) =>
  page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }))
  }, text)
const command = async (name: string) => {
  await page.keyboard.press('Control+k')
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}
const input = page.locator('.suite>input[type=file]').first()
try {
  const photo = await readFile('public/art/photo.png')
  await page.route('**/api/link', (route) =>
    route.fulfill({
      json: {
        url: 'https://example.com/story',
        title: 'A quiet harbor at dawn',
        text: 'Notes on light.',
        site: 'Example',
        image: { mime: 'image/png', data: photo.toString('base64') },
      },
    }),
  )
  await page.goto(url + '/?board&new')
  await click('Create project')
  await page.locator('.s-title').waitFor()
  await paste('https://example.com/story')
  await page.waitForFunction(() => document.body.innerText.includes('A quiet harbor at dawn'))
  await paste('#e4572e #17bebb #ffc914')
  await paste('Slow mornings, warm light')
  await command('Add font')
  let d = await archive()
  assert.deepEqual(
    d.items.map((i) => i.type),
    ['link', 'palette', 'note', 'note'],
  )
  assert.equal(d.sources.length, 1)
  assert.deepEqual(d.items[1].colors, ['#e4572e', '#17bebb', '#ffc914'])
  assert.equal(d.items[3].specimen, true)
  await shot('boards-mood')
  const mood = page.url()

  // A different project uses the colors, font and picture.
  await page.goto(url + '/?photo&new')
  await click('Create project')
  await page.locator('.s-title').waitFor()
  await command('Moodboards')
  await dialog.getByRole('button', { name: 'Use #e4572e', exact: true }).waitFor()
  await shot('boards-panel')
  await click('Add to color pickers')
  assert.deepEqual(
    await page
      .locator('#forma-mood-colors option')
      .evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value)),
    ['#e4572e', '#17bebb', '#ffc914'],
  )
  await dialog.getByRole('button', { name: 'Add A quiet harbor at dawn', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  d = await archive()
  assert.equal(d.items.filter((i) => i.type === 'image').length, 1)

  // One step from a framed clip to a rough cut with the real footage.
  await page.goto(url + '/?board&new')
  await click('Create project')
  await page.locator('.s-title').waitFor()
  await input.setInputFiles('public/art/drift.webm')
  await saved()
  await command('Frame selection')
  d = await archive()
  if (!d.items.some((i) => i.type === 'frame')) throw Error('No frame around the clip')
  const board = page.url()
  await command('Present board')
  const show = page.getByRole('dialog', { name: 'Board presentation' })
  await show.waitFor()
  await page.waitForTimeout(300)
  await shot('boards-present')
  const lit = await show.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const p = c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data
    return p[0] + p[1] + p[2]
  })
  assert.ok(lit > 0)
  // Moving on stops what is playing, also when the camera doesn't glide.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const clip = d.items.find((i) => i.type === 'video')!,
    around = d.items.find((i) => i.type === 'frame')!
  const zoom = Math.min(1400 / around.w, 880 / around.h),
    { size, pad } = barSize(clip)
  await page.mouse.click(
    700 + (clip.x - around.x + (pad + size * 0.7 - clip.w / 2) * clip.scale) * zoom,
    440 + (clip.y - around.y + (clip.h / 2 - size * 1.25) * clip.scale) * zoom,
  )
  await show.locator('.bd-live').waitFor()
  await page.keyboard.press('o')
  await show.locator('.bd-live').waitFor({ state: 'detached' })
  await page.keyboard.press('o')
  await page.emulateMedia({ reducedMotion: null })
  await page.keyboard.press('o')
  await page.keyboard.press('n')
  await page.keyboard.press('Escape')
  await show.waitFor({ state: 'detached' })
  await command('Make rough cut')
  await page.locator('.vt-clip').first().waitFor({ timeout: 60000 })
  const movie = await archive()
  const footage = movie.items.filter((i) => i.type === 'video')
  assert.equal(footage.length, 1, 'The real clip must be on the timeline')
  assert.deepEqual(
    [footage[0].w, footage[0].h],
    [movie.width, movie.height],
    'A clip on its own fills the movie',
  )
  assert.ok(movie.name.includes('Rough cut'))
  await shot('boards-cut')

  // The movie goes back on the board as a card that plays in place.
  await page.goto(board)
  await saved()
  await command('Add Forma project')
  await dialog.getByRole('button', { name: 'Add ' + movie.name, exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Play here', exact: true }).click()
  const player = page.locator('.bd-live')
  await player.waitFor()
  // Stopping while it prepares must not break the next try.
  await player.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.getByRole('button', { name: 'Play here', exact: true }).click()
  await page.waitForFunction(
    () => (document.querySelector('.bd-live video') as HTMLVideoElement)?.currentTime > 0.2,
    undefined,
    { timeout: 60000 },
  )
  await shot('boards-live')
  await player.getByRole('button', { name: 'Stop', exact: true }).click()
  await player.waitFor({ state: 'detached' })
  const [opened] = await Promise.all([context.waitForEvent('page'), click('Open project')])
  await opened.locator('.vt-clip').first().waitFor({ timeout: 30000 })
  await opened.close()

  // Music takes colors and sounds from the board too.
  await page.goto(mood)
  await saved()
  await input.setInputFiles('public/art/signal.ogg')
  await saved()
  await page.goto(url + '/?studio')
  await click('File menu')
  await page
    .getByRole('menuitem', { name: /Moodboards/ })
    .or(page.getByRole('button', { name: /^Moodboards/ }))
    .first()
    .click()
  await dialog.getByRole('button', { name: 'Use #17bebb', exact: true }).click()
  await page.getByText('Used #17BEBB.').waitFor()
  await shot('boards-music')
  assert.deepEqual(errors, [])
  console.log('Boards stay live, share a mood and become a rough cut')
} catch (e) {
  await page.screenshot({ path: '/tmp/boards-live-fail.png' })
  console.log(page.url(), (await page.locator('body').innerText()).slice(-700))
  throw e
} finally {
  await browser.close()
}
