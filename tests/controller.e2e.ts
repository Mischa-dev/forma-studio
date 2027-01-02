import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import * as Tone from '@tonejs/midi'
import { readProject } from '../src/media'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
let page: Page
const url = env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
async function fresh() {
  if (page) await page.close()
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => {
    console.log(e)
    errors.push(e.message)
  })
  page.setDefaultTimeout(15000)
}
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const text = (t: string) => page.getByText(t, { exact: true }).first()
const label = (t: string) => page.getByLabel(t, { exact: true }).first()
const region = (name: string) => page.locator('.region').filter({ hasText: name }).first()
const selected = () => page.locator('.region.chosen')
async function song() {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await dl.path(), 'utf8'))
}
async function drag(x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 10 })
  await page.mouse.up()
}
const shot = async (name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
async function fill(name: string, value: string) {
  const el = label(name)
  await el.fill(value)
  await el.press('Enter')
}

async function emit(...rows: number[][]) {
  await page.evaluate((list) => {
    for (const bytes of list) (window as any).playMidi(bytes)
  }, rows)
}
try {
  await fresh()
  await page.addInitScript(() => {
    ;(window as any).__name = (window as any).Object
    const port = Object.assign(new EventTarget(), { id: 'device-A', name: 'Studio Keys', state: 'connected' })
    const controls = Object.assign(new EventTarget(), { inputs: new Map([['device-A', port]]) })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => controls })
    ;(window as any).playMidi = (bytes: number[]) =>
      port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(bytes) }))
  })
  await page.goto(url + '/?studio')
  await region('Glass Hook').waitFor()
  await click('Connect MIDI')
  await click('Enable MIDI input')
  await text('Studio Keys').waitFor()
  await label('Channel').selectOption('2')
  await label('Control').selectOption('pan')
  await click('Learn CC')
  await emit([0xb0, 10, 90], [0xb1, 10, 64])
  await btn('Relearn CC 10').waitFor()
  await emit([0xb1, 10, 127], [0xb0, 10, 10])
  await label('Control').selectOption('play')
  await click('Learn CC')
  await emit([0xb1, 18, 127], [0xb1, 18, 0])
  await btn('Relearn CC 18').waitFor()
  await page.getByLabel('Record mapped controls with MIDI takes').check()
  await shot('midi-learn')
  await page.setViewportSize({ width: 360, height: 775 })
  const fits = await page.locator('.md-panel').evaluate((d) => d.scrollWidth <= d.clientWidth + 2)
  assert.ok(fits)
  await shot('midi-phone')
  await click('Close')
  await page.setViewportSize({ width: 1440, height: 900 })
  const song1 = await song()
  assert.ok(song1.tracks.some((t) => t.pan === 1))
  assert.ok(!JSON.stringify(song1).includes('Studio Keys') && !JSON.stringify(song1).includes('device-A'))
  await emit([0xb1, 18, 127])
  await btn('Pause (Space)').waitFor()
  await emit([0xb1, 18, 0], [0xb1, 18, 127])
  await btn('Play (Space)').waitFor()
  await click('Stop and rewind')
  await click('Record (R)')
  await page.getByText('MIDI or computer keyboard', { exact: true }).click()
  await btn('Stop recording').waitFor()
  await emit([0x91, 69, 100], [0xe1, 0, 64], [0xb1, 10, 64])
  await page.waitForTimeout(240)
  await emit([0xb1, 10, 0], [0xe1, 127, 127])
  await page.waitForTimeout(240)
  await emit([0xe1, 0, 64], [0x81, 69, 0])
  await click('Stop recording')
  await page.locator('.pr-note').first().waitFor()
  const result = await song()
  const perf = result.tracks.find((t) => t.curves?.bend)
  assert.ok(perf, JSON.stringify(result.tracks.map((t) => [t.name, t.curves])))
  assert.equal(perf.clips.at(-1)?.notes[0].pitch, 69)
  assert.ok(perf.curves?.pan?.some((p) => p.value === 0))
  assert.ok(perf.curves?.bend?.some((p) => p.value > 0.99))
  await click('Arrange regions')
  await page.locator('.menu button').filter({ hasText: 'Chord track' }).click()
  await page.locator('.hm-editor').waitFor()
  await emit([0x91, 60, 85], [0x91, 64, 85], [0x91, 67, 85])
  await click('Capture C')
  await emit([0x81, 60, 0], [0x81, 64, 0], [0x81, 67, 0])
  await click('Apply chords')
  const result2 = await song()
  assert.equal(result2.chords?.at(-1)?.root, 0)
  await page.reload()
  await click('Connect MIDI')
  await btn('Remove CC 10').waitFor()
  await click('Remove CC 10')
  assert.equal(await btn('Remove CC 10').count(), 0)
  await click('Close')

  async function startProject(name: string) {
    await click('File menu')
    await click('New project')
    await label('Name').fill(name)
    await click('Create project')
    await page.locator('.region').first().waitFor({ state: 'detached' })
  }
  async function midiFile() {
    await click('Save or share')
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('dialog').locator('button', { hasText: 'MIDI file' }).first().click(),
    ])
    return readFile(await file.path())
  }
  const input = page.locator('input[type=file][accept*=".forma"]')
  const addMidi = (buffer: Buffer) =>
    input.setInputFiles({ name: 'Keys.mid', mimeType: 'audio/midi', buffer })

  // A controller pass can be a song's first edit, before any notes exist.
  await startProject('Wheel pass')
  await click('Connect MIDI')
  await click('Enable MIDI input')
  await text('Studio Keys').waitFor()
  await label('Channel').selectOption('2')
  await click('Close')
  async function recordWheel() {
    // A second pass finds its track armed, so ask for the settings each time.
    await btn('Record (R)').click({ button: 'right' })
    await page.getByLabel('Count-in').selectOption('0')
    await page.getByLabel('Record range').selectOption('0')
    await page.locator('.dialog .option').filter({ hasText: 'MIDI or computer' }).click()
    await btn('Stop recording').waitFor()
    await page.waitForTimeout(120)
    await emit([0xe1, 0, 120])
    await page.waitForTimeout(180)
    await emit([0xe1, 0, 64])
    await page.waitForTimeout(100)
    await click('Stop recording')
  }
  await recordWheel()
  const before = await song()
  assert.equal(before.tracks[0].clips.length, 0)
  const pressed = (t: (typeof before.tracks)[number]) => t.curves?.bend?.some((point) => point.value > 0.9)
  assert.ok(pressed(before.tracks[0]))
  const wheel = await midiFile()

  const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
  const midi = new Midi()
  const extra = midi.addTrack()
  extra.name = 'New part'
  extra.addNote({ midi: 60, ticks: 0, durationTicks: 480, velocity: 0.9 })
  await addMidi(Buffer.from(midi.toArray()))
  await region('New part').waitFor()
  const mixed = await song()
  assert.equal(mixed.tracks.length, 2)
  assert.deepEqual(mixed.tracks[0], before.tracks[0])
  const combined = await midiFile()
  // A full automation lane must not turn a rejected pass into an empty
  // export or leak the old points into the recovery file.
  const full = structuredClone(before)
  full.tracks[0].name = 'Full lane'
  full.tracks[0].curves = {
    bend: Array.from({ length: 16384 }, (_, i) => ({ beat: 12 + i / 100, value: 0.6 })),
  }
  await input.setInputFiles({
    name: 'Full.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(full)),
  })
  await btn('Mute Full lane').waitFor()
  await recordWheel()
  await page.getByRole('dialog', { name: 'Save this take' }).waitFor()
  const [recovery] = await Promise.all([page.waitForEvent('download'), click('Download MIDI')])
  const recovered = new Midi(await readFile(await recovery.path()))
  assert.equal(recovered.tracks.length, 1)
  assert.equal(recovered.tracks[0].notes.length, 0)
  assert.ok(recovered.tracks[0].pitchBends.some((p) => p.value > 0.8))
  assert.ok(recovered.tracks[0].pitchBends.every((p) => p.ticks < 12 * recovered.header.ppq))
  await click('I saved this take')
  assert.deepEqual((await song()).tracks[0].curves, full.tracks[0].curves)
  await startProject('Wheel only')
  await addMidi(wheel)
  await label('Automation parameter').waitFor()
  assert.equal(await label('Automation parameter').inputValue(), 'bend')
  assert.ok(pressed((await song()).tracks[0]))
  assert.equal(await page.locator('.region').count(), 0)
  await startProject('Round trip')
  await addMidi(combined)
  await region('New part').waitFor()
  await page.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  await page.reload()
  await region('New part').waitFor()
  const restored = await song()
  assert.deepEqual(
    restored.tracks.map((t) => t.clips.length),
    [0, 1],
  )
  assert.ok(pressed(restored.tracks[0]))
  assert.equal(restored.tracks[1].clips[0].notes[0].pitch, 60)
  // A late expression-only event must still be inside the editable canvas.
  await startProject('Expression')
  await click('More track tools')
  await click('Live grid')
  const expression = new Midi()
  expression.addTrack().addCC({ number: 11, ticks: 72 * expression.header.ppq, value: 0.25 })
  await addMidi(Buffer.from(expression.toArray()))
  await label('Automation parameter').waitFor()
  assert.equal(await label('Automation parameter').inputValue(), 'volume')
  const last = page.locator('.automation b').last()
  await last.waitFor()
  const x = await last.evaluate((p) => parseFloat((p as HTMLElement).style.left))
  assert.ok(x > 0 && x < 100)
  console.log(
    'PASS · Wheel alone, lane overflow recovery, first import, expression at beat 72, mixed MIDI and reload.',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS · simulated MIDI port, device filter, CC learn, track pan, hardware transport, recorded pitch + knobs, chord capture, device-local storage and phone layout.',
  )
} catch (e) {
  await shot('controller-fail')
  console.log((await page.locator('body').innerText()).slice(-700))
  throw e
} finally {
  await browser.close()
}
