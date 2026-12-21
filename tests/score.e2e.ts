import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
let page: Page
const url = env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
async function fresh() {
  if (page) await page.close()
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => {
    console.log(e)
    errors.push(e.message)
  })
  page.setDefaultTimeout(15000)
}
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const text = (t: string) => page.getByText(t, { exact: true }).first()
const label = (t: string) => page.getByLabel(t, { exact: true }).first()
const region = (name: string) => page.locator('.region').filter({ hasText: name }).first()
const selected = () => page.locator('.region.chosen')
async function song() {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await dl.path(), 'utf8'))
}
async function drag(x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 10 })
  await page.mouse.up()
}
const shot = async (name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
import { blank, makeTrack } from '../src/music'
import type { Note } from '../src/model'
import { zipSync, strToU8 } from 'fflate'
import { writeMusicXML } from '../src/notation/musicxml'
function fixture() {
  const p = blank()
  p.name = 'Play & write <a score>'
  p.key = 'D minor'
  p.tracks = [makeTrack('piano', 0), makeTrack('drums', 1)]
  p.bpm = 107
  p.beats = 4
  p.beatUnit = 4
  p.tempos = [{ id: 'rate', beat: 4, bpm: 129 }]
  p.meters = [{ id: 'meter', beat: 4, beats: 6, unit: 8 }]
  p.chords = [
    { id: 'c1', root: 2, quality: 'm7', beat: 0, duration: 4 },
    { id: 'c2', root: 5, quality: '', bass: 0, beat: 4, duration: 6 },
  ]
  p.markers = [{ id: 'chorus', name: 'A & B', beat: 4, color: '#b6f569' }]
  function n(pitch: number, start: number, duration: number): Note {
    return { id: 'n' + pitch + '_' + Math.round(start * 1000), pitch, start, duration, velocity: 0.77 }
  }
  p.tracks[0].name = 'Echoes'
  p.tracks[0].clips = [
    {
      id: 'part',
      name: 'Phrase',
      start: 0,
      duration: 10,
      notes: [
        n(38, 0, 3.5),
        n(45, 0, 3.5),
        n(62, 0, 1),
        n(65, 0, 1),
        n(69, 0, 1),
        n(70, 1, 0.5),
        n(72, 1.5, 0.5),
        n(74, 2, 0.5),
        n(69, 2.5, 1),
        n(65, 3.5, 1.5),
        n(41, 4, 3),
        n(48, 4, 3),
        n(67, 5, 1 / 3),
        n(69, 5 + 1 / 3, 1 / 3),
        n(70, 5 + 2 / 3, 1 / 3),
        n(72, 6, 1),
        n(50, 7, 3),
        n(65, 7, 3),
      ],
    },
  ]
  p.tracks[1].name = 'Kitchen Kit'
  p.tracks[1].clips = [
    {
      id: 'part2',
      name: 'Kitchen',
      start: 0,
      duration: 10,
      notes: [n(36, 0, 0.25), n(42, 0, 0.125), n(38, 1, 0.25), n(36, 1.5, 0.25), n(46, 3, 0.5), n(49, 4, 1)],
    },
  ]
  p.loopEnd = 10
  return p
}
async function downloaded(action: string) {
  await click('Score files')
  const [dl] = await Promise.all([page.waitForEvent('download'), text(action).click()])
  return dl
}
const view = () => page.locator('.sc-bar canvas[data-ready=true]').first()
const upload = () => page.locator('.shell>input[type=file]')
async function empty() {
  await click('File menu')
  await click('New project')
  await label('Name').fill('Empty')
  await click('Create project')
  await page.locator('.region').first().waitFor({ state: 'detached' })
}
try {
  await fresh()
  await page.goto(url + '/?studio')
  await region('Glass Hook').waitFor()
  await region('Glass Hook').click()
  await click('More editors')
  await click('Score')
  await view().waitFor()
  await shot('notation-demo')
  await empty()
  const src = fixture()
  const buffer = Buffer.from(writeMusicXML(src))
  await upload().setInputFiles({
    name: 'part.musicxml',
    mimeType: 'application/vnd.recordare.musicxml+xml',
    buffer,
  })
  await view().waitFor()
  await shot('notation-score')
  const init = await song()
  assert.equal(init.name, src.name)
  assert.equal(init.bpm, 107)
  assert.equal(init.key, 'D minor')
  assert.equal(init.tempos?.[0].bpm, 129)
  assert.equal(init.meters?.[0].beats, 6)
  assert.equal(init.markers?.[0].name, 'A & B')
  assert.equal(init.chords?.[1].bass, 0)
  assert.equal(init.tracks[1].instrument, 'drums')
  for (const [j, t] of init.tracks.entries()) {
    const list = t.clips[0].notes
    const orig = src.tracks[j].clips[0].notes.slice().sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    assert.equal(list.length, orig.length)
    for (const [n, k] of list.entries()) {
      assert.equal(k.pitch, orig[n].pitch)
      assert.ok(Math.abs(k.start - orig[n].start) < 1e-5)
      assert.ok(Math.abs(k.duration - orig[n].duration) < 1e-5)
      assert.ok(Math.abs(k.velocity - orig[n].velocity) < 1e-5)
    }
  }
  await label('Score display grid').selectOption('1/8 T')
  await click('Next score note')
  await shot('notation-chosen')
  await click('Raise a semitone')
  await click('Piano Roll')
  assert.equal((await song()).tracks[0].clips[0].notes[0].pitch, 39)
  await page.keyboard.press('Control+z')
  assert.equal((await song()).tracks[0].clips[0].notes[0].pitch, 38)
  await click('More editors')
  await click('Score')
  await view().waitFor()
  await click('Draw notes')
  const r = (await view().boundingBox())!
  await page.mouse.click(r.x + 242, r.y + 87)
  const added = await song()
  assert.equal(added.tracks[0].clips[0].notes.length, init.tracks[0].clips[0].notes.length + 1)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Delete')
  assert.equal((await song()).tracks[0].clips[0].notes.length, init.tracks[0].clips[0].notes.length)
  const xml = await readFile(await (await downloaded('Song as MusicXML')).path())
  const dl = await downloaded('Part as PDF')
  const pdf = await readFile(await dl.path())
  assert.ok(pdf.length > 10000 && pdf.toString('ascii', 0, 4) === '%PDF')
  if (env.TEST_SHOTS) await dl.saveAs('/tmp/score.pdf')
  await empty()
  const zipped = zipSync({
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="parts/notes.xml"/></rootfiles></container>',
    ),
    'parts/notes.xml': xml,
    'image.png': new Uint8Array([1, 2]),
  })
  await upload().setInputFiles({
    name: 'piece.mxl',
    mimeType: 'application/vnd.recordare.musicxml',
    buffer: Buffer.from(zipped),
  })
  await view().waitFor()
  assert.equal((await song()).tracks.length, 2)
  await page.setViewportSize({ width: 360, height: 760 })
  await shot('notation-phone')
  await click('Next score note')
  await click('Raise a semitone')
  await click('Score files')
  await shot('notation-mobile-menu')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Score with MusicXML and MXL, voices, tied MIDI, drums, bar changes, harmony, keyboard, piano roll undo, PDF and phone.',
  )
} catch (e) {
  await page.screenshot({ path: env.TEST_SHOTS || '/tmp/score-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-560))
  throw e
} finally {
  await browser.close()
}
