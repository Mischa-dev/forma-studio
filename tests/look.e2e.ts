import { chromium, type BrowserContextOptions, type Page } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
// The light theme, interface size, keyboard and touch, in every workspace.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const errors: string[] = []
type Look = { theme?: string; size?: string }
async function open(path: string, look: Look = {}, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  await context.addInitScript(({ theme, size }) => {
    if (theme) localStorage.setItem('forma-theme', theme)
    if (size) localStorage.setItem('forma-size', size)
  }, look)
  const p = await context.newPage()
  p.on('pageerror', (e) => errors.push(path + ': ' + e.message))
  p.setDefaultTimeout(12000)
  await p.goto(url + path)
  await p.locator(path.includes('studio') ? '.region' : path === '/' ? '.landing' : '.s-main').first().waitFor()
  return p
}
const clip = (p: Page, name: string) => p.locator('.region').filter({ hasText: name }).first()
const middle = async (p: Page, target: ReturnType<Page['locator']>) => {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, ...{ width: box.width, left: box.x } }
}

async function readable(path: string, theme: string) {
  const p = await open(path, { theme })
  await p.waitForTimeout(800)
  await p.evaluate(axe)
  const found = await p.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (...a: unknown[]) => Promise<{ violations: Found[] }> } }).axe
    type Found = { id: string; nodes: { html: string }[] }
    const rules = ['color-contrast', 'button-name', 'label', 'image-alt', 'aria-valid-attr-value', 'landmark-one-main', 'page-has-heading-one']
    const { violations } = await run.run(document, { runOnly: rules })
    return violations.flatMap((v) => v.nodes.map((n) => v.id + ' ' + n.html.slice(0, 140)))
  })
  const scheme = await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  assert.equal(scheme, theme.toLowerCase())
  await p.context().close()
  return found.map((problem) => path + ' ' + problem)
}

/** Pointing and dragging land in the right place however large the interface is. */
async function sized(size: string) {
  const zoom = +size / 100
  const p = await open('/?studio', { size })
  assert.equal(await p.evaluate(() => innerWidth), Math.round(1440 / zoom))
  const reply = clip(p, 'Reply')
  await reply.scrollIntoViewIfNeeded()
  const from = await middle(p, reply)
  await p.mouse.move(from.x, from.y)
  await p.mouse.down()
  await p.mouse.move(from.x - from.width / 2, from.y, { steps: 6 })
  await p.mouse.move(from.x - from.width, from.y, { steps: 6 })
  await p.mouse.up()
  const moved = (await middle(p, clip(p, 'Reply'))).left - from.left
  assert.ok(Math.abs(moved + from.width) < from.width * 0.15, size + ': a clip follows the pointer, moved ' + moved)
  // A menu opens beside its button.
  const file = p.getByRole('button', { name: 'File menu', exact: true })
  await file.click()
  const button = (await file.boundingBox())!,
    menu = (await p.locator('.menu, .s-menu').first().boundingBox())!
  assert.ok(Math.abs(menu.x - button.x) < 40 * zoom, size + ': the menu is under its button')
  assert.ok(menu.y >= button.y && menu.y < button.y + 90 * zoom, size + ': the menu is next to its button')
  await p.context().close()

  const v = await open('/?video', { size })
  const text = v.locator('.vt-clip').filter({ hasText: '144 BPM' })
  const start = await middle(v, text)
  await v.mouse.move(start.x, start.y)
  await v.mouse.down()
  await v.mouse.move(start.x + 60, start.y, { steps: 4 })
  await v.mouse.move(start.x + 130, start.y, { steps: 4 })
  await v.mouse.up()
  const shift = (await middle(v, text)).left - start.left
  assert.ok(Math.abs(shift - 130) < 16, size + ': a video clip follows the pointer, moved ' + shift)
  await v.context().close()
}

async function panel() {
  const p = await open('/')
  await p.getByRole('button', { name: 'Appearance and size', exact: true }).click()
  await p.getByRole('button', { name: 'Light', exact: true }).click()
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light')
  await p.reload()
  await p.locator('.landing').waitFor()
  assert.equal(await p.evaluate(() => localStorage.getItem('forma-theme')), 'Light')
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light')
  await p.context().close()
}

