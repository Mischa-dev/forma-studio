import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'

const requests = []
const mock = createServer(async (req, res) => {
  let body = ''
  for await (const data of req) body += data
  const request = JSON.parse(body)
  const content = request.messages.at(-1).content
  const message = JSON.parse(content[0].text)
  const jpeg = req.url.endsWith('/messages')
    ? content.at(-1).source.data
    : content.at(-1).image_url.url.split(',')[1]
  assert.equal(Buffer.from(jpeg, 'base64').readUInt16BE(), 0xffd8)
  requests.push({ message, url: req.url })
  const text = JSON.stringify({
    answer: 'Try a stronger contrast on the adjustment.',
    actions:
      requests.length === 3
        ? []
        : [
            { op: 'look', target: 2, values: { contrast: 38 } },
            { op: 'set', target: 3, props: { color: '#f3aaa1' } },
          ],
  })
  res.end(
    JSON.stringify(
      req.url.endsWith('/messages')
        ? { content: [{ type: 'text', text }] }
        : { choices: [{ message: { content: text } }] },
    ),
  )
})
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const base = 'http://127.0.0.1:' + mock.address().port + '/v1'
const env = {
  ...process.env,
  FORMA_IMAGE_MODELS: 'OpenAI / image-test,Anthropic / visual-test',
  OPENAI_MODELS: 'image-test',
  ANTHROPIC_MODELS: 'visual-test',
  OPENAI_BASE_URL: base,
  ANTHROPIC_BASE_URL: base,
  OPENAI_API_KEY: 'test',
  ANTHROPIC_API_KEY: 'test',
  PORT: '36092',
  HOST: '127.0.0.1',
  PUBLIC_ORIGIN: '',
  FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
  FORMA_DATA: await mkdtemp(join(tmpdir(), 'forma-visual-')),
}
const password = randomUUID()
const url = 'http://127.0.0.1:' + env.PORT
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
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
async function client(name, signup = true) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  clients.push(p)
  p.setDefaultTimeout(16000)
  p.on('pageerror', (e) => errors.push(e.message))
  const result = await post(p, signup ? 'signup' : 'login', { name, password, invite: env.FORMA_INVITE_CODE })
  assert.ok(result.ok(), await result.text())
  await home(p)
  return p
}
const post = (p, path, data) =>
  p.request.post(url + '/api/' + path, { headers: { 'X-Forma': 'studio', Origin: url }, data })
const btn = (p, name) => p.getByRole('button', { name, exact: true }).first()
const click = async (p, name) => btn(p, name).click()
const label = (p, name) => p.getByLabel(name, { exact: true }).first()
const waitText = (p, name) => p.getByText(name, { exact: true }).first().waitFor()
const saved = (p) => p.locator('.s-title small', { hasText: 'Saved' }).waitFor({ timeout: 30000 })
const canvas = (p) => p.locator('.s-stage')
const home = async (p) => {
  await p.goto(url)
  await btn(p, 'New project').waitFor()
}
const library = async (p) => (await p.request.get(url + '/api/library')).json()
const doc = async (p, id) => (await post(p, 'docs', { action: 'load', id })).json()
const id = (p) => p.url().split('=').at(-1)
const upload = (p, file) => p.locator('.suite>input[type=file]').setInputFiles(file)
const visual = (p, name) => p.locator('.lib-song').filter({ hasText: name }).first()
const shot = async (p, name) => {
  if (env.TEST_SHOTS) await p.screenshot({ path: '/tmp/' + name + '.png' })
}
const dimensions = async (p) =>
  p.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth)
