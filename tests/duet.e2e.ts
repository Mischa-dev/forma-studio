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
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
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
      { id: 'one', start: 0.3, duration: 0.23, pitch: 60, velocity: 0.8 },
      { id: 'two', start: 1.41, duration: 0.25, pitch: 63, velocity: 0.7 },
      { id: 'trimmed', start: 4.2, duration: 0.25, pitch: 65, velocity: 0.7 },
    ],
  },
]
drums.clips = [{ name: 'Backbeat', id: 'rhythm', start: 0, duration: 4, notes: [] }]
song.tracks = [lead, drums]

try {
  const one = await browser.newPage(),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Save or share').waitFor()
  await one.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Duet.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(one, 'Loose phrase').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await region(one, 'Loose phrase').dblclick()
  const note = one.locator('.pr-note').first()
  await note.click()
  await button(one, 'Quantize selected notes').waitFor()
  const original = lead.clips[0].notes
  // Undoing a note copy removes the selected ID. “All” must target the visible notes again.
  await one.keyboard.press('Control+d')
  await one.locator('.pr-note').nth(2).waitFor()
  await one.keyboard.press('Control+z')
  await button(one, 'Quantize all notes').waitFor()
  await one.keyboard.press('q')
  assert.deepEqual(
    (await save(one)).tracks[0].clips[0].notes.map((n) => n.start),
    [0.25, 1.5, 4.2],
  )
  await one.keyboard.press('Control+z')
  await note.click()
  await button(one, 'Piano roll grid').click()
  await button(one, 'Free').click()
  await one.keyboard.press('q')
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, original)
  await button(one, 'Piano roll grid').click()
  await button(one, '1/16').click()
  await one.keyboard.press('Shift+q')
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...original[0], start: 0.275 },
    ...original.slice(1),
  ])
  await one.keyboard.press('Control+z')
  await one.keyboard.press('q')
  await one.keyboard.press('q') // On-grid edits must not fill the undo stack.
  const quantized = original.map((n, i) => (i === 0 ? { ...n, start: 0.25 } : n))
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, quantized)
  await region(two, 'Loose phrase').dblclick()
  await two.waitForFunction(() => document.querySelector<HTMLElement>('.pr-note')?.style.left === '6.25%')
  await region(two, 'Backbeat').dblclick()
  await button(two, 'Kick step 2').click()
  // A later change provides a visible barrier for the peer's drum edit.
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  const kit = (await save(one)).tracks[1]
  assert.equal(kit.clips[0].notes.length, 1)
  assert.equal(kit.clips[0].notes[0].pitch, 36)
  await one.keyboard.press('Control+z')
  await region(two, 'Loose phrase').dblclick()
  await two.waitForFunction(() => document.querySelector<HTMLElement>('.pr-note')?.style.left === '7.5%')
  const restored = await save(two)
  assert.deepEqual(restored.tracks[0].clips[0].notes, original)
  assert.deepEqual(restored.tracks[1], kit)
  for (const p of [one, two]) {
    await p.reload()
    await region(p, 'Loose phrase').waitFor()
    assert.deepEqual((await save(p)).tracks, [lead, kit])
  }
  assert.deepEqual(errors, [])
  console.log('PASS · One selected phrase quantized; undo and reload preserved a second player’s drums.')
} finally {
  await browser.close()
}