async function keyboard() {
  const p = await open('/?studio')
  const focused = () => p.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
  const about = () => p.evaluate(() => document.activeElement?.getAttribute('aria-description') ?? '')
  // One Tab stop for each track. Arrows reach the rest.
  for (const lane of await p.locator('.lane').all())
    assert.ok((await lane.locator('.region[tabindex="0"]').count()) <= 1)
  await p.getByRole('button', { name: 'Track 1, Glass Lead', exact: true }).focus()
  await p.keyboard.press('ArrowRight')
  assert.equal(await focused(), 'Glass Lead · Glass Hook')
  assert.equal(await about(), 'From bar 1 to bar 5')
  await p.keyboard.press('ArrowRight')
  assert.equal(await focused(), 'Glass Lead · Reply')
  await p.keyboard.press('ArrowDown')
  assert.match(await focused(), /^Vocal Chops · /)
  await p.keyboard.press('ArrowUp')
  assert.match(await focused(), /^Glass Lead · /)
  await p.keyboard.press('Home')
  await p.keyboard.press('ArrowRight')
  const before = await about()
  await p.keyboard.press('Alt+ArrowLeft')
  await p.waitForFunction((was) => document.activeElement?.getAttribute('aria-description') !== was, before)
  await p.waitForFunction(() => /^From bar/.test(document.querySelector('.only-heard[aria-live]')?.textContent ?? ''))
  const width = () => clip(p, 'Reply').evaluate((el) => el.offsetWidth)
  const long = await width()
  await p.keyboard.press('Alt+Shift+ArrowLeft')
  await p.waitForFunction((w) => (document.activeElement as HTMLElement).offsetWidth < w, long)
  await p.keyboard.press('Alt+Shift+ArrowRight')
  await p.waitForFunction((w) => (document.activeElement as HTMLElement).offsetWidth === w, long)
  // A clip far outside the visible part of a zoomed song is still reached.
  for (let i = 0; i < 8; i++) await p.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await p.locator('.arrange-scroll').evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await p.waitForTimeout(300)
  await p.getByRole('button', { name: 'Track 1, Glass Lead', exact: true }).press('ArrowRight')
  await p.waitForFunction(() => /Glass Hook/.test(document.activeElement?.getAttribute('aria-label') ?? ''))
  // Panels resize from the keyboard, and a track is renamed from its name.
  const dock = p.getByRole('separator', { name: 'Editor height' })
  const tall = await p.locator('.dock').evaluate((el) => el.clientHeight)
  await dock.press('ArrowUp')
  assert.ok((await p.locator('.dock').evaluate((el) => el.clientHeight)) > tall)
  await p.getByRole('button', { name: 'Track 1, Glass Lead', exact: true }).press('F2')
  await p.keyboard.insertText('Lead')
  await p.keyboard.press('Enter')
  await p.getByRole('button', { name: /^Track 1, .*Lead$/ }).waitFor()
  await p.context().close()

  const v = await open('/?video')
  const title = v.locator('.vt-clip').filter({ hasText: 'Afterglow' })
  await title.focus()
  await v.keyboard.press('Enter')
  assert.equal(await title.getAttribute('aria-pressed'), 'true')
  const bar = v.getByRole('separator', { name: 'Timeline height' })
  const room = await v.locator('.vt-size').evaluate((el) => el.clientHeight)
  await bar.press('ArrowUp')
  assert.ok((await v.locator('.vt-size').evaluate((el) => el.clientHeight)) > room)
  await v.context().close()
}

