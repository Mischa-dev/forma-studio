import { chromium, type Page } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await context.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(8000)
  await p.goto(url + '/?studio')
  await p.locator('.region').first().waitFor()
  return p
}
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const pressed = (p: Page, name: string) => btn(p, name).getAttribute('aria-pressed')
const clip = (p: Page, name: string) => p.locator('.region').filter({ hasText: name }).first()
async function drag(p: Page, x: number, y: number, dx: number, dy: number) {
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + dy, { steps: 12 })
  await p.mouse.up()
}

async function essentials() {
  const p = await open()
  for (const name of ['Report a problem', 'Find a command', 'Automation', 'Add marker', 'Add track'])
    assert.ok((await btn(p, name).innerText()).trim(), name + ' shows its name')
  // No text in Music is smaller than 11 pixels, in any of the main editors.
  for (const editor of ['Instrument', 'Piano Roll', 'Mixer', 'Effects']) {
    await btn(p, editor).click()
    await p.waitForSelector('.dock > :last-child:not(.tabs,.empty)')
    const small = await p.evaluate(() => {
      const found: string[] = []
      const walk = document.createTreeWalker(document.querySelector('.shell')!, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement!
        if (n.textContent!.trim() && el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize) < 11)
          found.push(n.textContent!.trim())
      }
      return found
    })
    assert.deepEqual(small, [], editor)
  }
  // Editors in the menu get a tab while they are open.
  for (const name of ['Score', 'MIDI FX', 'EQ']) {
    assert.equal(await p.locator('.tabs').getByRole('button', { name, exact: true }).count(), 0)
    await btn(p, 'More editors').click()
    await btn(p, name).click()
    assert.equal(await p.locator('.tabs').getByRole('button', { name, exact: true }).getAttribute('aria-pressed'), 'true')
  }
  for (const tool of ['Draw', 'Paint', 'Split', 'Erase', 'Mute', 'Play', 'Select']) {
    await btn(p, 'Tool').click()
    await btn(p, tool).click()
    await p.locator('.lines.tool-' + tool).waitFor()
  }
  // Quiet track controls return with the pointer and with the keyboard.
  const row = p.locator('.track').nth(1)
  const arm = row.locator('.arm')
  const opacity = () => arm.evaluate((el) => getComputedStyle(el).opacity)
  await p.mouse.move(700, 5)
  assert.equal(await opacity(), '0')
  await row.locator('.track-head').hover()
  assert.equal(await opacity(), '1')
  await p.mouse.move(700, 5)
  await arm.focus()
  assert.equal(await opacity(), '1')
  // The sound browser stays closed for someone who closed it.
  await p.keyboard.press('b')
  await p.locator('.sounds-panel').waitFor({ state: 'detached' })
  await p.reload()
  await p.locator('.region').first().waitFor()
  assert.equal(await p.locator('.sounds-panel').count(), 0)
  assert.equal(await btn(p, 'Sound library (B)').innerText(), 'Sounds')
  await p.context().close()
}

async function hints() {
  const p = await open()
  const card = p.locator('.hint-card')
  await btn(p, 'Loop playback').hover()
  await card.waitFor()
  assert.match(await card.innerText(), /Repeat the part/)
  await btn(p, 'Play (Space)').hover()
  await card.filter({ hasText: 'Space' }).waitFor()
  assert.ok(!(await card.innerText()).includes('('))
  // Native tooltips are set aside only while the pointer is there.
  const tempo = p.locator('.transport .timing-active, .transport button:has(.tempo-value)')
  await tempo.hover()
  await card.filter({ hasText: 'beats per minute' }).waitFor()
  assert.equal(await tempo.getAttribute('title'), '')
  await p.mouse.move(700, 5)
  await card.waitFor({ state: 'detached' })
  assert.equal(await tempo.getAttribute('title'), 'Tempo')
  await p.context().close()
}

async function logic() {
  const p = await open()
  await btn(p, 'File menu').click()
  await btn(p, 'Use Logic shortcuts').click()
  await p.getByText('Logic Pro shortcuts on', { exact: false }).waitFor()
  await clip(p, 'Glass Hook').click()
  await p.keyboard.press('o')
  await p.locator('.sounds-panel').waitFor({ state: 'detached' })
  await p.keyboard.press('y')
  await p.locator('.sounds-panel').waitFor()
  await p.keyboard.press('m')
  assert.equal(await pressed(p, 'Mute Glass Lead'), 'true')
  await p.keyboard.press('m')
  await p.keyboard.press('Alt+r')
  assert.equal(await pressed(p, 'Arm Glass Lead for recording'), 'true')
  // L loops up to the next region, and again takes the loop away.
  const width = async () => (await clip(p, 'Glass Hook').boundingBox())!.width
  const before = await width()
  await p.keyboard.press('l')
  await p.locator('.region-loops').waitFor()
  const next = (await clip(p, 'Reply').boundingBox())!
  const box = (await clip(p, 'Glass Hook').boundingBox())!
  assert.ok(Math.abs(box.x + box.width - next.x) < 2)
  await p.keyboard.press('l')
  await p.locator('.region-loops').waitFor({ state: 'detached' })
  assert.ok(Math.abs((await width()) - before) < 1)
  await p.keyboard.press('Shift+Enter')
  const name = p.getByLabel('Name of Glass Lead')
  await name.fill('Hook')
  await name.press('Enter')
  await btn(p, 'Mute Hook').waitFor()
  // Names, and Escape while typing one, never reach the song's own shortcuts.
  await p.locator('.track-name strong').first().dblclick()
  await p.keyboard.type('mms')
  await p.keyboard.press('Escape')
  await p.locator('.track-rename').waitFor({ state: 'detached' })
  assert.equal(await p.locator('.track-name strong').first().innerText(), 'Hook')
  // Command-K is Musical Typing in Logic.
  await p.keyboard.press('Control+k')
  await p.getByText('Typing piano on').waitFor()
  await p.keyboard.press('Control+Shift+k')
  await p.getByRole('textbox', { name: 'Find a command' }).waitFor()
  await p.keyboard.press('Escape')
  await p.reload()
  await p.locator('.region').first().waitFor()
  await btn(p, 'File menu').click()
  await btn(p, 'Use Forma shortcuts').click()
  await p.context().close()
}

