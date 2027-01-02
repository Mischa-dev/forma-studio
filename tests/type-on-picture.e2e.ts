import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

// Words are typed on the picture: the caret is there, every line stays in view, and an outline can be seen.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
try {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?photo&new')
  await p.getByRole('checkbox', { name: /Show me around/ }).uncheck()
  await p.getByRole('button', { name: 'Create project' }).click()
  const stage = (await p.locator('.s-stage').boundingBox())!
  const mid = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 }
  const field = p.getByLabel('Edit text'),
    caret = p.locator('.s-typing > i')
  const num = async (label: string) => Number(await p.getByLabel(label, { exact: true }).inputValue())
  const edges = async () => {
    const y = await num('Position Y'),
      h = await num('Height')
    return { top: y - h / 2, bottom: y + h / 2 }
  }
  const at = () => field.evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd])

  // Near the bottom corner, a new title still starts out whole.
  await p.keyboard.press('t')
  await p.mouse.click(mid.x + 280, mid.y + 300)
  await p.locator('.s-typing > span').first().waitFor()
  await p.getByRole('button', { name: 'Transform', exact: true }).click()
  await caret.waitFor({ state: 'detached' })
  const first = await edges()
  assert.ok(first.bottom <= 1600.5 && (await num('Position X')) + (await num('Width')) / 2 <= 1600.5)
  await p.mouse.dblclick(mid.x + 130, mid.y + 280)
  await p.locator('.s-typing > span').first().waitFor()
  await p.keyboard.type('WHEN THE CODE WORKS')
  await caret.waitFor()
  const one = await edges()
  await p.keyboard.type(' THE VERY FIRST TIME AND NOBODY AT ALL KNOWS WHY')
  const many = await edges()
  assert.ok(many.bottom - many.top > one.bottom - one.top + 100, 'the box makes room for every line')
  assert.ok(many.top >= -0.5 && many.bottom <= 1600.5, 'and stays on the picture')

  // The caret follows the lines on the picture, not those in the narrow field.
  const low = (await caret.boundingBox())!
  await p.keyboard.press('ArrowUp')
  await p.waitForFunction((y) => document.querySelector('.s-typing > i')!.getBoundingClientRect().y < y - 5, low.y)
  await p.keyboard.press('Home')
  assert.equal((await field.inputValue())[(await at())[0] - 1], ' ')
  // Clicking and dragging on the words moves the caret and picks letters. The keyboard stays with the text.
  const box = (await p.locator('.s-typing').boundingBox())!
  await p.mouse.click(box.x + 4, box.y + 20)
  assert.deepEqual(await at(), [0, 0])
  await p.keyboard.type('X')
  assert.match(await field.inputValue(), /^XWHEN/)
  await p.keyboard.press('Backspace')
  await p.mouse.move(box.x + 4, box.y + 20)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width - 4, box.y + 20, { steps: 4 })
  await p.mouse.up()
  const [from, to] = await at()
  assert.ok(from === 0 && to > 5)
  await p.mouse.dblclick(box.x + box.width / 2, box.y + 20)
  const [a, b] = await at()
  assert.match((await field.inputValue()).slice(a, b), /^[A-Z]+$/)

  // Far too many words get smaller instead of leaving the picture.
  const size = await num('Font size')
  await field.fill('ALL OF THESE WORDS HAVE TO FIT '.repeat(14).trim())
  const full = await edges()
  assert.ok((await num('Font size')) < size)
  assert.ok(full.top >= -0.5 && full.bottom <= 1600.5)
  await field.fill('SHORT')
  assert.equal(await num('Font size'), size)
  await p.keyboard.press('Escape')
  await caret.waitFor({ state: 'detached' })

  // On an empty white page the words are dark. A light outline suits dark letters, a dark one light letters.
  const color = async (label: string) => (await p.getByLabel(label + ' hex').inputValue()).toLowerCase()
  assert.equal(await color('Text color'), '#17181c')
  const outline = p.getByRole('checkbox', { name: 'Outline' })
  await outline.check()
  assert.equal(await color('Outline color'), '#ffffff')
  // Pressing T on words that are already there edits them instead of adding more.
  const zoom = Number.parseFloat(await p.getByRole('button', { name: 'Zoom level' }).innerText()) / 100
  const on = { x: mid.x + ((await num('Position X')) - 800) * zoom, y: mid.y + ((await num('Position Y')) - 800) * zoom }
  await p.mouse.click(stage.x + 20, stage.y + 20)
  await p.keyboard.press('t')
  await p.mouse.click(on.x, on.y)
  await p.locator('.s-typing > span').first().waitFor()
  await p.keyboard.type('EDITED')
  assert.equal(await field.inputValue(), 'EDITED')
  assert.equal(await p.locator('.s-layer-name').count(), 1)

  // In a template whose letters are taller than their box, a new color moves nothing, and a new size keeps the top line.
  await p.goto(url + '/?photo&new')
  await p.getByRole('button', { name: 'Quote post', exact: true }).click()
  await p.getByRole('button', { name: 'Create project' }).click()
  await p.locator('.s-layer-name', { hasText: 'Quote mark' }).click()
  const group = p.getByRole('button', { name: 'Transform', exact: true })
  if ((await group.getAttribute('aria-expanded')) === 'false') await group.click()
  const place = async () => [await num('Position Y'), await num('Height')]
  const was = await place()
  await p.getByLabel('Text color hex').fill('#aa2200')
  await p.getByLabel('Text color hex').press('Enter')
  await p.getByRole('button', { name: 'Undo Typography' }).waitFor()
  assert.deepEqual(await place(), was)
  const top = ([y]: number[], size: number) => y - (size * 1.14) / 2
  const old = await num('Font size')
  await p.getByLabel('Font size', { exact: true }).fill(String(old - 40))
  await p.getByLabel('Font size', { exact: true }).press('Enter')
  const now = await place()
  assert.ok(Math.abs(top(now, old - 40) - top(was, old)) < 1, 'the top line stays where it was')
  assert.deepEqual(errors, [])
  console.log('PASS · Typing on the picture: caret, lines, clicks, room, size and outline.')
} finally {
  await browser.close()
}
