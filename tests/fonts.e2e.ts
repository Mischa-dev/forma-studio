import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, docSchema, item, type Doc, type Kind } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors: string[] = []
const fixture = (name: string) => 'tests/fixtures/fonts/' + name + '.ttf'
const blocks = [fixture('FormaBlocks-Regular'), fixture('FormaBlocks-Bold')]
let page: Page
/** Another person's browser: nothing saved, nothing installed. */
async function visitor() {
  const context = await browser.newContext({ viewport: { width: 1340, height: 860 } })
  page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  return context
}
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const picker = (name = 'Font') => page.locator('.s-font-value[aria-label="' + name + '"]')
const option = (name: string) => page.locator('.s-font-menu').getByRole('option', { name, exact: true })
const missing = (p: Page) => p.locator('.s-font-missing')
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/fonts-' + name + '.png' })
}
async function open(bytes: Uint8Array, kind: Kind) {
  await page.goto(url + '/?' + kind + '&new')
  await click('Create project')
  const old = page.url()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Type.forma.zip', mimeType: 'application/zip', buffer: Buffer.from(bytes) })
  await page.waitForURL((next) => next.href !== old && next.hash.includes(kind))
  await page.locator('.s-title').filter({ hasText: 'Type test' }).waitFor({ state: 'attached' })
}
const saved = () =>
  page.waitForFunction(() => document.querySelector('.s-title small')!.textContent === 'Saved')
const pack = (d: Doc) => zipSync({ 'project.json': strToU8(JSON.stringify(d)) })
async function archive() {
  await click('File menu')
  const [file] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const bytes = new Uint8Array(await readFile(await file.path()))
  const files = unzipSync(bytes)
  return { bytes, files, doc: docSchema.parse(JSON.parse(strFromU8(files['project.json']))) }
}
function sample(kind: Kind, font?: string) {
  const d = blank(kind, 400, 200)
  d.name = 'Type test'
  d.background = '#000000'
  d.items = [
    item('text', 'Title', {
      x: 200,
      y: 100,
      w: 400,
      h: 200,
      size: 100,
      text: 'III',
      color: '#ffffff',
      font,
      ...(kind === 'video' ? { lane: d.lanes[0].id } : {}),
    }),
  ]
  return d
}
/** Share of the exported picture that is ink. Three blocks fill far more than "III". */
async function ink() {
  await click('Save or share')
  await button('PNG').click()
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export PNG')])
  const data = (await readFile(await file.path())).toString('base64')
  return page.evaluate(async (s) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + s
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const { data } = g.getImageData(0, 0, c.width, c.height)
    let lit = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 128) lit++
    return lit / (data.length / 4)
  }, data)
}
/** The same measure for what the editor itself shows, whatever the zoom. */
const lit = () =>
  page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll('canvas')].map((c) => {
        const g = c.width > 200 && c.getContext('2d')
        if (!g) return 0
        const { data } = g.getImageData(0, 0, c.width, c.height)
        let n = 0
        for (let i = 0; i < data.length; i += 4)
          if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) n++
        return n / (data.length / 4)
      }),
    ),
  )
const choose = (files: string[], label = 'Font files') =>
  page.getByLabel(label, { exact: true }).setInputFiles(files)

