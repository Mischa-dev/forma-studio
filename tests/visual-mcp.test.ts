import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, docSchema, nano } from '../src/suite/model'
import { work } from '../src/board/planner/work'
import { localPlan } from '../src/suite/assist/local'
import { planChanges } from '../src/suite/assist/actions'
import { atValue } from '../src/video/animation/curves'

test('MCP previews a project locally, keeps artwork and refuses stale previews and overwrites', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'forma-mcp-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = join(dir, 'example.forma.zip'),
    output = join(dir, 'out.forma.zip')
  const id = nano(),
    doc = blank('board')
  const media = strToU8('unshared media bytes')
  doc.sources = [
    { id, name: 'art.png', mime: 'image/png', width: 400, height: 300, bytes: media.length, duration: 0 },
  ]
  doc.items = [
    item('tasks', 'Release', { text: 'Private task\nCut video' }),
    item('image', 'Photo', { source: id }),
  ]
  const file = () => zipSync({ 'project.json': strToU8(JSON.stringify(doc)), ['media/' + id]: media })
  await writeFile(input, file())
  const client = new Client({ name: 'visual-client', version: '1' })
  t.after(() => client.close())
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: process.env.MCP_BUNDLE ? [process.env.MCP_BUNDLE] : ['--import', 'tsx', 'server/mcp.ts'],
      env: { FORMA_VISUAL_INPUT: input, FORMA_VISUAL_OUTPUT: output },
    }),
  )
  assert.ok((await client.listTools()).tools.find((t) => t.name === 'visual_preview'))
  const call = async (name: string, args: Record<string, unknown> = {}, fail = false) => {
    const result = await client.callTool({ name, arguments: args })
    const text = (result.content as { text: string }[])[0].text
    assert.equal(!!result.isError, fail, text)
    assert.ok(
      !text.includes(dir) &&
        !text.includes('Private task') &&
        !text.includes(id) &&
        !text.includes('unshared media bytes'),
    )
    if (!fail) return JSON.parse(text)
  }
  assert.equal((await call('visual_outline')).outline.count, 2)
  const draft = () =>
    call('visual_preview', { selection: [1], prompt: 'Assign task 2 to Sam due 2030-02-21' })
  const first = await draft()
  assert.ok(first.preview)
  doc.name = 'Newer copy'
  const latest = file()
  await writeFile(input, latest)
  await call('visual_save_copy', { preview: first.preview }, true)
  const next = await draft()
  await call('visual_save_copy', { preview: next.preview })
  const result = unzipSync(await readFile(output))
  const task = work(docSchema.parse(JSON.parse(strFromU8(result['project.json']))))[1]
  assert.equal(task.owner, 'Sam')
  assert.equal(task.due, '2030-02-21')
  assert.deepEqual(result['media/' + id], media)
  assert.ok((await readFile(input)).equals(latest))
  const duplicate = await call('visual_preview', { actions: [{ op: 'duplicate', target: 1 }] })
  await call('visual_save_copy', { preview: duplicate.preview }, true)
  await writeFile(input, zipSync({ 'project.json': strToU8('Private task') }))
  await call('visual_outline', {}, true)
})
test('Assistant can shape an animation without changing other channel values', () => {
  const doc = blank('video')
  const i = item('text', 'Hello', {
    lane: doc.lanes[0].id,
    duration: 2,
    keys: [0, 2].map((at) => ({
      at,
      id: nano(),
      ease: 'linear',
      values: { scale: 1 + at, opacity: at / 2 },
    })),
  })
  doc.items = [i]
  const plan = localPlan(doc, [i.id], 0, 'Use Snap easing for scale')
  const clip = planChanges(doc, [i.id], 0, plan).doc.items[0]
  assert.ok(atValue(clip, 'scale', 0.5) > 2)
  assert.equal(atValue(clip, 'opacity', 0.5), 0.25)
})
