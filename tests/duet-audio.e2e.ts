import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const region = (p: Page, name: string) => p.locator('.region', { hasText: name }).first()
async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}

const song = blank()
const vocals = makeTrack('audio')
vocals.name = 'Vocals'
song.tracks = [vocals]
const wav = await readFile('public/loops/drums-2.wav')
const input = (p: Page) => p.locator('input[type=file][accept*=".forma"]')
const take = (p: Page, name: string) =>
  input(p).setInputFiles({ name: name + '.wav', mimeType: 'audio/wav', buffer: wav })

async function race(mic: boolean) {
  const local = mic ? 'Mic take 1' : 'Guitar'
  const one = await browser.newPage(),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Save or share').waitFor()
  await input(one).setInputFiles({
    name: 'Takes.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button(one, 'Mute Vocals').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await button(two, 'Mute Vocals').waitFor()

  // Hold the local read until a second musician has placed a take at the same playhead.
  // The decoder, session, save, undo and reload paths are real.
  await one.evaluate(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      if (!document.body.dataset.reading && this.type.startsWith('audio/'))
        await new Promise<void>((resolve) => {
          window.addEventListener('finish-read', () => resolve(), { once: true })
          document.body.dataset.reading = 'yes'
        })
      return read.call(this)
    }
  })
  if (mic) {
    await button(one, 'Record (R)').click()
    await one.getByLabel('Count-in').selectOption('0')
    await one.locator('.dialog .option').filter({ hasText: 'Microphone' }).click()
    await button(one, 'Stop recording').waitFor()
    await one.waitForTimeout(500) // Capture enough fake-device samples for MediaRecorder.
    await button(one, 'Stop recording').click()
  } else await take(one, local)
  await one.waitForFunction(() => document.body.dataset.reading === 'yes')
  await take(one, 'Blocked')
  await one
    .getByText('Wait for the current operation before importing another file.')
    .waitFor({ state: 'attached' })
  await take(two, 'Violin')
  await region(one, 'Violin').waitFor()
  await one.evaluate(() => window.dispatchEvent(new Event('finish-read')))
  await region(one, local).waitFor()
  const together = await save(one)
  assert.deepEqual(
    together.tracks.map((t) => t.clips.map((c) => c.name)),
    [['Violin'], [local]],
  )
  await region(two, local).waitFor()
  assert.deepEqual((await save(two)).tracks, together.tracks)
  await one.keyboard.press('Control+z')
  await region(two, local).waitFor({ state: 'detached' })
  assert.deepEqual((await save(two)).tracks, [together.tracks[0]])
  await one.keyboard.press('Control+Shift+z')
  await region(two, local).waitFor()
  for (const p of [one, two]) {
    await p.reload()
    await region(p, local).waitFor()
    assert.deepEqual((await save(p)).tracks, together.tracks)
  }
  await one.close()
  await two.close()
}

try {
  await race(false)
  await race(true)
  assert.deepEqual(errors, [])
  console.log('PASS · Concurrent imports and microphone takes survived undo, redo and reload.')
} finally {
  await browser.close()
}
