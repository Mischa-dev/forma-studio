import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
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
  await p.dispatchEvent('[role=main], .st-main', 'dragover', { dataTransfer: data })
  await p.locator('.open-here').waitFor()
  await p.dispatchEvent('[role=main], .st-main', 'drop', { dataTransfer: data })
}
const png = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/png', buffer })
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
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