async function gestures() {
  const p = await open()
  const ruler = (await p.locator('.ruler').boundingBox())!
  const bar = ruler.width / 16
  const cycle = p.locator('.loop-line')
  const at = async () => {
    const b = (await cycle.boundingBox())!
    return [Math.round((b.x - ruler.x) / bar), Math.round((b.x + b.width - ruler.x) / bar)]
  }
  const strip = ruler.y + 6
  assert.deepEqual(await at(), [0, 16])
  // The end, the middle, then a click on the strip.
  await drag(p, ruler.x + ruler.width - 3, strip, -12 * bar, 0)
  assert.deepEqual(await at(), [0, 4])
  await drag(p, ruler.x + 2 * bar, strip, 4 * bar, 0)
  assert.deepEqual(await at(), [4, 8])
  await p.mouse.click(ruler.x + 6 * bar, strip)
  assert.equal(await pressed(p, 'Loop playback'), 'false')
  await drag(p, ruler.x + 10 * bar, strip, 2 * bar, 0)
  assert.deepEqual(await at(), [10, 12])
  assert.equal(await pressed(p, 'Loop playback'), 'true')
  await p.keyboard.press('Control+z')
  assert.deepEqual(await at(), [4, 8])
  // Below the strip the ruler still moves the playhead.
  await p.mouse.click(ruler.x + 8 * bar, ruler.y + 26)
  assert.match(await p.locator('.counter').innerText(), /^0?9/)
  assert.deepEqual(await at(), [4, 8])

  // Swipe Mute over three tracks as one step, and Alt-click Solo.
  const mute = (await btn(p, 'Mute Glass Lead').boundingBox())!
  const third = (await btn(p, 'Mute 808 Bass').boundingBox())!
  await drag(p, mute.x + 8, mute.y + 8, 0, third.y - mute.y)
  for (const t of ['Glass Lead', 'Vocal Chops', '808 Bass']) assert.equal(await pressed(p, 'Mute ' + t), 'true', t)
  assert.equal(await pressed(p, 'Mute Drum Kit'), 'false')
  await p.keyboard.press('Control+z')
  assert.equal(await pressed(p, 'Mute Glass Lead'), 'false')
  assert.equal(await pressed(p, 'Mute 808 Bass'), 'false')
  // Coming back to the first button must not undo its change.
  await p.mouse.move(mute.x + 8, mute.y + 8)
  await p.mouse.down()
  await p.mouse.move(third.x + 8, third.y + 8, { steps: 8 })
  await p.mouse.move(mute.x + 8, mute.y + 8, { steps: 8 })
  await p.mouse.up()
  assert.equal(await pressed(p, 'Mute Glass Lead'), 'true')
  await btn(p, 'Solo Glass Lead').click()
  await btn(p, 'Solo Drum Kit').click()
  await btn(p, 'Solo 808 Bass').click({ modifiers: ['Alt'] })
  assert.equal(await pressed(p, 'Solo Drum Kit'), 'false')
  assert.equal(await pressed(p, 'Solo 808 Bass'), 'true')
  await btn(p, 'Solo 808 Bass').click({ modifiers: ['Alt'] })
  assert.equal(await p.locator('.track [data-switch=solo][aria-pressed=true]').count(), 0)

  // Pinching keeps the place under the pointer.
  const target = clip(p, 'Chops')
  const old = (await target.boundingBox())!
  await p.mouse.move(old.x, old.y + 20)
  await p.keyboard.down('Control')
  for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -30)
  await p.keyboard.up('Control')
  await p.waitForFunction((w) => document.querySelector('.ruler')!.clientWidth > w * 1.8, ruler.width)
  const now = (await target.boundingBox())!
  assert.ok(Math.abs(now.x - old.x) < 6, 'moved ' + (now.x - old.x))
  await p.context().close()
}
try {
  await Promise.all([essentials(), hints(), logic(), gestures()])
  assert.deepEqual(errors, [])
  console.log('PASS · Calm Music screen, hints, Logic shortcuts, cycle area, swipes and pinch zoom')
} finally {
  await browser.close()
}
