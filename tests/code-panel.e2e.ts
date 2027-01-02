// The Code panel in the real app, with a stand-in for Claude.
import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'

const env = process.env
const url = env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors: string[] = []
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first()
const shot = async (page: Page, name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
type Turn = (messages: any[]) => { content: any[]; stop: string }
const use = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input })

/** Open a workspace whose server has Claude, which answers with these turns in order. */
async function open(path: string, turns: Turn[]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  const asked: any[] = []
  await page.route('**/api/home', async (route) => {
    const real = await route.fetch()
    await route.fulfill({ json: { ...(await real.json()), models: ['Anthropic / claude-opus-5-6'] } })
  })
  await page.route('**/api/coder', async (route) => {
    const body = route.request().postDataJSON()
    asked.push(body)
    const done = turns[asked.length - 1](body.messages)
    const rows: object[] = [{ usage: { used: asked.length, limit: 30, remaining: 30 - asked.length } }]
    for (const b of done.content) {
      if (b.type !== 'tool_use') continue
      rows.push({ tool: b.name })
      const json = JSON.stringify(b.input)
      for (let i = 0; i < json.length; i += 200) rows.push({ code: json.slice(i, i + 200) })
    }
    rows.push({ done })
    await route.fulfill({ contentType: 'application/x-ndjson', body: rows.map((r) => JSON.stringify(r) + '\n').join('') })
  })
  await page.goto(url + path)
  return { page, asked }
}
async function command(page: Page, name: string) {
  await page.locator('.s-hist').waitFor()
  await page.keyboard.press('Control+k')
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}
const last = (messages: any[]) => JSON.stringify(messages.at(-1).content)
const panel = (page: Page) => page.locator('.code-panel')
async function ask(page: Page, text: string) {
  await page.getByLabel('Ask Claude to write this').fill(text)
  await btn(page, 'Send to Claude').click()
}
const place = (page: Page, value: string) => page.getByLabel('What to edit').selectOption(value)

try {
  // Photo: Claude writes, sees a mistake, fixes it and looks. The person keeps it and goes on by hand.
  const sky = `const hue = colorKnob('Sun', '#ffb347')
rect('Sky', { x: 540, y: 540, w: 1080, h: 1080, fill: '#1b2350' })
ellipse('Sun disc', { x: 540, y: 540, w: 360, h: 360, fill: hue })`
  const photo = await open('/?photo&demo', [
    (m) => {
      assert.match(last(m), /a new script/)
      assert.match(last(m), /Request: Paint a sunset/)
      return { content: [use('a', 'write_code', { code: sky.replace('rect(', 'rectt(') })], stop: 'tool_use' }
    },
    (m) => {
      assert.match(last(m), /didn’t run/)
      assert.match(last(m), /Line 2/)
      return { content: [use('b', 'edit_code', { edits: [{ old: 'rectt(', new: 'rect(' }] })], stop: 'tool_use' }
    },
    (m) => {
      const [result] = m.at(-1).content
      assert.equal(result.tool_use_id, 'b')
      assert.ok(result.content.some((c: any) => c.type === 'image' && c.source.data.length > 1000))
      assert.match(result.content[0].text, /Added.*Sky/)
      return { content: [use('c', 'look', { left: 100, top: 100, width: 300, height: 200 })], stop: 'tool_use' }
    },
    (m) => {
      assert.match(last(m), /from 100, 100, 300 by 200/)
      return { content: [{ type: 'text', text: 'A sunset with a sky and a sun. Try a warmer sky next.' }], stop: 'end_turn' }
    },
  ])
  const p = photo.page
  await command(p, 'Code')
  await panel(p).waitFor()
  await place(p, 'new')
  await ask(p, 'Paint a sunset')
  await p.getByText('A sunset with a sky and a sun.').waitFor()
  assert.equal(photo.asked.length, 4)
  assert.equal(photo.asked[0].kind, 'photo')
  await p.waitForFunction(() => document.querySelector<HTMLCanvasElement>('.code-picture canvas')!.width > 300)
  await shot(p, 'code-photo')
  await btn(p, 'Keep changes').click()
  await panel(p).waitFor({ state: 'detached' })
  await p.getByText('Sun disc').first().waitFor()

  // The script stays, with a control for the color.
  await command(p, 'Code')
  await place(p, (await p.getByLabel('What to edit').locator('option').nth(1).getAttribute('value'))!)
  await btn(p, 'Run').click()
  await p.locator('.code-knobs').waitFor()
  await shot(p, 'code-photo-again')
  await p.close()

  // Music: the whole song as code, a hand-made mistake, then a run.
  const music = await open('/?studio', [
    () => ({
      content: [
        use('a', 'write_code', {
          code: `song({ bpm: 96, key: 'A minor' })
track('Night keys', { sound: 'Studio Grand' }, [clip('Verse', 0, [['A3', 0, 1], ['C4', 1, 1], ['E4', 2, 2]])])`,
        }),
      ],
      stop: 'tool_use',
    }),
    (m) => {
      assert.match(last(m), /Added.*Night keys/)
      return { content: [use('b', 'listen', {})], stop: 'tool_use' }
    },
    (m) => {
      assert.match(last(m), /Night keys/)
      assert.doesNotMatch(last(m), /is_error/)
      return { content: [{ type: 'text', text: 'A small phrase.' }], stop: 'end_turn' }
    },
  ])
  const s = music.page
  await btn(s, 'File menu').click()
  await s.getByRole('menuitem', { name: /^Code/ }).or(s.getByRole('button', { name: /^Code/ })).first().click()
  await panel(s).waitFor()
  await shot(s, 'code-music-whole')
  await place(s, 'new')
  await ask(s, 'Write a small phrase')
  await s.getByText('A small phrase.').waitFor()
  await btn(s, 'Hear the draft').click()
  await s.locator('.code-draft audio').waitFor()
  await shot(s, 'code-music')
  await btn(s, 'Keep changes').click()
  await panel(s).waitFor({ state: 'detached' })
  await s.getByText('Night keys').first().waitFor()
  await shot(s, 'code-music-kept')
  await s.close()
  assert.deepEqual(errors, [])
  console.log('Code panel works')
} finally {
  await browser.close()
}
