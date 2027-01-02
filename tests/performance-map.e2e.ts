import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { parseMidi } from 'midi-file'
import { instrument, tone } from './performanceFixture'
import { button, save } from './phraseSession'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1260, height: 810 } }),
    errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?studio')
  await button(page, 'Save or share').waitFor()
  await page
    .locator('input[type=file][accept*=".forma"]')
    .setInputFiles({
      name: 'Timbres.forma',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(instrument(false))),
    })
  await button(page, 'Mute Timbres').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByLabel('Editor panel').selectOption('Sampler')
  const click = (s: string) => button(page, s).click()
  await click('Sample zones and MIDI FX')
  const panel = page.locator('.pm-modal'),
    field = (s: string) => panel.getByLabel(s, { exact: true })
  await field('Zone audio file').setInputFiles({ name: 'Bell.wav', mimeType: 'audio/wav', buffer: tone(440) })
  await field('Zone articulation').fill('Bells')
  await field('Playing articulation').selectOption('Bells')
  await field('Semitones').fill('2')
  await field('From velocity').fill('85')
  await panel.locator('[aria-live]').filter({ hasText: 'Bell' }).waitFor()
  await click('Audition')
  assert.ok(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  if (process.env.TEST_SHOTS) await page.screenshot({ path: 'scratch/performance-phone.png' })
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Export processed MIDI')])
  const midi = parseMidi(await readFile(await dl.path()))
  assert.deepEqual(
    midi.tracks
      .flat()
      .filter((n) => n.type === 'noteOn')
      .map((n) => n.noteNumber),
    [62, 62],
  )
  await click('Apply to track')
  await panel.waitFor({ state: 'detached' })
  const first = (await save(page)).tracks[0]
  assert.equal(first.zones?.[0].soft, 85)
  assert.equal(first.articulation, 'Bells')
  assert.equal(first.clips[0].notes[0].pitch, 60)
  await page.keyboard.press('Control+z')
  const second = (await save(page)).tracks[0]
  assert.equal(second.zones, undefined)
  assert.equal(second.midiFx, undefined)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Mobile velocity layers, articulation, private audition, printed MIDI and reversible apply',
  )
} finally {
  await browser.close()
}
