import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
import { timing } from '../src/conductor'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1340, height: 830 } })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
page.setDefaultTimeout(11000)
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e.message)
})
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/live-' + name + '.png' })
}
const saved = () => page.locator('.saved[title^="Autosaved"]').waitFor()
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const copy = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject((await readFile(await dl.path())).toString())
}
async function put(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Tab')
}
try {
  await page.goto(url + '/?studio')
  await page.locator('.region').first().waitFor()
  await saved()
  const source = await copy()
  await click('More track tools')
  await click('Live grid')
  await click('Edit Scene 01')
  await put('Scene name', 'Opening')
  await put('Bars', '1')
  await label('After').selectOption('next')
  await click('Color 3')
  await click('Play Vocal Chops once')
  await shot('edit')
  await click('Save scene')
  await btn('Launch Reply').dragTo(btn('Assign Glass Lead in Scene 04'))
  const row = page.locator('.scenes .track').first().locator('.perform-cell')
  assert.equal(await row.count(), 4)
  await click('Assign Glass Lead in Scene 02')
  await put('Scene name', 'Drop')
  await label('Region for Drum Kit').selectOption('@hold')
  await click('Save scene')
  await saved()
  await page.reload()
  await page.locator('.region').first().waitFor()
  await click('More track tools')
  await click('Live grid')
  await btn('Opening').waitFor()
  await page.keyboard.press('Shift+1')
  await btn('Pause (Space)').waitFor()
  await page.waitForFunction(() => document.querySelector('.scene-header.active b')?.textContent === 'Drop')
  await label('Launch timing').selectOption('Beat')
  await click('Launch High Tide')
  await page.locator('.perform-cell.live').filter({ hasText: 'High Tide' }).waitFor()
  await shot('show')
  await click('Keep take')
  await btn('Listen to take').waitFor()
  await shot('take')
  await click('Listen to take')
  await page.waitForFunction(
    () => document.querySelector<HTMLAudioElement>('.take-modal audio')?.readyState! >= 2,
  )
  const out = await page.locator('.take-modal audio').evaluate(async (element: HTMLAudioElement) => {
    const bytes = await (await fetch(element.src)).arrayBuffer()
    const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes)
    let peak = 0
    for (const x of buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(x))
    return { length: buffer.duration, peak }
  })
  console.log(out)
  assert.ok(out.peak > 0.01 && out.length >= 3)
  await click('Add to arrangement')
  await btn('Show arrangement').waitFor({ state: 'detached' })
  const printed = await copy()
  assert.equal(printed.scenes![0].name, 'Opening')
  assert.equal(printed.scenes![1].name, 'Drop')
  assert.equal(printed.scenes![1].slots.filter((c) => c.mode === 'hold').length, 1)
  assert.deepEqual(
    printed.markers?.slice(-2).map((m) => m.name),
    ['Opening', 'Drop'],
  )
  const clips = printed.tracks[0].clips.filter((c) => c.start >= printed.loopStart)
  assert.deepEqual(
    clips.slice(0, 3).map((c) => c.name),
    ['Glass Hook', 'Reply', 'High Tide'],
  )
  assert.equal(clips[0].duration, 4)
  assert.ok(Number.isInteger(clips[1].duration))
  assert.ok(Math.abs(timing(printed).span(printed.loopStart, printed.loopEnd) - out.length) < 0.001)
  await click('Undo (Ctrl / ⌘ Z)')
  const undone = await copy()
  assert.equal(undone.tracks[0].clips.length, source.tracks[0].clips.length)
  await click('More track tools')
  await click('Live grid')
  await click('Add scene')
  await put('Scene name', 'Finale')
  await label('Region for Glass Lead').selectOption('@generate')
  await click('Save scene')
  await btn('Finale').waitFor()
  const added = await copy()
  assert.equal(added.scenes!.length, 5)
  assert.equal(added.tracks[0].clips.length, source.tracks[0].clips.length + 1)
  await page.setViewportSize({ width: 360, height: 740 })
  await shot('phone')
  await click('Edit Finale')
  const modal = page.locator('.set-modal')
  await modal.waitFor()
  await shot('phone-edit')
  assert.equal(await modal.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
  await click('Remove scene')
  await click('Remove scene')
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await btn('Finale').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Scene editor, drag assignment, follow and one-shot settings, tempo-locked review, audio playback, append and undo.',
  )
} catch (e) {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: process.env.TEST_SHOTS })
  throw e
} finally {
  await browser.close()
}
