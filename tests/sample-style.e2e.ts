import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { blank, item, type Doc } from '../src/suite/model'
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
const open = async (d: Doc) => {
  await p.goto(url + '/?' + d.kind + '&new')
  await btn('Create project').click()
  await p.locator('.suite>input[type=file]').setInputFiles({
    name: 'Sample.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })),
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
try {
  for (const kind of ['photo', 'video', 'board'] as const) await sample(kind)
  const clear = blank('photo', 640, 360)
  clear.name = 'Transparent'
  await open(clear)
  await file('Style kits')
  await btn('Sample artwork').click()
  await p.getByText(/at least 50% opacity/).waitFor()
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
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Sampled artwork, a later frame and a board, preserved original layers, undid style-only changes and rejected transparent or empty input.',
  )
} finally {
  await browser.close()
}
