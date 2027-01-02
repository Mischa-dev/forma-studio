// An AI outside of Forma works on an open project through code, over MCP.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors: string[] = []
async function pair(kind: string, share: boolean) {
  const p = await browser.newPage({ viewport: { width: 1400, height: 890 } })
  p.setDefaultTimeout(20000)
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name: string) => p.getByRole('button', { name, exact: true }).first().click()
  await p.goto(url + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
  await click(kind === 'studio' ? 'Assistant' : 'Ask Forma')
  await click('Connect an agent')
  await p.locator('.agent-pair input[type=checkbox]').first().check()
  if (share) await p.getByLabel('Share as code').check()
  await click('Create pairing code')
  const client = new Client({ name: 'forma-code', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: process.env.MCP_BUNDLE ? [process.env.MCP_BUNDLE] : ['--import', 'tsx', 'server/mcp.ts'],
      env: { FORMA_PAIR: await p.getByLabel('Private pairing code').inputValue(), FORMA_URL: url },
    }),
  )
  const call = async (name: string, input: object = {}) => {
    const r = await client.callTool({ name: 'studio_' + name, arguments: input as Record<string, unknown> })
    const parts = r.content as { type: string; text: string; data?: string }[]
    if (r.isError) throw Error(parts[0].text)
    return parts
  }
  return { p, click, client, call }
}
try {
  const shut = await pair('photo', false)
  await assert.rejects(shut.call('code'), /not shared/)
  await shut.client.close()
  await shut.p.close()

  for (const kind of ['photo', 'video', 'board', 'studio']) {
    const { p, click, client, call } = await pair(kind, true)
    const music = kind === 'studio'
    const [guide, about, code] = await call('code', { guide: true })
    assert.match(guide.text, /Forma code/)
    assert.equal(JSON.parse(about.text).workspace, kind)
    assert.match(code.text, music ? /track\(/ : /canvas\(/)
    const { revision } = JSON.parse((await call('inspect'))[0].text)
    const bad = JSON.parse((await call('run', { revision, script: 'Outside', source: 'nope(' }))[0].text)
    assert.equal(bad.ran, false)
    assert.match(bad.report, /Line 1/)
    const source = music
      ? "track('From outside', { sound: 'Studio Grand' }, [clip('Idea', 0, [['C4', 0, 2], ['E4', 2, 2]])])"
      : "text('From outside', 'Hello', { x: 400, y: 300, w: 600, h: 120, size: 90, color: '#ffffff' })\nimage('Light', pixels('light', 32, 32, (x, y) => [255, 200, 90, 255 * (1 - x)]), { x: 400, y: 300, w: 200, h: 200 })"
    const made = JSON.parse((await call('run', { revision, script: 'Outside', source }))[0].text)
    assert.ok(made.ran, made.report)
    assert.match(made.report, /Added.*From outside/)
    // Change one line of the whole project, on top of that draft.
    const [, draft] = await call('code', { state: 'draft' })
    assert.match(draft.text, /From outside/)
    const next = JSON.parse(
      (await call('run', { state: 'draft', revision: made.revision, edits: [music ? { old: '"Idea"', new: '"Better idea"' } : { old: '"Hello"', new: '"Hello again"' }] }))[0].text,
    )
    assert.ok(next.ran, next.report)
    assert.match(next.report, /Changed/)
    const seen = await call('render', { state: 'draft' })
    assert.ok(seen.some((x) => x.data!?.length > 1000))
    await call('offer', { revision: next.revision, answer: 'Made with code' })
    await click('Apply changes')
    if (music) await p.locator('.track-name').filter({ hasText: 'From outside' }).waitFor()
    else await p.locator('dialog[open]').waitFor({ state: 'detached' })
    await client.close()
    await p.close()
    console.log('PASS code over MCP', kind)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
