import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const song = blank()
song.name = 'Big song'
song.tracks = Array.from({ length: 100 }, (_, i) => ({
  ...makeTrack('piano', i),
  name: 'Track ' + (i + 1),
  clips: Array.from({ length: 15 }, (_, j) => ({
    id: 'c' + j,
    name: 'Part ' + (i + 1) + '-' + (j + 1),
    start: j * 16,
    duration: 12,
    notes: Array.from({ length: 24 }, (_, k) => ({
      id: 'n' + k,
      start: k / 2,
      duration: 0.4,
      pitch: 24 + k * 4,
      velocity: 0.7,
    })),
  })),
}))
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const region = (name: string) => page.getByRole('button', { name, exact: true })
async function save() {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await button('Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Big.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region('Track 1 · Part 1-1').waitFor()
  const regions = page.locator('.region')
  assert.equal(await page.locator('.track').count(), 100)
  assert.ok((await regions.count()) < 600, 'Only lanes near the screen are filled')
  assert.equal(await region('Track 100 · Part 100-1').count(), 0)

  // Undo follows edits even though the toolbar does not use the song itself.
  assert.ok(await button('Undo (Ctrl / ⌘ Z)').isDisabled())
  await button('Mute Track 2').click()
  await page.locator('.track.quiet').first().waitFor()
  assert.ok(await button('Undo (Ctrl / ⌘ Z)').isEnabled())
  await button('Undo (Ctrl / ⌘ Z)').click()
  await page.locator('.track.quiet').waitFor({ state: 'detached' })

  // One selection box can start at the top and end in lanes that were not drawn.
  const scroller = page.locator('.arrange-scroll')
  const box = (await scroller.boundingBox())!
  const lane = (await page.locator('.lane').first().boundingBox())!
  const x = (beat: number) => lane.x + (lane.width * beat) / 236
  await page.mouse.move(x(222), lane.y + 30)
  await page.mouse.down()
  await page.mouse.move(x(218), lane.y + 60, { steps: 3 })
  await page.mouse.wheel(0, 9000)
  await region('Track 100 · Part 100-15').waitFor()
  assert.equal(await region('Track 1 · Part 1-1').count(), 0)
  await page.mouse.move(x(214), box.y + box.height - 12, { steps: 3 })
  await page.mouse.up()
  await page.locator('.arrange-tag', { hasText: '100 regions' }).waitFor()
  await page.keyboard.press('Escape')

  // A lane that was filled by scrolling can be edited like any other.
  const last = (await region('Track 100 · Part 100-15').boundingBox())!
  await page.mouse.move(last.x + 20, last.y + 20)
  await page.mouse.down()
  await page.mouse.move(last.x + 20 - (lane.width * 4) / 236, last.y + 20, { steps: 5 })
  await page.mouse.up()
  const moved = await save()
  assert.equal(moved.tracks[99].clips[14].start, 220)
  assert.deepEqual(moved.tracks[0].clips[0], readProject(JSON.stringify(song)).tracks[0].clips[0])

  // Zoomed in, regions fill in as the song scrolls sideways.
  await scroller.evaluate((el) => (el.scrollTop = 0))
  await page.getByLabel('Timeline zoom').fill('6')
  await region('Track 1 · Part 1-15').waitFor({ state: 'detached' })
  await scroller.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await region('Track 1 · Part 1-15').waitFor()
  assert.equal(await region('Track 1 · Part 1-1').count(), 0)

  // The piano roll holds every note, but only draws the rows near the screen.
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const notes = [...document.querySelectorAll('.pr-note')]
      if (!notes.length) return
      seen.disconnect()
      document.body.dataset.first = notes.map((el) => el.getAttribute('aria-label')).join()
    })
    seen.observe(document.body, { childList: true, subtree: true })
  })
  await region('Track 1 · Part 1-15').dblclick({ position: { x: 40, y: 20 } })
  const notes = page.locator('.pr-note')
  await notes.first().waitFor()
  const drawn = await notes.count()
  assert.ok(drawn > 0 && drawn < 24, String(drawn))
  assert.equal(await page.getByRole('button', { name: 'C1 note' }).count(), 0)
  const first = await page.evaluate(() => document.body.dataset.first!.split(','))
  assert.ok(first.includes('E4 note') && !first.includes('C1 note'), 'The first picture shows the right rows: ' + first)
  await page.locator('.pr-viewport').evaluate((el) => (el.scrollTop = el.scrollHeight * 0.78))
  await page.getByRole('button', { name: 'C1 note' }).waitFor()
  await notes.first().click()
  await page.keyboard.press('Control+a')
  await page.locator('.pr-readout', { hasText: '24 notes' }).waitFor()
  await page.keyboard.press('ArrowUp')
  assert.deepEqual(
    (await save()).tracks[0].clips[14].notes.map((n) => n.pitch),
    Array.from({ length: 24 }, (_, k) => 25 + k * 4),
  )
  assert.deepEqual(errors, [])
  console.log('PASS · A 100 track song draws what is on screen and edits everything else.')
} finally {
  await browser.close()
}
