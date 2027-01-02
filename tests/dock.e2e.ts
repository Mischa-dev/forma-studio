import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { blank, item } from '../src/suite/model'
import { zipSync, strToU8 } from 'fflate'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--js-flags=--max-old-space-size=256'],
})
try {
  const desktop = { width: 1440, height: 900 }
  const p = await browser.newPage({ viewport: desktop, deviceScaleFactor: 2 })
  const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(8000)
  const edge = p.getByRole('separator', { name: 'Inspector width' })
  const panel = p.locator('.s-inspector')
  const center = p.locator('.s-center')
  const width = async () => Number(await edge.getAttribute('aria-valuenow'))
  const btn = (name: string) => p.getByRole('button', { name, exact: true })
  const closed = async () => {
    await p.keyboard.press('Escape')
    await p.locator('dialog[open]').waitFor({ state: 'detached' })
  }
  const command = async (name: string) => {
    await p.keyboard.press('Control+k')
    await p.getByRole('textbox', { name: 'Find a command' }).fill(name)
    await p.keyboard.press('Enter')
    await p.locator('dialog[open]').waitFor({ state: 'detached' })
  }
  const side = async (left: boolean) => {
    const x = (await panel.boundingBox())!,
      y = (await center.boundingBox())!
    assert.ok(left ? x.x + x.width <= y.x + 1 : y.x + y.width <= x.x + 1, JSON.stringify([left, x, y]))
    assert.ok(Math.abs(x.width - (await width())) <= 1)
    assert.ok(y.width >= 290)
  }
  for (const [kind, toggle] of [
    ['photo', 'Toggle properties and layers'],
    ['board', 'Toggle properties and frames'],
    ['video', 'Toggle inspector'],
  ]) {
    await p.goto(url + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
    await edge.waitFor()
    await side(false)
    const start = await width()
    await edge.focus()
    await p.keyboard.press('Shift+ArrowLeft')
    assert.equal(await width(), start + 40)
    await p.keyboard.press('Enter')
    await p.getByRole('dialog', { name: 'Panel layout' }).waitFor()
    await btn('Left').click()
    await p.getByLabel('Follow the Studio home accent').check()
    await closed()
    assert.ok(await edge.evaluate((e) => e === document.activeElement), 'restore focus to separator')
    await side(true)
    const box = (await edge.boundingBox())!,
      x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + 48, y, { steps: 4 })
    await p.mouse.up()
    assert.equal(await width(), start + 88)
    await p.reload()
    await edge.waitFor()
    await side(true)
    assert.equal(await width(), start + 88)
    await edge.click({ button: 'right' })
    assert.ok(await p.getByLabel('Follow the Studio home accent').isChecked())
    await closed()
    // A single click when the viewport clips the preferred width must not
    // replace the stored size. A phone drawer must not offer a dead slider.
    await p.setViewportSize({ width: 900, height: 800 })
    await p.waitForFunction(
      (limit) => Number(document.querySelector('.dock-edge')?.getAttribute('aria-valuenow')) < limit,
      start + 88,
    )
    await edge.click()
    for (const [w, h] of [
      [375, 740],
      [768, 1024],
    ]) {
      await p.setViewportSize({ width: w, height: h })
      await edge.waitFor({ state: 'hidden' })
      if (!(await panel.isVisible())) await btn(toggle).click()
      await panel.waitFor()
      const r = (await panel.boundingBox())!
      assert.ok(r.x >= 0 && r.x + r.width <= w + 1)
      await btn(kind === 'video' ? 'Dismiss drawer' : 'Close inspector').click({ position: { x: 3, y: 42 } })
      await panel.waitFor({ state: 'hidden' })
      await btn('File menu').click()
      await btn('Panel layout').click()
      await p.getByText('Switch to a wider window', { exact: false }).waitFor()
      assert.equal(await p.locator('.dock-settings input[type=range]').count(), 0)
      await closed()
    }
    await p.setViewportSize(desktop)
    await edge.waitFor()
    await p.locator('.dock-edge[aria-valuenow="' + (start + 88) + '"]').waitFor()
    await side(true)
    assert.equal(await width(), start + 88)
    await command('Dock inspector right')
    await side(false)
    await btn('File menu').click()
    await btn('Panel layout').click()
    await btn('Reset panel layout').click()
    await closed()
    assert.equal(await width(), start)
    console.log(
      'PASS',
      kind,
      'keyboard, focus, context menu, drag, persisted layout, compact drawers and palette',
    )
  }
  await p.goto(url + '/?photo&demo')
  await edge.waitFor()
  const doc = blank('photo', 1600, 900)
  doc.name = 'Five hundred swatches'
  doc.items = Array.from({ length: 500 }, (_, index) =>
    item('shape', 'Swatch ' + index, {
      shape: 'box',
      x: 32 + 64 * (index % 25),
      y: 22 + 45 * Math.floor(index / 25),
      w: 58,
      h: 40,
      color: index % 2 ? '#77dca4' : '#5568ca',
    }),
  )
  await p.locator('.suite>input[type=file]').setInputFiles({
    name: 'Swatches.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(doc)) })),
  })
  await p.locator('.s-title', { hasText: doc.name }).waitFor()
  const zoom = btn('Zoom level')
  const before = Number.parseFloat((await zoom.innerText())!)
  await p.locator('.s-stage').evaluate((t) => {
    const r = t.getBoundingClientRect()
    for (let i = 0; i < 3; i++)
      t.dispatchEvent(
        new WheelEvent('wheel', {
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
          clientX: r.x + r.width / 2,
          clientY: r.y + r.height / 2,
          deltaY: -28,
        }),
      )
  })
  await p.waitForFunction(
    (x) => parseFloat(document.querySelector('[aria-label="Zoom level"]')!.textContent!) > 2 * x,
    before,
  )
  await btn('Hide Swatch 12').click()
  await btn('Show Swatch 12').waitFor()
  await p.keyboard.press('Control+z')
  await btn('Hide Swatch 12').waitFor()
  await btn('Hide Swatch 13').click()
  await p.keyboard.press('Control+s')
  await p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
  await p.reload()
  await btn('Show Swatch 13').waitFor()
  await btn('Hide Swatch 12').waitFor()
  assert.equal(await p.getByRole('button', { name: /^(Show|Hide) Swatch [0-9]+$/ }).count(), 500)
  assert.deepEqual(errors, [])
  const surface = await p.locator('canvas.s-surface').evaluate((el: HTMLCanvasElement) => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const pixel = new Uint8Array(4)
    if (gl) {
      gl.clearColor(0, 1, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    }
    return {
      width: el.width,
      height: el.height,
      dpr: devicePixelRatio,
      webgl2: gl ? pixel[1] === 255 : 'unavailable',
    }
  })
  assert.ok(surface.width > 0 && surface.height > 0)
  assert.notEqual(surface.webgl2, false)
  console.log('PASS 500-layer import, coalesced zoom, edit, Undo, saved and reopened', surface)
} finally {
  await browser.close()
}
