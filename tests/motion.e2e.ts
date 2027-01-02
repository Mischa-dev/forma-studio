import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}

async function fill(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item, type Keyframe } from '../src/suite/model'
import { masterWav } from '../src/mastering'
import { atValue, track, curveOf } from '../src/video/animation/curves'
import { execFileSync } from 'node:child_process'
async function fixture() {
  const d = blank('video', 640, 360),
    id = nano()
  d.name = 'Animation study'
  d.fps = 24
  d.background = '#000000'
  const key = (at: number, values: Keyframe['values']): Keyframe => ({
    at,
    values,
    id: nano(),
    ease: 'linear',
  })
  const pcm = Float32Array.from({ length: 96000 }, (_, k) => 0.25 * Math.sin((2 * Math.PI * k * 440) / 48000))
  const sine = await masterWav(
    { numberOfChannels: 2, length: 96000, getChannelData: () => pcm, sampleRate: 48000 },
    { bits: 16 },
  )
  d.sources = [
    {
      id,
      name: 'Tone.wav',
      mime: 'audio/wav',
      duration: 2,
      height: 0,
      width: 0,
      bytes: sine.size,
      hasAudio: true,
    },
  ]
  d.items = [
    item('shape', 'Box', {
      lane: d.lanes[0].id,
      x: 110,
      y: 180,
      w: 54,
      h: 50,
      color: '#ffffff',
      duration: 2,
      keys: [key(0, { x: 110, y: 180 }), key(2, { x: 460, y: 180 })],
    }),
    item('audio', 'Tone', {
      source: id,
      lane: d.lanes.at(-1)!.id,
      duration: 2,
      keys: [key(0, { volume: 0.08 }), key(2, { volume: 1 })],
    }),
    item('shape', 'Copy box', {
      lane: d.lanes[0].id,
      x: 100,
      y: 55,
      w: 55,
      h: 60,
      color: '#e75074',
      duration: 1,
      start: 1,
    }),
  ]
  return {
    name: 'Motion.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync(
        {
          'project.json': strToU8(JSON.stringify(d)),
          ['media/' + id]: new Uint8Array(await sine.arrayBuffer()),
        },
        { level: 0 },
      ),
    ),
  }
}
const modal = page.locator('.mg-editor')
const press = (name: string) => modal.getByRole('button', { name, exact: true }).click()
const frame = () => modal.locator('.mg-transport span').innerText()
const clip = (name: string) =>
  page
    .locator('.vt-clip[aria-label^="Clip ' + name + ' at"]')
    .first()
    .click()
