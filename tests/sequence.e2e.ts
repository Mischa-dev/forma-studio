import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { item, nano, blank, type Doc } from '../src/suite/model'
import { caption } from '../src/video/timeline'
import { masterWav } from '../src/mastering'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1350, height: 860 } })
page.setDefaultTimeout(10000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const open = async (name: string) => {
  await click('Timeline edits')
  await click(name)
}
const field = (s: string) => page.getByLabel(s, { exact: true }).first()
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click(name)])
  return readFile(await file.path())
}
async function archive() {
  await click('File menu')
  return JSON.parse(strFromU8(unzipSync(await download('Download project'))['project.json'])) as Doc
}
try {
  const doc = blank('video', 320, 180)
  doc.name = 'Two cameras'
  doc.fps = 24
  const video = await readFile('public/art/drift.webm')
  const id = nano(),
    aid = nano()
  const rate = 48000,
    pcm = Float32Array.from(
      { length: 3 * rate },
      (_, i) => 0.22 * Math.sin((i / rate) * 2 * Math.PI * 220 * (1 + Math.floor(i / rate))),
    )
  const sound = new Uint8Array(
    await (
      await masterWav(
        { length: pcm.length, sampleRate: rate, numberOfChannels: 2, getChannelData: () => pcm },
        { bits: 16 },
      )
    ).arrayBuffer(),
  )
  doc.sources = [
    {
      id,
      name: 'Camera.webm',
      mime: 'video/webm',
      width: 1280,
      height: 720,
      bytes: video.length,
      duration: 160 / 24,
      hasAudio: false,
    },
    {
      id: aid,
      name: 'Clock.wav',
      mime: 'audio/wav',
      width: 0,
      height: 0,
      bytes: sound.length,
      duration: 3,
      hasAudio: true,
    },
  ]
  const line = caption(doc, doc.lanes[0].id, 'Hello um there', 0, 3)
  line.lyrics = { mode: 'Word', times: [0, 1 / 3, 2 / 3], color: '#ddffaa' }
  const shot = { x: 160, y: 90, w: 320, h: 180, source: id, duration: 3 }
  doc.items = [
    item('video', 'North', { ...shot, lane: doc.lanes[2].id }),
    item('video', 'South', { ...shot, lane: doc.lanes[1].id, grade: { invert: 100 }, offset: 1 }),
    item('audio', 'Clock', { source: aid, duration: 3, lane: doc.lanes[3].id }),
    line,
    item('text', 'Bug', {
      text: 'Logo',
      lane: doc.lanes[0].id,
      x: 40,
      y: 14,
      w: 70,
      h: 24,
      size: 14,
      start: 2.5,
      duration: 0.45,
      locked: true,
    }),
  ]
  doc.markers = [1.5, 2.5].map((at) => ({ id: nano(), at, name: 'Chapter', color: '#111122' }))
  const files = {
    'project.json': strToU8(JSON.stringify(doc)),
    ['media/' + id]: video,
    ['media/' + aid]: sound,
  }
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Angles.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  })
  await page.locator('.s-title').filter({ hasText: doc.name }).waitFor({ state: 'attached' })
  await open('Multicam')
  await page.locator('.sq-cam img').first().waitFor()
  await click('Switch to North')
  await field('Switch time (s)').fill('1.5')
  await click('Switch to South')
  await click('Build camera program')
  const program = await archive()
  assert.deepEqual(
    program.items.slice(-2).map((i) => [i.start, i.offset, i.muted]),
    [
      [0, 0, true],
      [1.5, 2.5, true],
    ],
  )
  await open('Nested sequences')
  await field('Sequence name').fill('Conversation')
  await click('Nest 2 clips')
  assert.equal((await archive()).items.at(-1)?.sequence?.[0].name, 'Conversation')
  await open('Nested sequences')
  await field('Destination (s)').fill('4')
  await click('Copy sequence')
  assert.equal((await archive()).items.at(-1)?.start, 5.5)
  await page.keyboard.press('Control+z')
  await open('Transcript cut')
  await field('Search transcript').fill('um')
  await field('Cut um').check()
  await page.locator('.sq-scroll button').first().click()
  await page.locator('img[alt="Transcript frame"]').waitFor()
  await click('Review selected')
  await page.setViewportSize({ width: 365, height: 740 })
  assert.ok(await page.locator('.sq-panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await click('Cut selected transcript')
  await page.setViewportSize({ width: 1350, height: 860 })
  const edit = await archive()
  assert.deepEqual(
    edit.items.filter((i) => i.type === 'caption').map((i) => i.text),
    ['Hello', 'there'],
  )
  assert.equal(edit.items.find((i) => i.locked)?.start, 2.5)
  assert.deepEqual(
    edit.markers.map((i) => i.at),
    [1.5],
  )
  assert.deepEqual(
    edit.items.filter((i) => i.sequence).map((i) => [i.start, i.duration, i.offset]),
    [
      [0, 1, 0],
      [1, 1, 3],
    ],
  )
  await click('Save or share')
  await click('WebM')
  await field('Frame size').selectOption('Source')
  const movie = await download('Export WebM')
  const result = await page.evaluate(async (s) => {
    const b = Uint8Array.from(atob(s), (q) => q.charCodeAt(0))
    const a = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(b.buffer)
    const pcm = a.getChannelData(0)
    const hz = [0.2, 1.2].map((t) => {
      let n = 0
      const at = Math.round(t * a.sampleRate)
      for (let k = at; k < at + a.sampleRate / 2; k++) if (pcm[k] < 0 && pcm[k + 1] >= 0) n++
      return n * 2
    })
    const v = document.createElement('video')
    v.muted = true
    v.src = 'data:video/webm;base64,' + s
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res()
      v.onerror = rej
    })
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 180
    const g = c.getContext('2d')!
    const colors: number[] = []
    for (const at of [0.3, 1.3]) {
      await new Promise<void>((res, rej) => {
        v.onseeked = () => res()
        v.onerror = rej
        v.currentTime = at
      })
      g.drawImage(v, 0, 0)
      const pixels = g.getImageData(20, 40, 280, 90).data
      colors.push(pixels.reduce((a, v, i) => a + (i % 4 === 3 ? 0 : v), 0) / (280 * 90 * 3))
    }
    return { hz, colors }
  }, movie.toString('base64'))
  assert.ok(Math.abs(result.hz[0] - 220) < 6 && Math.abs(result.hz[1] - 660) < 6, JSON.stringify(result))
  assert.ok(Math.abs(result.colors[0] - result.colors[1]) > 20, JSON.stringify(result))
  await page.keyboard.press('Control+z')
  assert.deepEqual(
    (await archive()).items.filter((i) => i.type === 'caption').map((i) => i.text),
    ['Hello um there'],
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS · multicam, expanded nests, word cut, locked overlay, markers, mobile, Undo, decoded WebM',
    result,
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-820))
  throw e
} finally {
  await browser.close()
}
