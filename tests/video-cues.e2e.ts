import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import { blank, makeTrack } from '../src/music'
import { uid } from '../src/model'
import type { Doc } from '../src/suite/model'
import { button, region, save } from './phraseSession'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 910 }, hasTouch: true })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
const click = (n: string) => button(page, n).click()
const archive = async () => {
  await click('File menu')
  const [file] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  return JSON.parse(strFromU8(unzipSync(await readFile(await file.path()))['project.json'])) as Doc
}
const drums = makeTrack('drums', 1)
drums.name = 'Syncopated drum kit'
drums.clips = [
  {
    name: 'Skippy',
    id: 'part',
    start: 0,
    duration: 10,
    notes: [
      [1, 36],
      [3.8, 36],
      [4, 36],
      [4, 42],
      [4.25, 38],
      [5.5, 60],
      [7, 36],
      [8, 36],
    ].map(([start, pitch]) => ({ id: uid(), start, pitch, velocity: 0.8, duration: 0.4 })),
  },
]
const keys = makeTrack('lead')
keys.clips = [
  {
    id: 'fill',
    name: 'Pickup',
    start: 0,
    duration: 12,
    notes: [{ id: uid(), start: 1, pitch: 68, velocity: 0.8, duration: 0.2 }],
  },
]
const song = {
  ...blank(),
  name: 'Paper rhythm',
  loopStart: 4,
  loopEnd: 8,
  tempos: [{ id: 'half', beat: 6, bpm: 60 }],
  tracks: [keys, drums],
  markers: [{ id: 'cue', name: 'Verse', color: '#ffaadd', beat: 5 }],
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?photo&demo')
  await page.locator('.s-hist').waitFor()
  await click('Save or share')
  await click('Send to workspace')
  await click('Add PNG to media shelf')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await click('Switch workspace')
  await page.locator('.switch-row').filter({ hasText: 'Music' }).click()
  await click('See an example')
  await region(page, 'Glass Hook').waitFor()
  await page
    .locator('input[type=file][accept*=".forma"]')
    .setInputFiles({
      name: 'Paper rhythm.forma',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(song)),
    })
  await region(page, 'Skippy').waitFor()
  await click('File menu')
  await click('Send to workspace…')
  const source = page.getByLabel('Video markers', { exact: true })
  assert.equal(await source.inputValue(), '')
  await click('Cover')
  await click('Loop')
  await page.locator('.mb-art img').waitFor()
  await source.selectOption(keys.id)
  await page.getByText(/No active note starts/).waitFor()
  assert.ok(await button(page, 'Create in Video').isDisabled())
  await page.setViewportSize({ width: 320, height: 660 })
  await source.selectOption(drums.id)
  const pad = page.getByLabel('Drum pad', { exact: true })
  await pad.selectOption({ label: 'Kick' })
  await page.getByText(/3 MIDI markers replace/).waitFor()
  const modal = page.locator('.s-modal-body')
  assert.ok(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await button(page, 'Create in Video').scrollIntoViewIfNeeded()
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/forma-note-cues.png' })
  await button(page, 'Create in Video').tap()
  await page.locator('.vt-clip').first().waitFor({ timeout: 60000 })
  await page.setViewportSize({ width: 1440, height: 910 })
  const doc = await archive()
  assert.deepEqual(
    doc.markers.map((m) => m.at),
    [0, 0.75, 2],
  )
  assert.deepEqual(
    doc.markers.map((m) => m.name),
    ['Kick 1', 'Kick 2', 'Kick 3'],
  )
  const art = doc.items.find((i) => i.type === 'image')!
  assert.equal(art.duration, 3)
  await page.locator('.vt-clip').filter({ hasText: art.name }).first().click()
  await click('Cut to beat')
  await click('Pulse clip')
  await click('Markers')
  await page.getByText('3 pulses', { exact: true }).waitFor()
  await click('Add pulses')
  await page.locator('.ve-montage').waitFor({ state: 'detached' })
  const after = await archive()
  const peaks = after.items
    .find((i) => i.type === 'image')!
    .keys!.filter((k) => (k.values.scale || 0) > 1)
    .map((k) => k.at)
  assert.deepEqual(peaks, [0, 23 / 30, 2])
  await click('Switch workspace')
  await page.locator('.switch-row').filter({ hasText: 'Music' }).click()
  await region(page, 'Skippy').waitFor()
  const reopened = await save(page)
  assert.deepEqual(reopened.markers, song.markers)
  assert.deepEqual(reopened.tracks[1].clips[0].notes, drums.clips[0].notes)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Photo to Music to Video, 320 px touch, empty range, loop, tempo map, kick aliases, marker pulses, intact song. Peaks:',
    peaks,
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-850), errors)
  throw e
} finally {
  await browser.close()
}
