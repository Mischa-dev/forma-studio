import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { strFromU8, unzipSync } from 'fflate'
import { docSchema } from '../src/suite/model'
import { ObjectMatte } from '../src/suite/objectMatte'

// A red ball rolls over a soft background. It is easy to find, so this checks
// the way from a click to the finished picture rather than the model itself.
const dir = await mkdtemp(join(tmpdir(), 'forma-objects-'))
const clip = join(dir, 'Ball.webm')
const ball = (t: number) => ({ x: (120 + 240 * t) / 640, y: 190 / 360 })
execFileSync('ffmpeg', [
  ...'-loglevel error -f lavfi -i gradients=s=640x360:c0=0x2f5d50:c1=0x9fb8a0:x0=0:y0=0:x1=640:y1=360:d=1.2:r=25:speed=0.00001'.split(
    ' ',
  ),
  '-f',
  'lavfi',
  '-i',
  "color=red:s=120x120:d=1.2:r=25,format=yuva420p,geq=lum='110+60*(1-hypot(X-45,Y-40)/80)':cb=100:cr=205:a='if(lt(hypot(X-60,Y-60),56),255,0)'",
  '-filter_complex',
  'overlay=x=60+240*t:y=130,format=yuv420p',
  ...'-c:v libvpx -b:v 2M -deadline realtime -cpu-used 8'.split(' '),
  clip,
])
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(30000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const field = (name: string) => page.getByLabel(name, { exact: true }).first()
async function project() {
  await click('File menu')
  const [f] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const files = unzipSync(await readFile(await f.path()))
  return { doc: docSchema.parse(JSON.parse(strFromU8(files['project.json']))), files }
}
/** The color of the finished picture, at a place from 0 to 1. */
async function color(x: number, y: number) {
  const png = await page.locator('canvas[aria-label="Effect preview"]').evaluate(
    (c, [x, y]) => {
      const el = c as HTMLCanvasElement
      return [...el.getContext('2d')!.getImageData(x * el.width, y * el.height, 1, 1).data]
    },
    [x, y],
  )
  return png
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://localhost:3001') + '/?video&new')
  await click('Create project')
  await page.locator('.vb-bin input[type=file]').setInputFiles(clip)
  await click('Append Ball.webm')
  await page.locator('.vt-clip').first().click()
  await click('Mask an object')
  const picture = page.locator('.wm-pick')
  await picture.waitFor()
  await page.getByText('Click the object in the picture').waitFor({ timeout: 60000 })
  const box = (await picture.boundingBox())!
  const start = ball(0)
  await page.mouse.click(box.x + start.x * box.width, box.y + start.y * box.height)
  await button('Follow through clip').waitFor()

  // One frame isn't enough for a moving picture.
  await click('Apply effects')
  await page.getByText('only outlined on one frame').waitFor()
  await field('Detail').selectOption('Quick')
  await click('Follow through clip')
  await page.getByText(/^Followed/).waitFor({ timeout: 120000 })
  await click('Effect')
  await field('Effect').selectOption('Color')
  await field('Amount').fill('100')
  await field('Amount').press('Enter')
  await field('Mask frame').fill('15')
  await page.waitForTimeout(700)
  const at = ball(15 / 30)
  const [r, g, b] = await color(at.x, at.y)
  assert.ok(
    r < 80 && g < 80 && b < 90,
    'The ball must be painted over between two followed frames: ' + [r, g, b],
  )
  const [, green] = await color(at.x + 0.2, at.y)
  assert.ok(green > 80, 'The background must stay')
  await click('Object')
  await page.getByText('Put the object on its own track').click()
  await click('Apply effects')
  await field('Effect preview').waitFor({ state: 'detached' })

  const { doc, files } = await project()
  assert.equal(doc.items.length, 2)
  const front = doc.items.find((i) => i.windows)!
  assert.equal(front.lane, doc.lanes[0].id)
  assert.equal(front.windows![0].effect, 'Cutout')
  const matte = ObjectMatte.open(files['media/' + front.windows![0].matte])
  assert.ok(matte.times.length >= 3)
  matte.times.forEach((t, k) => {
    const [a, , c] = matte.boxes[k]!
    assert.ok(Math.abs((a + c) / 2 - ball(t).x) < 0.03, 'The mask must be on the ball at ' + t)
    assert.ok(c - a > 0.13 && c - a < 0.23, 'The mask must be as big as the ball: ' + (c - a))
  })

  // It is still there after opening the project again, and Undo takes it all back.
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
  await page.reload()
  await page.locator('.vt-clip').nth(1).waitFor()
  await page.locator('.vt-clip').filter({ hasText: 'Object' }).first().click()
  await click('Masks & tracking')
  await field('Effect preview').waitFor()
  await click('Matte')
  await field('Mask frame').fill('15')
  await page.waitForTimeout(700)
  assert.ok((await color(at.x, at.y))[0] > 240, 'The stored mask must load again')
  assert.ok((await color(at.x + 0.2, at.y))[0] < 15)
  assert.deepEqual(errors, [])
  console.log('Object masks passed')
} catch (e) {
  await page.screenshot({ path: '/tmp/objects-failed.png' })
  throw e
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
