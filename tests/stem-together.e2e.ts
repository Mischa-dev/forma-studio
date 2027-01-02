import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import { zipSync } from 'fflate'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
import { makeStems } from './stemFixture'

// Somebody else keeps working on the song while the stems window is open.
const { files } = makeStems(6)
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors: string[] = []
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const save = async (p: Page) => {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
try {
  const one = await browser.newPage(),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(20000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  const song = blank()
  const vocals = { ...makeTrack('piano'), name: 'Piano' }
  vocals.clips = [{ id: 'a', name: 'Chords', start: 0, duration: 4, notes: [] }]
  song.tracks = [vocals]
  await one.goto(url + '/?studio')
  await btn(one, 'Save or share').waitFor()
  const input = one.locator('input[type=file][accept*=".forma"]').first()
  await input.setInputFiles({ name: 'Ours.forma', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(song)) })
  await btn(one, 'Mute Piano').waitFor()
  await btn(one, 'Save or share').click()
  await btn(one, 'Share with people').click()
  await btn(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await btn(two, 'Mute Piano').waitFor()
  await btn(one, 'Close dialog').click()
  const zip = zipSync({ 'Drums.wav': files[0].data, 'Bass.wav': files[1].data })
  await input.setInputFiles({ name: 'Stems.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  const dialog = one.getByRole('dialog', { name: 'Bring in your stems' })
  await dialog.getByRole('button', { name: /· 2 tracks$/ }).waitFor()
  await dialog.getByRole('tab', { name: /Add to/ }).or(dialog.getByRole('button', { name: /Add to “/ })).first().click()
  await btn(two, 'Mute Piano').click()
  await one.waitForFunction(() => document.querySelector('[aria-label="Mute Piano"]')?.matches('.active,[aria-pressed=true]'))
  await dialog.getByRole('button', { name: 'Add to the song · 2 tracks' }).click()
  await one.getByText('Added 2 tracks').waitFor()
  await btn(two, 'Mute Bass').waitFor()
  for (const p of [one, two]) {
    const now = await save(p)
    assert.deepEqual(now.tracks.map((t) => [t.name, t.mute]).toSorted(), [['Bass', false], ['Drums', false], ['Piano', true]])
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Stems join a shared song that someone else is changing')
} catch (e) {
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0].screenshot({ path: '/tmp/stem-together-' + i + '.png' })
  throw e
} finally {
  await browser.close()
}
