import { runHosted } from './hostedHarness.mjs'
import { rawFixture } from './dng.mjs'
import { readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'

await runHosted(36643, async ({ client, btn, click, text, label, post, saved, restart, url, home, shot }) => {
  let a = await client('iris'),
    b = await client('lumi')
  const camera = rawFixture(1024, 768)
  const id = (p) => p.url().split('=').pop()
  const load = async (p, key) => (await (await post(p, 'docs', { action: 'load', id: key })).json()).doc
  const file = (p, key, asset) => p.request.get(url + '/api/files/' + key + '/' + asset)
  const open = async (p, name) => {
    await home(p)
    await click(p, 'New Photo project')
    await label(p, 'Project name').fill(name)
    await click(p, 'Create project')
    await saved(p)
  }
  const archive = async (p) => {
    const [dl] = await Promise.all([p.waitForEvent('download'), click(p, 'Download 16-bit PNG')])
    return readFile(await dl.path())
  }
  const apply = async (p, name) => {
    await click(p, name)
    await p.locator('.pd-modal').waitFor({ state: 'detached' })
    await saved(p)
  }
  const exposure = async (p, v) => {
    const field = p.locator('.pd-modal').getByLabel('Exposure', { exact: true })
    await field.fill(v)
    await field.press('Enter')
  }
  const uploads = []
  a.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/files/')) uploads.push(r.url().split('/').pop())
  })
  await open(a, 'Developed')
  const source = id(a),
    project = a.url()
  await a.locator('.suite>input[type=file]').setInputFiles(camera)
  await btn(a, 'Auto light').waitFor()
  await exposure(a, '-1.5')
  await click(a, 'Save develop profile')
  await label(a, 'Profile name').fill('Under')
  await a.locator('.pd-modal').getByRole('button', { name: 'Save', exact: true }).click()
  const first = await archive(a)
  await apply(a, 'Add print')
  const d = await load(a, source)
  assert.equal(d.sources.length, 2)
  const original = d.items[0].develop.negative
  assert.equal((await file(b, source, original)).status(), 403)
  const master = await (await file(a, source, original)).body()
  assert.equal(master[24], 16)
  assert.equal(master.toString('ascii', 37, 41), 'gAMA')
  assert.equal(master.readUInt32BE(41), 100000)
  assert.ok((await (await file(a, source, d.items[0].source)).body()).equals(first))
  assert.equal(uploads.length, 2)
  assert.deepEqual(new Set(uploads), new Set([original, d.items[0].source]))
  for (const bytes of [master, first]) {
    assert.equal(bytes.readUInt32BE(0), 0x89504e47)
    assert.ok(!bytes.includes('Studio CFA'))
  }
  await click(a, 'Share project')
  await click(a, 'Share with lumi')
  await text(a, 'Shared with lumi').waitFor()
  await click(a, 'Close')
  await b.goto(project)
  await btn(b, 'Lumen').click()
  await click(b, 'Develop photo')
  await btn(b, 'Auto light').waitFor()
  assert.ok((await archive(b)).equals(first))
  assert.equal(await label(b, 'Develop profile').inputValue(), '')
  await exposure(b, '.5')
  const second = await archive(b)
  assert.ok(!second.equals(first))
  await apply(b, 'Apply changes')
  await a.waitForFunction(async (key) => {
    const res = await fetch('/api/docs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forma': 'studio' },
      body: JSON.stringify({ action: 'load', id: key }),
    })
    const doc = (await res.json()).doc
    return doc.items[0].develop.settings.exposure === 0.5
  }, source)
  const changed = await load(b, source)
  assert.equal(changed.items[0].develop.negative, original)
  assert.equal(changed.sources.length, 2)
  await restart()
  a = await client('iris', false)
  b = await client('lumi', false)
  await a.goto(project)
  await btn(a, 'Lumen').click()
  await click(a, 'Develop photo')
  await btn(a, 'Auto light').waitFor()
  assert.ok((await archive(a)).equals(second))
  await click(a, 'Close')
  const transfer = async (include) => {
    await open(b, include ? 'Editable' : 'Print only')
    const k = id(b)
    await click(b, 'Project links')
    await click(b, 'Copy layers')
    await label(b, 'Source project').selectOption(source)
    await b.locator('.lr-origin select').filter({ hasText: 'Developed' }).waitFor()
    await click(b, 'Copy Lumen')
    const master = label(b, 'Include the editable image masters')
    assert.equal(await master.isChecked(), false)
    if (include) await master.check()
    await shot(b, 'develop-share')
    await click(b, 'Copy selected layers')
    await b.locator('dialog[open]').waitFor({ state: 'detached' })
    await saved(b)
    const doc = await load(b, k)
    assert.equal(doc.sources.length, include ? 2 : 1)
    assert.equal(!!doc.items[0].develop, include)
    return k
  }
  const small = await transfer(false)
  const both = await transfer(true)
  await click(a, 'Share project')
  await click(a, 'Stop sharing')
  await btn(a, 'Share with lumi').waitFor()
  assert.equal((await file(b, source, original)).status(), 403)
  assert.equal((await file(b, small, original)).status(), 404)
  assert.ok((await (await file(b, both, original)).body()).equals(master))
  await open(a, 'Unlinked print')
  await a.locator('.suite>input[type=file]').setInputFiles(camera)
  await label(a, 'Keep editable master').uncheck()
  await apply(a, 'Add print')
  const flat = await load(a, id(a))
  assert.equal(flat.sources.length, 1)
  assert.equal(flat.items[0].develop, undefined)
  console.log(
    'PASS · Hosted Develop, camera bytes stay local, re-develop after restart, private profiles, editable or print-only copies, revoke access.',
  )
})
