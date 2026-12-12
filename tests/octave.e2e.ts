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
  const layer = button(one, 'Octave layer')
  const modal = one.getByRole('dialog', { name: 'Octave layer' })
  const apply = button(one, 'Apply layer')
  await layer.focus()
  await one.keyboard.press('Enter')
  await modal.waitFor()
  await one.getByLabel('Octave direction').selectOption('12')
  await one.getByLabel('Layer velocity').press('ArrowUp')
  assert.equal(await one.getByLabel('Layer velocity').inputValue(), '75')
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, original)

  await layer.click()
  assert.ok(!(await modal.getByText(/2 copies/).isHidden()))
  await one.getByLabel('Phrase timing').selectOption('1')
  for (const name of ['Original', 'Layered']) {
    await button(one, name).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, original)
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  await region(two, 'Loose phrase').dblclick()
  for (const viewport of [
    { width: 320, height: 640 },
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
  // Confirm the change with a touch-sized viewport before reading the peer’s project.
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  await two.locator('.pr-note').nth(4).waitFor()
  const result = (await save(two)).tracks[0].clips[0].notes
  assert.deepEqual(result.slice(0, 4), [
    { ...original[0], start: 0.25 },
    { ...original[1], start: 1.5 },
    ...original.slice(2),
  ])
  assert.equal(result.length, 6)
  assert.deepEqual(
    result.slice(4).map((n) => [n.start, n.pitch, Math.round(n.velocity * 100)]),
    [
      [0.25, 48, 56],
      [1.5, 51, 49],
    ],
  )
  await one.keyboard.press('Control+z')
  await two.locator('.pr-note').nth(3).waitFor({ state: 'detached' })
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])
  await one.keyboard.press('Control+Shift+z')
  await two.locator('.pr-note').nth(4).waitFor()
  await layer.tap()
  await modal.getByText(/2 already present/).waitFor()
  assert.ok(await apply.isDisabled())
  await one.getByLabel('Octave direction').selectOption('12')
  assert.ok(await apply.isEnabled())
  // Never write a stale preview over a peer's changes to this phrase.
  await two.locator('.pr-note').first().click()
  await two.keyboard.press('ArrowUp')
  await modal.getByText(/phrase changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await button(one, 'Cancel').tap()
  await one.reload()
  await region(one, 'Loose phrase').waitFor()
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...result[0], pitch: 61 },
    ...result.slice(1),
  ])
  assert.deepEqual(errors, [])
  console.log('PASS · Private preview, keyboard, compact layout, touch apply, undo, peer changes and reload.')
} finally {
  await browser.close()
}
