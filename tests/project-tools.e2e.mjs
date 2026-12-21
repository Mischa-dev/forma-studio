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
let hold = false
const mock = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const call = JSON.parse(body)
  requests.push(call)
  if (hold) return
  const tool = call.messages.at(-1)
  const inspect = tool.role !== 'tool'
  const name = inspect ? 'studio_inspect' : 'studio_draft'
  const args = inspect
    ? {}
    : {
        answer: 'Grade the adjustment layer.',
        actions: [
          {
            op: 'look',
            target: JSON.parse(tool.content).data.items.find((i) => i.type === 'adjust').number,
            values: { contrast: 37 },
          },
        ],
      }
  res.end(
    JSON.stringify({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: 'step' + requests.length,
                type: 'function',
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      ],
    }),
  )
})
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const env = {
  ...process.env,
  HOST: '127.0.0.1',
  PORT: '36394',
  PUBLIC_ORIGIN: '',
  FORMA_DATA: await mkdtemp(join(tmpdir(), 'forma-tools-')),
  FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
  FORMA_DAILY_LIMIT: '9',
  OPENAI_MODELS: 'tool-mock',
  OPENAI_API_KEY: 'mock-only',
  OPENAI_BASE_URL: 'http://127.0.0.1:' + mock.address().port + '/v1',
  FORMA_IMAGE_MODELS: 'OpenAI / tool-mock',
}
const url = 'http://127.0.0.1:' + env.PORT
const server = spawn(
  process.execPath,
  env.STUDIO_BUNDLE ? [env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts'],
  { env, stdio: ['ignore', 'pipe', 'inherit'] },
)
const ready = once(server.stdout, 'data')
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
p.setDefaultTimeout(8000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const post = (path, data) =>
  p.request.post(url + '/api/' + path, { headers: { 'X-Forma': 'studio', Origin: url }, data })
const button = (name) => p.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const field = (name) => p.getByLabel(name, { exact: true }).first()
const saved = () => p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
try {
  await ready
  const signup = await post('signup', {
    name: 'north',
    password: randomUUID(),
    invite: env.FORMA_INVITE_CODE,
  })
  assert.ok(signup.ok(), await signup.text())
  await p.goto(url)
  await click('Open Photo')
  await click('Explore an example')
  await click('Noir')
  await saved()
  const id = p.url().split('=').at(-1)
  const doc = async () => (await (await post('docs', { action: 'load', id })).json()).doc
  const original = await doc()
  const open = async () => {
    await click('Ask Forma')
    await field('Assistant model').selectOption({ label: 'OpenAI / tool-mock' })
    await p.getByLabel('Send visible canvas').check()
    await field('Use project tools').check()
    assert.equal(await p.getByLabel('Send visible canvas').count(), 0)
    await p.locator('textarea[aria-label="Ask Forma"]').fill('Change the adjustment layer contrast to 37.')
  }
  await open()
  await field('Panel request limit').selectOption('1')
  await click('Preview')
  await p.getByText(/Project tools need at least two/).waitFor()
  assert.equal(requests.length, 0)
  await field('Panel request limit').selectOption('2')
  await click('Preview')
  await button('Apply changes').waitFor()
  await p.getByText('Read project outline → Draft proposed').waitFor()
  assert.equal(requests.length, 2)
  assert.deepEqual((await doc()).items, original.items)
  assert.equal(requests[1].messages.at(-1).tool_call_id, 'step1')
  assert.ok(!JSON.stringify(requests).includes('image_url'))
  assert.ok(!JSON.stringify(requests).includes('mock-only'))
  assert.ok(
    !JSON.parse(requests[1].messages.at(-1).content).data.items.some((i) => i.source || i.id || i.text),
  )
  await click('Apply changes')
  await saved()
  assert.equal((await doc()).items.find((i) => i.type === 'adjust').grade.contrast, 37)
  assert.equal(await button('Apply changes').count(), 0)
  await p.keyboard.press('Control+z')
  await saved()
  assert.deepEqual((await doc()).items, original.items)
  await p.reload()
  await saved()
  assert.deepEqual((await doc()).items, original.items)
  await open()
  hold = true
  await click('Preview')
  await button('Cancel').waitFor()
  for (let i = 0; i < 100 && requests.length < 3; i++) await p.waitForTimeout(50)
  assert.equal(requests.length, 3)
  await click('Cancel')
  await p.getByText('Request cancelled.').waitFor()
  assert.equal(requests.length, 3)
  assert.deepEqual((await doc()).items, original.items)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · hosted tool calls, private preview, panel cap, media exclusion, Apply once, Undo, reopen, cancellation',
  )
} catch (e) {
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
