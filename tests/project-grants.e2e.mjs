import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomInt, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
const env = {
  ...process.env,
  HOST: '127.0.0.1',
  PORT: '36395',
  PUBLIC_ORIGIN: '',
  FORMA_DATA: await mkdtemp(join(tmpdir(), 'forma-grant-')),
  FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
}
const client = new Client({ name: 'forma-saved', version: '1' })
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
    await click('Connect an agent')
    await p.locator('.agent-pair summary').click()
  }
  const resume = async () => {
    await click('Resume saved connection')
    await p.getByText('Waiting for saved client').waitFor()
  }
  await open()
  await click('Create 7-day connection')
  const code = await field('Private saved connection').inputValue()
  assert.ok(/^fg1_[0-9a-f]{64}$/.test(code))
  const status = async () => (await post('grants', { action: 'status', project: id })).json()
  const info = await status()
  assert.ok(info.grant && !info.token)
  await resume()
  assert.equal(await field('Private saved connection').count(), 0)
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: env.MCP_BUNDLE ? [env.MCP_BUNDLE] : ['--import', 'tsx', 'server/mcp.ts'],
      env: { FORMA_PAIR: code, FORMA_URL: url },
    }),
  )
  const call = async (op, input = {}) => {
    const r = await client.callTool({ name: 'studio_' + op, arguments: input })
    if (r.isError) throw Error(r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const tools = await client.listTools()
  assert.ok(!tools.tools.some((t) => t.name === 'studio_render'))
  const first = await call('inspect')
  assert.equal(first.outline.kind, 'photo')
  const actions = [
    {
      op: 'look',
      target: first.outline.items.find((i) => i.type === 'adjust').number,
      values: { contrast: 28 },
    },
  ]
  const draft = await call('draft', { revision: first.revision, actions })
  assert.deepEqual((await doc()).items, original.items)
  assert.ok((await call('offer', { revision: draft.revision, answer: 'Adjust contrast' })).offered)
  await click('Apply changes')
  await saved()
  assert.equal((await doc()).items.find((i) => i.type === 'adjust').grade.contrast, 28)
  await p.keyboard.press('Control+z')
  await saved()
  await p.reload()
  await saved()
  assert.deepEqual((await doc()).items, original.items)
  await assert.rejects(call('inspect'))
  await open()
  await resume()
  const second = await call('inspect')
  assert.notEqual(first.revision, second.revision)
  await assert.rejects(call('draft', { revision: first.revision, actions }))
  assert.deepEqual(await status(), info)
  await click('Revoke saved connection')
  await p.getByText('Session ended.').waitFor()
  assert.ok(!(await status()).grant)
  await assert.rejects(call('inspect'))
  assert.deepEqual((await doc()).items, original.items)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · saved MCP connection: owner opt-in, isolated draft, offer, Apply + Undo, resume with same client, stale rejection and live revoke',
  )
} finally {
  await client.close()
  await browser.close()
  if (server.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
}
