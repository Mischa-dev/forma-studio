import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { button, region, save, openPhrase } from './phraseSession'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })

try {
  const { one, two, errors, lead, drums, original } = await openPhrase(browser)

  await button(one, 'Toggle velocity lane').press('Space')
  const trigger = button(one, 'Shape velocities')
  const modal = one.getByRole('dialog', { name: 'Shape velocities' })
  const btn = (name: string) => modal.getByRole('button', { name, exact: true })
  const apply = btn('Apply shape')
  await trigger.press('Delete')
  await trigger.press('Backspace')
  assert.equal(await one.locator('.pr-note.pr-selected').count(), 2)
  await trigger.press('Space')
  await modal.waitFor()
  await btn('Swell').click()
  await modal.getByText(/three different times/).waitFor()
  assert.ok(await apply.isDisabled())
  await btn('Fade').click()
  const soft = modal.getByLabel('Softest level')
  await soft.press('ArrowUp')
  assert.equal(await soft.inputValue(), '55')
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, original)
  await trigger.press('Enter')
  await modal.getByText('Played · 2').waitFor()
  for (const name of ['Original', 'Shaped']) {
    await btn(name).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, original)
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  await region(two, 'Loose phrase').dblclick()
  for (const viewport of [
    { width: 320, height: 568 },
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
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  await two.locator('.pr-note[title*="Velocity 51"]').nth(1).waitFor()
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, [
    { ...original[0], velocity: 0.4 },
    ...original.slice(1),
  ])
  await one.keyboard.press('Control+z')
  await two.locator('.pr-note[title*="Velocity 102"]').waitFor()
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])
  await trigger.tap()
  await modal.waitFor()
  await two.locator('.pr-note').first().click()
  await two.keyboard.press('ArrowUp')
  await modal.getByText(/phrase changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await btn('Cancel').tap()
  await one.reload()
  await region(one, 'Loose phrase').waitFor()
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...original[0], pitch: 61 },
    ...original.slice(1),
  ])
  assert.deepEqual(errors, [])
  console.log('PASS · Keyboard, private A/B, compact touch, velocity shape, undo, peer changes and reload.')
} finally {
  await browser.close()
}
