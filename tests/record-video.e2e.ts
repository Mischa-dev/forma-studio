import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { strFromU8, unzipSync } from 'fflate'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import { docSchema, type Doc } from '../src/suite/model'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--auto-select-desktop-capture-source=Entire screen',
  ],
})
const context = await browser.newContext({ viewport: { width: 1440, height: 980 } })
const page = await context.newPage()
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const field = (name: string) => page.getByLabel(name, { exact: true }).first()
const timer = page.getByRole('timer')
async function download(name: string) {
  const [f] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), click(name)])
  return { name: f.suggestedFilename(), data: await readFile(await f.path()) }
}
async function project() {
  await click('File menu')
  const { data } = await download('Download project')
  const files = unzipSync(data)
  return { doc: docSchema.parse(JSON.parse(strFromU8(files['project.json']))), files }
}
const clips = (d: Doc) =>
  d.items
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((i) => ({
      i,
      track: d.lanes.findIndex((l) => l.id === i.lane),
      src: d.sources.find((s) => s.id === i.source)!,
    }))
const added = () => page.getByText('Recording added to the timeline').waitFor({ timeout: 30000 })
try {
  await page.goto((process.env.STUDIO_URL || 'http://localhost:3001') + '/?video&new')
  await click('Create project')

  // The camera, with a pause in the middle that must not be in the movie.
  await click('Record screen or camera')
  await click('Camera')
  await page.getByLabel('Camera preview').waitFor()
  await click('Start recording')
  await timer.waitFor()
  await page.waitForTimeout(1500)
  await click('Pause')
  const held = await timer.innerText()
  await page.waitForTimeout(1500)
  assert.equal(await timer.innerText(), held, 'A paused recording must not count on')
  await click('Resume')
  await page.waitForTimeout(1000)
  await click('Close')
  assert.ok(await timer.isVisible(), 'Closing the window must not lose a running recording')
  await click('Stop and add')
  await added()
  let { doc } = await project()
  assert.equal(doc.items.length, 1)
  const [camera] = clips(doc)
  assert.equal(camera.i.type, 'video')
  assert.equal(camera.src.hasAudio, true, 'The voice stays with the camera picture')
  assert.ok(camera.src.duration > 2 && camera.src.duration < 4, 'Pauses are left out: ' + camera.src.duration)

  // Screen, camera and voice at the playhead, which already has a clip on it.
  await page.keyboard.press('Home')
  await click('Record screen or camera')
  await click('Screen and camera')
  await page.getByLabel('Camera preview').waitFor()
  await click('Start recording')
  await timer.waitFor()
  await page.waitForTimeout(2200)
  await click('Stop and add')
  await added()
  const second = await project()
  doc = second.doc
  assert.equal(doc.items.length, 3)
  const fresh = clips(doc).filter((c) => c.i.id !== camera.i.id)
  const screen = fresh.find((c) => c.i.name.startsWith('Screen'))!,
    corner = fresh.find((c) => c.i.name.startsWith('Camera'))!
  assert.ok(
    corner.track < screen.track && screen.track < fresh.length + 2,
    'The camera sits above the screen',
  )
  assert.notEqual(screen.i.lane, camera.i.lane, 'A recording must not land on top of another clip')
  assert.ok(corner.i.w < doc.width / 3 && corner.i.x > doc.width / 2 && corner.i.y > doc.height / 2)
  assert.ok(Math.abs(corner.i.start - screen.i.start) < 0.5, 'Both start together')

  // The files can be searched and know their length, unlike raw recordings.
  for (const { src } of clips(doc)) {
    const name = Object.keys(second.files).find((n) => n.includes(src.id))!
    const input = new Input({ source: new BufferSource(second.files[name]), formats: ALL_FORMATS })
    const track = (await input.getPrimaryVideoTrack())!
    assert.ok((await track.computeDuration()) > 1.5)
    assert.ok(
      Math.abs((await input.getDurationFromMetadata())! - src.duration) < 0.3,
      'The file knows its length',
    )
    input.dispose()
  }
  // Once it is safely in the project, no working files stay behind.
  const left = await page.evaluate(async () => {
    const names: string[] = []
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('forma-recordings')
    for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(n)
    return names
  })
  assert.deepEqual(left, [])

  // A tab that crashes while recording keeps what it had.
  await click('Record screen or camera')
  await click('Camera')
  await page.getByLabel('Camera preview').waitFor()
  await click('Start recording')
  await timer.waitFor()
  await page.waitForTimeout(6500)
  page.on('dialog', (d) => void d.accept())
  await page.reload()
  await page.getByLabel('Video monitor').waitFor()
  await click('Record screen or camera')
  await page.getByText('was not finished').waitFor()
  await click('Add to timeline')
  await page.waitForFunction(() => document.querySelectorAll('.vt-clip').length === 4)
  assert.equal((await project()).doc.items.length, 4)

  // Newer compression, where this computer has it.
  await click('Save or share')
  await field('Frame size').selectOption('360p')
  const kinds = await field('Compression').locator('option').allInnerTexts()
  assert.equal(kinds.length, 3)
  await field('Compression').selectOption('AV1')
  await page.waitForTimeout(400)
  if (await page.getByText('can’t make AV1').isVisible()) console.log('No AV1 encoder here')
  else {
    const { name, data } = await download('Export MP4')
    assert.match(name, /\.mp4$/)
    const input = new Input({ source: new BufferSource(data), formats: ALL_FORMATS })
    assert.equal((await input.getPrimaryVideoTrack())!.codec, 'av1')
    input.dispose()
  }
  assert.deepEqual(errors, [])
  console.log('Video recording: camera, screen, pauses, recovery and AV1 export work')
} catch (e) {
  await page.screenshot({ path: '/tmp/record-video.png' })
  throw e
} finally {
  await browser.close()
}
