import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { type Doc } from '../src/suite/model'

const env = process.env
const url = env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors: string[] = []
page.setDefaultTimeout(15000)
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const prompt = page.locator('textarea[aria-label="Ask Forma"]')
const shot = async (name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const saved = async () => page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
const closed = async () => page.locator('dialog[open]').waitFor({ state: 'detached' })
async function prepare(command: string) {
  await prompt.fill(command)
  await prompt.press('Enter')
  await btn('Apply changes').waitFor()
  await page.locator('.ask-pending').waitFor({ state: 'detached', timeout: 45000 })
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>('.ask-preview canvas')!.width !== 300,
  )
}
async function read() {
  await click('File menu')
  const [d] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const zip = unzipSync(await readFile(await d.path()))
  return JSON.parse(strFromU8(zip['project.json'])) as Doc
}
try {
  await page.goto(url + '/?photo&demo')
  await page.locator('.s-hist').waitFor()
  await click('Ask Forma')
  await prompt.waitFor()
  await shot('ask-photo')
  await prepare('make it black and white then add a title "Second pressing"')
  await click('Keep option')
  await click('Edit request')
  await prepare('Give it a warm film look')
  await click('Keep option')
  await click('Option A')
  await click('Both')
  await page.locator('.ask-pending').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.ask-preview canvas').count(), 2)
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLCanvasElement>('.ask-preview canvas')].every(
      (c) => c.width > 300 && c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3] > 100,
    ),
  )
  const compare = await page.locator('.ask-preview canvas').evaluateAll((list) =>
    list.map((el) => {
      const c = el as HTMLCanvasElement
      const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let color = 0
      for (let i = 0; i < pixels.length; i += 4) color += Math.abs(pixels[i] - pixels[i + 2])
      return color / (pixels.length / 4)
    }),
  )
  assert.ok(compare[0] > 12 && compare[1] < compare[0] * 0.25, JSON.stringify(compare))
  await shot('ask-compare')
  assert.equal(await page.locator('.s-layer').count(), 10)
  await click('Apply changes')
  await saved()
  const changed = await read()
  assert.equal(changed.items[1].grade?.mono, 100)
  assert.equal(changed.items.at(-1)?.text, 'Second pressing')
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal(await page.locator('.s-layer').count(), 10)
  await page.keyboard.press('Control+j')
  await prepare('Give it a warm film look')
  await click('Edit request')
  await prompt.fill('How do I change the colors?')
  await click('Preview')
  await page.getByText(/Open Color for curves/).waitFor()
  await click('Close')
  await closed()
  console.log(
    'PASS · Ask Forma → before and after, no changes before approval, compound undo, edit and local help.',
  )
  await page.goto(url + '/?video')
  await page.locator('.vt-film').first().waitFor()
  await click('Ask Forma')
  await prepare('Split at 2 seconds then add a slow zoom in')
  await page.getByLabel('Preview time').fill('2.5')
  await page.locator('.ask-pending').waitFor({ state: 'detached' })
  await shot('ask-video')
  await click('Apply changes')
  await saved()
  const timeline = await read()
  const clip = timeline.items.find((i) => i.type === 'video' && i.start === 2)!
  assert.ok(clip.keys?.some((k) => (k.values.scale || 0) > 1))
  console.log('PASS · Ask Forma → frame preview, timeline split then animate.')
  await page.goto(url + '/?board')
  await page.locator('.s-stage').waitFor()
  await page.setViewportSize({ width: 375, height: 750 })
  await click('Ask Forma')
  await prepare('Build a 4 shot storyboard')
  await shot('ask-board')
  await click('Apply changes')
  await saved()
  const board = await read()
  assert.equal(board.items.filter((i) => i.type === 'frame').length, 4)
  await click('Ask Forma')
  await prepare('Create a release checklist')
  await click('Apply changes')
  await saved()
  assert.equal((await read()).items.at(-1)?.checks?.length, 6)
  assert.deepEqual(errors, [])
  console.log('PASS · Ask Forma → mobile storyboard and release checklist.')
} catch (e) {
  await page.screenshot({ path: '/tmp/ask-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-525))
  throw e
} finally {
  await browser.close()
}
