import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1340, height: 830 } })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
page.setDefaultTimeout(12000)
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e.message)
})
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/import-' + name + '.png' })
}
const saved = () => page.locator('.saved[title^="Autosaved"]').waitFor()
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const hit = (name: string) =>
  page.locator('.tc-modal').getByRole('button', { name, exact: true }).first().click()
const copy = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  const file = await readFile(await dl.path())
  return { file, song: readProject(file.toString()) }
}
async function open() {
  await click('Project menu')
  await click('Import tracks')
  await page.locator('.tc-tracks').waitFor()
}
async function preview() {
  await hit('Preview import')
  await page.waitForFunction(
    () => document.querySelector<HTMLAudioElement>('.tc-preview audio')?.readyState! >= 2,
  )
  const audio = page.locator('.tc-preview audio')
  const level = await audio.evaluate(async (element: HTMLAudioElement) => {
    const bytes = await (await fetch(element.src)).arrayBuffer()
    const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes)
    let peak = 0
    for (const x of buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(x))
    return { length: buffer.duration, peak }
  })
  console.log(level)
  assert.ok(level.peak > 0.005 && level.length > 2 && level.length <= 20.01)
}
try {
  await page.goto(url + '/?studio')
  await page.locator('.region').first().waitFor()
  await saved()
  const source = await copy()
  await click('Project menu')
  await click('New project')
  await label('Name').fill('West')
  await click('Create project')
  await saved()
  const empty = await copy()
  await open()
  await hit('Regions')
  await hit('Copy region Glass Hook')
  await hit('Copy region Vox A')
  await hit('Match root')
  await hit('Fit loop')
  await hit('In context')
  await preview()
  await shot('regions')
  const shift = Number(await label('Transpose').inputValue())
  assert.ok(Math.abs(shift) === 6)
  await hit('Import selected tracks')
  await saved()
  const { song } = await copy()
  assert.equal(song.tracks.length, empty.song.tracks.length + 2)
  assert.equal(song.tracks.at(-2)!.clips.length, 1)
  assert.equal(
    song.tracks.at(-2)!.clips[0].notes[0].pitch,
    source.song.tracks[0].clips[0].notes[0].pitch + shift,
  )
  const take = song.tracks.at(-1)!.clips[0]
  assert.equal(take.pitch || 0, 0)
  assert.ok(Math.abs(take.duration + take.start - empty.song.loopEnd) < 0.01)
  await page.keyboard.press('Control+z')
  assert.equal((await copy()).song.tracks.length, empty.song.tracks.length)
  await open()
  await label('Open .forma file').setInputFiles({
    name: 'test.forma',
    mimeType: 'application/json',
    buffer: source.file,
  })
  await page.locator('.tc-tracks').waitFor()
  await hit('Instruments')
  await hit('Copy track Glass Lead')
  await preview()
  for (const width of [975, 720, 360, 320]) {
    await page.setViewportSize({ width, height: 735 })
    await page.waitForTimeout(120)
    assert.deepEqual(
      await page
        .locator('.tc-modal,.tc-left,.tc-right,.tc-options,.tc-preview')
        .evaluateAll((rows) =>
          rows
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        ),
      [],
    )
    if (width === 360) await shot('mobile')
  }
  await hit('Import selected tracks')
  await page.setViewportSize({ width: 1340, height: 830 })
  await saved()
  await page.reload()
  await saved()
  const result = (await copy()).song
  assert.equal(result.tracks.length, empty.song.tracks.length + 1)
  assert.equal(result.tracks.at(-1)?.clips.length, 0)
  assert.equal(result.tracks.at(-1)?.cutoff, source.song.tracks[0].cutoff)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Selective region import, key matching, loop resize, rendered preview and instrument-only from a file.',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-600))
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/track-transfer-fail.png' })
  throw e
} finally {
  await browser.close()
}
