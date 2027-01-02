import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { deflateSync, crc32 } from 'node:zlib'
import { rawFixture } from './dng.mjs'
import { chromium, type Page } from 'playwright-core'

// Begin with a file: from the start screen's button, dropped on a start screen, or dropped on the home page.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
async function visit(path: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await context.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + path)
  return p
}
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
/** A picture of a known shape, so its canvas can be checked. */
async function picture(p: Page, width: number, height: number) {
  const data = await p.evaluate(
    ({ width, height }) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#c33'
      ctx.fillRect(0, 0, width, height)
      return c.toDataURL('image/png').split(',')[1]
    },
    { width, height },
  )
  return Buffer.from(data, 'base64')
}
async function drop(p: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  const data = await p.evaluateHandle(
    (files) => {
      const dt = new DataTransfer()
      for (const f of files)
        dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }))
      return dt
    },
    files.map((f) => ({ name: f.name, type: f.mimeType, data: f.buffer.toString('base64') })),
  )
  // Like a real drag, keep going until the page has noticed it.
  for (let n = 0; n < 40; n++) {
    await p.dispatchEvent('[role=main], .st-main', 'dragover', { dataTransfer: data })
    if (await p.locator('.open-here').waitFor({ timeout: 300 }).then(() => true, () => false)) break
  }
  await p.dispatchEvent('[role=main], .st-main', 'drop', { dataTransfer: data })
}
const png = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/png', buffer })
/** Files still waiting to be opened. None should be left once they are in a project. */
const waiting = (p: Page) =>
  p.evaluate(async () => {
    const open = indexedDB.open((await indexedDB.databases()).find((d) => d.name?.includes('suite'))!.name!)
    await new Promise((done) => (open.onsuccess = done))
    const rows = open.result.transaction('handoffs').objectStore('handoffs').getAll()
    await new Promise((done) => (rows.onsuccess = done))
    open.result.close()
    return rows.result.filter((r) => r?.loose).length
  })
