import { strict as assert } from 'node:assert'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync } from 'fflate'
import * as Tone from '@tonejs/midi'
import { readProject } from '../src/media'
import { makeStems, songBpm } from './stemFixture'
import { difference, pcm } from './stemCheck.mjs'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
const { files, mix, empty, seconds } = makeStems(10)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(20000)
const btn = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).first()
const wave = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer })
const dialog = page.getByRole('dialog', { name: 'Bring in your stems' })
const ready = (n: number) => dialog.getByRole('button', { name: new RegExp('· ' + n + ' tracks?$') })
const heads = () =>
  page.getByRole('region', { name: 'Mixer' }).locator('input[aria-label$=" name"]').evaluateAll((x) => x.map((e) => (e as HTMLInputElement).value))
async function save(name: string, more?: () => Promise<void>) {
  await btn('Save or share').click()
  const panel = page.getByRole('dialog')
  if (name !== 'Forma project') {
    await page.getByLabel('WAV depth').selectOption('32')
    await page.getByLabel('Sample rate').selectOption('44100')
    await page.getByLabel('Range', { exact: true }).selectOption('0')
    await page.getByLabel('Loudness', { exact: true }).selectOption('0')
  }
  await more?.()
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    panel.locator('button', { hasText: name }).first().click(),
  ])
  return readFile(await file.path())
}
const project = async () => readProject((await save('Forma project')).toString('utf8'))

