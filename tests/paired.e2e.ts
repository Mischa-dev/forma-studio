import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Operation, ScoreAction } from '../src/sdk/client'

const sdk: typeof import('../src/sdk') = process.env.SDK_BUNDLE
  ? await import(pathToFileURL(process.env.SDK_BUNDLE).href)
  : await import('../src/sdk/index')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const errors: string[] = []
try {
  for (const transport of ['SDK', 'MCP']) {
    for (const kind of ['photo', 'video', 'board', 'studio']) {
      const p = await browser.newPage({ viewport: { width: 1400, height: 890 } })
      p.setDefaultTimeout(14500)
      p.on('pageerror', (e) => errors.push(e.message))
      const click = (name: string) => p.getByRole('button', { name, exact: true }).first().click()
      await p.goto(url + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
      const music = kind === 'studio'
      await click(music ? 'Assistant' : 'Ask Forma')
      await click('Connect an agent')
      await p.locator('.agent-pair input[type=checkbox]').first().check()
      await click('Create pairing code')
      const code = await p.getByLabel('Private pairing code').inputValue()
      const client = new Client({ name: 'forma-acceptance', version: '1' })
      let api: Awaited<ReturnType<typeof sdk.connectStudio>> | undefined
      try {
        if (transport === 'SDK') api = await sdk.connectStudio(url, code)
        else
          await client.connect(
            new StdioClientTransport({
              command: process.execPath,
              args: process.env.MCP_BUNDLE ? [process.env.MCP_BUNDLE] : ['--import', 'tsx', 'server/mcp.ts'],
              env: { FORMA_PAIR: code, FORMA_URL: url },
            }),
          )
        const call = async (op: string, input: Record<string, unknown> = {}) => {
          const r = await client.callTool({ name: 'studio_' + op, arguments: input })
          const [text, ...content] = r.content as { text: string; type: string; data?: string }[]
          if (r.isError) throw Error(text.text)
          return {
            ...JSON.parse(text.text),
            media: content.filter((x) => x.data).map((x) => ({ kind: x.type, data: x.data })),
          }
        }
        const inspect = () => (api ? api.inspect() : call('inspect'))
        const edit = (revision: string, actions: ScoreAction[] | Operation[], state: 'original' | 'draft') =>
          api ? api.draft(revision, actions, state) : call('draft', { revision, actions, state })
        const original = await inspect()
        const draft = await edit(
          original.revision,
          music
            ? [
                {
                  instrument: 'lead',
                  name: 'Duet phrase',
                  bar: 17,
                  bars: 1,
                  notes: [
                    [60, 0, 0.8, 0.7],
                    [64, 1, 0.75, 0.6],
                  ],
                },
              ]
            : [{ op: 'asset', id: 'signal', title: 'Duet', color: '#77ee33' }],
          'original',
        )
        const follow: ScoreAction[] | Operation[] = music
          ? [{ mix: { pan: 0.2 } }]
          : [{ op: 'background', color: '#102030' }]
        await assert.rejects(edit(original.revision, follow, 'draft'))
        const next = await edit(draft.revision, follow, 'draft')
        assert.notEqual(next.revision, draft.revision)
        assert.equal((await inspect()).revision, original.revision)
        const at = music ? 64 : kind === 'video' ? 1 : 0
        const isolate = music ? next.outline.selectedTrack : undefined
        const out = api
          ? await api.render('draft', at, isolate)
          : await call('render', { state: 'draft', at, isolate })
        const media = out.media?.find((x: any) => x.kind === (music ? 'audio' : 'image'))
        assert.ok(media)
        const bytes = Buffer.from(media.data, 'base64')
        if (music) {
          assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
          assert.ok(bytes.subarray(44).some((x) => x !== 0))
          assert.equal(next.outline.tracks.find((x: any) => x.number === isolate).pan, 0.2)
        } else assert.equal(bytes.readUInt16BE(), 0xffd8)
        const proposal = api
          ? await api.offer(next.revision, 'Editable Duet')
          : await call('offer', { revision: next.revision, answer: 'Editable Duet' })
        assert.ok(proposal.offered)
        if (music) {
          const compare = p.getByLabel('Compare from', { exact: true })
          assert.equal(await compare.inputValue(), '64')
          await compare.selectOption({ index: 0 })
          assert.notEqual(await compare.inputValue(), '64')
          await click('Hear original')
          await p.locator('.assistant audio').waitFor()
          await compare.selectOption('64')
          await click('Solo draft track')
          const solo = await p.locator('.assistant audio').getAttribute('src')
          assert.ok(
            Buffer.from(solo!.split(',')[1], 'base64')
              .subarray(44)
              .some((x) => x !== 0),
          )
        }
        await click('Apply changes')
        if (music) await p.locator('.track-name').filter({ hasText: 'Duet phrase' }).waitFor()
        else await p.locator('dialog[open]').waitFor({ state: 'detached' })
        await p.keyboard.press('Control+z')
        if (music)
          await p.locator('.track-name').filter({ hasText: 'Duet phrase' }).waitFor({ state: 'detached' })
        console.log(
          'PASS',
          transport,
          kind,
          'inspect, draft, stale rejection, revision, media, offer, user Apply and Undo',
        )
      } finally {
        if (api) api.close()
        else await client.close()
        await p.close()
      }
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