try {
  await start()
  const owner = await client('north'),
    other = await client('south')
  await click(owner, 'Open Photo')
  await click(owner, 'Explore an example')
  await click(owner, 'Noir')
  await saved(owner)
  const original = owner.url(),
    photo = id(owner)
  await upload(owner, 'public/art/board.png')
  await owner.locator('.s-layer').nth(10).waitFor()
  await saved(owner)
  const uploaded = (await doc(owner, photo)).doc.sources.find((x) => !x.builtin)
  const imageURL = url + '/api/files/' + photo + '/' + uploaded.id
  assert.equal((await other.request.get(imageURL)).status(), 403)
  assert.equal((await library(other)).songs.length, 0)
  await other.goto(original)
  await waitText(other, 'Sign in again or request access.')
  await click(owner, 'Version history')
  await label(owner, 'Version name').fill('First layout')
  await click(owner, 'Save version')
  await btn(owner, 'Restore').waitFor()
  await click(owner, 'Close')
  await click(owner, 'Share project')
  await waitText(owner, 'Private · Only you')
  await click(owner, 'Share with south')
  await waitText(owner, 'Shared with south')
  await click(owner, 'Close')
  await other.reload()
  await saved(other)
  await waitText(owner, '2 live')
  const art = await other.request.get(imageURL)
  assert.equal(art.status(), 200)
  assert.ok((await art.body()).equals(await readFile('public/art/board.png')))
  await canvas(owner).hover({ position: { x: 298, y: 298 } })
  await other.locator('.s-remote-pointer').waitFor()
  await shot(other, 'shared-photo')
  await click(other, 'Share project')
  await other.getByRole('checkbox', { name: /Share live pointers/ }).uncheck()
  await other.locator('.s-remote-pointer').waitFor({ state: 'detached' })
  await click(other, 'Close')
  // Overlapping local changes to separate properties must converge. Undo one
  // client on the most recent document, preserving the other person's edit.
  await Promise.all([click(other, 'Hide Artist'), click(owner, 'Hide Catalog')])
  await Promise.all([btn(owner, 'Show Artist').waitFor(), btn(other, 'Show Catalog').waitFor()])
  await Promise.all([saved(owner), saved(other)])
  await owner.keyboard.press('Control+z')
  await btn(other, 'Hide Catalog').waitFor()
  await btn(other, 'Show Artist').waitFor()
  await saved(owner)
  await click(other, 'Project notes')
  await label(other, 'Project note').fill('Make the title a little taller')
  await click(other, 'Post note')
  await waitText(other, 'Make the title a little taller')
  await click(other, 'Close')
  await click(owner, 'Project notes')
  await waitText(owner, 'Make the title a little taller')
  await click(owner, 'Close')
  await click(other, 'Version history')
  await btn(other, 'Restore').waitFor()
  await click(other, 'Restore')
  // A newer peer edit invalidates an already-open restore confirmation.
  await click(owner, 'Hide Catalog')
  await saved(owner)
  await btn(other,'Show Catalog').waitFor({state:'attached'})
  await click(other, 'Confirm restore')
  await other.getByRole('alert').filter({hasText:'project changed'}).waitFor()
  await btn(owner,'Show Catalog').waitFor()
  await click(other, 'Restore')
  // A second race: change a property after the dialog was confirmed but
  // before its save arrives at the server. Restoring must not retry.
  const held=Promise.withResolvers(),release=Promise.withResolvers()
  let blocked=false
  await other.route('**/api/docs',async route=>{
    const action=route.request().postDataJSON().action
    if(!blocked && action==='save') {
      blocked=true
      held.resolve()
      await release.promise
    }
    await route.continue()
  })
  await click(other,'Confirm restore')
  await Promise.race([held.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('No restore request')),5000))])
  try {
    await other.keyboard.press('Escape')
    assert.ok(await other.getByRole('dialog').isVisible())
    await click(owner,'Hide Rule')
    await saved(owner)
  } finally {release.resolve()}
  await other.getByRole('alert').filter({hasText:'project changed'}).waitFor()
  await btn(owner,'Show Rule').waitFor()
  await other.unroute('**/api/docs')
  await click(other,'Restore')
  await click(other, 'Confirm restore')
  await btn(owner, 'Hide Catalog').waitFor()
  await btn(owner, 'Hide Artist').waitFor()
  await saved(other)
  await click(other, 'Ask Forma')
  const command = other.locator('textarea[aria-label="Ask Forma"]')
  await label(other, 'Assistant model').selectOption({ label: 'OpenAI / image-test' })
  await command.fill('Make it bolder')
  await other.getByLabel('Send visible canvas').check()
  await command.press('Enter')
  await btn(other, 'Apply changes').waitFor()
  // A collaborator's intervening edit invalidates this preview.
  await click(owner, 'Hide Catalog')
  await btn(other, 'Refresh preview').waitFor()
  await click(other, 'Edit request')
  await label(other, 'Assistant model').selectOption({ label: 'Anthropic / visual-test' })
  await other.getByLabel('Send visible canvas').check()
  await click(other, 'Preview')
  await click(other, 'Send draft image for review · 1 request')
  await click(other, 'Apply changes')
  await saved(other)
  const modelDoc = (await doc(owner, photo)).doc
  assert.equal(modelDoc.items[1].grade.contrast, 38)
  assert.equal(modelDoc.items[2].color, '#f3aaa1')
  assert.ok(modelDoc.items.find((x) => x.name === 'Catalog').hidden)
  assert.deepEqual(
    requests.map((r) => r.url),
    ['/v1/chat/completions', '/v1/messages', '/v1/messages'],
  )
  for (const request of requests) {
    const metadata = request.message.workspace
    assert.equal(metadata.kind, 'photo')
    assert.ok(metadata.items.length)
    assert.ok(!metadata.items.some((x) => x.text || x.id || x.source || x.strokes))
    const content = JSON.stringify(metadata)
    assert.ok(!content.includes(uploaded.id) && !content.includes('Make the title a little taller'))
  }
  console.log('PASS · Hosted assistant → both provider formats, bounded outline, stale previews rejected.')
  await click(other, 'Share project')
  await click(other, 'Open a private copy')
  await other.waitForURL((u) => u.href !== original)
  await saved(other)
  const privateURL = other.url(),
    copy = id(other)
  assert.notEqual(copy, photo)
  assert.equal((await library(owner)).songs.length, 1)
  assert.equal((await other.request.get(url + '/api/files/' + copy + '/' + uploaded.id)).status(), 200)
  await other.goto(original)
  await waitText(owner, '2 live')
  await click(owner, 'Share project')
  await click(owner, 'Stop sharing')
  await waitText(other, 'This project is no longer available to your account.')
  assert.equal((await other.request.get(imageURL)).status(), 403)
  assert.equal((await other.request.get(url + '/api/files/' + copy + '/' + uploaded.id)).status(), 200)
  assert.equal((await library(other)).songs.length, 1)
  console.log(
    'PASS · Two users → private photo and files, live pointers, concurrent edits, undo, versions, project notes, private copy and revocation.',
  )
  await click(owner, 'Close')
  await click(owner, 'Forma home')
  await click(owner, 'New folder')
  await label(owner, 'Folder name').fill('Release kit')
  await click(owner, 'Create folder')
  const selectFolder = async (p) =>
    p.locator('.lib-folders button').filter({ hasText: 'Release kit' }).click()
  await selectFolder(owner)
  await click(owner, 'Folder access')
  await click(owner, 'Share with south')
  await click(owner,'Confirm folder access')
  await waitText(owner, 'Shared with south')
  await click(owner, 'Close')
  await click(owner, 'Open Video')
  await label(owner, 'Project name').fill('Release edit')
  await label(owner, 'Save to')
    .getByText(/Release kit/)
    .waitFor({ state: 'attached' })
  assert.ok(Number(await label(owner, 'Save to').inputValue()) > 0)
  await click(owner, 'Create project')
  await saved(owner)
  const movie = id(owner)
  await upload(owner, 'public/art/drift.webm')
  await owner.locator('.vt-film').first().waitFor({ timeout: 35000 })
  await saved(owner)
  const source = (await doc(owner, movie)).doc.sources[0]
  const film = url + '/api/files/' + movie + '/' + source.id
  assert.ok(source.bytes > 4 * 1024 * 1024)
  const range = await other.request.get(film, { headers: { Range: 'bytes=200-2024' } })
  assert.equal(range.status(), 206)
  const bytes = await readFile('public/art/drift.webm')
  assert.ok((await range.body()).equals(bytes.subarray(200, 2025)))
  assert.equal(range.headers()['content-range'], 'bytes 200-2024/' + bytes.length)
  assert.equal(
    (await other.request.get(film, { headers: { Range: 'bytes=' + bytes.length + '-' } })).status(),
    416,
  )
  await home(other)
  await selectFolder(other)
  await visual(other, 'Release edit').click()
  await other.locator('.vt-film').first().waitFor({ timeout: 35000 })
  await waitText(owner, '2 live')
  await click(owner, 'Next frame')
  await click(owner, 'Next frame')
  await other.locator('.s-remote-head').waitFor()
  await click(other, 'Share project')
  await other.locator('.s-connection small').filter({ hasText: '00:00:02' }).waitFor()
  await click(other, 'Go to')
  await other.locator('.vm-time').filter({ hasText: '00:00:02' }).waitFor()
  await shot(other, 'shared-video')
  await click(other, 'Forma home')
  await selectFolder(other)
  await click(other, 'Open Boards')
  await label(other, 'Project name').fill('Release plan')
  await label(other, 'Save to')
    .getByText(/Release kit/)
    .waitFor({ state: 'attached' })
  await click(other, 'Create project')
  await saved(other)
  const board = id(other)
  await home(owner)
  await selectFolder(owner)
  await visual(owner, 'Release plan').waitFor()
  await shot(owner, 'signed-home')
  await owner.setViewportSize({ width: 360, height: 780 })
  assert.ok(await dimensions(owner))
  await shot(owner, 'signed-mobile')
  await owner.setViewportSize({ width: 1440, height: 900 })
  await click(owner, 'Folder access')
  await click(owner, 'Stop sharing')
  await waitText(owner, 'Private · Only you')
  await click(owner, 'Close')
  const south = await library(other),
    north = await library(owner)
  assert.ok(!south.songs.some((x) => x.id === movie))
  assert.ok(!north.songs.some((x) => x.id === board))
  assert.equal(south.songs.find((x) => x.id === board).folder, 0)
  assert.equal((await other.request.get(film)).status(), 403)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Shared folder → videos, resumable media, partial playback, playhead jump, boards, contributions and privacy.',
  )
  await Promise.all([owner.close(), other.close()])
  await stop()
  await start()
  const reopened = await client('south', false)
  await visual(reopened, 'Release plan').waitFor()
  await visual(reopened, 'private copy').click()
  await saved(reopened)
  assert.equal(reopened.url(), privateURL)
  assert.equal(await reopened.locator('.s-layer').count(), 11)
  assert.equal((await reopened.request.get(url + '/api/files/' + copy + '/' + uploaded.id)).status(), 200)
  assert.deepEqual(errors, [])
  console.log('PASS · Visual projects and private attachments survive a server restart.')
} catch (e) {
  for (const [j, p] of clients.entries())
    if (!p.isClosed()) {
      console.log(p.url().split('#')[0], (await p.locator('body').innerText()).slice(0, 430))
      await p.screenshot({ path: '/tmp/hosted-suite-fail-' + j + '.png' }).catch(() => {})
    }
  throw e
} finally {
  await browser.close()
  mock.close()
  await stop()
}
