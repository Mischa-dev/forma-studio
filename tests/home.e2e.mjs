import { DatabaseSync } from 'node:sqlite'
import { randomInt } from 'node:crypto'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const seen = []
const started=Promise.withResolvers(),stopped=Promise.withResolvers()
const latency=(promise)=>Promise.race([promise,new Promise((_,reject)=>{
  const timer=setTimeout(()=>reject(new Error('Expected provider cancellation.')),6500)
  timer.unref()
})])
const mock = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const data = JSON.parse(body)
  if(body.includes('cancel this fixture')){
    res.on('close',()=>stopped.resolve())
    started.resolve()
    return
  }
  assert.equal(data.max_completion_tokens??data.max_tokens,1024)
  if (data.model === 'test-gpt') {
    const wav = Buffer.from(data.messages.at(-1).content.at(-1).input_audio.data, 'base64')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.ok(wav.subarray(44).some((x) => x !== 0))
  } else assert.equal(typeof data.messages.at(-1).content, 'string')
  seen.push([req.url, data.model, body.includes('data:audio')])
  const text = JSON.stringify({
    answer: 'Made your part',
    actions:
      seen.length === 2
        ? []
        : [
            {
              instrument: 'piano',
              name: data.model,
              notes: [
                [60, 0, 1, 0.8],
                [67, 1, 0.75, 0.7],
              ],
            },
            { mix: { pan: 0.22 } },
            { effect: 'chorus' },
          ],
  })
  res.end(
    JSON.stringify(
      req.url.endsWith('/messages')
        ? { usage:{input_tokens:1000,output_tokens:500},content: [{ type: 'text', text }] }
        : { usage:{prompt_tokens:610,completion_tokens:92},choices: [{ message: { content: text } }] },
    ),
  )
})
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const base = 'http://127.0.0.1:' + mock.address().port + '/v1'
const env = {
  ...process.env,
  PORT: '36091',
  FORMA_DAILY_LIMIT:'4',
  FORMA_TEXT_RATES:'{"Anthropic / test-claude":[2,8]}',
  HOST: '127.0.0.1',
  PUBLIC_ORIGIN: '',
  FORMA_INVITE_CODE: String(randomInt(10000, 100000)),
  FORMA_DATA: mkdtempSync(join(tmpdir(), 'forma-test-')),
  OPENAI_API_KEY: 'fake',
  OPENAI_MODELS: 'test-gpt',
  FORMA_AUDIO_MODELS: 'OpenAI / test-gpt',
  OPENAI_BASE_URL: base,
  ANTHROPIC_API_KEY: 'fake',
  ANTHROPIC_MODELS: 'test-claude',
  ANTHROPIC_BASE_URL: base,
}
const args = process.env.STUDIO_BUNDLE ? [process.env.STUDIO_BUNDLE] : ['--import', 'tsx', 'server/index.ts']
const url = 'http://127.0.0.1:' + env.PORT
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
let host
async function start() {
  host = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'inherit'] })
  for (let n = 0; n < 60; n++) {
    if (
      await fetch(url + '/api/home')
        .then((r) => r.ok)
        .catch(() => false)
    )
      return
    await new Promise((r) => setTimeout(r, 150))
  }
  throw Error('Startup failed')
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
async function login(name, joining = false) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => console.log(e.message))
  await p.goto(url)
  if (process.env.CAPTURE && name === 'one') await p.screenshot({ path: 'Forma-Login.png' })
  if (joining) await click(p, 'Create an account')
  await p.getByLabel('Studio code').fill(env.FORMA_INVITE_CODE)
  await p.getByLabel('Account').fill(name)
  await p.getByLabel('Password').fill('test-only-password')
  await click(p, joining ? 'Create account' : 'Sign in')
  await p.getByText('New project', { exact: true }).waitFor()
  return p
}
try {
  const old = new DatabaseSync(join(env.FORMA_DATA, 'forma.sqlite'))
  old.exec(`CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT UNIQUE COLLATE NOCASE);
  CREATE TABLE details(song TEXT PRIMARY KEY,folder INTEGER DEFAULT 0,editor TEXT,bpm INTEGER,scale TEXT,tracks INTEGER);
  INSERT INTO folders(title) VALUES('Older songs');`)
  old.close()
  await start()
  const post = (method, invite) =>
    fetch(url + '/api/' + method, {
      method: 'POST',
      headers: { 'X-Forma': 'studio' },
      body: JSON.stringify({ name: 'third', password: 'temporary-test', invite }),
    })
  assert.equal((await post('signup')).status, 403)
  assert.equal((await post('login')).status, 403)
  assert.equal((await fetch(url + '/api/projects')).status, 401)
  const a = await login('one', true)
  await click(a, 'New folder')
  await a.getByLabel('Folder name').fill('Weekend sessions')
  await click(a, 'Create folder')
  await click(a, 'Try Neon Drift')
  await click(a, 'Open demo')
  await a.getByText('1 live').waitFor()
  const b = await login('two', true)
  assert.equal((await post('signup', env.FORMA_INVITE_CODE)).status, 403)
  const link = a.url()
  await b.locator('.lib-folders').getByText('Older songs').waitFor()
  await b.getByText('Try Neon Drift').waitFor()
  assert.equal(await b.getByText('Weekend sessions').count(), 0)
  await b.goto(link)
  await b.getByText('This project is no longer available to your account.').waitFor()
  await click(a, 'Share')
  await click(a, 'Share with two')
  await a.getByText('Shared with two').waitFor()
  await b.reload()
  await b.locator('.lib-song').waitFor()
  assert.equal(await b.getByText('Weekend sessions').count(), 0)
  await click(b, 'Resume project')
  await a.getByText('2 connected').waitFor()
  await click(a, 'Stop sharing')
  await b.getByText('This project is no longer available to your account.').waitFor()
  await b.getByText('Try Neon Drift').waitFor()
  await click(a, 'Close dialog')
  const library = await browser.newPage({ storageState: await a.context().storageState() })
  await library.goto(url)
  await library.getByLabel('Folder for Neon Drift').selectOption({ label: 'Weekend sessions' })
  await library.locator('.lib-folders button').filter({ hasText: 'Weekend sessions' }).click()
  await library.locator('.lib-song').waitFor()
  await click(library, 'Folder access')
  await click(library, 'Share with two')
  const contents = library.getByRole('region', { name: 'Included projects and files' })
  await contents.getByText('Neon Drift · Music').waitFor()
  await click(library,'Cancel')
  assert.ok(!(await (await b.request.get(url+'/api/library')).json()).folders.some(f=>f.title==='Weekend sessions'))
  await click(library,'Share with two')
  await contents.waitFor()
  // A second tab changes the folder contents between review and confirmation.
  const organizer=await login('one')
  const move = async (value) => {
    const saved=organizer.waitForResponse(r=>r.url()===url+'/api/library' && r.request().method()==='POST')
    await organizer.getByLabel('Folder for Neon Drift').selectOption({label:value})
    assert.ok((await saved).ok())
  }
  await move('Unfiled')
  await click(library,'Confirm folder access')
  await library.getByText(/Folder contents or access changed/).waitFor()
  assert.ok(!(await (await b.request.get(url+'/api/library')).json()).folders.some(f=>f.title==='Weekend sessions'))
  await move('Weekend sessions')
  await organizer.close()
  await click(library,'Share with two')
  await contents.getByText('Neon Drift · Music').waitFor()
  await click(library,'Confirm folder access')
  await library.getByText('Shared with two').waitFor()
  console.log('PASS · Cancelling and confirming an outdated folder preview both kept the folder private.')
  await library.close()
  await b.reload()
  await b.locator('.lib-folders button').filter({ hasText: 'Weekend sessions' }).click()
  await click(b, 'Favorite Neon Drift')
  await b.locator('[aria-label="Favorite Neon Drift"][aria-pressed=true]').waitFor()
  await click(b, 'Notes for Neon Drift')
  await b.locator('textarea').fill('Double the hook after bar eight')
  await click(b, 'Post note')
  await b.getByText('Double the hook after bar eight').waitFor()
  await click(b, 'Close')
  if (process.env.CAPTURE) {
    await b.screenshot({ path: 'Forma-Library.png' })
    await b.setViewportSize({ width: 360, height: 780 })
    await b.screenshot({ path: '/tmp/lib-phone.png', fullPage: true })
    assert(await b.locator('.library').evaluate((x) => x.scrollWidth === x.clientWidth))
    await b.setViewportSize({ width: 1440, height: 900 })
  }
  await click(b, 'Resume project')
  await a.getByText('2 live').waitFor()
  await click(b, 'Share')
  await b.locator('summary').click()
  await b.getByText('Double the hook after bar eight').waitFor()
  await click(b, 'Close dialog')
  await click(b, 'Mute Glass Lead')
  await a.locator('[aria-label="Mute Glass Lead"][aria-pressed=true]').waitFor()
  await click(a, 'Assistant')
  for (const label of ['OpenAI / test-gpt', 'Anthropic / test-claude']) {
    await a.getByLabel('Assistant model').selectOption(label)
    if (label.startsWith('OpenAI')) {
      await a.getByLabel('Panel request limit').selectOption('1')
      await a.getByLabel('Output token cap').selectOption('1024')
      await a.getByLabel('Send audio excerpt').check()
      await a.getByLabel('Audio excerpt', {exact:true}).selectOption('solo')
    }
    await a.getByLabel('Ask assistant').fill('compose my riff')
    await a.getByLabel('Ask assistant').press('Enter')
    if (label.startsWith('OpenAI')) {
      const review=a.getByRole('button',{name:'Send isolated draft track for review · 1 request'})
      await review.waitFor()
      assert.ok(await review.isDisabled())
      await a.getByText(/610 in \/ 92 out tokens.*Price unavailable/).waitFor()
      assert.equal(seen.length,1)
      await click(a,'Hear draft')
      const player=a.locator('.assistant audio')
      await player.waitFor()
      const mix=await player.getAttribute('src')
      await click(a,'Preview shared excerpt')
      await player.waitFor()
      assert.notEqual(await player.getAttribute('src'),mix)
      await a.getByText(/Isolated track .* from beat .* up to 8 seconds/).waitFor()
      assert.equal(seen.length,1)
      await a.getByLabel('Panel request limit').selectOption('3')
      await review.click()
    } else {
      await a.getByText(/Text estimate \$0\.00600/).waitFor()
    }
    await click(a, 'Apply changes')
    await b
      .locator('.track-name')
      .filter({ hasText: label.split(' / ')[1] })
      .waitFor()
  }
  assert.deepEqual(seen, [
    ['/v1/chat/completions', 'test-gpt', false],
    ['/v1/chat/completions', 'test-gpt', false],
    ['/v1/messages', 'test-claude', false],
  ])
  for (const text of ['Undo', 'Redo']) {
    await a.getByLabel('Ask assistant').fill(text)
    assert.equal(await a.getByRole('button',{name:'Send message'}).isDisabled(), false)
    await a.getByLabel('Ask assistant').press('Enter')
    await a.getByText(text==='Undo'?'Undid the last edit.':'Redid the last edit.').waitFor()
  }
  assert.equal(seen.length,3)
  await click(a,'Hide assistant')
  await click(a,'Show assistant')
  await a.locator('[aria-label="Panel request limit"] option:checked',{hasText:'0 / 3'}).waitFor({state:'attached'})
  await a.getByLabel('Panel request limit').selectOption('5')
  await a.getByLabel('Ask assistant').fill('cancel this fixture')
  await a.getByLabel('Ask assistant').press('Enter')
  await latency(started.promise)
  await click(a,'Cancel request')
  await latency(stopped.promise)
  await a.getByText(/Request cancelled. No edits applied/).waitFor()
  assert.equal(await a.getByRole('button',{name:'Apply changes'}).count(),0)
  assert.equal((await (await a.request.get(url+'/api/home')).json()).assistantUsage.remaining,0)
  if (process.env.CAPTURE) {
    await click(a, 'Server projects')
    await a.locator('.option').first().waitFor()
    await a.screenshot({ path: 'Forma-Projects.png' })
  }
  await a.close()
  await b.close()
  host.kill()
  await once(host, 'exit')
  await start()
  const c = await login('two')
  await c.locator('.lib-folders button').filter({ hasText: 'Weekend sessions' }).click()
  await c.locator('[aria-label="Favorite Neon Drift"][aria-pressed=true]').waitFor()
  await click(c, 'Notes for Neon Drift')
  await c.getByText('Double the hook after bar eight').waitFor()
  await click(c, 'Close')
  await c.locator('.lib-song').first().click()
  await c.locator('.track-name').filter({ hasText: 'test-claude' }).waitFor()
  assert.equal(await c.getByLabel('Mute Glass Lead').first().getAttribute('aria-pressed'), 'true')
  await click(c, 'Forma home')
  await click(c, 'New folder')
  await c.getByLabel('Folder name').fill('Sketches')
  await click(c, 'Create folder')
  await c.locator('.lib-folders button').filter({ hasText: 'Sketches' }).click()
  await click(c, 'New project')
  await click(c, 'Create in Music')
  await click(c, 'Create project')
  await c.getByText('1 live').waitFor()
  const d = await login('one')
  assert.equal((await (await d.request.get(url+'/api/home')).json()).assistantUsage.remaining,0)
  assert.equal((await (await c.request.get(url+'/api/home')).json()).assistantUsage.remaining,4)
  await d.locator('.lib-song').first().waitFor()
  assert.equal(await d.getByText('Sketches').count(), 0)
  assert.equal(await d.getByText('Untitled').count(), 0)
  await click(c, 'Forma home')
  await c.locator('.lib-folders button').filter({ hasText: 'Sketches' }).click()
  await click(c, 'Folder access')
  await click(c, 'Share with one')
  await click(c,'Confirm folder access')
  await c.getByText('Shared with one').waitFor()
  await c.close()
  await d.reload()
  await d.locator('.lib-folders button').filter({ hasText: 'Sketches' }).click()
  await d.locator('.lib-song').filter({ hasText: 'Untitled' }).waitFor()
  await d.locator('.lib-folders button').filter({ hasText: 'Weekend sessions' }).click()
  await d.reload()
  await d.getByRole('heading', { name: 'Weekend sessions' }).waitFor()
  await click(d, 'Notes for Neon Drift')
  await d.getByText('Double the hook after bar eight').waitFor()
  await click(d, 'Close')
  await d.locator('[aria-label="Favorite Neon Drift"][aria-pressed=false]').waitFor()
  await click(d, 'Folder access')
  await click(d, 'Stop sharing')
  await d.getByText('Private · Only you').waitFor()
  await click(d, 'Close')
  const after = await login('two')
  await after.locator('.lib-song').filter({ hasText: 'Untitled' }).waitFor()
  assert.equal(await after.getByText('Neon Drift').count(), 0)
  await click(d, 'Access for Neon Drift')
  await click(d, 'Share with two')
  await d.getByText('Shared with two').waitFor()
  await after.reload()
  await after.locator('.lib-song').filter({ hasText: 'Neon Drift' }).waitFor()
  assert.equal(await after.getByText('Weekend sessions').count(), 0)
  await click(after, 'Access for Neon Drift')
  await click(after, 'Open a private copy')
  await after.getByText('1 live').waitFor()
  await click(after, 'Share')
  await after.getByText('Private · Only you').waitFor()
  await d.goto(url)
  await d.locator('.lib-song').first().waitFor()
  assert.equal(await d.getByText('Neon Drift (private copy)').count(), 0)
  console.log(
    'Legacy migration, private links, live revocation, folder inheritance and private copies passed',
  )
  for (let i = 0; i < 3; i++) assert.equal((await post('login')).status, 403)
  assert.equal((await post('login')).status, 429)
  console.log('Folder links, cross-account notes, favorites and asynchronous creation passed')
  console.log('Two accounts, collaborative edits, both provider adapters and durable restart passed')
} catch (e) {
  for (const [i, ctx] of browser.contexts().entries())
    await ctx.pages()[0]?.screenshot({ path: '/tmp/hometest' + i + '.png' })
  throw e
} finally {
  host?.kill()
  mock.close()
  await browser.close()
}
