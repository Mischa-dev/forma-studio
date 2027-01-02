// The public demo: no account, nothing sent, work kept in the browser and easy to take away.
import { strict as assert } from 'node:assert'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { strFromU8, unzipSync, zipSync } from 'fflate'

// DEMO_ROOT tests a demo that is already built.
const root = process.env.DEMO_ROOT || join(mkdtempSync(join(tmpdir(), 'forma-demo-')), 'demo')
if (!process.env.DEMO_ROOT) {
  const node = (args) => execFileSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] })
  node(['node_modules/vite/bin/vite.js', 'build', '--mode', 'demo', '--outDir', root, '--logLevel', 'error'])
  node(['scripts/demo.mjs', root])
}
assert.ok(!existsSync(join(root, 'forma-offline.js')))
const port = '34731',
  url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['scripts/demo-server.mjs'], {
  env: { ...process.env, PORT: port, DEMO_ROOT: root },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const sent = [],
  faults = []
let tests = false
async function visitor() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  context.on('request', (r) => {
    const u = new URL(r.url())
    if (/^(blob|data):$/.test(u.protocol)) return
    if (u.origin !== url || r.method() !== 'GET' || r.postData() || u.pathname.startsWith('/api')) sent.push(r.method() + ' ' + r.url())
  })
  context.on('response', (r) => r.status() >= 400 && faults.push(r.status() + ' ' + r.url()))
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('websocket', (w) => sent.push('socket ' + w.url()))
  page.on('pageerror', (e) => faults.push(e.message))
  // A refused request is written to the console, so it can't hide behind a caught error.
  page.on('console', (m) => !tests && m.type() === 'error' && faults.push(m.text()))
  return { context, page }
}
let page
const btn = (name) => page.getByRole('button', { name, exact: true }).first()
const notice = () => page.getByRole('region', { name: 'Where this project is saved' })
const names = () => page.locator('.s-device-entry button:first-child > span').evaluateAll((x) => x.map((e) => e.textContent).filter((t) => !/\d:\d\d/.test(t)))
const saved = async (click) => {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()])
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
}
try {
  for (let i = 0; i < 100 && !(await fetch(url).then((r) => r.ok).catch(() => false)); i++) await delay(100)
  let guest = await visitor()
  page = guest.page
  // The first thing anyone sees.
  await page.goto(url)
  await page.getByRole('heading', { level: 1, name: 'Keep mixing your BandLab song' }).waitFor()
  await page.getByRole('heading', { name: 'Your work is saved only in this browser' }).waitFor()
  assert.equal(await page.title(), 'Forma demo')
  for (const name of ['Report a problem', 'Choose folder', 'Download everything']) assert.equal(await btn(name).count(), 0, name)
  assert.equal(await page.getByText('Offline studio').count(), 0)

  // Something that isn't a stem gets a plain answer.
  await page.getByLabel('Stems').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await page.getByRole('alert').waitFor()

  // The example goes all the way to a mix.
  await page.getByRole('button', { name: /^No stems/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Bring in your stems' })
  await dialog.getByRole('button', { name: /· 6 tracks$/ }).click()
  await page.getByText('Added 6 tracks').waitFor()
  await page.locator('[title="Autosaved on this device"]').waitFor()
  await btn('Play (Space)').click()
  await btn('Pause (Space)').click()
  for (const name of ['Share', 'Report a problem', 'Online']) assert.equal(await btn(name).count(), 0, name)

  // The warning is there, names the song, and offers the file that protects it.
  await notice().getByText('“Front Porch” is saved only in this browser.').waitFor()
  const song = await saved(() => notice().getByRole('button', { name: 'Download a copy' }).click())
  assert.equal(song.name, 'Front Porch.forma')
  assert.equal(JSON.parse(song.data.toString()).tracks.length, 6)
  await notice().waitFor({ state: 'detached' })

  // It comes back with the song, once the last copy is old.
  await page.reload()
  await page.getByRole('button', { name: 'Mute Upright bass', exact: true }).first().click()
  assert.equal(await notice().count(), 0)
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await notice().waitFor()
  await notice().getByRole('button', { name: 'Got it' }).click()
  await notice().waitFor({ state: 'detached' })
  await page.evaluate(() => sessionStorage.clear())

  // No tool that needs a server is offered by name either.
  await page.keyboard.press('Control+k')
  const find = page.getByRole('dialog')
  for (const word of ['Share', 'Report', 'plugin']) {
    await find.locator('input').first().fill(word)
    assert.equal(await find.getByText(/^(Share|Report a problem|Add a plugin)/).count(), 0, word)
  }

  // The other three workspaces work, save, and carry the same warning.
  for (const kind of ['photo', 'video', 'board']) {
    await page.goto(url + '/?' + kind + '&new')
    await page.getByLabel('Project name').fill('My ' + kind)
    await btn('Create project').click()
    await page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
    await notice().getByText('“My ' + kind + '” is saved only in this browser.').waitFor()
    for (const name of ['Share project', 'Report a problem']) assert.equal(await btn(name).count(), 0, name)
  }
  await btn('Ask Forma').click()
  await page.getByLabel('Assistant model').waitFor()
  assert.deepEqual(await page.getByLabel('Assistant model').locator('option').allTextContents(), ['Built-in helper'])
  await page.keyboard.press('Escape')

  // Everything can leave in one file.
  await page.goto(url)
  await page.locator('.s-device-entry').nth(3).waitFor()
  assert.deepEqual((await names()).toSorted(), ['Front Porch', 'My board', 'My photo', 'My video'])
  const all = await saved(() => btn('Download everything').click())
  assert.match(all.name, /^Forma demo .*\.forma$/)
  const list = JSON.parse(strFromU8(unzipSync(all.data)['forma-folder.json']))
  assert.equal(list.projects.length, 4)

  // A link to somebody's session leads to the front page, not to an error.
  await page.goto('about:blank')
  await page.goto(url + '/?studio#room=abcdefabcdefabcdefabcdefabcdefab')
  await page.getByRole('heading', { level: 1 }).first().waitFor()

  // The locks themselves: the page refuses first, and the browser refuses what gets past it.
  await page.goto(url)
  tests = true
  const tried = await page.evaluate(async (origin) => {
    const attempt = (run) => Promise.resolve().then(run).then(() => 'sent', (e) => e.message)
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const plain = frame.contentWindow
    const work = new Worker(URL.createObjectURL(new Blob(['fetch("https://example.com/w").then(()=>postMessage("sent"),()=>postMessage("refused"))'])))
    return {
      post: await attempt(() => fetch('/anything', { method: 'POST', body: 'song' })),
      api: await attempt(() => fetch('/api/home')),
      query: await attempt(() => fetch('/logo.svg?song=1')),
      away: await attempt(() => fetch('https://example.com/')),
      socket: await attempt(() => new WebSocket(origin.replace('http', 'ws'))),
      own: await attempt(() => fetch('/logo.svg')),
      around: await attempt(() => plain.fetch('https://example.com/')),
      worker: await new Promise((done) => (work.onmessage = (e) => done(e.data))),
    }
  }, url)
  const no = /isn’t in the demo/
  for (const name of ['post', 'api', 'query', 'away', 'socket']) assert.match(tried[name], no, name)
  assert.equal(tried.own, 'sent')
  assert.notEqual(tried.around, 'sent')
  assert.equal(tried.worker, 'refused')
  tests = false
  await guest.context.close()

  // A cleared browser starts empty, and the downloaded file brings all of it back.
  guest = await visitor()
  page = guest.page
  await page.goto(url)
  await page.getByText('Your recent projects will appear here').waitFor()
  await page.getByLabel('Stems').setInputFiles({ name: all.name, mimeType: 'application/zip', buffer: all.data })
  await page.locator('.s-device-entry').nth(3).waitFor({ timeout: 40000 })
  assert.deepEqual((await names()).toSorted(), ['Front Porch', 'My board', 'My photo', 'My video'])

  // A ZIP and a folder say what the song is called and how fast it is. What can't be used is explained.
  const stem = (name) => join('demo', 'Front Porch - ' + name + '.mp3')
  const arrived = async (tracks) => {
    const window = page.getByRole('dialog', { name: 'Bring in your stems' })
    await window.getByRole('button', { name: new RegExp('· ' + tracks + ' tracks$') }).waitFor({ timeout: 40000 })
    assert.equal(await window.getByLabel('Song name').inputValue(), 'Night Bus')
    assert.equal(await window.getByLabel('Speed').inputValue(), '140')
    return window
  }
  const zip = zipSync({ 'Drums.mp3': await readFile(stem('Rhythm')), 'Bass.mp3': await readFile(stem('Upright bass')) }, { level: 0 })
  await page.getByLabel('Stems').setInputFiles([
    { name: 'Night Bus 140bpm.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) },
    { name: 'Lyrics.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n') },
  ])
  await (await arrived(2)).getByText('“Lyrics.pdf” is a PDF').waitFor()

  const folder = join(mkdtempSync(join(tmpdir(), 'forma-stems-')), 'Night Bus 140bpm')
  mkdirSync(folder)
  for (const [from, to] of [['Rhythm', 'Drums'], ['Upright bass', 'Bass'], ['Grand piano', 'Keys']])
    copyFileSync(stem(from), join(folder, to + '.mp3'))
  await page.goto(url)
  const box = await page.locator('.demo-drop').boundingBox()
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', {
      type, x: box.x + 30, y: box.y + 20, data: { items: [], files: [folder], dragOperationsMask: 1 },
    })
  await arrived(3)
  await page.goto(url)

  // On a phone nothing is cut off sideways.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(await page.locator('.landing').evaluate((el) => el.scrollWidth <= el.clientWidth), width + ' wide')
  }
  assert.deepEqual(sent.filter((r) => !/example\.com/.test(r)), [])
  assert.deepEqual(faults, [])
  console.log('PASS · The demo opens on stems, sends nothing, warns, saves in the browser and gives everything back.')
} catch (e) {
  await page?.screenshot({ path: '/tmp/demo-fail.png' }).catch(() => {})
  throw e
} finally {
  await browser.close()
  server.kill()
}
