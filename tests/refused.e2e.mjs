// What a person sees when Claude turns a request down, with a stand-in that
// answers the way Anthropic does for an account without credit.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'

const requests = []
const mock = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  requests.push([req.url, JSON.parse(body).model])
  res.writeHead(400, { 'Content-Type': 'application/json' })
  res.end(
    JSON.stringify({
      type: 'error',
      error: {
        type: 'invalid_request_error',
        message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
      },
      request_id: 'req_test',
    }),
  )
})
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const env = {
  ...process.env,
  HOST: '127.0.0.1',
  PORT: '36398',
  PUBLIC_ORIGIN: '',
  FORMA_DATA: await mkdtemp(join(tmpdir(), 'forma-refused-')),
  FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
  FORMA_DAILY_LIMIT: '9',
  ANTHROPIC_MODELS: 'claude-opus-5-6',
  ANTHROPIC_API_KEY: 'mock-only',
  ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + mock.address().port + '/v1',
}
const url = 'http://127.0.0.1:' + env.PORT
const server = spawn(
  process.execPath,
  env.STUDIO_BUNDLE ? [env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts'],
  { env, stdio: ['ignore', 'pipe', 'inherit'] },
)
const ready = once(server.stdout, 'data')
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: env.TEST_SHOTS ? 2 : 1 })
p.setDefaultTimeout(15000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const field = (name) => p.getByLabel(name, { exact: true }).first()
const button = (name) => p.getByRole('button', { name, exact: true }).first()
const model = 'Anthropic / claude-opus-5-6'
const shot = (name) => env.TEST_SHOTS && p.screenshot({ path: '/tmp/refused-' + name + '.png' })
const left = async () => (await (await p.request.get(url + '/api/home')).json()).assistantUsage.remaining
try {
  await ready
  const signup = await p.request.post(url + '/api/signup', {
    headers: { 'X-Forma': 'studio', Origin: url },
    data: { name: 'north', password: randomUUID(), invite: env.FORMA_INVITE_CODE },
  })
  assert.ok(signup.ok(), await signup.text())

  await p.goto(url)
  await button('Open Music').click()
  await p.getByText('“Neon Drift” is a finished song.').click()
  await field('Assistant model').waitFor({ state: 'attached' })
  if (!(await field('Assistant model').isVisible())) await button('Assistant').click()
  await field('Assistant model').selectOption(model)
  const wish = 'Write a catchy melody that fits my chords'
  for (const tools of [false, true]) {
    await field('Use project tools').setChecked(tools)
    await field('Ask assistant').fill(wish)
    await field('Ask assistant').press('Enter')
    await p.getByText(/account for this server is out of credit/).nth(tools ? 1 : 0).waitFor()
    assert.equal(await field('Ask assistant').inputValue(), wish)
    assert.equal(await field('Panel request limit').locator('option:checked').innerText(), '0 / 3')
    await p.getByText(/9 of 9 left on host/).waitFor()
  }
  const edges = await p.locator('.assistant').evaluate((panel) => {
    const a = panel.getBoundingClientRect()
    return [...panel.querySelectorAll('.agent-budget select')].map((s) => {
      const b = s.getBoundingClientRect()
      return Math.min(b.left - a.left, a.right - b.right)
    })
  })
  assert.equal(edges.length, 2)
  assert.ok(Math.min(...edges) >= 12, 'The limit boxes touch the edge of the panel: ' + edges)
  await shot('music')

  await button('Clear conversation').click()
  await button('Write a whole song as code').click()
  await field('Ask Claude to write this').fill(wish)
  await button('Send to Claude').click()
  await p.locator('.code-panel').getByText(/out of credit/).waitFor()
  assert.equal(await field('Ask Claude to write this').inputValue(), wish)
  await p.getByText(/9 of 9 requests left today/).waitFor()
  await shot('code')

  await p.goto(url)
  await button('Open Photo').click()
  await button('Explore an example').click()
  await button('Noir').click()
  await button('Ask Forma').click()
  await field('Assistant model').selectOption(model)
  await p.locator('textarea[aria-label="Ask Forma"]').fill('Make the sky look like late evening')
  await button('Preview').click()
  await p.getByText(/out of credit/).waitFor()
  assert.equal(await p.locator('textarea[aria-label="Ask Forma"]').inputValue(), 'Make the sky look like late evening')
  await shot('photo')

  assert.equal(await left(), 9)
  assert.deepEqual(requests, Array(4).fill(['/v1/messages', 'claude-opus-5-6']))
  assert.ok(!(await p.locator('body').innerText()).includes('mock-only'))
  assert.deepEqual(errors, [])
  console.log('PASS · a refused request says why, stays in the box and does not count in Music, Code and Photo')
} catch (e) {
  await shot('failed')
  console.log((await p.locator('body').innerText()).slice(-1200))
  throw e
} finally {
  await browser.close()
  mock.closeAllConnections()
  mock.close()
  if (server.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
}
