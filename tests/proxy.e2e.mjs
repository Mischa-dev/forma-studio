import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { runHosted } from './hostedHarness.mjs'

await runHosted(36641, async ({ client, btn, click, label, text, post, shot, saved }) => {
  const a = await client('cut'),
    b = await client('color')
  await click(a, 'New Video project')
  await label(a, 'Project name').fill('Shared film')
  await click(a, 'Create project')
  await saved(a)
  const url = a.url(),
    id = url.split('=').pop()
  const doc = async () => (await (await post(a, 'docs', { action: 'load', id })).json()).doc
  await a.locator('.suite>input[type=file]').setInputFiles('public/art/drift.webm')
  await a.locator('.vt-film').first().waitFor({ timeout: 30000 })
  await saved(a)
  const initial = await doc()
  await click(a, 'Share project')
  await click(a, 'Share with color')
  await text(a, 'Shared with color').waitFor()
  await click(a, 'Close')
  const requests = []
  a.context().on('response', (r) => {
    if (r.url().includes('/api/files/'))
      requests.push({
        request: r.request().method(),
        type: r.request().resourceType(),
        range: r.request().headers().range,
        status: r.status(),
      })
  })
  for (const p of [a, b]) {
    await p.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        if (this instanceof HTMLVideoElement) window.lastFrameWidth = this.videoWidth
        return play.call(this)
      }
    })
    if (p === a) await p.reload()
    else await p.goto(url)
    await p.locator('.vt-film').first().waitFor({ timeout: 30000 })
  }
  const preview = async (p, w) => {
    await p.keyboard.press('Home')
    await p.evaluate(() => (window.lastFrameWidth = 0))
    await click(p, 'Play Space')
    await p.waitForFunction((x) => window.lastFrameWidth === x, w)
    await click(p, 'Pause Space')
    await p.keyboard.press('Home')
  }
  const frame = async (p) => {
    await click(p, 'Export')
    await click(p, 'Frame')
    const [f] = await Promise.all([p.waitForEvent('download'), click(p, 'Export Frame')])
    const file = await readFile(await f.path())
    assert.equal(file.readUInt32BE(16), initial.width)
    return file
  }
  await click(a, 'Playback proxies')
  await label(a, 'Proxy size').selectOption('640')
  await click(a, 'Build missing')
  await a.waitForFunction(
    () =>
      /This tab/.test(document.querySelector('.pv-format')?.textContent || '') ||
      document.querySelector('.pv-row [role=alert]'),
    undefined,
    { timeout: 90000 },
  )
  assert.deepEqual(await a.locator('.pv-row [role=alert]').allTextContents(), [])
  await a
    .getByText(/This tab/)
    .first()
    .waitFor()
  assert.ok(
    requests.some((x) => x.request === 'GET' && x.type === 'fetch' && x.range && x.status === 206),
    JSON.stringify(requests),
  )
  await shot(a, 'proxy-hosted')
  await click(a, 'Close')
  await preview(a, 640)
  await preview(b, 1280)
  assert.ok((await frame(a)).equals(await frame(b)))
  assert.deepEqual(await doc(), initial)
  assert.ok(requests.every((x) => x.request === 'GET'))
  await a.reload()
  await btn(a, 'Playback proxies').waitFor()
  await preview(a, 1280)
  await click(a, 'Playback proxies')
  await btn(a, 'Build drift.webm').waitFor()
  console.log(
    'PASS · tab-local hosted proxy, HTTP range demux in worker, live original on peer, identical frame exports and unchanged server project.',
  )
})
