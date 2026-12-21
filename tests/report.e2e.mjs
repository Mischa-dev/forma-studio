import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { runHosted } from './hostedHarness.mjs'

const args = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--auto-accept-this-tab-capture',
]

// Stands in for Agent Workspace, with the calls and checks Forma relies on.
const tasks = [],
  files = [],
  uploads = new Map()
let refuseUploads = 0,
  offline = false
const workspace = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks)
  const answer = (value, status = 200) =>
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
  if (req.method === 'PUT') {
    // The one-time link needs no credential, so the token must not leak to it.
    assert.equal(req.headers.authorization, undefined)
    if (refuseUploads-- > 0) return answer({}, 503)
    uploads.get(req.url.slice(8)).body = body
    return answer({})
  }
  if (offline) return answer({ error: { code: 'temporarily_unavailable' } }, 503)
  assert.equal(req.headers.authorization, 'Bearer secret-test-token')
  const args = JSON.parse(body)
  const ok = (value) => answer({ outcome: 'ok', value })
  if (req.url === '/api/public/v1/task_create') {
    let index = tasks.findIndex((t) => t.clientRequestId === args.clientRequestId)
    if (index < 0) index = tasks.push(args) - 1
    return ok({ taskId: 'task-' + index })
  }
  if (req.url === '/api/public/v1/file_upload_start') {
    const uploadId = 'up' + uploads.size
    uploads.set(uploadId, { ...args })
    return ok({ uploadId, url: base + '/upload/' + uploadId, headers: {} })
  }
  assert.equal(req.url, '/api/public/v1/file_upload_finish')
  const file = uploads.get(args.uploadId)
  assert.equal(file.body.length, file.size)
  assert.equal(createHash('sha256').update(file.body).digest('hex'), file.sha256)
  files.push(file)
  ok({ id: args.uploadId })
})
workspace.listen(0, '127.0.0.1')
await once(workspace, 'listening')
const base = 'http://127.0.0.1:' + workspace.address().port
process.env.FORMA_WORKSPACE_URL = base
process.env.FORMA_WORKSPACE_TOKEN = 'secret-test-token'

await runHosted(
  34719,
  async ({ client, url, btn, click, shot, dimensions }) => {
    const p = await client('singer')
    const panel = p.getByRole('dialog', { name: 'Report a problem' })
    const send = panel.getByRole('button', { name: 'Send report' })
    assert.ok(!(await (await p.request.get(url + '/api/home')).text()).includes('secret'))

    // Record the song through the pill, with the workspace still usable.
    await p.goto(url + '/?studio')
    await btn(p, 'Play (Space)').waitFor()
    await click(p, 'Report a problem')
    const field = panel.getByLabel('What went wrong?')
    assert.ok(await field.evaluate((el) => el === document.activeElement))
    await field.pressSequentially('The drums crackle')
    assert.ok(await btn(p, 'Play (Space)').isVisible(), 'Typing a space must not start the song')
    await panel.getByText('Goes to the FORMA project in Agent Workspace.').waitFor()
    await panel.getByRole('button', { name: /Record Forma/ }).click()
    await p.getByText('Press play. Recording starts with the sound.').waitFor()
    await p.keyboard.press('Space')
    await p.getByText('Recording Forma’s sound').waitFor()
    await p.waitForTimeout(2600)
    await click(p, 'Stop')
    await panel.getByLabel('Forma’s sound', { exact: true }).waitFor()
    const peak = await panel.locator('audio').evaluate(async (el) => {
      const ctx = new OfflineAudioContext(2, 1, 48000)
      const data = await ctx.decodeAudioData(await (await fetch(el.src)).arrayBuffer())
      return {
        seconds: data.duration,
        level: data.getChannelData(0).reduce((a, x) => Math.max(a, Math.abs(x)), 0),
      }
    })
    assert.ok(peak.seconds > 1.5 && peak.level > 0.02, 'Expected the song, got ' + JSON.stringify(peak))
    await panel.getByRole('button', { name: /Say it instead/ }).click()
    await p.waitForTimeout(1500)
    await panel.getByRole('button', { name: /Stop recording/ }).click()
    await panel.getByLabel('Voice note', { exact: true }).waitFor()
    await panel.getByRole('button', { name: /Add a picture/ }).click()
    await panel.getByRole('img', { name: 'Picture for this report' }).waitFor()
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot(p, 'report-panel')

    // Hiding keeps the draft.
    await p.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await click(p, 'Report a problem')
    assert.equal(await field.inputValue(), 'The drums crackle')

    // Neither an outage nor a dropped attachment loses it or files it twice.
    offline = true
    await send.click()
    await panel.getByRole('alert').getByText('could not take the report').waitFor()
    offline = false
    refuseUploads = 1
    await send.click()
    await panel.getByRole('alert').getByText('did not reach Agent Workspace').waitFor()
    assert.equal(await panel.locator('audio').count(), 2)
    await send.click()
    await panel.getByText('Report sent. Thank you!').waitFor()
    assert.equal(tasks.length, 1)
    assert.deepEqual(files.map((f) => f.name).sort(), ['forma-sound.webm', 'picture.jpg', 'voice-note.webm'])
    assert.ok(files.every((f) => f.taskId === 'task-0'))
    const [task] = tasks
    assert.equal(task.spaceId, 'FORMA')
    assert.equal(task.type, 'Bug')
    assert.equal(task.title, 'Music: The drums crackle')
    assert.match(task.description, /Reported from Forma by singer[^]*Project: Neon Drift[^]*Sound gaps while recording: /)
    await panel.getByRole('button', { name: 'Done' }).click()

    // Every workspace offers the panel, with sound where there is sound.
    for (const kind of ['photo', 'video', 'board']) {
      await p.goto(url + '/?' + kind + '&demo')
      await click(p, 'Report a problem')
      await panel.waitFor()
      assert.equal(await panel.getByRole('button', { name: /Record Forma/ }).count(), kind === 'video' ? 1 : 0)
    }
    await p.setViewportSize({ width: 390, height: 780 })
    assert.ok(await dimensions(p))

    // The server checks reports itself.
    const id = 'a'.repeat(32),
      details = '{}'
    const form = (page, multipart, headers = { 'X-Forma': 'studio' }) =>
      page.request.post(url + '/api/reports', { headers, multipart })
    const part = (mimeType, size) => ({ name: 'a', mimeType, buffer: Buffer.alloc(size) })
    assert.equal((await form(p, { id, details, message: '' })).status(), 400)
    assert.equal((await form(p, { id, details: '[]', message: 'x' })).status(), 400)
    assert.equal((await form(p, { id, details, message: 'x', picture: part('image/svg+xml', 9) })).status(), 400)
    assert.equal((await form(p, { id, details, message: 'x', sound: part('audio/webm', 13 * 1024 ** 2) })).status(), 413)
    assert.equal((await form(p, { id, details, message: 'x' }, {})).status(), 403)
    await p.context().clearCookies()
    assert.equal((await form(p, { id, details, message: 'x' })).status(), 401)
    assert.equal(tasks.length, 1)
  },
  { args },
)
workspace.close()
