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

  await button('Record (R)').click()
  await page.getByLabel('Count-in').selectOption('1')
  await page.locator('.dialog .option').filter({ hasText: 'MIDI or computer' }).click()
  const counter = page.locator('.counter').filter({ hasText: 'IN' })
  await counter.waitFor()
  const countInAngle = await angle()
  await page.waitForFunction((initial) => {
    const swing = document.querySelector<SVGElement>('.metro-arm')?.style.transform
    const cue = document.querySelector('.counter')?.textContent?.includes('IN')
    return cue && Math.abs(parseFloat(swing?.slice(7) || '') - parseFloat(initial.slice(7))) > 16
  }, countInAngle)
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
