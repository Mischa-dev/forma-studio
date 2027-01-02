import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { blank, makeTrack } from '../src/music'
import { button, region, save } from './phraseSession'

// Eleven seconds of the full demo song: drums, bass, chords and a lead together.
const file = await readFile('Candy-Circuit.wav')
const at = file.indexOf('data') + 8
const bytes = file.readUInt32LE(28) * 11
const head = Buffer.from(file.subarray(0, at))
head.writeUInt32LE(at + bytes - 8, 4)
head.writeUInt32LE(bytes, at - 4)
const audio =
  'data:audio/wav;base64,' + Buffer.concat([head, file.subarray(at, at + bytes)]).toString('base64')
const source = makeTrack('audio')
source.name = 'Demo'
source.clips = [
  { id: 'mix', name: 'Whole song', audio, notes: [], sourceBpm: 120, start: 0, duration: 22, offset: 0 },
]
const song = { ...blank(), tracks: [source] }
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors: string[] = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => process.env.TEST_SHOTS && console.log(m.text()))
  const outside: string[] = []
  const home = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(home)) outside.push(r.url())
    if (r.method() !== 'GET' && (r.postData()?.length ?? 0) > 50000) outside.push(r.url())
  })
  const shot = (name: string) =>
    process.env.TEST_SHOTS ? page.screenshot({ path: '/tmp/forma-' + name + '.png' }) : undefined
  await page.goto(home + '/?studio')
  await button(page, 'Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Demo.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(page, 'Whole song').dblclick()
  await page.locator('.tabs button').filter({ hasText: 'Audio' }).click()
  await shot('split-dock')
  // Stopping halfway leaves the song alone.
  await button(page, 'Split into parts').click()
  await button(page, 'Split').click()
  await page.getByLabel('Splitting').waitFor()
  await button(page, 'Cancel').click()
  assert.deepEqual((await save(page)).tracks, song.tracks)

  await button(page, 'Split into parts').click()
  await shot('split')
  await button(page, 'Split').click()
  await page.getByLabel('Splitting').waitFor()
  await page.waitForTimeout(3000)
  await shot('split-busy')
  const began = Date.now()
  await page.getByRole('dialog', { name: 'Find chords' }).waitFor({ timeout: 180000 })
  if (process.env.TEST_SHOTS) console.log('split in', Date.now() - began)
  await page.getByRole('group', { name: 'Chords by bar' }).waitFor({ timeout: 60000 })
  await shot('chords')
  const dialog = page.getByRole('dialog', { name: 'Find chords' })
  assert.equal(await dialog.getByLabel('Recording speed').inputValue(), '154')
  await dialog.getByText('Set the song’s key to F# minor').waitFor()
  await button(page, 'Half').click()
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Recording speed"]')?.value === '77',
  )
  await button(page, 'Double').click()
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Recording speed"]')?.value === '154',
  )
  await dialog.getByRole('button', { name: 'Hear Bar 1,' }).click()
  await dialog.locator('.fc-bars [aria-pressed=true]').waitFor()
  await button(page, 'Add chords').click()
  await shot('after')
  const split = await save(page)
  const parts = split.tracks.filter((t) => t.id !== source.id)
  const [original] = split.tracks[0].clips
  assert.equal(original.muted, true)
  assert.equal(original.audio, audio)
  assert.deepEqual(
    parts.map((t) => t.name),
    ['Drums', 'Bass', 'Everything else'],
  )
  assert.equal(split.folders![0].name, 'Demo parts')
  for (const t of parts) {
    assert.ok(t.clips[0].audio!.startsWith('data:audio/flac'))
    assert.deepEqual([t.clips[0].start, t.clips[0].duration], [original.start, original.duration])
  }
  assert.deepEqual([split.bpm, split.key], [154, 'F# minor'])
  assert.deepEqual(
    split.chords!.slice(0, 5).map((c) => [c.beat, c.root, c.quality]),
    [
      [0, 6, 'm'],
      [4, 2, ''],
      [8, 6, 'm'],
      [12, 2, ''],
      [16, 9, ''],
    ],
  )
  // One step back removes the chords, and the next the parts.
  await page.keyboard.press('Control+z')
  assert.equal((await save(page)).chords?.length ?? 0, 0)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await save(page)).tracks, song.tracks)

  // Straight to a band, from the whole recording.
  await region(page, 'Whole song').dblclick()
  await button(page, 'Find chords').click()
  await button(page, 'Add chords and a band').click()
  await page.getByRole('dialog', { name: 'Session players' }).waitFor()
  await shot('band')
  await button(page, 'Add the band').click()
  const banded = await save(page)
  assert.ok(banded.tracks.length > 3)
  // The song now has other parts, so its speed is no longer the recording's to set.
  await region(page, 'Whole song').dblclick()
  await button(page, 'Find chords').click()
  await dialog.getByText('Using the song’s own bars, at 154 BPM.').waitFor()
  await dialog.getByRole('group', { name: 'Chords by bar' }).waitFor()
  assert.equal(await dialog.getByText('Match the song to this recording').count(), 0)
  // Played backwards, the chords come in the opposite order.
  await button(page, 'Cancel').click()
  const names = () => dialog.locator('.fc-bars strong').allTextContents()
  await button(page, 'Reverse audio').click()
  await button(page, 'Find chords').click()
  await dialog.getByRole('group', { name: 'Chords by bar' }).waitFor()
  assert.equal((await names()).at(-1), 'F#m')
  assert.ok((await names()).slice(0, 4).includes('A'), 'A is heard early when reversed')
  await page.setViewportSize({ width: 360, height: 700 })
  await shot('chords-small')
  assert.deepEqual(outside, [], 'Nothing leaves the computer')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
console.log('split parts e2e passed')
