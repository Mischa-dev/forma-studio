import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile, stat } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { unzipSync, strFromU8 } from 'fflate'

const env = process.env
const host = 'http://127.0.0.1:34689'
const server = env.STUDIO_URL
  ? null
  : spawn(
      process.execPath,
      env.STUDIO_BUNDLE ? [env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts'],
      {
        env: { ...env, PORT: '34689', HOST: '127.0.0.1', FORMA_DATA: '' },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    )
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors = []
const test = env.TEST_APPS?.split(',') || ['photo', 'board', 'video']
const url = env.STUDIO_URL || host
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
page.on('console', (msg) => {
  if (['warning', 'error'].includes(msg.type())) console.log(msg.text().slice(0, 160))
})
page.setDefaultTimeout(12000)
const btn = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => btn(name).click()
const text = (name) => page.getByText(name, { exact: true }).first()
const label = (name) => page.getByLabel(name, { exact: true }).first()
const canvas = () => page.locator('.s-stage')
const file = async (name) => {
  await click('File menu')
  await click(name)
}
async function change(name, value) {
  const input = label(name)
  await input.fill(String(value))
  await input.press('Enter')
}
async function drag(a, b) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 12 })
  await page.mouse.up()
}
async function download(fn, timeout = 30000) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout }), fn()])
  return { path: await file.path(), name: file.suggestedFilename() }
}
async function bundle() {
  const result = await download(() => file('Download project'))
  const zip = unzipSync(await readFile(result.path))
  return { result, zip, doc: JSON.parse(strFromU8(zip['project.json'])) }
}
async function waitSaved() {
  await page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached', timeout: 30000 })
}
async function exportPicture(format) {
  await click('Save or share')
  await click(format)
  return download(() => click('Export ' + format))
}
async function testPhoto() {
  await page.goto(url)
  await click('Open Photo')
  await click('See an example')
  await canvas().waitFor()
  await page.locator('.s-hist').waitFor()
  assert.equal(await page.locator('.s-layer').count(), 10)
  await click('Noir')
  await waitSaved()
  const link = page.url()
  assert.match(link, /#photo=[a-f0-9]{32}/)
  await click('Version history')
  await label('Version name').fill('First print')
  await click('Save version')
  await page.locator('.s-version').filter({ hasText: 'First print' }).waitFor()
  await click('Close')
  await page.keyboard.press('t')
  await canvas().click()
  const title = label('Edit text')
  await title.fill('Evening')
  await title.press('Tab')
  await waitSaved()
  await page.reload()
  await canvas().waitFor()
  await click('Evening')
  assert.equal(await label('Edit text').inputValue(), 'Evening')
  await click('Transform')
  const original = await label('Position X').inputValue()
  await change('Position X', 450)
  await waitSaved()
  assert.equal(await label('Position X').inputValue(), '450')
  await page.keyboard.press('Control+z')
  assert.equal(await label('Position X').inputValue(), original)
  await page.keyboard.press('Control+Shift+z')
  assert.equal(await label('Position X').inputValue(), '450')
  await click('Version history')
  await click('Restore')
  await click('Confirm restore')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await waitSaved()
  assert.equal(await page.locator('.s-layer').count(), 10)
  await page.keyboard.press('b')
  const b = await canvas().boundingBox(),
    start = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  await drag(start, { x: start.x + 45, y: start.y + 34 })
  await waitSaved()
  const { result, doc, zip } = await bundle()
  assert.equal(doc.kind, 'photo')
  assert.equal(doc.items.at(-1).strokes.length, 1)
  assert.ok(doc.items.at(-1).strokes[0].points.length >= 5)
  assert.equal(doc.items[1].grade.mono, 100)
  assert.ok(zip['media/' + doc.sources[0].id]?.length > 10000)
  const png = await exportPicture('PNG')
  const buf = await readFile(png.path)
  assert.equal(buf.readUInt32BE(16), 1024)
  assert.equal(buf.readUInt32BE(20), 1024)
  assert.ok(buf.length > 500000)
  const psd = await exportPicture('PSD')
  assert.match(psd.name, /\.psd$/)
  const p = await readFile(psd.path)
  assert.equal(p.subarray(0, 4).toString(), '8BPS')
  assert.equal(p.readUInt32BE(18), 1024)
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Round trip')
  await click('Create project')
  await canvas().waitFor()
  const importInput = page.locator('.suite>input[type=file]')
  await importInput.setInputFiles({ name: psd.name, mimeType: 'image/vnd.adobe.photoshop', buffer: p })
  await page.locator('.s-layer').first().waitFor({ timeout: 30000 })
  await waitSaved()
  assert.ok((await page.locator('.s-layer').count()) >= 8)
  const beforeArchive = page.url()
  await importInput.setInputFiles({
    name: result.name,
    mimeType: 'application/zip',
    buffer: await readFile(result.path),
  })
  await page.waitForURL((u) => u.href !== beforeArchive)
  await page.getByText('Warm film', { exact: true }).waitFor()
  await text('Afterglow · Cover').waitFor()
  assert.equal(await page.locator('.s-layer').count(), 11)
  assert.notEqual(page.url(), link)
  await page.keyboard.press('c')
  await label('Ratio').selectOption('16:9')
  await click('Crop')
  await waitSaved()
  const cropped = await bundle()
  assert.equal(cropped.doc.height, 576)
  await click('Save or share')
  await click('Send to workspace')
  await click('Add PNG to media shelf')
  await click('Media shelf')
  await page.locator('.s-sample img').waitFor()
  await click('Close')
  await page.goto(url)
  await text('Afterglow · Cover').waitFor()
  // The edited example, the new PSD import, and the restored archive.
  assert.notEqual(beforeArchive, link)
  assert.equal(await page.locator('.s-device-entry').count(), 3)
  console.log(
    'PASS · Photo → versions, autosave, undo, brush, layered PSD, PNG, portable archive, crop and local shelf.',
  )
}
async function testBoard() {
  await page.goto(url + '/?board')
  await canvas().waitFor()
  await click('New note')
  await label('Card heading').fill('Shoot list')
  await label('Card body').fill('Start on the ocean')
  await waitSaved()
  await click('Light reference')
  await click('Extract palette')
  await page.locator('.s-layer-name').filter({ hasText: 'Sampled palette' }).waitFor()
  const first = await bundle()
  const swatches = first.doc.items.find((i) => i.name === 'Sampled palette')
  assert.equal(swatches.colors.length, 5)
  assert.equal(new Set(swatches.colors).size, 5)
  await click('Release checklist')
  await label('Cut a 15-second teaser').check()
  await click('Frame selection')
  await label('Frame title').fill('First shot')
  await click('Play storyboard')
  await click('Stop presenting')
  const result = await bundle()
  assert.equal(result.doc.items.find((i) => i.type === 'tasks').checks[2], true)
  assert.equal(result.doc.items.find((i) => i.type === 'frame').name, 'First shot')
  const png = await exportPicture('PNG')
  assert.ok((await stat(png.path)).size > 5000)
  await waitSaved()
  await page.reload()
  await text('First shot').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Toggle properties and frames')
  await click('Frames')
  await text('1. First shot').waitFor()
  await click('Close panels')
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log(
    'PASS · Boards → notes, extracted colors, checklist, storyboard, presentation, PNG, mobile drawer.',
  )
}

async function testVideo() {
  await page.goto(url + '/?video')
  await page.locator('.vt-film').first().waitFor()
  await page.locator('.vt-wave').waitFor()
  const clips = page.locator('.vt-clip')
  assert.equal(await clips.count(), 11)
  const monitor = page.locator('.vm-frame')
  await page.waitForFunction(() => document.querySelector('.vm-frame')?.width === 960)
  await click('Play Space')
  await btn('Pause Space').waitFor()
  await page.waitForFunction(() => document.querySelector('.vm-time')?.textContent !== '00:00:00')
  await click('Pause Space')
  await page.keyboard.press('Home')
  await text('00:00:00').waitFor()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await page.locator('.vm-time', { hasText: '00:01:06' }).waitFor()
  await page.keyboard.press('o')
  await page.locator('.vt-loop').waitFor()
  await page.keyboard.press('s')
  assert.equal(await clips.count(), 12)
  await page.keyboard.press('Control+z')
  assert.equal(await clips.count(), 11)
  await page.keyboard.press('Home')
  await click('Add caption')
  await label('Edit text').fill('A postcard from orbit')
  await label('Edit text').press('Tab')
  await change('Duration', 1)
  await waitSaved()
  await click('Save or share')
  await click('SRT')
  const srt = await download(() => click('Export SRT'))
  assert.match(await readFile(srt.path, 'utf8'), /00:00:00,000 --> 00:00:01,000\s+A postcard from orbit/)
  await click('Save or share')
  await click('Frame')
  const png = await download(() => click('Export Frame'))
  const frame = await readFile(png.path)
  assert.equal(frame.readUInt32BE(16), 1280)
  assert.ok(frame.length > 30000)
  await click('Save or share')
  await click('WAV')
  const wav = await download(() => click('Export WAV'))
  const track = await readFile(wav.path)
  assert.equal(track.subarray(0, 4).toString(), 'RIFF')
  assert.equal(track.readUInt32LE(24), 48000)
  assert.ok(Math.abs(track.length - 1.25 * 48000 * 2 * 3) < 1024)
  for (const format of ['MP4', 'WebM']) {
    await click('Save or share')
    await click(format)
    await label('Frame size').selectOption('360p')
    const movie = await download(() => click('Export ' + format), 90000)
    const bytes = await readFile(movie.path)
    assert.ok(bytes.length > 10000)
    if (format === 'MP4') assert.equal(bytes.subarray(4, 8).toString(), 'ftyp')
    else assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3)
    const input = page.locator('.suite>input[type=file]')
    await input.setInputFiles({ name: movie.name, mimeType: 'video/' + format.toLowerCase(), buffer: bytes })
    await waitSaved()
    await btn('Select source ' + movie.name).waitFor()
  }
  const count = await clips.count()
  await btn('Select source Drift.webm').dblclick()
  await page.locator('dialog').getByLabel('Source in', { exact: true }).fill('1')
  await page.locator('dialog').getByLabel('Source in', { exact: true }).press('Enter')
  await page.locator('dialog').getByLabel('Source out', { exact: true }).fill('2')
  await page.locator('dialog').getByLabel('Source out', { exact: true }).press('Enter')
  await click('Append')
  await waitSaved()
  assert.equal(await clips.count(), count + 1)
  assert.equal(await label('Duration').inputValue(), '1')
  await page.keyboard.press('k')
  await click('Motion')
  await btn('Next keyframe').waitFor()
  await click('Beat grid')
  await click('Zoom timeline in')
  await click('Fit timeline')
  await click('Mute Soundtrack')
  await waitSaved()
  const { doc } = await bundle()
  assert.equal(doc.kind, 'video')
  assert.equal(doc.lanes.find((l) => l.name === 'Soundtrack').mute, true)
  assert.ok(doc.items.at(-1).keys.length)
  assert.equal(doc.items.at(-1).offset, 1)
  assert.equal(doc.sources.length, 5)
  assert.equal(doc.sources.filter((s) => s.width === 640 && s.height === 360).length, 2)
  await page.reload()
  await text('A postcard from orbit').waitFor()
  assert.equal(await clips.count(), count + 1)
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Toggle media bin')
  await btn('Select source Drift.webm').waitFor()
  await click('Close media bin')
  await click('Toggle inspector')
  await click('Close inspector')
  await click('Add caption')
  await label('Edit text').fill('Mobile')
  await click('Close inspector')
  await page.locator('.vt-clip[aria-label*=Mobile]').waitFor()
  await waitSaved()
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log(
    'PASS · Video → playback, frame edits, SRT, frame, WAV, MP4, WebM, round-trip, source trims, keyframes, phone UI.',
  )
}

try {
  if (server && !server.stdout.readableLength) await once(server.stdout, 'data')
  if (test.includes('photo')) await testPhoto()
  if (test.includes('board')) await testBoard()
  if (test.includes('video')) await testVideo()
  assert.deepEqual(errors, [])
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-700))
  if (env.TEST_SHOTS) await page.screenshot({ path: env.TEST_SHOTS })
  throw e
} finally {
  await browser.close()
  server?.kill()
}
