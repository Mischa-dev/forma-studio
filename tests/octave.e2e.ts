import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { button, region, save, openPhrase } from './phraseSession'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })

try {
  const { one, two, errors, lead, drums, original } = await openPhrase(browser)
  const layer = button(one, 'Octave layer')
  const modal = one.getByRole('dialog', { name: 'Octave layer' })
  const apply = button(one, 'Apply layer')
  await layer.focus()
  await one.keyboard.press('Enter')
  await modal.waitFor()
  await one.getByLabel('Octave direction').selectOption('12')
  await one.getByLabel('Layer velocity').press('ArrowUp')
  assert.equal(await one.getByLabel('Layer velocity').inputValue(), '75')
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, original)

  await layer.click()
  assert.ok(!(await modal.getByText(/2 copies/).isHidden()))
  await one.getByLabel('Phrase timing').selectOption('1')
  for (const name of ['Original', 'Layered']) {
    await button(one, name).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, original)
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  await region(two, 'Loose phrase').dblclick()
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await one.setViewportSize(viewport)
    const bounds = await modal.evaluate((el) => ({
      width: el.offsetWidth,
      clip: el.scrollHeight - el.clientHeight,
      over: el.scrollWidth - el.clientWidth,
    }))
    assert.ok(
      bounds.width < viewport.width && bounds.over <= 1 && bounds.clip <= 1,
      JSON.stringify({ viewport, bounds }),
    )
  }
  // Confirm the change with a touch-sized viewport before reading the peer’s project.
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  await two.locator('.pr-note').nth(4).waitFor()
  const result = (await save(two)).tracks[0].clips[0].notes
  assert.deepEqual(result.slice(0, 4), [
    { ...original[0], start: 0.25 },
    { ...original[1], start: 1.5 },
    ...original.slice(2),
  ])
  assert.equal(result.length, 6)
  assert.deepEqual(
    result.slice(4).map((n) => [n.start, n.pitch, Math.round(n.velocity * 100)]),
    [
      [0.25, 48, 56],
      [1.5, 51, 49],
    ],
  )
  await one.keyboard.press('Control+z')
  await two.locator('.pr-note').nth(3).waitFor({ state: 'detached' })
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])
  await one.keyboard.press('Control+Shift+z')
  await two.locator('.pr-note').nth(4).waitFor()
  await layer.tap()
  await modal.getByText(/2 already present/).waitFor()
  assert.ok(await apply.isDisabled())
  await one.getByLabel('Octave direction').selectOption('12')
  assert.ok(await apply.isEnabled())
  // Never write a stale preview over a peer's changes to this phrase.
  await two.locator('.pr-note').first().click()
  await two.keyboard.press('ArrowUp')
  await modal.getByText(/phrase changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await button(one, 'Cancel').tap()
  await one.reload()
  await region(one, 'Loose phrase').waitFor()
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...result[0], pitch: 61 },
    ...result.slice(1),
  ])
  assert.deepEqual(errors, [])
  console.log('PASS · Private preview, keyboard, compact layout, touch apply, undo, peer changes and reload.')
} finally {
  await browser.close()
}
