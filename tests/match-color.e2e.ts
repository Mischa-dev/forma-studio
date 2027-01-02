import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } })
const errors: string[] = []
page.setDefaultTimeout(5500)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const download = async (name: string) => {
  const [result] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await result.path())
}
const archive = async () => {
  await click('File menu')
  const files = unzipSync(await download('Download project'))
  return { doc: JSON.parse(strFromU8(files['project.json'])) as Doc, files }
}
async function run(kind: 'video' | 'photo', enlarged = false) {
  const movie = kind === 'video'
  const d = blank(kind, 320, 180)
  d.name = 'Match ' + kind
  const id = nano()
  const png = Buffer.from(
    await page.evaluate((stripes) => {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 180
      const g = c.getContext('2d')!
      g.fillStyle = '#2b6498'
      g.fillRect(0, 0, c.width, c.height)
      if (stripes) {
        g.fillStyle = '#ffffff'
        for (let x = 0; x < c.width; x += 2) g.fillRect(x, 0, 1, c.height)
      }
      return c.toDataURL().split(',')[1]
    }, enlarged),
    'base64',
  )
  d.sources = [
    {
      id,
      name: 'Swatch.png',
      mime: 'image/png',
      bytes: png.length,
      width: 160,
      height: 180,
      duration: 0,
      hasAudio: false,
    },
  ]
  const common = {
    source: id,
    y: 90,
    w: enlarged ? 40 : 160,
    h: enlarged ? 45 : 180,
    scale: enlarged ? 4 : 1,
    duration: 2,
  }
  const key = { key: '#00ff00', tolerance: 4, softness: 1, spill: 0 }
  d.items = [
    item('image', 'Reference', {
      ...common,
      lane: d.lanes[0]?.id,
      ...(movie && enlarged
        ? {
            scale: 0.8,
            keys: [
              { id: nano(), at: 0, ease: 'linear' as const, values: { scale: 0.8 } },
              { id: nano(), at: 2, ease: 'linear' as const, values: { scale: 1.056 } },
            ],
          }
        : {}),
      x: 80,
      grade: enlarged ? { pixelate: 1 } : { invert: 100 },
    }),
    item('image', 'Recipient', {
      ...common,
      lane: d.lanes[1]?.id,
      ...(movie && !enlarged
        ? { scale: 4, keys: [{ id: nano(), at: 0, ease: 'linear' as const, values: { scale: 1 } }] }
        : {}),
      x: 240,
      grade: {
        ...key,
        ...(enlarged ? { invert: 100 } : movie ? { pixelate: 1 } : {}),
        hues: { orange: [0, 0, 0] },
        redCurve: [
          [0, 0],
          [1, 1],
        ],
        lutMix: 0,
      },
    }),
  ]
  await page.goto(url + '/?' + kind + '&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Grade.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: png })),
  })
  await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  const select = (name: string) =>
    page
      .locator(movie ? '.vt-clip' : '.s-layer-name')
      .filter({ hasText: name })
      .first()
  await select('Reference').click()
  await select('Recipient').click({ modifiers: ['Shift'] })
  await click(movie ? 'Color' : 'Adjust')

  const original = await archive()
  const open = async () => {
    await click('My looks')
    await click('Match 1 selected')
  }
  const read = (label: string) =>
    page.getByLabel(label, { exact: true }).evaluate((node) => {
      const c = node as HTMLCanvasElement
      const ctx = c.getContext('2d')!
      return [80, 240].map((x) => Array.from(ctx.getImageData(x, 90, 1, 1).data))
    })
  const sample = [43, 100, 152, 255],
    inverted = [212, 155, 103, 255]
  const apply = button('Apply look to 1')
  await open()
  const source = page.getByLabel('Copy look from')
  assert.equal(await source.inputValue(), '')
  assert.ok(await apply.isDisabled())
  await source.selectOption({ label: '1. Reference' })
  await page.waitForFunction(
    () => document.querySelector<HTMLButtonElement>('dialog .s-action')?.disabled === false,
  )
  if (enlarged) {
    const [reference, target] = await read('Before match')
    assert.notDeepEqual(reference, target)
    const [unchanged, copied] = await read('After match')
    assert.deepEqual(unchanged, reference)
    if (!movie) assert.deepEqual(copied, reference)
    assert.notDeepEqual(copied, target)
    await apply.click()
    assert.deepEqual((await archive()).doc.items[1].grade, { ...key, pixelate: 1 })
    await page.keyboard.press('Control+z')
    assert.deepEqual((await archive()).doc.items, original.doc.items)
    console.log(
      'PASS',
      movie ? 'late-onset Video' : '4× Photo',
      '· explicit Pixelate 1 reference applied and undone',
      copied,
      target,
    )
    return
  }
  assert.deepEqual(await read('Before match'), [inverted, sample])
  assert.deepEqual(await read('After match'), [inverted, inverted])
  await source.selectOption({ index: 1 })
  assert.ok(await apply.isDisabled())
  await click('Cancel')
  assert.deepEqual((await archive()).doc.items, original.doc.items)
  await open()
  assert.ok(await apply.isDisabled())
  await source.selectOption({ label: '1. Reference' })
  await apply.click()
  async function verify() {
    const { doc, files } = await archive()
    assert.deepEqual(doc.items[0], original.doc.items[0])
    assert.deepEqual(doc.items[1].grade, { ...key, invert: 100 })
    assert.deepEqual(files['media/' + doc.sources[0].id], new Uint8Array(png))
    await click('Save or share')
    if (movie) await click('Frame')
    const pixels = await page.evaluate(
      async (data) => {
        const bitmap = await createImageBitmap(
          new Blob([Uint8Array.from(atob(data), (x) => x.charCodeAt(0))]),
        )
        const c = document.createElement('canvas')
        c.width = 320
        c.height = 180
        const g = c.getContext('2d')!
        g.drawImage(bitmap, 0, 0)
        bitmap.close()
        return [80, 240].map((x) => Array.from(g.getImageData(x, 90, 1, 1).data))
      },
      (await download(movie ? 'Export Frame' : 'Export PNG')).toString('base64'),
    )
    assert.deepEqual(pixels, [inverted, inverted])
  }
  await verify()
  await page.keyboard.press('Control+z')
  assert.deepEqual((await archive()).doc.items, original.doc.items)
  await page.keyboard.press('Control+Shift+z')
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
  await page.reload()
  await select('Reference').waitFor()
  await verify()
  console.log('PASS', kind, '· match direction, preview pixels, cancel, key, media, export, undo and reopen')
}
try {
  await run('video')
  await run('photo')
  await run('photo', true)
  await run('video', true)
  assert.deepEqual(errors, [])
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-1200))
  throw e
} finally {
  await browser.close()
}
