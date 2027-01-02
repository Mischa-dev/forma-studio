import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import * as Tone from '@tonejs/midi'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const region = (p: Page, name: string) => p.locator('.region', { hasText: name }).first()
async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}

async function recordOverBudget(full = false) {
  // One space left for a two-note performance, or none for a controller-only pass.
  // Keep almost all events past the trim so the DOM and audio stay small.
  const dense = blank()
  dense.tracks = Array.from({ length: 8 }, (_, i) => {
    const t = makeTrack('piano', i)
    t.clips = [
      {
        id: 'part' + i,
        name: 'Bank ' + i,
        start: 0,
        duration: 4,
        notes: Array.from({ length: 31250 - (!full && i === 7 ? 1 : 0) }, (_, j) => ({
          id: 'n' + j,
          start: j === 0 ? 1 : 10 + j / 4,
          duration: 0.25,
          pitch: 60,
          velocity: 0.75,
        })),
      },
    ]
    return t
  })
  const p = await browser.newPage()
  p.setDefaultTimeout(50000)
  if (full)
    await p.addInitScript(() => {
      Reflect.set(window, '__name', Object)
      const port = Object.assign(new EventTarget(), { id: 'keys', name: 'Test Keyboard', state: 'connected' })
      const hub = Object.assign(new EventTarget(), { inputs: new Map([['keys', port]]) })
      Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => hub })
      Reflect.set(window, 'testWheel', (v: number) =>
        port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array([0xe0, 0, v]) })),
      )
    })
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?studio')
  await button(p, 'Save or share').waitFor()
  await p.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Banks.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(dense)),
  })
  await region(p, 'Bank 0').waitFor()
  await p.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  if (full) {
    await button(p, 'Connect MIDI').click()
    await button(p, 'Enable MIDI input').click()
    await p.getByText('Test Keyboard', { exact: true }).first().waitFor()
    await button(p, 'Close').click()
  }
  await button(p, 'Record (R)').click()
  await p.getByLabel('Count-in').selectOption('0')
  await p.getByLabel('Record range').selectOption('0')
  await p.locator('.dialog .option').filter({ hasText: 'MIDI or computer' }).click()
  await button(p, 'Stop recording').waitFor()
  await p.waitForTimeout(120) // let the scheduled transport start
  if (full) {
    await p.evaluate(() => Reflect.get(window, 'testWheel')(120))
    await p.waitForTimeout(200)
    await p.evaluate(() => Reflect.get(window, 'testWheel')(64))
    await button(p, 'Stop recording').click()
    const automation = await save(p)
    assert.ok(automation.tracks[0].curves?.bend?.some((k) => k.value > 0.9))
    assert.equal(
      automation.tracks.flatMap((t) => t.clips).reduce((n, c) => n + c.notes.length, 0),
      250000,
    )
    assert.deepEqual(errors, [])
    console.log('PASS · A full note budget still permits recording a pitch-bend-only pass.')
    await p.close()

    return
  }
  await p.keyboard.press('a', { delay: 100 })
  await p.keyboard.press('d', { delay: 100 })
  await p.keyboard.press('Space')
  const panel = p.getByRole('dialog', { name: 'Save this take' })
  await panel.getByText(/250,000 notes/).waitFor()
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    panel.getByRole('button', { name: 'Download MIDI' }).click(),
  ])
  await panel.getByRole('button', { name: 'I saved this take' }).click()
  const data = new Midi(await readFile(await file.path()))
  assert.equal(data.tracks.length, 1)
  const played = data.tracks[0].notes
  assert.deepEqual(
    played.map((n) => n.midi),
    [60, 64],
  )
  assert.ok(played.every((n) => n.durationTicks > 0))
  assert.ok(played[0].ticks < played[1].ticks)
  const original = await save(p)
  assert.equal(original.tracks.length, 8)
  assert.equal(
    original.tracks.flatMap((t) => t.clips).reduce((n, c) => n + c.notes.length, 0),
    249999,
  )
  assert.deepEqual(errors, [])
  await p.close()
  console.log('PASS · A take that cannot fit remains available in full as a separate MIDI file.')
}

const song = blank()
const lead = makeTrack('piano')
const notes = [
  { id: 'one', start: 0.3, duration: 0.75, pitch: 60, velocity: 0.8 },
  { id: 'two', start: 1.41, duration: 0.25, pitch: 63, velocity: 0.7 },
  { id: 'other', start: 2.31, duration: 0.33, pitch: 67, velocity: 0.4 },
]
// A short visible window into a dense take. Hidden material must survive
// the edit, the device autosave, and the portable project round trip.
while (notes.length < 32768) {
  notes.push({
    id: 'later' + notes.length,
    start: 5 + notes.length / 8,
    duration: 0.1,
    pitch: 60,
    velocity: 0.75,
  })
}
lead.clips = [{ name: 'Loose phrase', id: 'melody', start: 0, duration: 4, notes }]
song.tracks = [lead]

try {
  const p = await browser.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?studio')
  await button(p, 'Save or share').waitFor()
  await p.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Take.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  const clip = region(p, 'Loose phrase')
  const visible = p.locator('.pr-note')
  const stored = p.locator('.saved[title^=Autosaved]')
  await clip.dblclick()
  await visible.first().click()
  const slider = p.getByLabel('Note velocity')
  await slider.press('Backspace')
  await slider.press('Delete')
  assert.equal(await visible.count(), 3)
  assert.equal(await p.locator('.pr-note.pr-selected').count(), 1)
  await visible.first().click()
  await p.keyboard.press('Control+d')
  await p
    .getByText(/would exceed 32,768 notes/)
    .first()
    .waitFor()
  assert.equal(await visible.count(), 3)
  assert.equal(await p.locator('.pr-note.pr-selected').count(), 1)
  assert.ok(await button(p, 'Undo (Ctrl / ⌘ Z)').isDisabled())
  assert.deepEqual((await save(p)).tracks[0].clips[0].notes, notes)
  await stored.waitFor({ state: 'attached' })
  await p.reload()
  await clip.waitFor()
  assert.deepEqual((await save(p)).tracks[0].clips[0].notes, notes)

  // Free up one slot and try again. Rejection must not block subsequent
  // valid edits, nor leave an invisible duplicate on the undo stack.
  await clip.dblclick()
  await visible.first().click()
  await p.keyboard.press('Delete')
  assert.equal(await visible.count(), 2)
  await visible.first().click()
  await p.keyboard.press('Control+d')
  assert.equal(await visible.count(), 3)
  const changed = (await save(p)).tracks[0].clips[0].notes
  assert.equal(changed.length, 32768)
  assert.deepEqual(changed.slice(0, -1), notes.slice(1))
  assert.equal(changed.at(-1)?.pitch, notes[1].pitch)
  await p.keyboard.press('Control+z')
  assert.equal(await visible.count(), 2)
  await p.keyboard.press('Control+z')
  assert.deepEqual((await save(p)).tracks[0].clips[0].notes, notes)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · At 32,768 notes, slider keys and rejected duplication preserve selection, export, autosave and Undo.',
  )
  await p.close()
  await recordOverBudget()
  await recordOverBudget(true)
} finally {
  await browser.close()
}
