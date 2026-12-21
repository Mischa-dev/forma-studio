import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomInt, randomUUID } from 'node:crypto'

export async function runHosted(port, run, { tls = false, args = [] } = {}) {
  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: '',
    FORMA_HOME_CONFIG: '',
    FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
    FORMA_DATA: await mkdtemp(join(tmpdir(), 'forma-hosted-')),
  }
  const password = randomUUID()
  let url = 'http://127.0.0.1:' + env.PORT
  let relay
  const browser = await chromium.launch({ args, executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
  const errors = [],
    clients = []
  let server
  async function start() {
    server = spawn(
      process.execPath,
      env.STUDIO_BUNDLE ? [env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts'],
      { env, stdio: ['ignore', 'pipe', 'inherit'] },
    )
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Studio startup failed')
      }),
    ])
  }
  async function stop() {
    if (server?.exitCode === null) {
      server.kill()
      await once(server, 'exit')
    }
  }
  async function restart() {
    await stop()
    await start()
  }
  async function client(name, signup = true) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: !!relay })
    clients.push(p)
    p.setDefaultTimeout(16000)
    p.on('pageerror', (e) => errors.push(e.message))
    const result = await post(p, signup ? 'signup' : 'login', {
      name,
      password,
      invite: env.FORMA_INVITE_CODE,
    })
    assert.ok(result.ok(), await result.text())
    await home(p)
    return p
  }
  const post = (p, path, data) =>
    p.request.post(url + '/api/' + path, { headers: { 'X-Forma': 'studio', Origin: url }, data })
  const btn = (p, name) => p.getByRole('button', { name, exact: true }).first()
  const click = (p, name) => btn(p, name).click()
  const label = (p, name) => p.getByLabel(name, { exact: true }).first()
  const text = (p, name) => p.getByText(name, { exact: true }).first()
  const saved = (p) => p.locator('.s-title small', { hasText: 'Saved' }).waitFor({ timeout: 30000 })
  const home = async (p) => {
    await p.goto(url)
    await btn(p, 'New project').waitFor()
  }
  const library = (p) => p.request.get(url + '/api/library').then((r) => r.json())
  const shot = async (p, name) => {
    if (env.TEST_SHOTS) await p.screenshot({ path: '/tmp/' + name + '.png' })
  }
  const dimensions = (p) => p.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth)
  try {
    if (tls) {
      const { loopbackTLS } = await import('./loopbackTLS.mjs')
      relay = await loopbackTLS(port)
      env.PUBLIC_ORIGIN = url = relay.url
    }
    await start()
    await run({
      disconnect: relay?.disconnect,
      client,
      url,
      post,
      btn,
      click,
      text,
      label,
      home,
      library,
      shot,
      dimensions,
      saved,
      restart,
      errors,
    })
    assert.deepEqual(errors, [])
  } catch (e) {
    for (const [j, p] of clients.entries())
      if (!p.isClosed()) {
        console.log(p.url().split('#')[0], (await p.locator('body').innerText()).slice(-500))
        await p.screenshot({ path: '/tmp/hosted-' + port + '-fail-' + j + '.png' }).catch(() => {})
      }
    throw e
  } finally {
    relay?.close()
    await browser.close()
    await stop()
  }
}