async function touch(size: string) {
  const tablet = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true }
  const p = await open('/?studio', { size }, tablet)
  const cdp = await p.context().newCDPSession(p)
  type Point = { x: number; y: number; id?: number }
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const swipe = async (from: Point, to: Point, wait = 0) => {
    await send('touchStart', [from])
    await p.waitForTimeout(wait)
    for (let i = 1; i <= 8; i++) {
      await send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }])
      await p.waitForTimeout(16)
    }
    await send('touchEnd', [])
    await p.waitForTimeout(250)
  }
  const scroll = p.locator('.arrange-scroll')
  const chosen = () => p.locator('.region.chosen').count()
  const name = () => p.locator('.region.chosen .region-name').first().innerText()

  // A tap picks a clip.
  const vox = await middle(p, clip(p, 'Vox A'))
  await p.touchscreen.tap(vox.x, vox.y)
  await p.waitForFunction(() => /Vox A/.test(document.querySelector('.region.chosen')?.textContent ?? ''))
  // One finger over a clip that isn't picked scrolls, and moves nothing.
  const pulse = clip(p, '808 Pulse')
  const place = await pulse.evaluate((el) => (el as HTMLElement).style.left)
  const at = await middle(p, pulse)
  await swipe({ x: at.x, y: at.y }, { x: at.x, y: at.y - 90 })
  assert.ok((await scroll.evaluate((el) => el.scrollTop)) > 20, 'one finger scrolls the song')
  assert.equal(await pulse.evaluate((el) => (el as HTMLElement).style.left), place)
  assert.match(await name(), /Vox A/)
  await scroll.evaluate((el) => (el.scrollTop = 0))
  // Holding, then dragging from an empty place, selects several.
  const reply = await middle(p, clip(p, 'Reply'))
  const gap = { x: reply.left - 12, y: reply.y }
  await swipe(gap, { x: reply.x + 60, y: vox.y + 10 }, 550)
  assert.ok((await chosen()) >= 2, 'holding selects several, got ' + (await chosen()))
  // A picked clip follows the finger.
  await p.touchscreen.tap(reply.x, reply.y)
  await p.waitForFunction(() => document.querySelectorAll('.region.chosen').length === 1)
  await swipe({ x: reply.x, y: reply.y }, { x: reply.x - reply.width, y: reply.y })
  const moved = (await middle(p, clip(p, 'Reply'))).left - reply.left
  assert.ok(moved < -reply.width * 0.7 && moved > -reply.width * 1.3, 'a picked clip follows the finger, moved ' + moved)
  // A second finger turns a drag into a zoom, and the clip stays where it was.
  const spot = () => clip(p, 'Reply').evaluate((el) => (el as HTMLElement).style.left)
  const held = await spot(),
    hold = await middle(p, clip(p, 'Reply'))
  await send('touchStart', [{ x: hold.x, y: hold.y, id: 1 }])
  await send('touchMove', [{ x: hold.x + 60, y: hold.y, id: 1 }])
  await p.locator('.arrange-ghost').waitFor()
  await send('touchStart', [{ x: hold.x + 60, y: hold.y, id: 1 }, { x: hold.x + 120, y: hold.y + 90, id: 2 }])
  await p.locator('.arrange-ghost').waitFor({ state: 'detached' })
  await send('touchMove', [{ x: hold.x + 90, y: hold.y, id: 1 }, { x: hold.x + 125, y: hold.y + 90, id: 2 }])
  await send('touchEnd', [])
  await p.waitForTimeout(250)
  assert.equal(await spot(), held, 'a pinch moves no clip')
  // Two fingers zoom.
  const wide = await p.locator('.lane').first().evaluate((el) => el.clientWidth)
  const y = vox.y
  await send('touchStart', [{ x: 500, y, id: 1 }, { x: 560, y, id: 2 }])
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', [{ x: 500 - i * 14, y, id: 1 }, { x: 560 + i * 14, y, id: 2 }])
    await p.waitForTimeout(16)
  }
  await send('touchEnd', [])
  await p.waitForFunction((w) => document.querySelector('.lane')!.clientWidth > w * 1.5, wide)
  await p.context().close()
}

const only = process.env.LOOK_ONLY
const pages = ['/', '/?studio', '/?photo&demo', '/?video', '/?board']
const parts: [string, () => Promise<unknown>][] = [
  ['panel', panel],
  ['keyboard', keyboard],
  ['touch', () => touch('100')],
  ['touch, larger', () => touch('125')],
  ...['80', '150'].map((size): [string, () => Promise<unknown>] => ['size ' + size, () => sized(size)]),
  ...['Light', 'Dark'].map((theme): [string, () => Promise<unknown>] => [
    'theme ' + theme,
    async () => {
      const found = await Promise.all(pages.map((path) => readable(path, theme)))
      assert.deepEqual(found.flat(), [], 'Problems in ' + theme)
    },
  ]),
]
try {
  for (const [name, run] of parts) {
    if (only && !name.includes(only)) continue
    try {
      await run()
    } catch (e) {
      throw Error(name + ': ' + (e instanceof Error ? e.message : e), { cause: e })
    }
  }
  assert.deepEqual(errors, [])
  console.log('Themes, interface size, keyboard and touch work in every workspace.')
} finally {
  await browser.close()
}
