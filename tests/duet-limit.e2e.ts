import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}

const song = blank()
song.tracks = Array.from({ length: 128 }, (_, i) => ({ ...makeTrack('piano', i), name: 'Band ' + (i + 1) }))

try {
  const one = await browser.newPage({ hasTouch: true }),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Save or share').waitFor()
  await one.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Duet.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button(one, 'Band 1 options').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await button(two, 'Band 1 options').waitFor()
  await button(one, 'Band 1 options').click()
  await button(one, 'Delete track').click()
  await button(two, 'Band 1 options').waitFor({ state: 'detached' })
  await button(two, 'Band 2 options').click()
  await button(two, 'Duplicate track').click()
  await button(one, 'Band 2 copy options').waitFor({ state: 'attached' })
  const count = (p: Page) => p.locator('.track-head').count()
  const limited = (p: Page) =>
    p
      .getByText(/Cannot (un|re)do\..*128 tracks\./)
      .first()
      .waitFor()
  const exists = (p: Page, name: string) => button(p, name + ' options').waitFor({ state: 'attached' })
  const absent = (p: Page, name: string) => button(p, name + ' options').waitFor({ state: 'detached' })

  // Undo would restore a 129th track. Keep both the song and the history
  // entry intact, so it can be retried once the peer frees the last slot.
  await one.keyboard.press('Control+z')
  await limited(one)
  assert.equal(await count(one), 128)
  assert.ok(!(await save(one)).tracks.some((t) => t.name === 'Band 1'))
  await two.keyboard.press('Control+z')
  await absent(one, 'Band 2 copy')
  await one.keyboard.press('Control+z')
  await exists(two, 'Band 1')
  assert.equal(await count(two), 128)

  // Now the other musician's Redo would exceed the same limit.
  await two.keyboard.press('Control+Shift+z')
  await limited(two)
  assert.equal(await count(two), 128)
  assert.ok(!(await save(two)).tracks.some((t) => t.name === 'Band 2 copy'))
  await one.keyboard.press('Control+Shift+z')
  await absent(two, 'Band 1')
  await two.keyboard.press('Control+Shift+z')
  await exists(one, 'Band 2 copy')
  const tracks = (await save(one)).tracks
  assert.equal(tracks.length, 128)
  assert.ok(tracks.some((t) => t.name === 'Band 2 copy'))
  await one.reload()
  await exists(one, 'Band 2 copy')
  assert.deepEqual((await save(one)).tracks, tracks)
  assert.deepEqual(errors, [])
  console.log('PASS · Shared Undo and Redo wait for a free track, remain retryable, and survive reload.')
} finally {
  await browser.close()
}