try {
  // From the start screen: the files, in a muddle, with the finished song and an unused track.
  await page.goto(url + '/?studio&new')
  await page
    .getByLabel('Bring in stems')
    .setInputFiles([
      wave('Paper Moons - Mixdown.wav', mix),
      ...files.toReversed().map((f) => wave(f.name, f.data)),
      wave('Paper Moons - Ad libs.wav', empty),
    ])
  await ready(7).waitFor()
  assert.equal(await dialog.getByLabel('Song name').inputValue(), 'Paper Moons')
  assert.equal(await dialog.getByLabel('Speed').inputValue(), String(songBpm))
  assert.ok(!(await dialog.getByLabel('Use Ad libs').isChecked()))
  assert.ok(await dialog.getByText('Full mix', { exact: true }).isVisible())
  assert.ok(await dialog.getByText(/comes in muted/).isVisible())
  await dialog.getByLabel('Name of Paper Moons - Guitar.wav').fill('Clean guitar')
  await ready(7).click()
  await page.getByText('Added 7 tracks, all lined up at bar 1.').waitFor()
  const made = await project()
  assert.equal(made.name, 'Paper Moons')
  assert.equal(made.bpm, songBpm)
  assert.deepEqual(made.tracks.map((t) => t.name).toSorted(), [
    '808 Bass', 'Clean guitar', 'Drums', 'Harmony Vocal', 'Keys', 'Lead Vocal', 'Mixdown',
  ])
  assert.deepEqual(made.tracks.filter((t) => t.mute).map((t) => t.name), ['Mixdown'])
  for (const t of made.tracks) {
    assert.equal(t.clips.length, 1)
    assert.equal(t.clips[0].start, 0)
    assert.match(t.clips[0].audio!, /^data:audio\/flac;/)
  }
  // Untouched, the song is the mixdown: same place, same level, nothing added.
  const original = pcm(mix)
  const first = difference(original, pcm(await save('Stereo WAV')))
  console.log('difference from the mixdown', first.toFixed(1), 'dB')
  assert.ok(first < -70, 'The song differs from its mixdown by ' + first.toFixed(1) + ' dB')

  // Edit, undo, redo, and still there after coming back.
  const mute = page.getByRole('button', { name: 'Mute Drums', exact: true }).first()
  await mute.click()
  await page.keyboard.press('Control+z')
  assert.equal((await project()).tracks.find((t) => t.name === 'Drums')!.mute, false)
  await page.keyboard.press('Control+Shift+z')
  await page.getByText('Saved', { exact: true }).first().waitFor()
  await page.reload()
  await btn('Save or share').waitFor()
  const again = await project()
  assert.equal(again.tracks.find((t) => t.name === 'Drums')!.mute, true)
  const drums = pcm(files.find((f) => f.name.includes('Drums'))!.data)
  const without = { rate: 44100, sides: original.sides.map((s, c) => s.map((v, i) => v - drums.sides[c][i])) }
  const second = difference(without, pcm(await save('Stereo WAV')))
  console.log('difference without drums', second.toFixed(1), 'dB')
  assert.ok(second < -70, 'Muted drums left ' + second.toFixed(1) + ' dB')

  // A ZIP of parts joins the open song, and one undo takes them all away.
  const before = again.tracks.length
  const zip = zipSync({
    'Paper Moons/Piano.wav': files[2].data,
    'Paper Moons/Guitar 2.wav': files[3].data,
    '__MACOSX/Paper Moons/._Piano.wav': new Uint8Array(200),
  })
  const input = page.locator('input[type=file][accept*=".forma"]').first()
  await input.setInputFiles({ name: 'Paper Moons stems.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  await ready(2).waitFor()
  await dialog.getByRole('tab', { name: /Add to/ }).or(dialog.getByRole('button', { name: /Add to “/ })).first().click()
  await dialog.getByRole('button', { name: 'Add to the song · 2 tracks' }).click()
  await page.getByText('Added 2 tracks').waitFor()
  assert.equal((await project()).tracks.length, before + 2)
  await page.keyboard.press('Control+z')
  assert.equal((await project()).tracks.length, before)

  // A song open already stays in the library when stems make a new one. A file
  // that is broken is named, and the notes come in muted.
  const midi = new Midi()
  midi.header.setTempo(songBpm)
  midi.addTrack().addNote({ midi: 60, time: 0, duration: 1 })
  midi.tracks[0].name = 'Keys notes'
  await btn('File menu').click()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Import stems/ }).or(page.getByRole('menuitem', { name: /Import stems/ })).first().click(),
  ])
  await chooser.setFiles([
    wave('Drums.wav', files[0].data),
    wave('Bass.wav', files[1].data),
    wave('Broken.wav', Buffer.concat([files[2].data.subarray(0, 40), Buffer.alloc(1.5e6)]).fill(85, 20, 22)),
    { name: 'Keys.mid', mimeType: 'audio/midi', buffer: Buffer.from(midi.toArray()) },
  ])
  await ready(3).waitFor()
  assert.ok(await dialog.getByLabel('Use Broken').isDisabled())
  await dialog.getByLabel('Song name').fill('Second try')
  await ready(3).click()
  await page.getByText(/notes are muted/).waitFor()
  const other = await project()
  assert.equal(other.name, 'Second try')
  assert.equal(other.tracks.length, 3)
  assert.ok(other.tracks.find((t) => t.clips[0].notes.length)!.mute)

  // Two recordings dropped on a song that has something in it land where they were
  // dropped, with no window in between.
  const loose = await mkdtemp(join(tmpdir(), 'takes-'))
  const takes = [join(loose, 'Verse.wav'), join(loose, 'Chorus.wav')]
  for (const t of takes) await writeFile(t, files[4].data)
  const lanes = (await page.locator('.region').first().boundingBox())!
  const mouse = await page.context().newCDPSession(page)
  const two = { items: [], files: takes, dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await mouse.send('Input.dispatchDragEvent', { type, x: lanes.x + 200, y: lanes.y + 20, data: two })
  await page.locator('.region', { hasText: 'Chorus' }).first().waitFor()
  assert.equal(await dialog.count(), 0)
  const landed = (await project()).tracks.flatMap((t) => t.clips).filter((c) => /Verse|Chorus/.test(c.name))
  assert.equal(landed.length, 2)
  for (const c of landed) assert.ok(c.start > 1, c.name + ' landed at ' + c.start)

  // A folder dropped on the song.
  const folder = join(await mkdtemp(join(tmpdir(), 'stems-')), 'Night Bus 140bpm')
  await mkdir(folder)
  for (const f of files.slice(0, 3)) await writeFile(join(folder, f.name.split(' - ')[1]), f.data)
  const box = (await page.locator('.region').first().boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const data = { items: [], files: [folder], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await cdp.send('Input.dispatchDragEvent', { type, x: box.x + 30, y: box.y + 20, data })
  await ready(3).waitFor()
  // The folder names the song and its speed.
  assert.equal(await dialog.getByLabel('Song name').inputValue(), 'Night Bus')
  assert.equal(await dialog.getByLabel('Speed').inputValue(), '140')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await project()).name, 'Second try')

  // Dropped in the wrong workspace, they are handed over and arrive as stems.
  await page.goto(url + '/?photo&demo')
  await page.locator('.s-hist').waitFor()
  await page.locator('input[type=file]').first().setInputFiles(files.slice(0, 3).map((f) => wave(f.name, f.data)))
  await btn('Open in Music').click()
  await ready(3).click({ timeout: 40000 })
  await page.getByText('Added 3 tracks').waitFor()
  assert.equal((await project()).tracks.length, 3)
  assert.ok(!page.url().includes('transfer='), page.url())
  // What was handed over is stored once, in the song, and not left behind as well.
  const left = () =>
    page.evaluate(
      () =>
        new Promise<number>((done, fail) => {
          const open = indexedDB.open('forma-suite-v1-local')
          open.onerror = () => fail(open.error)
          open.onsuccess = () => {
            const count = open.result.transaction('handoffs').objectStore('handoffs').getAll()
            count.onsuccess = () => {
              open.result.close()
              done(count.result.filter((h) => h.loose?.length).length)
            }
          }
        }),
    )
  await page.goto(url + '/?photo&demo')
  await page.locator('.s-hist').waitFor()
  await page.locator('input[type=file]').first().setInputFiles([
    wave(files[0].name, files[0].data),
    { name: 'Keys.mid', mimeType: 'audio/midi', buffer: Buffer.from(midi.toArray()) },
  ])
  await btn('Open in Music').click()
  await ready(2).click({ timeout: 40000 })
  await page.getByText('Added 2 tracks').waitFor()
  await page.waitForTimeout(500)
  assert.equal(await left(), 0)

  // Choosing files the moment a first visit opens must not lose them.
  for (let n = 0; n < 3; n++) {
    const visit = await browser.newContext()
    const first = await visit.newPage()
    await first.goto(url + '/?studio&new')
    await first.getByLabel('Bring in stems').setInputFiles(files.slice(0, 2).map((f) => wave(f.name, f.data)))
    await first.getByRole('button', { name: /· 2 tracks$/ }).waitFor()
    await visit.close()
  }
  assert.deepEqual(errors, [])
  console.log('stem import passed', seconds.toFixed(0) + ' s song')
} catch (e) {
  await page.screenshot({ path: '/tmp/stem-import-fail.png' })
  throw e
} finally {
  await browser.close()
}
