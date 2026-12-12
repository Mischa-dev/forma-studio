import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const region = (p: Page, name: string) => p.locator('.region', { hasText: name }).first()
async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}

const song = blank()
const lead = makeTrack('piano'),
  drums = makeTrack('drums', 1)
lead.name = 'Keys'
drums.name = 'Kit'
lead.clips = [
  {
    name: 'Loose phrase',
    id: 'melody',
    start: 0,
    duration: 4,
    notes: [
      { id: 'one', start: 0.3, duration: 0.75, pitch: 60, velocity: 0.8 },
      { id: 'two', start: 1.41, duration: 0.25, pitch: 63, velocity: 0.7 },
      { id: 'other', start: 2.31, duration: 0.33, pitch: 67, velocity: 0.4 },
      { id: 'trimmed', start: 4.2, duration: 0.25, pitch: 65, velocity: 0.7 },
    ],
  },
]
drums.clips = [{ name: 'Backbeat', id: 'rhythm', start: 0, duration: 4, notes: [] }]
song.tracks = [lead, drums]

try {
  const one = await browser.newPage({ hasTouch: true }),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Share').waitFor()
  await one.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Duet.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(one, 'Loose phrase').waitFor()
  await button(one, 'Share').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await region(one, 'Loose phrase').dblclick()
  const note = one.locator('.pr-note').first()
  await note.click()
  await one
    .locator('.pr-note')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  const original = lead.clips[0].notes

  await button(one, 'Toggle velocity lane').press('Space')
  const trigger = button(one, 'Shape velocities')
  const modal = one.getByRole('dialog', { name: 'Shape velocities' })
  const btn = (name: string) => modal.getByRole('button', { name, exact: true })
  const apply = btn('Apply shape')
  await trigger.press('Delete')
  await trigger.press('Backspace')
  assert.equal(await one.locator('.pr-note.pr-selected').count(), 2)
  await trigger.press('Space')
  await modal.waitFor()
  await btn('Swell').click()
  await modal.getByText(/three different times/).waitFor()
  assert.ok(await apply.isDisabled())
  await btn('Fade').click()
  const soft = modal.getByLabel('Softest level')
  await soft.press('ArrowUp')
  assert.equal(await soft.inputValue(), '55')
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, original)
  await trigger.press('Enter')
  await modal.getByText('Played · 2').waitFor()
  for (const name of ['Original', 'Shaped']) {
    await btn(name).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, original)
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  await region(two, 'Loose phrase').dblclick()
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await one.setViewportSize(viewport)
    const bounds = await modal.evaluate((el) => ({
      width: el.offsetWidth,
      clip: el.scrollHeight - el.clientHeight,
      over: el.scrollWidth - el.clientWidth,
    }))
    assert.ok(
      bounds.width < viewport.width && bounds.over <= 1 && bounds.clip <= 1,
      JSON.stringify({ viewport, bounds }),
    )
  }
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  await two.locator('.pr-note[title*="Velocity 51"]').nth(1).waitFor()
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, [
    { ...original[0], velocity: 0.4 },
    ...original.slice(1),
  ])
  await one.keyboard.press('Control+z')
  await two.locator('.pr-note[title*="Velocity 102"]').waitFor()
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])
  await trigger.tap()
  await modal.waitFor()
  await two.locator('.pr-note').first().click()
  await two.keyboard.press('ArrowUp')
  await modal.getByText(/phrase changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await btn('Cancel').tap()
  await one.reload()
  await region(one, 'Loose phrase').waitFor()
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...original[0], pitch: 61 },
    ...original.slice(1),
  ])
  assert.deepEqual(errors, [])
  console.log('PASS · Keyboard, private A/B, compact touch, velocity shape, undo, peer changes and reload.')
} finally {
  await browser.close()
}
