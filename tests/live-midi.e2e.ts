import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { valueAt } from '../src/automation'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const preview = page.getByRole('img', { name: 'Recording MIDI take' })
const notes = preview.locator('.pattern b')
async function record(count: string) {
  // An armed track records at once, so ask for the settings.
  await page.getByRole('button', { name: 'Record (R)', exact: true }).first().click({ button: 'right' })
  await page.getByLabel('Count-in').selectOption(count)
  await page.getByLabel('Record range').selectOption('0')
  await page.locator('.dialog .option').filter({ hasText: 'MIDI or computer' }).click()
}
async function emit(...rows: number[][]) {
  await page.evaluate((list) => {
    for (const bytes of list) (window as any).playMidi(bytes)
  }, rows)
}
try {
  await page.addInitScript(() => {
    ;(window as any).__name = (window as any).Object
    const port = Object.assign(new EventTarget(), { id: 'device-A', name: 'Studio Keys', state: 'connected' })
    const controls = Object.assign(new EventTarget(), { inputs: new Map([['device-A', port]]) })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => controls })
    ;(window as any).playMidi = (bytes: number[]) =>
      port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(bytes) }))
  })
  await page.goto((env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await click('File menu')
  await click('New project')
  await page.getByLabel('Name', { exact: true }).fill('Synthetic MIDI')
  await click('Create project')
  await page.locator('.region').first().waitFor({ state: 'detached' })
  await click('Connect MIDI')
  await click('Enable MIDI input')
  await page.getByText('Studio Keys', { exact: true }).first().waitFor()
  await click('Close')
  await page.locator('.track-head .arm').first().click()
  await click('Stop and rewind')
  await record('1')
  await page.locator('.counter').filter({ hasText: 'IN' }).waitFor()
  await click('Stop recording')
  assert.equal(await preview.count(), 0)
  assert.equal(await page.locator('.region').count(), 0)

  await record('0')
  await preview.waitFor()
  const layer = (el: Element) => Number(getComputedStyle(el).zIndex)
  assert.ok((await preview.evaluate(layer)) < (await page.locator('.track-head').first().evaluate(layer)))
  const width = () => preview.locator('.take-background').evaluate((el) => el.getBoundingClientRect().width)
  const initial = await width()
  await page.waitForTimeout(160)
  await emit([0x90, 60, 100], [0x90, 67, 90])
  await page.waitForTimeout(240)
  assert.ok((await width()) > initial)
  assert.equal(await notes.count(), 0)
  await emit([0x80, 67, 0])
  await notes.first().waitFor()
  assert.equal(await notes.count(), 1)
  await emit([0x90, 60, 80])
  await notes.nth(1).waitFor()
  await page.waitForTimeout(180)
  await emit([0x90, 60, 0], [0x90, 64, 70])
  await notes.nth(2).waitFor()
  assert.equal(await page.locator('.region').count(), 0)
  // The empty 4/4 arrangement spans 16 bars. Compare actual CSS timing to the saved events.
  const seen = await notes.evaluateAll((els) =>
    els.map((el) => {
      const { style } = el as HTMLElement
      return [parseFloat(style.left) * 0.64, parseFloat(style.width) * 0.64]
    }),
  )
  assert.equal(seen.length, 3)
  await page.waitForTimeout(180)
  await click('Stop recording')
  await page.locator('.region.chosen').waitFor()
  await emit([0x80, 64, 0])
  assert.equal(await preview.count(), 0)
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  const project = readProject(await readFile(await file.path(), 'utf8'))
  assert.equal(project.tracks[0].clips.length, 1)
  const take = project.tracks[0].clips[0]
  assert.equal(take.start, 0)
  assert.deepEqual(
    take.notes.map((n) => n.pitch),
    [60, 67, 60, 64],
  )
  // The two overlapping notes were released in reverse onset order.
  const released = [take.notes[1], take.notes[0], take.notes[2]]
  seen.forEach(([start, duration], i) => {
    assert.ok(Math.abs(start - released[i].start) < 0.001)
    assert.ok(Math.abs(duration - released[i].duration) < 0.001)
  })
  const held = take.notes[3]
  assert.ok(held.duration > 0.06 && Math.abs(held.start + held.duration - take.duration) < 0.251)
  await click('Stop and rewind')
  await click('Play (Space)')
  await page.getByRole('button', { name: 'Pause (Space)' }).waitFor()
  await click('Stop and rewind')
  await page.keyboard.press('Control+z')
  await page.locator('.region').first().waitFor({ state: 'detached' })
  assert.equal(await preview.count(), 0)
  // Cross the initial right edge without waiting for 16 bars of playback.
  const ruler = page.locator('.arrangement .ruler')
  const box = (await ruler.boundingBox())!
  await ruler.click({ position: { x: (box.width * 63) / 64, y: 24 } })
  await record('0')
  await preview.waitFor()
  await page.waitForFunction(
    () => document.querySelectorAll('.arrangement .ruler > div').length > 16,
    undefined,
    { timeout: 5000 },
  )
  await emit([0x90, 72, 80])
  await page.waitForTimeout(130)
  await emit([0x80, 72, 0])
  await notes.first().waitFor()
  assert.ok((await notes.first().boundingBox())!.x < box.x + box.width)
  await click('Stop recording')
  await page.locator('.region.chosen').waitFor()
  // When recording from audio the new piano lane is created only on Stop.
  const source = blank()
  source.tracks.push(makeTrack('audio', 1))
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Source.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  })
  const tracks = page.locator('.arrangement .track')
  const select = (index: number) => tracks.nth(index).locator('.track-no').click()
  const bars = (index: number) => tracks.nth(index).locator('.midi-take .pattern b')
  async function savedBytes() {
    const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
    return readFile(await file.path())
  }
  async function savedTracks() {
    return readProject((await savedBytes()).toString('utf8')).tracks
  }
  await tracks.nth(1).locator('.arm').click()
  await record('0')
  await tracks.nth(1).locator('.midi-take').waitFor()
  await emit([0x90, 60, 90])
  await select(0)
  await emit([0x80, 60, 0], [0x90, 67, 90], [0x80, 67, 0])
  await bars(1).first().waitFor()
  await bars(0).first().waitFor()
  await click('Stop recording')
  await tracks.nth(2).locator('.region').waitFor()
  assert.deepEqual(
    (await savedTracks()).map((t) => t.clips.flatMap((c) => c.notes.map((n) => n.pitch))),
    [[67], [], [60]],
  )
  await page.keyboard.press('Control+z')
  await tracks.nth(2).waitFor({ state: 'detached' })

  source.tracks.push(makeTrack('piano', 2))
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Routing.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  })
  await select(2)
  await select(0)
  await emit([0x90, 57, 90], [0x80, 57, 0])
  assert.equal(await preview.count(), 0)
  assert.equal(await page.locator('.region').count(), 0)
  await record('1')
  await select(2)
  await click('Stop recording')
  assert.equal(await preview.count(), 0)
  // Center a wheel bent during count-in after moving to a different instrument.
  await record('1')
  await page.locator('.counter').filter({ hasText: 'IN' }).waitFor()
  await emit([0xe0, 0, 120])
  await tracks.nth(2).locator('.midi-take').waitFor()
  await select(0)
  await emit([0xe0, 0, 64])
  await page.waitForTimeout(140)
  await click('Stop recording')
  const centered = await savedTracks()
  assert.ok(centered[2].curves?.bend?.some((point) => point.value === 0.5))
  assert.equal(centered[0].curves?.bend, undefined)
  assert.ok(centered.every((track) => !track.clips.length))
  await page.keyboard.press('Control+z')
  await select(2)
  await tracks.nth(2).locator('.arm[aria-pressed=false]').click()
  await select(0)
  await record('0')
  await tracks.nth(2).locator('.midi-take').waitFor()
  // Opening settings must not redirect recording. A deliberate title click does.
  await click('Mixer')
  const firstStrip = page.locator('.mix-strip').first()
  await firstStrip.locator('.cs-route').click()
  await emit([0x90, 55, 90], [0x80, 55, 0])
  await bars(2).first().waitFor()
  assert.equal(await bars(0).count(), 0)
  await firstStrip.locator('.cs-title').click()
  await tracks.first().locator('.midi-take').waitFor()
  assert.equal(await preview.count(), 2)
  await emit([0x90, 60, 100], [0xe0, 0, 120])
  await page.waitForTimeout(150)
  await select(2)
  await emit([0x90, 64, 100], [0xe0, 0, 64])
  await page.waitForTimeout(150)
  await emit([0x80, 60, 0])
  await bars(0).first().waitFor()
  assert.equal(await bars(2).count(), 1)
  await select(1) // audio is not a MIDI destination
  await emit([0x80, 64, 0], [0x90, 67, 90], [0x80, 67, 0])
  await bars(2).nth(2).waitFor()
  assert.equal(await bars(1).count(), 0)
  await select(0)
  await emit([0x90, 72, 80])
  await select(2)
  await click('Stop recording')
  await emit([0x80, 72, 0])
  assert.equal(await preview.count(), 0)
  const routed = await savedTracks()
  assert.equal(routed[2].curves?.bend, undefined)
  const bend = routed[0].curves!.bend!
  const rise = bend.findIndex((point) => point.value > 0.9)
  assert.ok(rise >= 0 && bend[rise + 1].value === 0.5)
  assert.ok(bend[rise + 1].beat < routed[0].clips[0].start + routed[0].clips[0].notes[1].start)
  assert.deepEqual(
    routed.map((t) => t.clips.map((c) => c.notes.map((n) => n.pitch))),
    [[[60, 72]], [], [[55, 64, 67]]],
  )
  const left = routed[0].clips[0],
    right = routed[2].clips[0]
  assert.equal(left.start, right.start)
  assert.ok(left.notes[0].start + left.notes[0].duration > right.notes[1].start)
  assert.ok(right.notes[1].start > left.notes[0].start)
  await page.keyboard.press('Control+z')
  await page.locator('.region').first().waitFor({ state: 'detached' })
  assert.deepEqual(
    (await savedTracks()).map((t) => t.clips.length),
    [0, 0, 0],
  )
  await page.keyboard.press('Control+Shift+z')
  assert.deepEqual(await savedTracks(), routed)
  // Undo restores the same track ID, but not the deleted channel's live bend.
  const restored = blank()
  restored.tracks[0].name = 'Saved wheel'
  restored.tracks[0].curves = {
    bend: [
      { beat: 0, value: 0.25 },
      { beat: 0.5, value: 0.85 },
      { beat: 1, value: 0.35 },
      { beat: 3, value: 0.5 },
    ],
  }
  restored.tracks.push(makeTrack('piano', 1))
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Restored.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(restored)),
  })
  await page.getByRole('button', { name: 'Saved wheel options' }).waitFor()
  await click('Stop and rewind')
  await select(0)
  const original = await savedBytes()
  assert.ok(original.includes(JSON.stringify(restored.tracks[0].curves.bend)))
  await emit([0xe0, 0, 120])
  await click('Saved wheel options')
  await click('Delete track')
  await tracks.nth(1).waitFor({ state: 'detached' })
  await page.keyboard.press('Control+z')
  await tracks.nth(1).waitFor()
  await select(0)
  assert.deepEqual(await savedBytes(), original)
  await record('0')
  await tracks.first().locator('.midi-take').waitFor()
  await page.waitForTimeout(120)
  await emit([0xe0, 0, 64])
  await page.waitForTimeout(450)
  await click('Stop recording')
  assert.deepEqual(await savedBytes(), original, 'A stale release modified the restored track')
  // Even on the same live channel, a bend from outside the take is monitor-only.
  await click('Stop and rewind')
  await emit([0xe0, 0, 120])
  await record('0')
  await tracks.first().locator('.midi-take').waitFor()
  await emit([0xe0, 0, 64])
  await page.waitForTimeout(250)
  await click('Stop recording')
  assert.deepEqual(await savedBytes(), original, 'A pre-take bend modified saved automation')
  // A real bend on a deleted part still needs a closing point in its recovered clip.
  await click('Stop and rewind')
  await select(0)
  await record('0')
  await tracks.first().locator('.midi-take').waitFor()
  await emit([0x90, 65, 100], [0xe0, 0, 120])
  await page.waitForTimeout(150)
  await click('Saved wheel options')
  await click('Delete track')
  await tracks.nth(1).waitFor({ state: 'detached' })
  await emit([0xe0, 0, 64])
  await page.waitForTimeout(300)
  await emit([0x80, 65, 0])
  await click('Stop recording')
  const recovered = (await savedTracks()).find((t) => t.clips[0]?.notes[0]?.pitch === 65)!
  const curve = recovered.curves!.bend!
  const peak = curve.findIndex((point) => point.value > 0.9)
  assert.ok(peak >= 0)
  const retirement = curve.slice(peak).find((point) => point.value === 0.5)!.beat
  assert.ok(retirement < recovered.clips[0].notes[0].duration)
  assert.equal(valueAt(curve, (curve[peak].beat + retirement) / 2), curve[peak].value)
  assert.equal(valueAt(curve, retirement - 0.002), curve[peak].value)
  assert.equal(valueAt(curve, retirement), 0.5)

  // Observe the same Web Audio parameter through a change to an unpitched kit.
  await select(0)
  await click('Instrument')
  await page.evaluate(() => {
    const target = AudioParam.prototype.setTargetAtTime
    AudioParam.prototype.setTargetAtTime = function (value, time, constant) {
      if (value === 175) (window as any).wheel = this
      if (this === (window as any).wheel) (window as any).wheelTarget = value
      return target.call(this, value, time, constant)
    }
  })
  await emit([0xe0, 0, 120])
  assert.equal(await page.evaluate(() => (window as any).wheelTarget), 175)
  await page.locator('.osc-name button').first().click()
  await click('Drum Kit')
  await emit([0xe0, 0, 64])
  assert.equal(await page.evaluate(() => (window as any).wheelTarget), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Live MIDI growth, releases, retrigger, held Stop, save, playback, cancellation and Undo passed',
  )
} finally {
  await browser.close()
}
