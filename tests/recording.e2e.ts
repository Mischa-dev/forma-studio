import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => {
  console.log(e.message)
  errors.push(e.message)
})
const button = (name: string) => page.getByRole('button', { name, exact: true })
const click = (name: string) => button(name).first().click()
const option = (title: string) => page.locator('.dialog .option').filter({ hasText: title }).click()
const wait = (ms: number) => page.waitForTimeout(ms)
async function file(title: string) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), option(title)])
  return readFile(await dl.path())
}
try {
  await page.goto(process.env.STUDIO_URL || 'http://localhost:3001')
  await page.getByRole('button', { name: 'Open Music' }).click()
  await page.getByRole('button', { name: 'See an example' }).click()
  await click('Stop and rewind')
  await page.getByTitle('Tempo', { exact: true }).click()
  await page.locator('[name=bpm]').fill('160')
  await page.locator('[name=loopEnd]').fill('1')
  await click('Apply settings')
  await click('Record (R)')
  await page.getByLabel('Count-in').selectOption('1')
  await page.getByLabel('Record range').selectOption('1')
  await option('MIDI or computer')
  await page.locator('.counter').filter({ hasText: 'IN' }).waitFor()
  await page.keyboard.press('d')
  await page.locator('.counter').filter({ hasText: 'IN' }).waitFor({ state: 'hidden' })
  await wait(120)
  await page.keyboard.down('a')
  await wait(340)
  await page.keyboard.up('a')
  await button('Play (Space)').waitFor()
  // The track is armed now, so the settings need a right-click.
  await page.getByRole('button', { name: 'Record (R)', exact: true }).first().click({ button: 'right' })
  await page.getByLabel('Count-in').selectOption('1')
  await page.getByLabel('Record range').selectOption('1')
  await option('Microphone')
  await button('Stop recording').waitFor()
  await page.locator('.track-no').nth(1).click()
  assert.equal(await page.locator('.midi-take').count(), 0)
  await button('Play (Space)').waitFor()
  await page.locator('.region').filter({ hasText: 'Voice take' }).first().waitFor()
  await click('Save or share')
  const p = readProject((await file('Forma project')).toString('utf8'))
  const take = p.tracks.find((t) => t.name === 'Glass Lead take')!.clips[0]
  assert.deepEqual(
    take.notes.map((x) => x.pitch),
    [60],
  )
  assert.equal(take.start, 0)
  assert.equal(take.duration, 4)
  const mic = p.tracks.at(-1)!.clips[0]
  assert.equal(mic.start, 0)
  assert.ok(mic.duration > 3 && mic.duration <= 4)
  await click('Save or share')
  await page.getByLabel('WAV depth').selectOption('32')
  await page.getByLabel('Sample rate').selectOption('48000')
  await page.getByLabel('Loudness', { exact: true }).selectOption('-14')
  await page.getByLabel('Range', { exact: true }).selectOption('1')
  const wav = await file('Stereo WAV')
  assert.equal(wav.readUInt16LE(20), 3)
  assert.equal(wav.readUInt16LE(34), 32)
  assert.equal(wav.readUInt32LE(24), 48000)
  assert.equal(wav.readUInt32LE(wav.indexOf('data') + 4), 48000 * 1.5 * 8)
  await page.locator('.toast').filter({ hasText: 'LUFS' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('MIDI count-in, mic punch-in, and full-resolution normalized loop export passed')
} catch (e) {
  await page.screenshot({ path: '/tmp/record-error.png' })
  throw e
} finally {
  await browser.close()
}
