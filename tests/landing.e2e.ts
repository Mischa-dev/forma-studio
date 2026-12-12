import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const origin = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const p = await browser.newPage({ hasTouch: true, reducedMotion: 'reduce' })
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(10000)
const button = (name: string) => p.getByRole('button', { name, exact: true })
const target = 'Afterglow / Alternate crop'
try {
  // Similar names used to look identical on a phone: all five were cut off
  // at the first few letters, without a visible app name or timestamp.
  for (const name of [
    'Afterglow / Opening credits',
    target,
    'Afterglow / Final cover',
    'Afterglow / First proof',
    'Afterglow / Social card',
  ]) {
    await p.goto(origin)
    await button('New Photo project').click()
    await p.getByLabel('Project name').fill(name)
    await button('Create project').click()
    await p.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
  }
  await p.goto(origin)
  const library = p.locator('#recent')
  const entries = library.locator('.s-device-entry')
  await entries.nth(4).waitFor()
  await p.evaluate(() => document.fonts.ready)

  // Count actual demo voices, not just key highlights. No microphone.
  await p.evaluate(() => {
    const start = AudioContext.prototype.createOscillator
    let count = 0
    AudioContext.prototype.createOscillator = function () {
      document.documentElement.dataset.voices = String(++count)
      return start.call(this)
    }
  })
  const voices = () => p.evaluate(() => Number(document.documentElement.dataset.voices || 0))
  const jump = button('My projects')
  await jump.press('Enter')
  assert.ok(await library.evaluate((el) => document.activeElement === el))
  await p.keyboard.press('Tab')
  const filter = p.getByLabel('Filter local workspace')
  assert.ok(await filter.evaluate((el) => document.activeElement === el))
  await filter.press('p')
  assert.equal(await filter.inputValue(), 'photo')
  const search = p.getByLabel('Search local projects')
  await search.pressSequentially('alternate')
  assert.equal(await entries.count(), 1)
  await search.fill('')
  assert.equal(await voices(), 0)
  await button('Release kit').click()
  await p.getByRole('dialog').waitFor()
  await p.keyboard.press('a')
  assert.equal(await voices(), 0)
  await p.keyboard.press('Escape')
  await p.getByRole('dialog').waitFor({ state: 'detached' })
  await button('C3').focus()
  await p.keyboard.press('a')
  assert.ok((await voices()) > 0)
  await entries.nth(4).waitFor()
  for (const [width, height] of [
    [667, 375],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    await p.locator('.landing').evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }))
    assert.ok(await jump.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
    await jump.tap()
    assert.ok(
      await library.evaluate(
        (el) => document.activeElement === el && el.getBoundingClientRect().top < innerHeight / 2,
      ),
    )
    assert.ok(await p.locator('.landing').evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (width > 630) continue
    assert.ok(
      await entries.evaluateAll((rows) =>
        rows.every((row) => {
          const fields = row.querySelectorAll<HTMLElement>('span,em')
          const del = row.querySelectorAll('button')[1].getBoundingClientRect()
          return (
            fields.length === 3 &&
            Array.from(fields).every(
              (el) =>
                el.clientWidth &&
                el.clientHeight &&
                el.scrollWidth <= el.clientWidth &&
                el.scrollHeight <= el.clientHeight,
            ) &&
            del.width >= 44 &&
            del.height >= 44
          )
        }),
      ),
    )
  }
  await entries.filter({ hasText: target }).locator('button').first().tap()
  await p.locator('.s-title', { hasText: target }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · My projects keyboard and touch, quiet filters and dialogs, playable synth, narrow project names and reopening.',
  )
} finally {
  await browser.close()
}
