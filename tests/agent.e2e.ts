import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { connectStudio } from '../src/sdk/client'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1420, height: 880 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function pair() {
  await click('Create pairing code')
  return page.getByLabel('Private pairing code').inputValue()
}
try {
  for (const kind of ['photo', 'studio', 'video', 'board']) {
    await page.goto(url + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
    await click(kind === 'studio' ? 'Assistant' : 'Ask Forma')
    await click('Connect an agent')
    if (kind === 'photo') {
      const api = await connectStudio(url, await pair())
      const v = await api.inspect()
      await assert.rejects(api.render(), /authorized/)
      await assert.rejects(api.draft('bad', [{ op: 'background', color: '#ffffff' }]))
      await assert.rejects(
        api.draft(v.revision, [{ op: 'background', color: 'invalid' }]),
        /Invalid action 1/,
      )
      const draft = await api.draft(v.revision, [{ op: 'add', type: 'text', props: { text: 'SDK test' } }])
      assert.notEqual(draft.revision, v.revision)
      assert.equal((await api.inspect()).revision, v.revision)
      await api.offer(draft.revision, 'Added a title')
    } else {
      await page.locator('.agent-pair input[type=checkbox]').first().check()
      if (kind === 'video') await page.locator('.agent-pair input[type=checkbox]').nth(1).check()
      const client = new Client({ name: 'forma-test', version: '1' })
      try {
        const code = await pair()
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: process.env.MCP_BUNDLE ? [process.env.MCP_BUNDLE] : ['--import', 'tsx', 'server/mcp.ts'],
            env: { FORMA_PAIR: code, FORMA_URL: url },
          }),
        )
        const call = async (name: string, args: Record<string, unknown> = {}) => {
          const reply = await client.callTool({ name: 'studio_' + name, arguments: args })
          const parts = reply.content as { type: string; text: string; data: string }[]
          assert.ok(!reply.isError, parts[0].text)
          return { parts, ...JSON.parse(parts[0].text) }
        }
        assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
          'studio_code',
          'studio_draft',
          'studio_inspect',
          'studio_library',
          'studio_offer',
          'studio_reference',
          'studio_render',
          'studio_run',
          'studio_variants',
        ])
        const info = await call('inspect', { guide: true })
        await assert.rejects(connectStudio(url, code))
        assert.ok(info.guide)
        const operations = await call('reference', { query: 'synth' })
        assert.deepEqual(operations.operations, ['score.synth'])
        assert.ok(JSON.stringify(await call('reference', { operation: 'score.synth' })).includes('harmonics'))
        assert.ok((await call('library', { kind: 'visual', query: 'helix' })).total)
        assert.ok(
          (await call('library', { kind: 'all', query: 'Twill' })).items.some(
            (x: any) => x.kind === 'visual' && x.id === 'twill',
          ),
        )
        assert.equal(
          (await call('library', { kind: 'font', query: 'Bodoni' })).items[0].id,
          'Bodoni Moda Variable',
        )
        const scoped = await call('library', { kind: 'project' })
        assert.ok(!JSON.stringify(scoped).includes('data:'))
        if (kind === 'studio') assert.ok(scoped.items.some((x: any) => x.track === 1))
        assert.ok((await call('library', { kind: 'audioLoop', query: 'Arovane' })).items[0].credit)
        if (kind === 'photo') {
          const schema = await call('reference', { operation: 'add' })
          assert.ok(JSON.stringify(schema).includes('contours'))
        }
        if (kind === 'video') {
          const page = await call('inspect', { page: { firstItem: 2 } })
          assert.equal(page.outline.items[0].number, 2)
          assert.equal(page.revision, info.revision)
        }
        const actions =
          kind === 'studio'
            ? [
                { instrument: 'piano', name: 'Test agent', notes: [[65, 0, 1, 0.8]] },
                { editNotes: [{ number: 1, pitch: 68 }] },
                {
                  synth: {
                    name: 'Starlight',
                    a: { harmonics: [1, 0.24, 0.1] },
                    routes: [['Velocity', 'Cutoff', 0.2]],
                  },
                },
              ]
            : [
                {
                  op: 'add',
                  type: 'path',
                  props: {
                    closed: true,
                    w: 200,
                    h: 200,
                    path: [
                      { x: 0, y: 200 },
                      { x: 100, y: 0 },
                      { x: 200, y: 200 },
                    ],
                  },
                },
                { op: 'repeat', copies: 2, rotate: 30, dx: 50, fade: 0.7, delay: 0 },
                { op: 'add', type: kind === 'board' ? 'note' : 'text', props: { text: 'Agent note' } },
              ]
        let draft = await call('draft', { revision: info.revision, actions })
        if (kind === 'studio') {
          assert.equal(draft.outline.synth.name, 'Starlight')
          assert.equal(draft.outline.notes[0][0], 68)
          draft = await call('draft', {
            state: 'draft',
            revision: draft.revision,
            actions: [{ repeat: 1, transpose: -2 }],
          })
          assert.equal(draft.outline.notes[0][0], 66)
          draft = await call('draft', {
            state: 'draft',
            revision: draft.revision,
            actions: [
              {
                track: draft.outline.selectedTrack,
                addClip: true,
                bar: 9,
                bars: 1,
                notes: [
                  [74, 0, 1],
                  [72, 1, 1],
                ],
              },
            ],
          })
          const paged = await call('inspect', { state: 'draft', page: { firstNote: 2, firstClip: 3 } })
          assert.equal(paged.outline.notes[0][0], 72)
          assert.equal(paged.outline.selectedClip, 3)
          const hits = await call('library', { kind: 'sample', query: 'Fluid Standard open' })
          assert.match(hits.items[0].name, /Open hi-hat/i)
          draft = await call('draft', {
            state: 'draft',
            revision: draft.revision,
            actions: [
              { instrument: 'drums', notes: [[46, 0, 1]] },
              { kit: 'Fluid Room' },
              { pad: 46, sampleId: hits.items[0].id },
              { pad: 46, settings: { tune: 3, pan: 0.25 } },
              { chain: 'hyperpop', track: 0 },
              { effect: 'diode' },
              { effect: 'rotary' },
              { slot: 2, to: 1, wet: 0.3 },
              { slot: 2, bypass: true },
            ],
          })
          assert.equal(draft.outline.pads.find((x: any) => x[0] === 46)[1], hits.items[0].name)
          assert.equal(draft.outline.pads.find((x: any) => x[0] === 46)[3].tune, 3)
          assert.ok(draft.outline.masterInserts.length > 1)
          assert.equal(draft.outline.inserts[0].mix, 0.3)
          assert.equal(draft.outline.inserts[1].bypass, true)
          const loop = (await call('library', { kind: 'audioLoop', query: 'Arovane' })).items[0]
          const trackCount = draft.outline.tracks.length
          draft = await call('draft', {
            state: 'draft',
            revision: draft.revision,
            actions: [{ audioLoop: loop.id, bar: 1 }],
          })
          assert.equal(draft.outline.tracks.length, trackCount + 1)
          assert.equal(draft.outline.tracks.at(-1).instrument, 'audio')
          assert.equal(draft.outline.tracks.at(-1).clips[0][1], 0)
          draft = await call('draft', {
            state: 'draft',
            revision: draft.revision,
            actions: [
              {
                ride: 'volume',
                from: 0,
                to: 3,
                points: [
                  [1, 0.85],
                  [2, 0.7],
                ],
              },
            ],
          })
          const inspected = await call('inspect', { state: 'draft', page: { firstPoint: 2 } })
          assert.deepEqual(inspected.outline.rides[0].points[0], [1, 0.85])
        }
        const saved = await call('variants', { action: 'save', name: 'Mix A', revision: draft.revision })
        assert.deepEqual(saved.variants, ['Mix A'])
        const changed = await call('draft', {
          state: 'draft',
          revision: draft.revision,
          actions:
            kind === 'studio' ? [{ chain: 'hyperpop', track: 1 }] : [{ op: 'background', color: '#254CAC' }],
        })
        draft = await call('variants', { action: 'restore', name: 'Mix A', revision: changed.revision })
        assert.notEqual(changed.revision, draft.revision)
        assert.deepEqual(
          (await call('variants', { action: 'drop', name: 'Mix A', revision: draft.revision })).variants,
          [],
        )
        const { parts } = await call('render', {
          state: 'draft',
          at: 0,
          isolate:
            kind === 'studio'
              ? draft.outline.selectedTrack
              : kind === 'video'
                ? undefined
                : draft.outline.selection[0],
        })
        if (kind !== 'studio') assert.ok(parts.find((i: any) => i.type === 'image').data.startsWith('/9j'))
        if (kind !== 'board') {
          const wav = Buffer.from(parts.find((i: any) => i.type === 'audio').data, 'base64')
          assert.ok(parts.some((p) => p.text?.includes('dBFS')))
          assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
          assert.ok(wav.subarray(128).some((n) => n > 30 && n < 200))
        }
        assert.ok((await call('offer', { revision: draft.revision, answer: 'Review this draft' })).offered)
      } finally {
        await client.close()
      }
    }
    await click('Apply changes')
    if (kind === 'studio') await page.locator('.track-name').filter({ hasText: 'Test agent' }).waitFor()
    else await page.locator('dialog[open]').waitFor({ state: 'detached' })
    console.log('PASS', kind)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
