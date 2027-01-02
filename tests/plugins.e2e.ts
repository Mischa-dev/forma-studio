import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
import { startHelper, tone } from './fixtures/pluginHelper'

// Forma's side of playing a plugin installed on the computer, with a stand-in
// for the Forma Plugins app.
const env = process.env
const browser = await chromium.launch({
  executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
async function song() {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await dl.path(), 'utf8'))
}
async function until(what: string, check: () => unknown) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await page.waitForTimeout(100)
  }
  throw Error('Timed out: ' + what)
}
let helper: Awaited<ReturnType<typeof startHelper>> | undefined
try {
  await page.goto((env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await page.locator('.region').first().waitFor()

  // Nothing is contacted until someone chooses Connect, and then it explains itself.
  await click('Add track')
  await page.getByText('Start with a four-bar MIDI pattern').click()
  await click('More instruments')
  await page.locator('.option', { hasText: 'Plugin on this computer' }).click()
  await click('Connect')
  await page.getByText('Forma Plugins didn’t answer.').waitFor()
  helper = await startHelper()
  await click('Connect')
  await page.getByText('Choose Allow in the Forma Plugins window.').waitFor()
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/plugins-allow.png' })
  helper.allow()

  // Choosing one adds a track, starts the plugin and opens its window.
  await page
    .getByRole('group', { name: 'Installed plugins' })
    .getByRole('button', { name: tone.name })
    .click()
  await page.getByText('Ready to play.').waitFor()
  await until('window', () => helper!.live()?.told.some((m) => m.type === 'window' && m.open))
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 800 })
    const wide = await page
      .locator('.plug-modal .s-modal-body')
      .evaluate((el) => el.scrollWidth - el.clientWidth)
    assert.ok(wide <= 1, 'overflow at ' + width)
    if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/plugins-' + width + '.png' })
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Settings from the plugin's window are kept in the song, and undo gives them back.
  const say = (settings: string) =>
    helper!.live().socket.send(JSON.stringify({ type: 'settings', settings: btoa(settings) }))
  await click('Close')
  say('first')
  await page.waitForTimeout(300)
  await page.waitForTimeout(1000)
  say('second')
  const added = async () => (await song()).tracks.find((t) => t.plugin)!
  await until('the second settings', async () => (await added()).plugin!.settings === btoa('second'))
  await page.keyboard.press('Control+z')
  await until('undo', () =>
    helper!.live().told.some((m) => m.type === 'settings' && m.settings === btoa('first')),
  )
  await page.keyboard.press('Control+z')
  const track = await added()
  assert.equal(track.name, tone.name)
  assert.ok(track.clips[0].notes.length)

  // Playing sends the notes, with the song's position, and the sound comes back.
  const { tone: plugin } = helper.live()
  plugin.heard = []
  await page.keyboard.press('Space')
  await until('notes', () => plugin.heard.filter((h) => h.bytes[0] === 0x90).length > 4)
  await page.keyboard.press('Space')
  const notes = plugin.heard.filter((h) => h.bytes[0] === 0x90)
  assert.ok(notes.every((h) => h.playing))
  const beats = new Set(track.clips.flatMap((c) => c.notes.map((n) => (c.start + n.start).toFixed(2))))
  for (const n of notes) assert.ok(beats.has(n.beat.toFixed(2)), 'a note at beat ' + n.beat)
  await until('silence', () => plugin.heard.at(-1)?.bytes[0] === 0x80)

  // A crash is reported, and the plugin comes back with its settings.
  const before = helper.live()
  before.socket.terminate()
  await page.getByText('Forma is opening it again.').waitFor()
  await until('restart', () => helper!.live() !== before)

  // Bouncing prints the part with a second copy of the plugin.
  await page.getByText(tone.name, { exact: true }).first().click()
  await click('Instrument')
  await click('Choose instrument')
  await click('Change plugin')
  await click('Bounce to audio')
  await page.getByText('Bounced to audio.').waitFor()
  assert.equal(helper.players.filter((p) => p.offline).length, 1)
  const bounced = (await song()).tracks.find((t) => t.name.startsWith(tone.name + ' bounce'))!
  assert.ok(Math.max(...bounced.clips[0].peaks!) > 0.05, 'the bounce has sound')

  // Without the app the song still opens. The track says why it's silent.
  await page.keyboard.press('Control+z')
  await helper.close()
  helper = undefined
  await page.waitForTimeout(1200)
  await page.reload()
  await page.getByText(tone.name, { exact: true }).first().click()
  await click('Instrument')
  await page.getByText('Silent here').waitFor()
  await page.keyboard.press('Space')
  await page.getByText('is silent. Open Forma Plugins to hear it.').waitFor()
  await page.keyboard.press('Space')
  assert.equal((await added()).plugin!.id, tone.id)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Plugins connect, play, keep settings, survive a crash, bounce and travel with the song.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/plugins-fail.png' })
  throw e
} finally {
  await browser.close()
  await helper?.close()
}
