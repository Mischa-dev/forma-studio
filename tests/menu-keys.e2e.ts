import { strict as assert } from 'node:assert'
import { chromium, type Locator } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const focused = (el: Locator) => el.evaluate((node) => document.activeElement === node)
try {
  const p = await browser.newPage({ hasTouch: true })
  p.setDefaultTimeout(9000)
  p.on('pageerror', (e) => errors.push(e.message))
  const press = (key: string) => p.keyboard.press(key)
  const button = (name: string) => p.getByRole('button', { name, exact: true }).first()
  async function check(label: string, selection: Locator) {
    const trigger = button(label)
    const panel = p.getByRole('group', { name: label, exact: true })
    const actions = panel.locator('button:enabled:visible')
    const count = await selection.count()
    assert.ok(count > 0)
    await trigger.focus()
    await press('Space')
    await panel.waitFor()
    assert.equal(await trigger.getAttribute('aria-controls'), await panel.getAttribute('id'))
    await press('Delete')
    await press('Tab')
    assert.ok(await focused(actions.first()), label + ': Tab skipped the commands')
    await press('Backspace')
    await press('Delete')
    await press('ArrowUp')
    assert.ok(await focused(actions.last()))
    await press('ArrowDown')
    assert.ok(await focused(actions.first()))
    await press('ArrowDown')
    assert.ok(await focused(actions.nth(1)))
    await press('End')
    assert.ok(await focused(actions.last()))
    await press('Home')
    assert.ok(await focused(actions.first()))
    await press('Shift+Tab')
    assert.ok(await focused(trigger))
    await press('ArrowDown')
    await press('Escape')
    await panel.waitFor({ state: 'detached' })
    assert.ok(await focused(trigger), label + ': Escape lost focus')
    assert.equal(await selection.count(), count, label + ': edited the underlying project')

    await press('ArrowUp')
    await panel.waitFor()
    assert.ok(await focused(actions.last()))
    await press('Tab')
    await panel.waitFor({ state: 'detached' })
    assert.ok(!(await focused(trigger)), label + ': Tab trapped on trigger')
    await trigger.click()
    await panel.waitFor()
    if (label === 'Switch workspace') {
      const disabled = (await panel.locator('button:disabled').boundingBox())!
      await p.mouse.click(disabled.x + 4, disabled.y + 6)
      await press('Delete')
      await press('Escape')
      assert.equal(await selection.count(), count, 'Disabled row exposed editor shortcuts')
      assert.ok(await focused(trigger))
      await trigger.click()
    }
    await button('Forma home').focus()
    await panel.waitFor({ state: 'detached' })
    assert.ok(await focused(button('Forma home')))
  }
  for (const app of ['studio', 'photo', 'video', 'board']) {
    await p.setViewportSize({ width: 1440, height: 920 })
    await p.goto(url + '/?' + app + (app === 'photo' ? '&demo' : ''))
    const items = p.locator(app === 'studio' ? '.region' : app === 'video' ? '.vt-clip' : '.s-layer')
    await items.first().click()
    await check('Switch workspace', items)
    await check('File menu', items)
    if (app === 'studio') {
      const project = button('File menu')
      await project.press('ArrowDown')
      await button('Sky accent').press('Enter')
      assert.equal(await p.evaluate(() => localStorage.getItem('forma-accent')), 'Sky')
      await press('Escape')
      assert.ok(await focused(project))
      for (const shortcut of ['Control+s', 'Meta+s']) {
        await project.press('ArrowDown')
        await press(shortcut)
        await p.getByText('Saved on this device', { exact: true }).first().waitFor()
        assert.equal(await project.getAttribute('aria-expanded'), 'false')
        assert.ok(await focused(project))
      }
      await project.press('ArrowDown')
      const [file] = await Promise.all([p.waitForEvent('download'), press('Control+Shift+s')])
      assert.equal(readProject(await readFile(await file.path(), 'utf8')).name, 'Neon Drift')
      // React portals still bubble to the piano roll's own editing shortcuts.
      await items.filter({ hasText: 'Glass Hook' }).first().dblclick()
      const notes = p.locator('.pr-note')
      await notes.first().click()
      await check('Piano roll grid', notes)

      // A pointer choice in a nested editor must still protect its clip.
      await button('Add track').click()
      await p.getByText('Start with a four-bar MIDI pattern').click()
      await p.locator('.options button').filter({ hasText: 'Drum Kit' }).click()
      await p.locator('.pr-sequencer').waitFor()
      const total = await items.count()
      const resolution = button('Step resolution')
      await resolution.click()
      await p.getByRole('group', { name: 'Step resolution' }).locator('button').first().click()
      assert.ok(await focused(resolution))
      await press('Delete')
      assert.equal(await items.count(), total)
    } else {
      const file = button('File menu')
      await file.press('ArrowDown')
      await press('Control+s')
      await p.getByText('Saved on this device', { exact: true }).first().waitFor()
      assert.equal(await file.getAttribute('aria-expanded'), 'false')
      await file.press('ArrowDown')
      await press('Control+k')
      await p.getByRole('dialog').getByRole('textbox', { name: 'Find a command' }).waitFor()
      await press('Escape')
      await p.getByRole('dialog').waitFor({ state: 'detached' })
    }
    if (app === 'video') {
      const preview = button('Preview quality')
      await preview.press('ArrowDown')
      await press('End')
      await press('Enter')
      assert.ok(await focused(preview))
      await press('Space')
      await button('Full resolution').waitFor()
      await button('Full resolution').click()
      await press('Home')
      await press('Space')
      await p
        .getByRole('button', { name: /^Pause +Space$/ })
        .first()
        .waitFor()
      assert.equal(await preview.getAttribute('aria-expanded'), 'false')
      await press('Space')
      await press('Home')
      await button('Curve editor').click()
      await button('Go to clip start').click()
      await button('Key both ends').click()
      const knots = p.locator('.mg-knot')
      await knots.first().waitFor()
      const initial = await knots.count()
      const curve = button('Curve actions')
      await curve.press('ArrowDown')
      for (const key of ['Control+k', 'Meta+k', 'Control+s', 'Control+Alt+m', 'k']) {
        await press(key)
        assert.equal(await knots.count(), initial)
        assert.equal(await curve.getAttribute('aria-expanded'), 'true')
      }
      await press('Escape')
      assert.ok(await focused(curve))
      await press('Control+k')
      assert.equal(await knots.count(), initial)
      await press('k')
      assert.notEqual(await knots.count(), initial)
      await press('Escape')
      await p.getByRole('dialog').waitFor({ state: 'detached' })
    }
    await p.setViewportSize({ width: 320, height: 650 })
    const sw = button('Switch workspace')
    await sw.tap()
    const popup = p.locator('.switch-pop')
    await popup.waitFor()
    assert.ok(
      await popup.evaluate(
        (el) => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth,
      ),
    )
    await sw.tap()
    await popup.waitFor({ state: 'detached' })
    console.log(
      'PASS · ' + app + ' · workspace and command buttons protect edits, navigate and release focus.',
    )
  }
  // Use a real keyboard-selected destination, not just focus changes.
  await button('Switch workspace').press('Enter')
  await press('ArrowDown')
  await press('ArrowDown')
  await press('Enter')
  await p.locator('.region').first().waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
