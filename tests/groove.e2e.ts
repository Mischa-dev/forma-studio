import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { button, region, save, openPhrase } from './phraseSession'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const { one, two, original, drums, lead, errors } = await openPhrase(browser, [0.25, 1.5, 2.25])
  const trigger = button(one, 'Follow groove')
  const modal = one.getByRole('dialog', { name: 'Follow groove' })
  const btn = (name: string) => modal.getByRole('button', { name, exact: true })
  const apply = btn('Apply timing')
  await trigger.press('Enter')
  await modal.getByText('2 moved').waitFor()
  const strength = modal.getByLabel('Groove strength')
  await strength.selectOption('0.5')
  for (const side of ['Original', 'Matched']) {
    await btn(side).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks, [lead, drums])
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks, [lead, drums])
  await trigger.press('Space')
  await modal.waitFor()
  assert.equal(await strength.inputValue(), '1')
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  await region(two, 'Loose phrase').dblclick()
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [390, 844],
  ]) {
    await one.setViewportSize({ width, height })
    const fits = await modal.evaluate(
      (el) =>
        el.offsetWidth < innerWidth &&
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1,
    )
    assert.ok(fits, width + 'px dialog')
  }
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  const first = two.locator('.pr-note').first()
  await two.waitForFunction(() => document.querySelector<HTMLElement>('.pr-note')?.style.left === '6.25%')
  assert.deepEqual((await save(two)).tracks[0].clips[0].notes, [
    { ...original[0], start: 0.25 },
    { ...original[1], start: 1.5 },
    ...original.slice(2),
  ])
  await one.keyboard.press('Control+z')
  await two.waitForFunction(() => document.querySelector<HTMLElement>('.pr-note')?.style.left === '7.5%')
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])

  // No selection must require an explicit second step to include the
  // whole phrase. Cancel leaves all timing as played.
  await one.locator('.pr-editor').press('Escape')
  await trigger.tap()
  await btn('Use whole clip').tap()
  await modal.getByText('3 moved').waitFor()
  await btn('Cancel').tap()
  assert.deepEqual((await save(one)).tracks[0], lead)
  await trigger.tap()
  await btn('Use whole clip').tap()
  await region(two, 'Backbeat').dblclick()
  await button(two, 'Piano editor').click()
  await first.click()
  await two.keyboard.press('ArrowRight')
  await modal.getByText(/guide changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await btn('Cancel').tap()
  await one.reload()
  await region(one, 'Loose phrase').waitFor()
  const after = (await save(one)).tracks
  assert.deepEqual(after[0], lead)
  assert.equal(after[1].mute, true)
  assert.equal(after[1].clips[0].notes[0].start, 0.5)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Compared timing privately, applied only selected notes, undid once, preserved peer changes and refused a stale guide.',
  )
} finally {
  await browser.close()
}
