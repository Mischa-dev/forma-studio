import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
import { sample } from './performanceFixture'

const tone = sample(110)
const song = blank()
song.name = 'Folders'
song.tracks = [
  {
    ...makeTrack('audio', 0),
    name: 'Voice',
    clips: [
      {
        id: 'wave',
        name: 'Tone',
        start: 0,
        duration: 2,
        notes: [],
        audio: tone.audio,
        peaks: tone.peaks,
        sourceDuration: 1,
        offset: 0,
      },
    ],
  },
  ...['Keys', 'Pad', 'Lead'].map((name, i) => ({
    ...makeTrack('piano', i + 1),
    name,
    clips: [
      {
        id: 'c' + i,
        name: name + ' part',
        start: 0,
        duration: 4,
        notes: name === 'Lead' ? [] : [{ id: 'n', start: i, duration: 1, pitch: 60 + i * 4, velocity: 0.7 }],
      },
    ],
  })),
]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const item = (text: string | RegExp) => page.locator('.menu button', { hasText: text }).click()
const head = (name: string) => page.locator('.track-head', { hasText: name })
const names = () => page.locator('.track .track-name strong').allInnerTexts()
async function save() {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await button('Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Folders.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button('Voice · Tone').waitFor()

  // Shift-click two names, then put them in a folder from either one's menu.
  await head('Keys').locator('strong').click()
  await head('Pad')
    .locator('strong')
    .click({ modifiers: ['Shift'] })
  await head('Pad').hover()
  await head('Pad').locator('.menu-opener').last().click()
  await item('Put 2 tracks in a folder')
  await page.locator('.track.folder').waitFor()
  assert.deepEqual(await names(), ['Voice', 'Folder 1', 'Keys', 'Pad', 'Lead'])
  await button('Close Folder 1').click()
  assert.deepEqual(await names(), ['Voice', 'Folder 1', 'Lead'])
  await button('Mute Folder 1').click()
  let saved = await save()
  assert.equal(saved.folders![0].mute, true)
  assert.ok(saved.tracks.every((t) => !t.mute))
  await button('Mute Folder 1').click()
  await button('Open Folder 1').click()
  assert.equal(await page.locator('.track.in-folder').count(), 2)

  // Drag a name onto the folder, then undo it.
  const from = (await head('Lead').boundingBox())!,
    to = (await head('Folder 1').boundingBox())!
  await page.mouse.move(from.x + 20, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + to.height - 6, { steps: 6 })
  await page.locator('.track-drop.into').waitFor()
  await page.mouse.up()
  await page.locator('.track.in-folder').nth(2).waitFor()
  assert.deepEqual(await names(), ['Voice', 'Folder 1', 'Lead', 'Keys', 'Pad'])
  await page.keyboard.press('Control+z')
  await page.locator('.track.in-folder').nth(2).waitFor({ state: 'detached' })

  // Step recording: a note, a held chord, a rest, then one to take back.
  await button('Lead · Lead part').dblclick({ position: { x: 20, y: 20 } })
  await button('Step recording').click()
  await page.locator('.pr-step-bar').waitFor()
  await page.keyboard.press('a')
  await page.keyboard.down('d')
  await page.keyboard.down('g')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.up('d')
  await page.keyboard.up('g')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('s')
  await page.keyboard.press('f')
  await page.keyboard.press('Backspace')
  // A note let go during playback still ends, so the next one is not added to it.
  await page.keyboard.down('h')
  await button('Play (Space)').click()
  await page.keyboard.up('h')
  // Let the playhead get past the step it started on.
  await page.waitForFunction(() => {
    const [bar, beat] = [...document.querySelectorAll('.counter span')].map((el) => Number(el.textContent))
    return bar > 1 || beat > 2
  })
  await button('Pause (Space)').click()
  await button('Play (Space)').waitFor()
  await page.keyboard.press('j')
  const after = (await save()).tracks.find((t) => t.name === 'Lead')!.clips[0].notes
  const [held, next] = [69, 71].map((pitch) => after.find((n) => n.pitch === pitch)!)
  assert.notEqual(held.start, next.start)
  assert.equal((next.start * 4) % 1, 0, 'Back on the grid')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Escape')
  await page.locator('.pr-step-bar').waitFor({ state: 'detached' })
  saved = await save()
  const lead = saved.tracks.find((t) => t.name === 'Lead')!.clips[0]
  assert.deepEqual(
    lead.notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [60, 0, 0.25],
      [64, 0.25, 0.5],
      [67, 0.25, 0.5],
      [62, 1, 0.25],
    ],
  )

  // Stopping while a key is held down on screen really stops it.
  await button('Step recording').click()
  await page.locator('.pr-step-bar').waitFor()
  await page.getByRole('button', { name: 'Play C4', exact: true }).hover()
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.locator('.pr-step-bar').waitFor({ state: 'detached' })
  await page.mouse.up()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('a')
  assert.equal((await save()).tracks.find((t) => t.name === 'Lead')!.clips[0].notes.length, 4)

  // Other tracks show faintly behind, and stay chosen after a reload.
  await button('Show other tracks').click()
  await item('Keys')
  await page.locator('.pr-other-notes path').waitFor()
  await item('Pad')
  await page.locator('.pr-other-notes path').nth(1).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.pr-note').count(), 4, 'Faint notes are not notes of this clip')

  // All the way in, the recording is one wave and little of the song is on the page.
  // The slider zooms at the playhead, so go back to where the recording is.
  await page.locator('.counter').click()
  const slider = page.getByLabel('Timeline zoom')
  await slider.fill((await slider.getAttribute('max'))!).catch(async () => {
    await slider.press('End')
  })
  await page.locator('canvas.close-up.waveform').waitFor()
  const wide = await page
    .locator('.ruler')
    .first()
    .evaluate((el) => el.clientWidth)
  assert.ok(wide > 1e6, String(wide))
  await page.locator('.close-ruler span', { hasText: ' ms' }).first().waitFor()
  assert.ok((await page.locator('.close-ruler span').count()) < 200)
  // One dark column at most points, where a block of peaks would fill many rows.
  const thin = () =>
    page.locator('canvas.close-up.waveform').evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext('2d')!.getImageData(200, 0, 1, el.height)
      let rows = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] > 60) rows++
      return rows > 0 && rows < 8
    })
  for (let i = 0; !(await thin()); i++) {
    assert.ok(i < 40, 'The wave itself is drawn')
    await page.waitForTimeout(100)
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Folders, step recording, faint notes and zooming to single waves.')
} finally {
  await browser.close()
}
