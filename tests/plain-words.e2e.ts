import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'

// Ask for things in everyday words, see what changed, and take it back.
const env = process.env
const url = env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({
  viewport: { width: 1440, height: 860 },
  deviceScaleFactor: env.TEST_SHOTS ? 2 : 1,
})
const errors: string[] = []
page.setDefaultTimeout(15000)
page.on('pageerror', (e) => errors.push(e.message))
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
try {
  await page.goto(url + '/?studio')
  if (!(await page.getByLabel('Ask assistant').isVisible())) await click('Assistant')
  const ask = page.getByLabel('Ask assistant')
  await ask.waitFor()
  const before = await page.locator('.track-name').count()
  const say = async (text: string) => {
    const at = await page.locator('.entry').count()
    await ask.fill(text)
    await ask.press('Enter')
    const entry = page.locator('.entry').nth(at)
    await entry.locator('p').nth(1).waitFor()
    return entry
  }
  const band = await say('could you add a jazz band please')
  await band.getByText('New track Drummer', { exact: false }).waitFor()
  assert.ok((await page.locator('.track-name').count()) >= 4)
  await shot('words-music-band')
  const busier = await say('make the drumer busier')
  assert.match((await busier.locator('p').nth(1).textContent())!, /busier/)
  assert.match((await (await say('a bit more')).locator('p').nth(1).textContent())!, /busier/)
  const folder = await say('put the drums and bass in a folder called Rhythm')
  await folder.getByText('in Rhythm.', { exact: false }).waitFor()
  await folder.getByRole('button', { name: 'Hear before' }).click()
  await folder.locator('audio').waitFor({ timeout: 60000 })
  await shot('words-music')
  for (let i = 0; i < 4; i++) await say('undo')
  await page.waitForFunction((n) => document.querySelectorAll('.track-name').length === n, before)
  const tool = await say('go back to an older version')
  await tool.getByRole('button', { name: 'Version history' }).click()
  await page.getByRole('dialog').first().waitFor()
  console.log('PASS · Music → a band, direction, a follow-up, a folder, hear before, undo and a tool.')

  await page.goto(url + '/?photo&demo')
  await page.locator('.s-hist').waitFor()
  const layers = await page.locator('.s-layer').count()
  const prompt = page.locator('textarea[aria-label="Ask Forma"]')
  const change = async (text: string) => {
    if (!(await prompt.isVisible())) await page.keyboard.press('Control+j')
    await prompt.fill(text)
    await prompt.press('Enter')
    await btn('Apply changes').waitFor()
    await page.locator('.ask-pending').waitFor({ state: 'detached', timeout: 45000 })
    await shot('words-preview')
    await click('Apply changes')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await page.locator('.ask-applied').waitFor()
  }
  await change('add a title that says "Night swim" and give it a soft shadow')
  assert.equal(await page.locator('.s-layer').count(), layers + 1)
  await shot('words-photo')
  await click('Undo changes')
  await page.waitForFunction((n) => document.querySelectorAll('.s-layer').length === n, layers)
  await page.locator('.ask-applied').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+j')
  await prompt.fill('remove the lamp post')
  await prompt.press('Enter')
  await btn('Select an object').waitFor()
  await shot('words-tool')
  await click('Select an object')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await btn('Object selection').waitFor()
  console.log('PASS · Photo → a title with an effect, one undo for both, and the object tool.')

  await page.goto(url + '/?video')
  await page.locator('.vt-film').first().waitFor()
  await change('split at 2 seconds and put a dip to black on every cut')
  await shot('words-video')
  await click('Undo changes')
  await page.goto(url + '/?board')
  await page.locator('.s-stage').waitFor()
  await change('make a 3 shot storyboard')
  await click('Undo changes')
  console.log('PASS · Video and Boards → apply and undo from the canvas.')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
