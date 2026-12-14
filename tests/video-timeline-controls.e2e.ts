import { chromium, type Locator } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { blank, docSchema, item, lane, nano, type Doc } from '../src/suite/model'
import { tween } from '../src/video/timeline'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const page = await browser.newPage({ viewport: { width: 1420, height: 920 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(12000)
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const selectClip = (name: string) => page.locator('.vt-clip').filter({ hasText: name })
const selected = () => page.locator('.vt-clip[aria-pressed=true] .vt-clip-label > span').allTextContents()
const download = async () => {
  await button('File menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), button('Download project').click()])
  return readFile(await file.path())
}
const file = async () => docSchema.parse(JSON.parse(strFromU8(unzipSync(await download())['project.json'])))
const importProject = async (buffer: Buffer) => {
  const before = page.url()
  await Promise.all([
    page.waitForURL((u) => u.href !== before && /^#video=[a-f0-9]{32}$/.test(u.hash)),
    page.locator('.suite>input[type=file]').setInputFiles({
      name: 'Video-controls.forma.zip',
      mimeType: 'application/zip',
      buffer,
    }),
  ])
}
const bundle = (project: Doc) => Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(project)) }))
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}
const rect = async (target: Locator) => {
  const box = await target.boundingBox()
  assert.ok(box)
  return box
}
const drag = async (x: number, y: number, toX: number, toY: number) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(toX, toY, { steps: 8 })
}
const finish = () => page.mouse.up()
const marquee = page.locator('.vt-marquee')
const value = (name: string) => page.getByLabel(name, { exact: true })
const readX = () => value('Position X').inputValue().then(Number)
const sorted = (xs: string[]) => xs.slice().sort()
const pick = (d: Doc, name: string) => d.items.find((i) => i.name === name)!
const canvasPixels = () =>
  page.locator('.vm-frame').evaluate(async (canvas: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame)
    return canvas.toDataURL()
  })

const doc = blank('video', 640, 360)
doc.name = 'Synthetic Video controls'
const pictures = lane('picture', 'Second picture')
const locked = { ...lane('picture', 'Protected picture'), locked: true }
doc.lanes.splice(1, 0, locked, pictures)
const blocks = [
  item('shape', 'Amber block', {
    start: 1,
    duration: 1,
    lane: doc.lanes[0].id,
    x: 100,
    y: 140,
    w: 80,
    h: 60,
    color: '#ffad45',
  }),
  item('shape', 'Blue block', {
    start: 1.25,
    duration: 1,
    lane: pictures.id,
    x: 220,
    y: 200,
    w: 80,
    h: 60,
    color: '#467bfa',
  }),
  item('shape', 'Locked picture', {
    start: 1.3,
    duration: 0.7,
    lane: locked.id,
    x: 440,
    y: 270,
    w: 40,
    h: 40,
    color: '#aaffaa',
  }),
  item('shape', 'Other title', {
    start: 4.25,
    duration: 1,
    lane: doc.lanes[0].id,
    x: 400,
    y: 150,
    w: 80,
    h: 60,
    color: '#eeeeee',
  }),
]
doc.items = blocks

