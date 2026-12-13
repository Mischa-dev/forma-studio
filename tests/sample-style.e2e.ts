import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { rgb } from '../src/suite/media'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { blank, nano, item, type Doc } from '../src/suite/model'
import { kits } from '../src/suite/identity'
import { inkRatio } from '../src/suite/palette'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const p = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(11000)
const btn = (name: string) => p.getByRole('button', { name, exact: true }).first()
const file = async (name: string) => {
  await btn('File menu').click()
  await btn(name).click()
}
const open = async (d: Doc, assets: Record<string, Uint8Array> = {}) => {
  await p.goto(url + '/?' + d.kind + '&new')
  await btn('Create project').click()
  await p.locator('.suite>input[type=file]').setInputFiles({
    name: 'Sample.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ...assets })),
  })
  await p.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
}
async function save() {
  const [dl] = await Promise.all([p.waitForEvent('download'), file('Download project')])
  return JSON.parse(strFromU8(unzipSync(await readFile(await dl.path()))['project.json'])) as Doc
}

async function sample(kind: Doc['kind']) {
  const video = kind === 'video'
  const d = blank(kind, 640, 360)
  d.name = 'Sample ' + kind
  d.style = kits[0]
  const lane = d.lanes[0]?.id
  const base = { lane, x: 320, y: 180, w: 640, h: 360, duration: 1 }
  const paper = '#213854'
  d.items = [item('shape', 'Blue', { ...base, color: paper, start: video ? 1 : 0 })]
  if (video) d.items.push(item('shape', 'Opening', { ...base, color: '#e96c3c', start: 0 }))
  await open(d)
  const before = await save()
  if (video) await p.keyboard.press('End')
  await file('Style kits')
  if (kind === 'photo') await p.setViewportSize({ width: 360, height: 770 })
  const action = btn(video ? 'Sample frame' : kind === 'photo' ? 'Sample artwork' : 'Sample board')
  if (video) {
    const picker = p.getByLabel('Style from project')
    const photo = picker.locator('option').filter({ hasText: 'Sample photo' })
    await photo.waitFor({ state: 'attached' })
    await picker.selectOption((await photo.getAttribute('value'))!)
    await p.waitForFunction(
      (c) => document.querySelector<HTMLInputElement>('input[aria-label="Paper"]')?.value === c,
      paper,
    )
    await btn(kits[0].name).click()
    assert.equal(await p.getByLabel('Paper', { exact: true }).first().inputValue(), kits[0].paper)
  }
  await action.tap()
  const value = p.getByLabel('Paper', { exact: true }).first()
  await p.waitForFunction(
    (c) => document.querySelector<HTMLInputElement>('input[aria-label="Paper"]')?.value === c,
    paper,
  )
  assert.equal(await value.inputValue(), paper)
  assert.ok(
    await p
      .locator('.style-capture')
      .getByRole('status')
      .innerText()
      .then((s) => s.includes('Ink on paper')),
  )
  assert.ok(await p.locator('.s-modal-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  const widths = await p
    .locator('.style-presets button > i > i')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/sample-style-' + kind + '.png' })
  await btn('Save only').click()
  await btn('Save style').click()
  await p.setViewportSize({ width: 1280, height: 820 })
  const after = await save()
  assert.equal(after.style!.paper, paper)
  assert.equal(after.style!.display, kits[0].display)
  assert.ok(inkRatio(after.style!.ink, paper) >= 4.5)
  assert.deepEqual(after.items, before.items)
  assert.equal(after.background, before.background)
  await p.keyboard.press('Control+z')
  assert.deepEqual((await save()).style, before.style)
  if (kind === 'photo') {
    await p.keyboard.press('Control+Shift+z')
    assert.deepEqual((await save()).style, after.style)
    await p.keyboard.press('Control+s')
    // Do not navigate to the other project while the device write is pending.
    await p.getByText('Saved on this device', { exact: true }).waitFor()
  }
  assert.ok(
    widths.length === kits.length * 3 && widths.every((w) => w >= 10),
    'preset swatches must be visible',
  )
}
async function sampleDetail() {
  // An opaque hairline occupies less than one pixel after downsampling.
  const thin = blank('photo', 1600, 1600)
  thin.name = 'Line art'
  thin.items = [item('shape', 'Accent', { x: 800, y: 800.5, w: 1200, h: 1, color: '#ff0000' })]
  await open(thin)
  await file('Style kits')
  await btn('Sample artwork').click()
  await p.locator('.style-capture button:enabled').waitFor()
  errors.push(...(await p.locator('.style-selector [role=alert]').allTextContents()))
  const stroke = await p.getByLabel('Paper', { exact: true }).first().inputValue()

  // LAN HTTP playback can use a native video element but not WebCodecs.
  const d = blank('video', 320, 180)
  d.name = 'Native frames'
  const id = nano()
  const bytes = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=red:s=320x180:d=1[r];color=blue:s=320x180:d=1[b];[r][b]concat=n=2:v=1:a=0',
    '-c:v',
    'libvpx',
    '-f',
    'webm',
    'pipe:1',
  ])
  d.sources = [
    {
      id,
      name: 'Color.webm',
      mime: 'video/webm',
      bytes: bytes.length,
      width: 320,
      height: 180,
      duration: 2,
      hasAudio: false,
    },
  ]
  d.items = [
    item('video', 'Two shots', {
      source: id,
      lane: d.lanes[0].id,
      x: 160,
      y: 90,
      w: 320,
      h: 180,
      duration: 2,
    }),
  ]
  await p.addInitScript(() =>
    Object.defineProperty(window, 'VideoDecoder', { value: undefined, configurable: true }),
  )
  await open(d, { ['media/' + id]: bytes })
  await p.keyboard.press('End')
  await file('Style kits')
  await btn('Sample frame').click()
  await p.locator('.style-capture button:enabled').waitFor()
  errors.push(...(await p.locator('.style-selector [role=alert]').allTextContents()))
  assert.deepEqual(errors, [])
  assert.equal(stroke, '#ff0000')
  const [r, g, b] = rgb(await p.getByLabel('Paper', { exact: true }).first().inputValue())
  assert.ok(r < 16 && g < 16 && b > 240, 'sampled the closing blue shot rather than the first frame')
}
try {
  for (const kind of ['photo', 'video', 'board'] as const) await sample(kind)
  const clear = blank('photo', 640, 360)
  clear.name = 'Transparent'
  await open(clear)
  await file('Style kits')
  await btn('Sample artwork').click()
  await p.getByText(/no visible colors/).waitFor()
  await btn('Cancel').click()
  assert.equal((await save()).style, undefined)
  const empty = blank('video', 640, 360)
  empty.name = 'No shots'
  await open(empty)
  await file('Style kits')
  await btn('Sample frame').click()
  await p.getByText(/Add a clip to sample a frame/).waitFor()
  await btn('Cancel').click()
  assert.equal((await save()).style, undefined)
  await sampleDetail()
  console.log(
    'PASS · Sampled artwork, a later frame, a board, hairline art and native footage, preserved original layers, undid style-only changes and rejected transparent or empty input.',
  )
} finally {
  await browser.close()
}
