import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { blank, makeTrack } from '../src/music'
import { cases, hum, rate, tunes } from './hum-voices'

// Hum into a stand-in microphone, fix a note and put the tune in the song.
function wav(sound: Float32Array) {
  const b = Buffer.alloc(44 + sound.length * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + sound.length * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(sound.length * 2, 40)
  sound.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2))
  return b
}
const folder = mkdtempSync(join(tmpdir(), 'hum-'))
const tune = tunes.Twinkle
const sung = hum(tune, 57, 100, { seed: 4, offset: 0.1, wobble: 0.3 })
writeFileSync(join(folder, 'mic.wav'), wav(sung.sound))
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=' + join(folder, 'mic.wav') + '%noloop',
  ],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const pictures = process.env.HUM_PICTURES
const shot = async (name: string) => {
  if (pictures) await page.screenshot({ path: join(pictures, name + '.png') })
}
const song = async () => {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page
        .getByRole('button', { name: /^Export/ })
        .first()
        .click()
      await page
        .getByRole('button', { name: /Forma project/ })
        .first()
        .click()
    })(),
  ])
  const stream = await file.createReadStream()
  const parts: Buffer[] = []
  for await (const part of stream) parts.push(part as Buffer)
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Hum.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...blank(), name: 'Hum' })),
  })
  await page.getByText('Double-click to add a MIDI clip').waitFor()
  await click('More track tools')
  await click('Hum a tune')
  const dialog = page.getByRole('dialog', { name: 'Hum a tune' })
  await dialog.waitFor()
  await shot('record')
  await click('Start humming')
  await click('Stop and read the notes').catch(() => {})
  await dialog.getByText('No clear tune found').or(dialog.locator('.hum-note').first()).waitFor()
  // A take stopped at once has nothing in it, and says what to do.
  if (await dialog.getByText('No clear tune found').isVisible()) await click('Try again')
  else await dialog.getByRole('button', { name: 'Hum it again' }).click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  // Escape in the middle of a recording keeps what was hummed so far.
  await page.reload()
  await click('More track tools')
  await click('Hum a tune')
  await click('Start humming')
  await page.getByText('Listening. Press stop').waitFor()
  await page.waitForTimeout(4500)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.getByText('Your humming is kept').waitFor()
  await click('More track tools')
  await click('Hum a tune')
  await dialog.locator('.hum-note').first().waitFor()
  await page.keyboard.press('Escape')

  // The stand-in microphone starts from the top for each new page.
  await page.reload()
  await page.getByRole('button', { name: 'More track tools' }).waitFor()
  await click('More track tools')
  await click('Hum a tune')
  await click('Start humming')
  await page.getByText('Listening. Press stop').waitFor()
  await page.waitForTimeout((sung.sound.length / rate) * 1000 + 700)
  await shot('listening')
  await click('Stop and read the notes')
  const notes = dialog.locator('.hum-note')
  await notes.first().waitFor()
  await shot('notes')
  const names = async () =>
    (await notes.evaluateAll((all) => all.map((n) => n.getAttribute('aria-label')!))).map(
      (n) => n.split(' at ')[0],
    )
  const real = ['A3', 'A3', 'E4', 'E4', 'F#4', 'F#4', 'E4', 'D4', 'D4', 'C#4', 'C#4', 'B3', 'B3', 'A3']
  assert.deepEqual(await names(), real)

  // Closing by mistake doesn't lose the recording.
  // The notes changed by hand come back with it.
  await notes.nth(2).click()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await click('More track tools')
  await click('Hum a tune')
  await notes.first().waitFor()
  assert.equal((await names())[2], 'F4')
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()
  assert.deepEqual(await names(), real)

  // Another go doesn't throw the last one away until there is a new one.
  await click('Hum it again')
  await click('Back to your last take')
  await notes.first().waitFor()
  assert.deepEqual(await names(), real)

  // Change one note, take it back, then cut and join another.
  await notes.nth(2).focus()
  await notes.nth(2).click()
  await page.keyboard.press('ArrowUp')
  assert.equal((await names())[2], 'F4')
  await click('Undo')
  await dialog.getByRole('button', { name: 'Undo', exact: true }).waitFor()
  assert.deepEqual(await names(), real)
  await click('Split in two')
  assert.equal(await notes.count(), real.length + 1)
  await notes.nth(3).click()
  await click('Join to the one before')
  assert.deepEqual(await names(), real)
  await click('The notes')
  await page.waitForTimeout(400)
  await click('The notes')
  assert.equal(await dialog.getByLabel('Speed in beats per minute').inputValue(), '100')
  await dialog.getByLabel('Timing').selectOption('0.5')
  await dialog.getByRole('button', { name: 'Add 14 notes' }).click()
  await dialog.waitFor({ state: 'detached' })
  await shot('added')
  const saved = await song()
  assert.equal(saved.bpm, 100)
  assert.deepEqual(
    saved.tracks.map((t: any) => t.name),
    ['Hummed tune', 'Your humming'],
  )
  let at = 0
  const want = tune.map(([step, beats]) => {
    const note = [57 + step, at]
    at += beats
    return note
  })
  assert.deepEqual(
    saved.tracks[0].clips[0].notes.map((n: any) => [n.pitch, n.start]),
    want,
  )
  assert.equal(saved.tracks[1].clips[0].muted, true)

  // A rough take in a song that has other parts: it stays in line with the recording.
  const rough = hum(tunes.Greensleeves, 57, 96, { ...cases['Everything at once'], seed: 12 })
  const other = blank()
  const audio = 'data:audio/wav;base64,' + wav(rough.sound).toString('base64')
  const long = (rough.sound.length / rate) * 2
  other.tracks.push({
    ...makeTrack('audio', 1),
    clips: [
      {
        id: 'voice',
        name: 'Shower idea',
        start: 4,
        duration: long,
        sourceBpm: 120,
        notes: [],
        audio,
        peaks: [1],
      },
    ],
  })
  other.tracks[0].clips.push({
    id: 'part',
    name: 'Other part',
    start: 0,
    duration: 4,
    notes: [{ id: 'n', pitch: 60, start: 0, duration: 1, velocity: 0.7 }],
  })
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Rough.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...other, name: 'Rough' })),
  })
  await page.locator('.region').filter({ hasText: 'Shower idea' }).click()
  await click('Audio')
  await click('Turn into notes')
  const reader = page.getByRole('dialog', { name: 'Turn into notes' })
  await reader.locator('.hum-note').first().waitFor()
  assert.equal(await reader.getByText('Set the song’s speed').count(), 0)
  const doubts = reader.locator('.hum-note[data-doubt="true"]')
  const before = await doubts.count()
  assert.ok(before > 0, 'A rough take has notes to check')
  await shot('rough')
  // One note to check is already chosen. Agreeing with it moves on to the next.
  await reader.getByRole('button', { name: 'It’s right' }).click()
  assert.equal(await doubts.count(), before - 1)
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('phone')
  const box = (await reader.boundingBox())!
  assert.ok(box.x >= 0 && box.x + box.width <= 390)
  assert.ok(await reader.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.setViewportSize({ width: 1440, height: 900 })
  await reader.getByRole('button', { name: /^Add \d+ notes$/ }).click()
  await reader.waitFor({ state: 'detached' })
  const mixed = await song()
  assert.equal(mixed.bpm, 120)
  assert.equal(mixed.tracks.length, 3)
  const made = mixed.tracks[2].clips[0]
  assert.equal(made.start, 4)
  const late = rough.sung.filter((n) => !made.notes.some((m: any) => Math.abs(m.start / 2 - n.start) < 0.06))
  assert.ok(late.length <= 2, late.length + ' notes are out of line')
  assert.equal(mixed.tracks[1].clips[0].start, 4)
  assert.deepEqual(errors, [])
  console.log('Hum: recorded, read, fixed and added')
} finally {
  await browser.close()
}