try {
  const owner = await visitor()
  await open(pack(sample('photo')), 'photo')
  await page.locator('.s-layer').first().click()
  const plain = await ink()
  assert.ok(plain < 0.15, 'Inter draws thin letters: ' + plain)

  // Two files of one family arrive as one choice, applied straight away.
  await picker().click()
  await choose(blocks)
  await page.waitForFunction(() => document.querySelector('.s-font-value')?.textContent === 'Forma Blocks')
  assert.equal(await page.locator('.s-font-menu').count(), 0)
  await picker().click()
  assert.equal(await option('Forma Blocks').getAttribute('aria-selected'), 'true')
  await shot('picker')
  await page.getByLabel('Search fonts').fill('grotesk')
  assert.deepEqual(await page.locator('.s-font-menu').getByRole('option').allTextContents(), [
    'Space Grotesk',
  ])
  await page.keyboard.press('Escape')
  const regular = await ink()
  assert.ok(regular > 0.24, 'Blocks fill the picture: ' + regular)
  await page.getByLabel('Weight', { exact: true }).first().fill('700')
  await page.keyboard.press('Enter')
  assert.ok((await ink()) > regular * 1.2, 'The bold file has taller blocks')
  const carried = await archive()
  assert.deepEqual(carried.doc.fonts!.map((f) => [f.family, f.from]).sort(), [
    ['Forma Blocks', 400],
    ['Forma Blocks', 700],
  ])
  for (const f of carried.doc.fonts!) assert.equal(carried.files['media/' + f.id].length, f.bytes)

  // Undo and redo keep the files in step with the text.
  await picker().click()
  await option('Anton').click()
  assert.equal((await archive()).doc.fonts, undefined)
  await page.keyboard.press('Control+z')
  assert.equal((await archive()).doc.fonts!.length, 2)

  // Outlines come from the added file too.
  await click('Save or share')
  await button('SVG').click()
  const [svg] = await Promise.all([page.waitForEvent('download'), click('Export SVG')])
  const drawing = await readFile(await svg.path(), 'utf8')
  assert.match(drawing, /<path [^>]*aria-label="Title"/)
  assert.doesNotMatch(drawing, /<image/)

  // The device remembers fonts, in every workspace.
  for (const kind of ['board', 'video'] as const) {
    await open(pack(sample(kind, 'Forma Blocks')), kind)
    await page.waitForFunction(() => [...document.fonts].some((f) => f.family.includes('Forma Blocks')))
    await missing(page).waitFor({ state: 'detached' })
    await page.waitForFunction(() =>
      [...document.fonts].some((f) => f.family.includes('Forma Blocks') && f.status === 'loaded'),
    )
    assert.ok((await lit()) > 0.08, kind + ' draws the added font')
    await shot(kind)
    assert.equal((await archive()).doc.fonts!.length, 2, kind + ' carries the font')
  }

  // A font whose license forbids embedding works here but stays out of the file.
  await open(pack(sample('photo')), 'photo')
  await page.locator('.s-layer').first().click()
  await picker().click()
  await choose([fixture('FormaPrivate-Regular')])
  await page.waitForFunction(() => document.querySelector('.s-font-value')?.textContent === 'Forma Private')
  const kept = await archive()
  assert.equal(kept.doc.items[0].font, 'Forma Private')
  assert.equal(kept.doc.fonts, undefined)

  await picker().click()
  await click('Remove Forma Private')
  await click('Confirm removing Forma Private')
  await page.getByRole('button', { name: 'Remove Forma Private' }).waitFor({ state: 'detached' })
  await saved()
  await page.reload()
  await missing(page).waitFor()
  await owner.close()

  // Someone else opens the shared project without having the font.
  await visitor()
  await open(carried.bytes, 'photo')
  assert.ok((await ink()) > regular * 1.2, 'The shared project draws its own font')
  assert.equal(await missing(page).count(), 0)
  await page.locator('.s-layer').first().click()
  await picker().click()
  await page.locator('.s-command-group', { hasText: 'From projects' }).waitFor()
  await page.keyboard.press('Escape')

  // An older or stripped file keeps its text and says what is missing.
  await visitor()
  await open(pack(sample('photo', 'Forma Blocks')), 'photo')
  await missing(page).waitFor()
  assert.match(await missing(page).innerText(), /Forma Blocks isn’t on this device/)
  await shot('missing')
  assert.ok((await ink()) < 0.15, 'Missing fonts use Inter')
  assert.equal((await archive()).doc.items[0].font, 'Forma Blocks')
  await choose(blocks, 'Missing font files')
  await missing(page).waitFor({ state: 'detached' })
  assert.ok((await ink()) > 0.24, 'Adding the font redraws the text')
  await saved()
  assert.equal((await archive()).doc.fonts!.length, 2)

  // Font sites hand out ZIP files. Dropping one adds its fonts, not a project.
  await visitor()
  await open(pack(sample('photo')), 'photo')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Forma_Blocks.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({
        'OFL.txt': strToU8('License'),
        'static/FormaBlocks-Regular.ttf': new Uint8Array(await readFile(blocks[0])),
        'static/Broken.ttf': strToU8('not a font'),
      }),
    ),
  })
  await page.locator('.s-toast', { hasText: 'Added Forma Blocks' }).waitFor()
  assert.match(await page.locator('.s-toast').innerText(), /Broken\.ttf could not be read/)

  // Fonts already installed on the computer are one permission away.
  const allowed = await visitor()
  await allowed.grantPermissions(['local-fonts'])
  await open(pack(sample('photo')), 'photo')
  await page.locator('.s-layer').first().click()
  await picker().click()
  await click('Show fonts on this computer')
  await page.locator('.s-command-group', { hasText: 'On this computer' }).waitFor()
  await shot('computer')
  const name = (await page.locator('.s-font-row[data-active] [role=option]').getAttribute('aria-label'))!
  await page.getByLabel('Search fonts').press('Enter')
  await page.locator('.s-font-menu').waitFor({ state: 'detached' })
  assert.equal(await picker().innerText(), name)
  assert.ok(
    (await archive()).doc.fonts!.every((f) => f.family === name),
    'An installed font travels along',
  )
  assert.deepEqual(errors, [])
  console.log('PASS · added, shared, missing, zipped, installed and restricted fonts in every workspace.')
} catch (e) {
  await page!.screenshot({ path: '/tmp/fonts-failure.png' })
  console.log((await page!.locator('body').innerText()).slice(-700))
  throw e
} finally {
  await browser.close()
}