const move = async (cls: string, dx: number, dy: number) => {
  const box = await page.locator(cls).first().boundingBox()
  assert.ok(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 })
  await page.mouse.up()
}
async function file(format: 'WAV' | 'WebM') {
  await click('Save or share')
  await click(format)
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    click('Export ' + format),
  ])
  return await dl.path()
}
async function checkPresetTiming() {
  // The midpoint of a nine-frame Pop in is between frames. An unrelated
  // position key there should not pull the generated scale peak off the grid.
  const doc = blank('video', 640, 360)
  doc.fps = 24
  const at = 4.5 / doc.fps
  doc.items = ['Plain', 'Offset', 'Near'].map((name, index) =>
    item('shape', name, {
      lane: doc.lanes[0].id,
      start: index,
      duration: 9 / doc.fps,
      keys: index ? [{ id: nano(), at: index === 1 ? at : 0.194, ease: 'linear', values: { x: 70 } }] : [],
    }),
  )
  doc.items.unshift(
    item('shape', 'Tail', {
      lane: doc.lanes[0].id,
      start: 3,
      duration: 1.018,
      keys: [{ id: nano(), at: 0.98, ease: 'linear', values: { x: 70 } }],
    }),
  )
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Preset.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(doc)) })),
  })
  for (const i of doc.items) {
    await clip(i.name)
    await page.locator('.vi .s-section-tabs').getByText('Motion', { exact: true }).click()
    await click('Pop in')
    await saved()
    if (i.name === 'Tail') {
      // End is between frames, after both the position key and preset end.
      await page.keyboard.press('End')
      assert.ok(await btn('Next keyframe').isDisabled(), 'Next cannot seek backward at End')
      assert.equal(await label('Key time').inputValue(), '1')
      await click('Previous keyframe')
      assert.equal(await label('Key time').inputValue(), '1')
      await click('Previous keyframe')
      assert.equal(await label('Key time').inputValue(), '0.98')
      await click('Next keyframe')
      assert.equal(await label('Key time').inputValue(), '1')
    }
  }
  await page.locator('.vi-keyline button').nth(1).press('Enter')
  assert.equal(await label('Key time').inputValue(), '0.19')
  await click('Next keyframe')
  assert.equal(await label('Key time').inputValue(), '0.21')
  await click('Previous keyframe')
  assert.equal(await label('Key time').inputValue(), '0.19')
  const result = await archive()
  assert.equal(result.items.length, 4)
  for (const i of result.items) {
    if (i.name === 'Tail') continue
    const peak = i.keys!.filter((k) => k.values.scale !== undefined)[1]
    assert.ok(Math.abs(peak.at - 5 / doc.fps) < 1e-7, i.name + ' preset peak at ' + peak.at)
    if (i.name !== 'Plain') {
      const positionTime = i.name === 'Offset' ? at : 0.194
      assert.deepEqual(i.keys?.find((k) => k.at === positionTime)?.values, { x: 70 })
    }
  }
}
async function probe(size: number) {
  await page.setViewportSize({ width: size, height: size <= 420 ? 765 : 850 })
  await page.waitForTimeout(100)
  const overflow = await modal.evaluate((el) =>
    [el, ...el.querySelectorAll('.mg-main,.mg-transport,.mg-axes,.mg-keybar,.mg-display')].flatMap((el) =>
      el.scrollWidth > el.clientWidth + 2 ? [el.className + ' ' + el.scrollWidth + '/' + el.clientWidth] : [],
    ),
  )
  assert.deepEqual(overflow, [])
}
try {
  await page.goto(url + '/?video')
  await click('Curve editor')
  await modal.locator('.mg-knot').first().waitFor()
  await press('Play clip')
  await press('Pause clip')
  await press('Go to clip start')
  await press('Whip easing')
  await press('Speed')
  await shot('motion-speed')
  await press('Value')
  await press('Snap easing')
  await move('.mg-ball', 28, 30)
  await press('Zoom graph in')
  await label('Scroll curve').fill('1')
  await press('Fit graph')
  await press('Undo animation edit')
  await press('Redo animation edit')
  await press('Edit position on preview')
  await move('.mg-center', 28, 10)
  await press('Position X')
  await press('Key both ends')
  await fill('Channel key value', '530')
  await press('Spring easing')
  await shot('motion-path')
  for (const width of [845, 712, 665, 390, 320]) await probe(width)
  await shot('motion-phone')
  await probe(1330)
  await press('Done')
  await saved()
  const example = (await archive()).items[0]
  assert.equal(track(example, 'x').length, 2)
  assert.equal(track(example, 'x').at(-1)?.values.x, 530)
  assert.equal(curveOf(example.keys![0], 'scale').mode, 'bezier')
  await page.locator('.suite>input[type=file]').setInputFiles(await fixture())
  await clip('Box')
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+g')
  await press('Whip easing')
  await press('Linear easing')
  await move('.mg-ball[data-side=a]', -34, -118)
  await press('Curve actions')
  await press('Copy Position X animation')
  await press('Done')
  await clip('Copy box')
  await click('Curve editor')
  await press('Curve actions')
  await press('Paste Position X animation')
  await press('Done')
  await clip('Tone')
  await click('Curve editor')
  await press('Snap easing')
  await press('Done')
  await saved()
  const doc = await archive()
  const shape = doc.items[0],
    tone = doc.items[1]
  assert.equal(curveOf(shape.keys![0], 'x').mode, 'bezier')
  assert.equal(curveOf(tone.keys![0], 'volume').mode, 'bezier')
  const x = atValue(shape, 'x', 1)
  assert.ok(Math.abs(x - 285) > 20)
  assert.equal(atValue(doc.items[2], 'x', 0.5), x)
  await page.reload()
  await clip('Box')
  await click('Curve editor')
  await modal.locator('small', { hasText: 'Custom Bézier' }).waitFor()
  const area = await page.locator('.mg-graph').boundingBox()
  assert.ok(area)
  await page.mouse.click(area.x + 64 + (area.width - 85) * 0.5, area.y + 22)
  assert.equal(await frame(), '00:01:00')
  await press('Add channel key')
  assert.equal(await modal.locator('.mg-knot').count(), 3)
  await move('.mg-knot.active', 40, -10)
  await press('Undo animation edit')
  await press('Undo animation edit')
  assert.equal(await modal.locator('.mg-knot').count(), 2)
  await press('Done')
  await saved()
  const wav = await readFile(await file('WAV'))
  const offset = wav.indexOf('data') + 8,
    bytes = wav.readUInt16LE(34) / 8
  const rms = (t: number) => {
    let total = 0
    for (let n = -600; n < 600; n++) {
      const p = offset + 2 * bytes * (Math.round(t * 48000) + n)
      const value = bytes === 4 ? wav.readFloatLE(p) : wav.readIntLE(p, bytes) / 2 ** (8 * bytes - 1)
      total += value ** 2
    }
    return Math.sqrt(total / 1200)
  }
  const expected = atValue(tone, 'volume', 0.5) / atValue(tone, 'volume', 1.5)
  const measured = rms(0.5) / rms(1.5)
  assert.ok(Math.abs(measured - expected) < 0.008)
  const movie = await file('WebM')
  const pix = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '1',
    '-i',
    movie,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-',
  ])
  let sum = 0,
    total = 0
  for (let x = 0; x < 640; x++)
    if (pix[(180 * 640 + x) * 3] > 150) {
      sum += x + 0.5
      total++
    }
  assert.ok(
    total > 46 && Math.abs(sum / total - x) < 2,
    'Unexpected box position ' + sum / total + ' from ' + x,
  )
  await checkPresetTiming()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · interactive handles, linked preview, key edits, responsive widths, undo and portable motion.',
  )
  console.log({
    expectedX: x,
    measuredX: sum / total,
    expectedGainRatio: expected,
    measuredGainRatio: measured,
  })
} catch (e) {
  await shot('motion-fail')
  console.log((await page.locator('body').innerText()).slice(0, 850))
  throw e
} finally {
  await browser.close()
}
