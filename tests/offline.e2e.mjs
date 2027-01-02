import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const port = String(Number(process.env.TEST_PORT || 34977) + 241)
const url = 'http://127.0.0.1:' + port
const profile = await mkdtemp(join(tmpdir(), 'forma-offline-'))
const launch = () =>
  chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    viewport: { width: 1280, height: 820 },
  })
let server, ctx
async function start(hosted = '') {
  server = spawn(
    process.execPath,
    process.env.STUDIO_BUNDLE ? [process.env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts'],
    {
      env: { ...process.env, FORMA_DATA: hosted, FORMA_HOME_CONFIG: '', PORT: port, HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  const ready = await Promise.race([
    once(server.stdout, 'data').then(() => true),
    once(server, 'exit').then(() => false),
    delay(12000, false, { ref: false }),
  ])
  assert.ok(ready, 'Test server not ready')
}
async function stop() {
  if (server && server.exitCode === null && !server.killed) {
    const done = once(server, 'exit')
    server.kill()
    await done
  }
}
let page
async function open() {
  ctx = await launch()
  page = ctx.pages()[0]
  page.setDefaultTimeout(9000)
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const saved = () => page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
try {
  await start()
  await open()
  await page.goto(url)
  await page.locator('.local-offline summary').waitFor()
  const interrupted = await page.evaluate(async () => {
    const name = 'forma-static-' + crypto.randomUUID()
    const orphan = await caches.open(name)
    await orphan.put('/logo.svg', new Response('partial'))
    return name
  })
  await page.reload()
  await page.waitForFunction(async (name) => !(await caches.has(name)), interrupted)
  console.log('PASS reclaimed interrupted staging files before retry')
  await page.locator('.local-offline summary').click()
  await click('Check download size')
  const install = page.getByRole('button', { name: /Download for offline use/ })
  await install.click()
  await click('Cancel download')
  await page.getByText(/Cancelled. Your previous copy/).waitFor()
  assert.equal(
    await page.evaluate(async () => (await caches.keys()).some((x) => x.startsWith('forma-static-'))),
    false,
  )
  console.log('PASS cancelled transfer retained no partial app cache')
  await install.click()
  await page.locator('.local-offline [role=status]').waitFor({ timeout: 120000 })
  assert.match(await page.locator('.local-offline [role=status]').innerText(), /Offline copy ready/)
  const result = await page.evaluate(async () => {
    const cachesOnDevice = await caches.keys()
    const only = cachesOnDevice.filter((n) => n.startsWith('forma-static-'))
    const assets = await (await caches.open(only[0])).keys()
    const pack = await (await fetch('/forma-pack.json')).json()
    return [
      only.length,
      assets.length,
      pack.files.length,
      assets.some(
        (r) =>
          new URL(r.url).pathname.startsWith('/api/') ||
          new URL(r.url).search ||
          r.headers.has('authorization'),
      ),
      assets.some((r) => r.url.endsWith('/art/drift.webm')),
    ]
  })
  assert.deepEqual(result, [1, result[2], result[2], false, true])
  const cdp = await ctx.newCDPSession(page)
  const manifest = await cdp.send('Page.getAppManifest')
  assert.equal(manifest.errors.filter((e) => e.critical).length, 0)
  assert.equal(JSON.parse(manifest.data).display, 'standalone')
  console.log(
    'PASS complete offline pack, ' + result[2] + ' public assets, no API or query data, standalone manifest',
  )
  const abandoned = await page.evaluate(async () => {
    const name = 'forma-static-' + crypto.randomUUID()
    await caches.open(name)
    return name
  })
  await page.reload()
  await page.waitForFunction(async (name) => !(await caches.has(name)), abandoned)
  await page
    .getByText(/Offline studio · .* MiB/)
    .first()
    .waitFor()
  await ctx.close()
  await stop()
  await open()
  for (const workspace of ['photo', 'video', 'board', 'studio']) {
    await page.goto(url + '/?' + workspace + (workspace === 'photo' ? '&demo' : ''))
    if (workspace === 'studio') await page.locator('.track-name').first().waitFor()
    else await page.locator('.s-stage').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-forma-offline'), 'true')
    if (workspace === 'photo') {
      await click('Noir')
      await saved()
      const link = page.url()
      await page.locator('.s-title').click()
      await page.getByLabel('Project name').fill('Local only')
      await click('Rename')
      await saved()
      await page.reload()
      await saved()
      assert.equal(await page.locator('.s-title span').textContent(), 'Local only')
      assert.equal(page.url(), link)
    }
  }
  const range = await page.evaluate(async () => {
    const a = await fetch('/art/drift.webm', { headers: { Range: 'bytes=12-25' } })
    const b = await fetch('/api/home')
      .then(() => true)
      .catch(() => false)
    return [a.status, (await a.arrayBuffer()).byteLength, b]
  })
  assert.deepEqual(range, [206, 14, false])
  await page.goto(url + '/?studio#room=unavailable')
  await page.getByText(/Studio unavailable/).waitFor()
  console.log(
    'PASS server stopped and browser restarted: four editors, autosave/reload, offline range playback, hosted room refused',
  )
  await start()
  await page.goto(url)
  await page.locator('.local-offline summary').click()
  await page.getByText('Local only', { exact: true }).first().waitFor()
  await click('Remove offline copy')
  await click('Remove app files only')
  await page.getByText(/Offline app removed/).waitFor()
  await page.reload()
  await page.getByText('Local only', { exact: true }).first().waitFor()
  assert.equal(
    await page.evaluate(async () => (await caches.keys()).some((x) => x.startsWith('forma-static-'))),
    false,
  )
  console.log('PASS reconnected and removed only the app cache; device project still present')
  await stop()
  const hosted = await mkdtemp(join(tmpdir(), 'forma-offline-accounts-'))
  try {
    await start(hosted)
    await page.goto(url)
    await page.locator('.welcome-entry').waitFor()
    assert.equal(await page.locator('.local-offline').count(), 0)
    assert.equal(await page.getByText('Local only', { exact: true }).count(), 0)
    console.log('PASS hosted account mode offers no offline installation or local project list')
  } finally {
    await stop()
    await rm(hosted, { recursive: true, force: true })
  }
} catch (error) {
  if (page && !page.isClosed())
    console.error(
      (
        await page
          .locator('body')
          .innerText({ timeout: 500 })
          .catch(() => '')
      ).slice(-600),
    )
  throw error
} finally {
  await ctx?.close()
  await stop()
  await rm(profile, { recursive: true, force: true })
}
