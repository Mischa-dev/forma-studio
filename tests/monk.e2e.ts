import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e.message)
})
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function song() {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await dl.path(), 'utf8'))
}
try {
  await page.goto((env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await page.locator('.region').filter({ hasText: 'Glass Hook' }).first().waitFor()
  await click('Add track')
  await page.getByText('Start with a four-bar MIDI pattern').click()
  await click('More instruments')
  await page.locator('.option', { hasText: 'MonkSynth' }).click()
  const dialog = page.getByRole('dialog', { name: 'MonkSynth', exact: true })
  await dialog.waitFor()
  const press = (name: string) => dialog.getByRole('button', { name, exact: true }).click()
  const field = (name: string) => dialog.getByLabel(name, { exact: true })
  for (const [name, width, height] of [
    ['main', 1440, 900],
    ['laptop', 1280, 720],
    ['small', 768, 900],
    ['phone', 360, 747],
  ] as const) {
    await page.setViewportSize({ width, height })
    if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/monk-' + name + '.png' })
    const wide = await dialog.evaluate((el) =>
      [...el.querySelectorAll('.mk-body,.or-unit,.or-header,.or-keyboard')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    )
    assert.deepEqual(wide, [], name + ' overflow')
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await field('Voice').first().selectOption({ label: 'Stone Chapel' })
  assert.equal(await field('Singers').inputValue(), '8')

  // Sing with the pad while nothing plays. The voice sounds and the last vowel stays.
  const pad = (await field('Singing pad').boundingBox())!
  await page.mouse.move(pad.x + 60, pad.y + pad.height * 0.5)
  await page.mouse.down()
  await page.waitForFunction(() => document.querySelector('.mk-notes [data-on=true]'))
  await page.waitForFunction(() => document.querySelector('.mk-face[data-singing=true]'))
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/monk-singing.png' })
  await page.mouse.move(pad.x + pad.width * 0.8, pad.y + pad.height * 0.1, { steps: 12 })
  await page.mouse.up()
  await page.waitForFunction(() => !document.querySelector('.mk-notes [data-on=true]'))
  assert.equal(await field('Vowel').getAttribute('aria-valuetext'), 'Ee')

  // Draw vowels over the pattern while the song plays.
  await press('Draw vowels')
  await press('Play song')
  await dialog.getByRole('button', { name: 'Stop song', exact: true }).waitFor()
  await page.waitForTimeout(150)
  await page.mouse.move(pad.x + 90, pad.y + pad.height * 0.9)
  await page.mouse.down()
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(pad.x + 90 + i, pad.y + pad.height * (0.9 - i * 0.07))
    await page.waitForTimeout(40)
  }
  await page.mouse.up()
  await dialog.getByText(/^Drew/).waitFor()
  await press('Stop song')
  await press('Close')
  const saved = (await song()).tracks.at(-1)!
  assert.equal(saved.monk?.name, 'Stone Chapel')
  assert.ok(saved.clips[0].notes.length && saved.macroX! > 0.85)
  assert.ok((saved.curves?.macroX?.length ?? 0) > 3)

  // A recorded take keeps the pad's notes and its vowels.
  await click('Record (R)')
  await page.getByText('MIDI or computer keyboard', { exact: true }).click()
  await page.getByRole('button', { name: 'Stop recording', exact: true }).waitFor()
  await click('Instrument')
  await click('Open MonkSynth')
  await page.waitForTimeout(2600)
  await page.mouse.move(pad.x + 60, pad.y + pad.height * 0.8)
  await page.mouse.down()
  for (let i = 0; i < 14; i++) {
    await page.mouse.move(pad.x + 60 + i * 30, pad.y + pad.height * (0.8 - i * 0.05))
    await page.waitForTimeout(40)
  }
  await page.mouse.up()
  await press('Close')
  await click('Stop recording')
  await page.waitForTimeout(500)
  const take = (await song()).tracks.at(-1)!
  // Forma places a take that overlaps other clips on its own lane.
  assert.ok(take.monk && take.name !== 'MonkSynth')
  assert.ok(take.clips[0].notes.length > 4, 'kept ' + take.clips[0].notes.length + ' notes')
  assert.ok((take.curves?.macroX?.length ?? 0) > 5)

  // The song reopens with the same voice, and another synth replaces it.
  await page.reload()
  await page
    .locator('.track-name strong')
    .filter({ hasText: /^MonkSynth$/ })
    .last()
    .click()
  await click('Instrument')
  await click('Open MonkSynth')
  assert.equal(await field('Singers').inputValue(), '8')
  await press('Close')
  await click('Choose instrument')
  await click('Switch to Orbit')
  await page.getByRole('dialog', { name: 'Orbit', exact: true }).waitFor()
  await click('Close')
  const swapped = (await song()).tracks.find((t) => t.name === 'MonkSynth')!
  assert.ok(swapped.orbit && !swapped.monk)
  assert.deepEqual(errors, [])
  console.log('PASS · MonkSynth voices, singing pad, vowel automation, layouts and project recall.')
} catch (e) {
  await page.screenshot({ path: '/tmp/monk-fail.png' })
  throw e
} finally {
  await browser.close()
}
