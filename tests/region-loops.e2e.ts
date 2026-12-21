import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 2 })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const errors: string[] = []
page.setDefaultTimeout(11000)
page.on('pageerror', (e) => errors.push(e.message))
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/loops-' + name + '.png' })
}
const copy = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject((await readFile(await dl.path())).toString())
}
const region = (name: string) => page.locator('.region[aria-label$="· ' + name + '"]').first()
/** Drag a handle by a number of beats, using the lane's own scale. */
async function pull(name: string, corner: string, beats: number) {
  const handle = region(name).locator('[data-trim="' + corner + '"]')
  const box = (await handle.boundingBox())!
  const perBeat = await region(name).evaluate((el) => {
    const lane = el.parentElement!
    const bars = getComputedStyle(lane).getPropertyValue('--bars')
    return lane.clientWidth / (Number(bars) * 4)
  })
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (beats * perBeat) / 2, y, { steps: 4 })
  await page.waitForTimeout(400)
  await page.mouse.move(x + beats * perBeat, y, { steps: 4 })
  await page.mouse.up()
}
const clip = async (name: string) => {
  const p = await copy()
  return p.tracks.flatMap((t) => t.clips).find((c) => c.name === name)!
}
try {
  await page.goto(url + '/?studio')
  await page.locator('.region').first().waitFor()
  await page.locator('.saved[title^="Autosaved"]').waitFor()
  // MIDI: the bottom corner changes the length, the top corner loops.
  await pull('Glass Hook', 'right', -8)
  const short = await clip('Glass Hook')
  assert.deepEqual([short.duration, short.loop], [8, undefined])
  await pull('Glass Hook', 'right', 2)
  assert.equal((await clip('Glass Hook')).duration, 10)
  await pull('Glass Hook', 'right', -2)
  await pull('Glass Hook', 'loop', 12)
  const looped = await clip('Glass Hook')
  assert.deepEqual([looped.duration, looped.loop], [20, 8])
  // Every pass follows the length of the first one, and the end stays put.
  await pull('Glass Hook', 'right', -4)
  assert.deepEqual([(await clip('Glass Hook')).duration, (await clip('Glass Hook')).loop], [20, 4])
  await pull('Glass Hook', 'right', 4)
  await region('Glass Hook').dblclick()
  await page.locator('.pr-cursor, .piano-roll, .pr-title').first().waitFor()
  await shot('midi')

  // Audio: loops stop at the next region on the track.
  await pull('Vox A', 'loop', 20)
  const vox = await clip('Vox A')
  assert.deepEqual([vox.duration, vox.loop], [24, 16])
  // A trimmed recording can be pulled back out, but not past its end.
  await pull('Chops', 'right', -4)
  assert.equal((await clip('Chops')).duration, 4)
  await pull('Chops', 'right', 6)
  const whole = await clip('Chops')
  assert.ok(Math.abs(whole.duration - 8) < 0.02, String(whole.duration))
  await page.getByText('That is all of this recording.').waitFor()
  await shot('audio')

  // The start comes back out too, for sound and for notes.
  const reply = await clip('Reply')
  await pull('Reply', 'left', 3)
  const hidden = await clip('Reply')
  assert.ok(hidden.notes.length < reply.notes.length && hidden.head!.length)
  await pull('Reply', 'left', -3)
  assert.deepEqual(
    (await clip('Reply')).notes.map((n) => [n.pitch, n.start, n.duration]),
    reply.notes.map((n) => [n.pitch, n.start, n.duration]),
  )
  const solo = await clip('Vox B')
  await pull('Vox B', 'left', 4)
  assert.equal((await clip('Vox B')).start, solo.start + 4)
  await pull('Vox B', 'left', -6)
  const again = await clip('Vox B')
  assert.deepEqual([again.start, again.duration, again.offset], [solo.start, solo.duration, 0])

  // Playback runs through a later pass of the audio loop.
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Pause (Space)' }).first().waitFor()
  await page.waitForTimeout(700)
  await page.keyboard.press('Space')

  await region('Glass Hook').click({ button: 'right', position: { x: 30, y: 12 } })
  await page.getByRole('button', { name: 'Turn loops into separate clips' }).click()
  const p = await copy()
  assert.deepEqual(
    p.tracks[0].clips.filter((c) => c.name === 'Glass Hook').map((c) => [c.start, c.duration, c.loop]),
    [
      [0, 8, undefined],
      [8, 8, undefined],
      [16, 4, undefined],
    ],
  )
  await page.keyboard.press('Control+z')
  assert.equal((await clip('Glass Hook')).loop, 8)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
