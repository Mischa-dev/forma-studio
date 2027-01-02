import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { stat, readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(20000)
// tsx names the functions inside evaluate() with this helper.
await page.addInitScript({ content: 'globalThis.__name = (f) => f' })
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
async function fill(name: string, value: string) {
  await label(name).fill(value)
  await label(name).press('Enter')
}
async function openProject(d: Doc, media: Record<string, Uint8Array> = {}) {
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: d.name + '.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ...media }, { level: 0 })),
  })
  await page.locator('.s-title', { hasText: d.name }).waitFor()
  await page.locator('.s-busy').waitFor({ state: 'detached' })
}
// Files Forma keeps while a long movie renders.
const working = () =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const names: string[] = []
    try {
      const dir = await root.getDirectoryHandle('forma-exports')
      for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name)
    } catch {}
    return names.length
  })
try {
  // One-pixel stripes turn gray in a reduced preview. At 100% a 24 megapixel
  // photo has to show every one of them.
  await page.goto(url + '/?photo&demo')
  const pixels = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 6000
    c.height = 4000
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 6000, 4000)
    g.fillStyle = '#000'
    for (let x = 0; x < 6000; x += 2) g.fillRect(x, 0, 1, 4000)
    const blob = await new Promise<Blob>((done) => c.toBlob((b) => done(b!)))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
  const photo = blank('photo', 6000, 4000),
    id = nano(),
    bytes = Uint8Array.from(pixels)
  photo.name = 'Large stripes'
  photo.sources = [
    { id, name: 'Stripes.png', mime: 'image/png', width: 6000, height: 4000, duration: 0, bytes: bytes.length },
  ]
  photo.items = [
    item('image', 'Stripes', { source: id, x: 3000, y: 2000, w: 6000, h: 4000, grade: { invert: 100 } }),
  ]
  await openProject(photo, { ['media/' + id]: bytes })
  const contrast = () =>
    page.locator('.s-surface').evaluate((el: HTMLCanvasElement) => {
      const y = Math.round(el.height / 2),
        x = Math.round(el.width / 2)
      const p = el.getContext('2d')!.getImageData(x - 40, y, 80, 1).data
      let sum = 0
      for (let j = 4; j < p.length; j += 4) sum += Math.abs(p[j] - p[j - 4])
      return sum / 79
    })
  assert.ok((await contrast()) < 60, 'Fitted to the screen, the stripes blend')
  for (let n = 0; n < 40; n++) {
    const now = parseInt((await label('Zoom level').innerText()).replace(/\D/g, ''), 10)
    if (now >= 100) break
    await click('Zoom in')
  }
  await label('Zoom level').click()
  await page.getByRole('menuitem', { name: '100%' }).or(page.getByRole('button', { name: '100%' })).first().click()
  await page.waitForTimeout(1200)
  const sharp = await contrast()
  assert.ok(sharp > 240, 'Every stripe shows at 100% · ' + sharp)

  // A long, high quality movie passes the old 800 MB limit and leaves memory
  // alone. This one compresses well, so only its allowance is large.
  await page.goto(url + '/?video')
  const film = blank('video', 640, 360)
  film.name = 'Long film'
  film.fps = 24
  film.items = [
    item('shape', 'Box', { lane: film.lanes[0].id, x: 320, y: 180, w: 200, h: 90, duration: 72, color: '#e75074' }),
  ]
  await openProject(film)
  await page.evaluate(() => {
    // The save dialog cannot be driven in a test. Save beside the project.
    Object.assign(window, {
      showSaveFilePicker: async () => {
        const root = await navigator.storage.getDirectory()
        return root.getFileHandle('chosen.webm', { create: true })
      },
    })
  })
  const setup = async () => {
    await click('Save or share')
    await click('WebM')
    await fill('Frame rate', '1')
    await label('Video bitrate').fill('100')
  }
  await setup()
  await click('Export WebM')
  await page.getByText('Rendered WebM').waitFor({ timeout: 120000 })
  const saved = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const file = await (await root.getFileHandle('chosen.webm')).getFile()
    const v = document.createElement('video')
    v.src = URL.createObjectURL(file)
    await new Promise((done, fail) => {
      v.onloadeddata = done
      v.onerror = fail
    })
    return { size: file.size, seconds: v.duration }
  })
  assert.ok(saved.size > 1000 && Math.abs(saved.seconds - 72) < 1.1, 'Saved to the chosen file · ' + saved.seconds)
  assert.equal(await working(), 0)
  // Without a save dialog the movie is written to browser storage first.
  await page.evaluate(() => Object.assign(window, { showSaveFilePicker: undefined }))
  await setup()
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), click('Export WebM')])
  const path = await dl.path()
  assert.ok((await stat(path)).size > 1000)
  assert.equal((await readFile(path)).subarray(0, 4).toString('hex'), '1a45dfa3')
  assert.equal(await working(), 1)
  // The shelf keeps its own copy, so the working file goes away.
  await setup()
  await click('Add to shelf')
  await page.getByText('Added to the media shelf').first().waitFor({ timeout: 120000 })
  assert.equal(await working(), 1)
  const kept = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open('forma-suite-v1-local')
      r.onsuccess = () => done(r.result)
    })
    const all = await new Promise<Blob[]>((done) => {
      const r = db.transaction('files').objectStore('files').getAll()
      r.onsuccess = () => done(r.result)
    })
    const movie = all.find((b) => b instanceof Blob && b.type === 'video/webm' && b.size > 1000)
    return movie ? (await movie.slice(0, 4).arrayBuffer()).byteLength : 0
  })
  assert.equal(kept, 4, 'The shelf movie is still readable')
  // Cancelling leaves nothing behind.
  await setup()
  await click('Export WebM')
  await page.locator('.s-busy').first().waitFor()
  await page.locator('.s-busy').last().getByRole('button', { name: 'Cancel' }).dispatchEvent('click')
  await page.getByText('Export cancelled.').waitFor()
  assert.equal(await working(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS · 24 megapixel photo at 100%, movies past 800 MB to a file, download, shelf and cancel.')
} finally {
  await browser.close()
}
