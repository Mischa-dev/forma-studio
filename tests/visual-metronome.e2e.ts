import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { instrument } from './performanceFixture'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  })
  type Cue = { when: number; context: AudioContext; measured?: number }
  await page.addInitScript(() => {
    const cues: Cue[] = []
    const start = OscillatorNode.prototype.start
    Object.assign(window, { visualTestCues: cues })
    OscillatorNode.prototype.start = function (this: OscillatorNode, when = 0) {
      if (this.context instanceof AudioContext && [1050, 1650].includes(this.frequency.value)) {
        cues.push({ when, context: this.context })
      }
      return start.call(this, when)
    }
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const click = button('Metronome')
  const arm = click.locator('.metro-arm')
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await click.waitFor()

  const fixture = instrument(false)
  fixture.name = 'Visual pulse'
  fixture.bpm = 120
  fixture.beatUnit = 8
  fixture.beats = 6
  fixture.loopEnd = fixture.tracks[0].clips[0].duration = 8
  fixture.tempos = [{ id: 'slower', beat: 2, bpm: 84 }]
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Visual pulse.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await page.locator('.project-name').getByText(fixture.name, { exact: true }).waitFor()
  if ((await click.getAttribute('aria-pressed')) === 'true') await click.click()
  assert.equal(await click.getAttribute('aria-pressed'), 'false')
  const angle = () => arm.evaluate((el) => el.style.transform)
  assert.equal(await angle(), 'rotate(0deg)')

  await button('Play (Space)').click()
  await button('Pause (Space)').waitFor()
  await page.waitForFunction(() => {
    const a = document.querySelector<SVGElement>('.metro-arm')
    return a && Number(a.style.transform.match(/-?\d+(?:\.\d+)?/)?.[0]) > 12
  })
  await page.waitForFunction(() => {
    const a = document.querySelector<SVGElement>('.metro-arm')
    return a && Number(a.style.transform.match(/-?\d+(?:\.\d+)?/)?.[0]) < -12
  })
  assert.equal(await click.getAttribute('aria-pressed'), 'false')
  await click.click()
  assert.equal(await click.getAttribute('aria-pressed'), 'true')
  await click.click()
  assert.equal(await click.getAttribute('aria-pressed'), 'false')
  await button('Stop and rewind').click()
  assert.equal(await angle(), 'rotate(0deg)')

  await button('Snap to grid').click()
  await button('1/16 note').click()
  const firstBar = (await page.locator('.ruler > div').first().boundingBox())!
  // Halfway through the first 6/8 click (one eighth note is 0.5 beats).
  await page.mouse.click(firstBar.x + firstBar.width / 12, firstBar.y + firstBar.height / 2)
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.counter span'))
        .map((el) => el.textContent)
        .join('.') === '01.01.03',
  )
  await page.evaluate(() => ((window as Window & { visualTestCues: Cue[] }).visualTestCues.length = 0))
  await button('Record (R)').click()
  await page.getByLabel('Count-in').selectOption('1')
  await page.getByLabel('Record range').selectOption('0')
  await page.locator('.dialog .option').filter({ hasText: 'MIDI or computer' }).click()
  const counter = page.locator('.counter').filter({ hasText: 'IN' })
  await counter.waitFor()
  const measured = await page.waitForFunction(() => {
    const cues = (window as Window & { visualTestCues: Cue[] }).visualTestCues
    const onCue = document.querySelector('.counter')?.textContent?.includes('IN')
    const angle = parseFloat(document.querySelector<SVGElement>('.metro-arm')?.style.transform.slice(7) || '')
    if (!onCue || !Number.isFinite(angle) || cues.length !== 6) return false
    for (const cue of cues.slice(1)) {
      // Allow one or two browser/audio frames of latency.
      if (cue.measured === undefined && Math.abs(cue.context.currentTime - cue.when) < 0.025)
        cue.measured = angle
    }
    const sample = cues
      .slice(1)
      .map((cue) => cue.measured)
      .filter((x) => x !== undefined)
    return sample.length >= 3 && sample
  })
  for (const tilt of await measured.jsonValue()) assert.ok(Math.abs(tilt) > 20, 'the arm turns at the cue')
  await button('Stop recording').click()
  assert.equal(await angle(), 'rotate(0deg)')
  assert.equal(await click.getAttribute('aria-pressed'), 'false')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await button('Play (Space)').click()
  await button('Pause (Space)').waitFor()
  assert.equal(await arm.evaluate((el) => getComputedStyle(el).transform), 'none')
  await button('Stop and rewind').click()
  assert.equal(await click.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(errors, [])
  console.log(
    'visual metronome follows the song and recording count-in, independent of the click and with reduced motion',
  )
} finally {
  await browser.close()
}