const settled = async (p: Page) => {
  for (let n = 0; n < 50 && (await waiting(p)); n++) await p.waitForTimeout(100)
  assert.equal(await waiting(p), 0)
}
/** A black PNG of any size, small as a file. */
function hugePng(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head[8] = 1
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * height))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const broken = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('not really a picture'.repeat(20))])
const size = (p: Page, text: string) => p.locator('.suite-photo').getByText(text).first().waitFor()
try {
  {
    const p = await visit('/?photo&new')
    const file = png('holiday.png', await picture(p, 900, 600))
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), btn(p, 'Open a picture').click()])
    await chooser.setFiles(file)
    await p.waitForURL(/\?photo#photo=/)
    await p.locator('.s-title', { hasText: 'holiday' }).waitFor()
    await size(p, '900 × 600 px')
    // Reloading opens the saved project and doesn't bring the file in again.
    await p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
    await p.reload()
    await size(p, '900 × 600 px')
    assert.equal(await p.locator('.s-title', { hasText: 'holiday' }).count(), 1)
    console.log('PASS · Open a picture → a project in the picture’s own shape.')
  }
  {
    const p = await visit('/?photo&new')
    await drop(p, [png('tall.png', await picture(p, 400, 1000))])
    await size(p, '400 × 1000 px')
    console.log('PASS · A picture dropped on the start screen opens.')
  }
  {
    // A blank picture really is white, and takes the shape of the first photo placed in it.
    const p = await visit('/?photo&new')
    assert.equal(await btn(p, 'Transparent').getAttribute('aria-pressed'), 'false')
    await btn(p, 'Create project').click()
    await size(p, '1600 × 1600 px')
    const photo = png('wide.png', await picture(p, 1000, 500))
    await p.locator('.suite>input[type=file]').setInputFiles(photo)
    await size(p, '1000 × 500 px')
    // A size someone chose stays.
    await p.goto(url + '/?photo&new')
    await p.locator('.st-panel').getByRole('button', { name: 'Story' }).click()
    await btn(p, 'Create project').click()
    await size(p, '1080 × 1920 px')
    await p.locator('.suite>input[type=file]').setInputFiles(photo)
    await p.getByText('wide.png').first().waitFor()
    await size(p, '1080 × 1920 px')
    console.log('PASS · An untouched blank picture fits the first photo, and a chosen size is kept.')
  }
  {
    const p = await visit('/')
    const clip = await readFile('tests/fixtures/numbered-frames.webm')
    await drop(p, [{ name: 'phone.webm', mimeType: 'video/webm', buffer: clip }])
    await p.waitForURL(/\?video#video=/)
    await p.locator('.s-title', { hasText: 'phone' }).waitFor()
    console.log('PASS · A clip dropped on the home page opens in Video.')
  }
  {
    const p = await visit('/')
    await drop(p, [{ name: 'notes.xyz', mimeType: '', buffer: Buffer.from('nothing Forma knows') }])
    await p.locator('.open-here-error', { hasText: 'notes.xyz' }).waitFor()
    await btn(p, 'Close').click()
    await p.locator('.open-here-error').waitFor({ state: 'detached' })
    assert.equal(new URL(p.url()).search, '')
    console.log('PASS · A file Forma can’t use says so and leaves the page as it was.')
  }
  {
    // Nothing is made for files that can't be opened, and the reason stays on the page.
    const p = await visit('/?photo&new')
    const before = p.url()
    for (const [file, reason] of [
      [png('broken.png', broken), 'Could not read the image'],
      [png('huge.png', hugePng(12000, 9000)), 'over 100 megapixels'],
      [{ name: 'broken.raf', mimeType: '', buffer: broken.subarray(8) }, 'RAW photo can’t be read'],
      [{ name: 'broken.psd', mimeType: '', buffer: Buffer.from('8BPS' + 'x'.repeat(60)) }, 'standard PSD'],
    ] as const) {
      await drop(p, [file])
      await p.locator('.open-here-error', { hasText: reason }).waitFor()
      assert.equal(p.url(), before)
      await btn(p, 'Close').last().click()
    }
    assert.equal(await waiting(p), 0)
    // One bad file doesn't take the good ones with it.
    await drop(p, [png('good.png', await picture(p, 700, 500)), png('broken.png', broken)])
    await p.waitForURL(/\?photo#photo=/)
    await size(p, '700 × 500 px')
    await p.getByText('“broken.png” wasn’t opened').first().waitFor()
    await settled(p)
    // A RAW photo opens to be developed, alone.
    const raw = rawFixture()
    await p.goto(url + '/?photo&new')
    await drop(p, [raw, png('good.png', await picture(p, 700, 500))])
    await p.getByText('Open the camera RAW photo by itself').first().waitFor()
    await p.goto(url + '/?photo&new')
    await drop(p, [raw])
    await p.locator('.pd-modal').waitFor()
    console.log('PASS · Files that can’t be opened leave the page alone, and good ones still open.')
  }
  {
    // Office apps copy a picture of the words. In a text field the words go in.
    const p = await visit('/?photo&new')
    const data = (await picture(p, 50, 50)).toString('base64')
    const paste = (selector: string) =>
      p.locator(selector).evaluate((el, data) => {
        const dt = new DataTransfer()
        dt.setData('text/plain', 'Beach day')
        dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }))
        return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      }, data)
    assert.equal(await paste('input[name=name]'), true)
    await p.waitForTimeout(500)
    assert.equal(await p.locator('.open-here').count(), 0)
    assert.equal(await paste('.st-main'), false)
    await size(p, '50 × 50 px')
    console.log('PASS · Pasting into a text field stays in the field.')
  }
  {
    // A logo with clear areas sits on the white page. A photo that fills it replaces it.
    const p = await visit('/?photo&new')
    await btn(p, 'Create project').click()
    await size(p, '1600 × 1600 px')
    const logo = await p.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 300
      const ctx = c.getContext('2d')!
      ctx.arc(150, 150, 100, 0, 7)
      ctx.fill()
      return c.toDataURL('image/png').split(',')[1]
    })
    await p.locator('.suite>input[type=file]').setInputFiles(png('logo.png', Buffer.from(logo, 'base64')))
    await size(p, '300 × 300 px')
    await p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
    const background = () =>
      p.evaluate(async () => {
        const id = location.hash.split('=')[1]
        const open = indexedDB.open((await indexedDB.databases()).find((d) => d.name?.includes('suite'))!.name!)
        await new Promise((done) => (open.onsuccess = done))
        const row = open.result.transaction('docs').objectStore('docs').get(id)
        await new Promise((done) => (row.onsuccess = done))
        open.result.close()
        return row.result.doc.background
      })
    assert.equal(await background(), '#ffffff')
    console.log('PASS · A see-through logo keeps the white page behind it.')
  }
  {
    // A sound waits for a choice in Music, and isn't kept twice afterward. The guide follows it in.
    const p = await visit('/?studio&new')
    const wav = Buffer.alloc(44 + 8000)
    wav.write('RIFF')
    wav.writeUInt32LE(8036, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(8000, 24)
    wav.writeUInt32LE(16000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(8000, 40)
    assert(await p.getByRole('checkbox', { name: /Show me around/ }).isChecked())
    await drop(p, [{ name: 'hum.wav', mimeType: 'audio/wav', buffer: wav }])
    await btn(p, 'Create new song').click()
    await p.locator('.tour').waitFor()
    await settled(p)
    console.log('PASS · A sound becomes a song, frees its copy, and the guide starts.')
    // Several sounds open together, as the parts of one song.
    const more = await visit('/?studio&new')
    await drop(more, [
      { name: 'Song - Drums.wav', mimeType: 'audio/wav', buffer: wav },
      { name: 'Song - Bass.wav', mimeType: 'audio/wav', buffer: wav },
    ])
    const parts = more.getByRole('dialog', { name: 'Bring in your stems' })
    await parts.waitFor()
    await more.waitForFunction(() => {
      const names = [...document.querySelectorAll<HTMLInputElement>('dialog[open] input')].map((i) => i.value)
      return names.includes('Drums') && names.includes('Bass')
    })
    console.log('PASS · Sounds dropped together open as the parts of one song.')

    // A ZIP or a folder gives the song its name and speed, and files that can't be used are named.
    const sound = (name: string) => ({ name, mimeType: 'audio/wav', buffer: wav })
    const words = { name: 'Lyrics.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 words') }
    const named = async () => {
      await more.getByRole('dialog', { name: 'Bring in your stems' }).waitFor()
      assert.equal(await more.getByLabel('Song name').inputValue(), 'Night Bus')
      await more.waitForFunction(() =>
        [...document.querySelectorAll<HTMLInputElement>('dialog[open] input')].some((i) => i.value === '140'),
      )
    }
    const zip = zipSync({ 'Drums.wav': new Uint8Array(wav), 'Bass.wav': new Uint8Array(wav) })
    await more.goto(url + '/?studio&new')
    const [chooser] = await Promise.all([more.waitForEvent('filechooser'), btn(more, 'Open a sound or MIDI').click()])
    await chooser.setFiles({ name: 'Night Bus 140bpm.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
    await named()
    const place = join(await mkdtemp(join(tmpdir(), 'start-')), 'Night Bus 140bpm')
    await mkdir(place)
    for (const name of ['Drums.wav', 'Bass.wav']) await writeFile(join(place, name), wav)
    await more.goto(url + '/?studio&new')
    await more.locator('.st-main').waitFor()
    const mouse = await more.context().newCDPSession(more)
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
      await mouse.send('Input.dispatchDragEvent', {
        type,
        x: 700,
        y: 60,
        data: { items: [], files: [place], dragOperationsMask: 1 },
      })
    await named()
    const bad = { ...sound('Broken.wav'), buffer: Buffer.from('not a sound'.repeat(50)) }
    await more.goto(url + '/?studio&new')
    await drop(more, [words, sound('Drums.wav'), bad, sound('Bass.wav')])
    await more.getByRole('dialog', { name: 'Bring in your stems' }).getByText('Lyrics.pdf').first().waitFor()
    await more.getByLabel('Use Broken').waitFor()
    assert.ok(await more.getByLabel('Use Broken').isDisabled())
    // Closing the window keeps no copy of the files.
    const kept = await waiting(more)
    await more.getByRole('dialog', { name: 'Bring in your stems' }).getByRole('button', { name: /^(Close|Cancel)/ }).first().click()
    for (let n = 0; n < 50 && (await waiting(more)) === kept; n++) await more.waitForTimeout(100)
    assert.equal(await waiting(more), kept - 1)
    await more.goto(url + '/?studio&new')
    await drop(more, [words, sound('hum.wav')])
    await btn(more, 'Create new song').waitFor()
    await more.getByRole('dialog').getByText('Lyrics.pdf').waitFor()
    console.log('PASS · A ZIP or folder names the song, and files that can’t be used are named.')
  }
  {
    const p = await visit('/?photo&new')
    await drop(p, [png('first.png', await picture(p, 600, 400))])
    await p.locator('.tour').waitFor()
    await p.goto(url + '/?photo&new')
    await p.getByText('Pick up where you left off').waitFor()
    assert.equal(await p.getByRole('checkbox', { name: /Show me around/ }).isChecked(), false)
    await drop(p, [png('second.png', await picture(p, 500, 400))])
    await size(p, '500 × 400 px')
    assert.equal(await p.locator('.tour').count(), 0)
    console.log('PASS · The guide follows an opened picture only when it was asked for.')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