try {
  await page.goto(url + '/?video')
  await page.locator('.vt-clip').first().waitFor()
  await importProject(bundle(doc))
  await selectClip('Amber block').waitFor()
  await saved()
  const original = await file()
  let a = await rect(selectClip('Amber block'))
  let b = await rect(selectClip('Blue block'))
  const selectTwo = async (reverse = false) => {
    const p = { x: a.x - 12, y: a.y + 8 }
    const q = { x: b.x + b.width + 15, y: b.y + b.height - 10 }
    return reverse ? drag(q.x, q.y, p.x, p.y) : drag(p.x, p.y, q.x, q.y)
  }
  await selectTwo()
  await marquee.waitFor()
  await finish()
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block'])
  await marquee.waitFor({ state: 'detached' })
  // Keep clip selection intact on cancellation, and combine across tracks with Shift.
  await selectClip('Other title').click()
  await selectTwo()
  await marquee.waitFor()
  await page.keyboard.press('Escape')
  await finish()
  assert.deepEqual(await selected(), ['Other title'])
  await page.keyboard.down('Shift')
  await selectTwo(true)
  await finish()
  await page.keyboard.up('Shift')
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block', 'Other title'])
  assert.deepEqual((await file()).items, original.items)

  // Box selection with narrowed viewport, a zoomed ruler, and a scrolled timeline.
  await page.setViewportSize({ width: 1000, height: 840 })
  await button('Zoom timeline in').click()
  await page.locator('.vt-scroll').evaluate((e) => {
    e.scrollLeft = 45
  })
  a = await rect(selectClip('Amber block'))
  b = await rect(selectClip('Blue block'))
  await selectTwo()
  await finish()
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block'])
  await page.mouse.click(a.x - 20, a.y + 9)
  assert.deepEqual(await selected(), [])
  // A drag starting on a clip still moves the clip instead of making a selection box.
  await drag(a.x + a.width / 2, a.y + a.height / 2, a.x + a.width / 2 + 50, a.y + a.height / 2)
  assert.equal(await marquee.count(), 0)
  await finish()
  await saved()
  assert.ok(pick(await file(), 'Amber block').start > pick(original, 'Amber block').start)
  await button('Undo Move clips').click()
  await saved()
  assert.deepEqual((await file()).items, original.items)

  await page.setViewportSize({ width: 1420, height: 920 })
  await selectClip('Amber block').dblclick()
  await button('Transform').click()
  const xField = value('Position X')
  await xField.waitFor()
  const initialX = await readX()
  const oldFrame = await canvasPixels()
  const field = await rect(xField)
  const aim = { x: field.x + field.width / 2, y: field.y + field.height / 2 }
  await drag(aim.x, aim.y, aim.x + 24, aim.y)
  await page.waitForFunction(
    (expected) =>
      Number(document.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value) === expected,
    initialX + 24,
  )
  const previewFrame = await canvasPixels()
  assert.notEqual(previewFrame, oldFrame)
  // A paused gesture is still one undo step, rather than a stream of edits.
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.s-title small').filter({ hasText: 'Saved' }).count(), 1)
  await page.mouse.move(aim.x + 40, aim.y, { steps: 4 })
  await finish()
  await saved()
  const changed = await file()
  assert.equal(pick(changed, 'Amber block').x, initialX + 40)
  assert.deepEqual(
    changed.items.filter((i) => i.name !== 'Amber block'),
    original.items.filter((i) => i.name !== 'Amber block'),
  )
  await button('Undo Adjust transform').click()
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, initialX)

  await drag(aim.x, aim.y, aim.x + 34, aim.y)
  assert.equal(await readX(), initialX + 34)
  await page.keyboard.press('Escape')
  await finish()
  assert.equal(await readX(), initialX)
  assert.equal(pick(await file(), 'Amber block').x, initialX)
  await button('Redo Adjust transform').click()
  await saved()
  await page.reload()
  await selectClip('Amber block').dblclick()
  await button('Transform').click()
  assert.equal(await readX(), initialX + 40)

  // Typing and keyboard increments remain available after the scrub survives reload.
  await xField.click()
  await xField.fill('236')
  await xField.press('Enter')
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, 236)
  await xField.focus()
  await xField.press('ArrowUp')
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, 237)
  const edges = blank('video', 640, 360)
  edges.name = 'Synthetic transform limits'
  edges.items = [
    item('shape', 'Thin stripe', { lane: edges.lanes[0].id, start: 7, duration: 2, w: 2, h: 500000 }),
    item('shape', 'Wide stripe', { lane: edges.lanes[0].id, start: 9, duration: 2, w: 500000, h: 2 }),
    item('shape', 'Animated marker', {
      lane: edges.lanes[0].id,
      start: 0,
      duration: 6,
      x: 100,
      y: 140,
      w: 80,
      h: 60,
      keys: [
        { id: nano(), at: 0, values: { x: 100 }, ease: 'linear' },
        { id: nano(), at: 6, values: { x: 700 }, ease: 'linear' },
      ],
    }),
  ]
  const transform = async (clip: string) => {
    await selectClip(clip).dblclick()
    if (!(await value('Position X').isVisible())) await button('Transform').click()
  }
  const aimAt = async (control: string) => {
    const { x, y, width, height } = await rect(value(control))
    return { x: x + width / 2, y: y + height / 2 }
  }

  await importProject(bundle(edges))
  await transform('Thin stripe')
  let target = await aimAt('Width')
  await drag(target.x, target.y, target.x + 24, target.y)
  assert.equal(await value('Width').inputValue(), '4')
  assert.equal(await value('Height').inputValue(), '1000000')
  await finish()
  await saved()
  const undoBoundInput = async (clip: string, control: 'Width' | 'Height') => {
    const field = value(control)
    const matchesAfterUndo = pick(edges, clip)
    const undo = page.getByRole('button', { name: /^Undo / }).first()
    const redo = page.getByRole('button', { name: /^Redo / }).first()
    for (const method of ['ArrowUp', 'typed'] as const) {
      if (method === 'typed') {
        await field.fill('124')
        await field.press('Enter')
      } else {
        await field.press(method)
      }
      await saved()
      await undo.click()
      await saved()
      assert.deepEqual(
        pick(await file(), clip),
        matchesAfterUndo,
        `${control} via ${method} at the linked bound must not consume the first Undo`,
      )
      await redo.click()
      await saved()
      assert.equal(await field.inputValue(), '4')
    }
  }
  const thin = pick(await file(), 'Thin stripe')
  assert.deepEqual([thin.w, thin.h], [4, 1000000])
  await drag(target.x, target.y, target.x + 30, target.y)
  await finish()
  await button('Undo Adjust transform').click()
  await saved()
  // A second scrub against this existing bound must not add a redundant Undo.
  assert.deepEqual(pick(await file(), 'Thin stripe'), pick(edges, 'Thin stripe'))
  await button('Redo Adjust transform').click()
  await saved()
  await undoBoundInput('Thin stripe', 'Width')
  await transform('Wide stripe')
  target = await aimAt('Height')
  await drag(target.x, target.y, target.x + 24, target.y)
  assert.equal(await value('Height').inputValue(), '4')
  assert.equal(await value('Width').inputValue(), '1000000')
  await finish()
  await saved()
  await undoBoundInput('Wide stripe', 'Height')
  const dimensional = await file()
  assert.deepEqual([pick(dimensional, 'Wide stripe').w, pick(dimensional, 'Wide stripe').h], [1000000, 4])
  await page.reload()
  await transform('Wide stripe')
  assert.equal(await value('Width').inputValue(), '1000000')
  const renderedArchive = await download()
  const originalProject = page.url()
  await importProject(renderedArchive)
  assert.notEqual(page.url(), originalProject)
  await saved()
  await transform('Thin stripe')
  assert.equal(await value('Height').inputValue(), '1000000')
  assert.deepEqual((await file()).items, dimensional.items)

  await transform('Animated marker')
  const reference = pick(dimensional, 'Animated marker')
  const play = page.locator('.vm-play')
  const paused = () => page.locator('.vm-play[aria-label^=Play]').waitFor()
  const pausedTime = async () => {
    const [min, sec, frames] = (await page.locator('.vm-time').innerText()).split(':').map(Number)
    return min * 60 + sec + frames / dimensional.fps
  }
  // Hold still during playback before crossing the drag threshold. The numeric
  // adjustment is relative to the frame that actually pauses, not pointer-down.
  const startAnimatedDrag = async () => {
    target = await aimAt('Position X')
    await play.click()
    await page.locator('.vm-play[aria-label^=Pause]').waitFor()
    await page.mouse.move(target.x, target.y)
    await page.mouse.down()
    const atPress = await readX()
    await page.waitForFunction(
      (x) =>
        Number(document.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value) >= x + 24,
      atPress,
    )
    await page.mouse.move(target.x + 20, target.y)
    await paused()
    const at = await pausedTime()
    const atPause = tween(reference, at).x
    assert.ok(atPause >= atPress + 20)
    assert.ok(Math.abs((await readX()) - (atPause + 20)) <= 0.06)
    return { at, atPause }
  }
  await xField.evaluate((input) =>
    input.addEventListener('gotpointercapture', (e) => (input.dataset.testPointer = String(e.pointerId)), {
      once: true,
    }),
  )
  const canceled = await startAnimatedDrag()
  // Dispatch cancellation with the mouse pointer identity observed by the editor.
  await xField.evaluate((input) => {
    const pointerId = Number(input.dataset.testPointer)
    if (!input.hasPointerCapture(pointerId)) throw Error('The scrub did not capture the pointer')
    input.dispatchEvent(new PointerEvent('pointercancel', { pointerId, bubbles: true }))
  })
  await finish()
  assert.ok(Math.abs((await readX()) - canceled.atPause) <= 0.06)
  assert.deepEqual((await file()).items, dimensional.items)

  const accepted = await startAnimatedDrag()
  await page.mouse.move(target.x + 34, target.y)
  await finish()
  await saved()
  const animated = pick(await file(), 'Animated marker')
  assert.equal(animated.keys!.length, 3)
  const committedKey = animated.keys!.find((k) => Math.abs(k.at - accepted.at) < 0.0001)!
  assert.ok(committedKey)
  assert.ok(Math.abs(committedKey.values.x! - accepted.atPause - 34) < 0.0001)
  await button('Undo Adjust transform').click()
  await saved()
  assert.deepEqual((await file()).items, dimensional.items)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · timeline marquee, locked tracks, modifier/zoom/cancel, clip move, transform preview, Undo/Redo, typing, no-op bound inputs, linked sizing ZIP round-trip, animated playback scrub and pointer cancel',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-1400), errors)
  throw e
} finally {
  await browser.close()
}
