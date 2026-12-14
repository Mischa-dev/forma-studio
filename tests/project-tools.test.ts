import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../server/models'
import { projectTools } from '../server/projectTools'
import { remaining } from '../server/usage'
import { contextFor } from '../src/suite/assist/protocol'
import { blank, item } from '../src/suite/model'
const doc = blank('photo', 320, 180)
const shape = item('shape', 'Untrusted text in project data')
doc.items = [shape]
const workspace = contextFor(doc, [shape.id], 0)
const inspect = { id: 'a', name: 'studio_inspect', input: {} }
const reference = { id: 'b', name: 'studio_reference', input: { operation: 'move' } }
const draft = {
  id: 'c',
  name: 'studio_draft',
  input: { answer: 'Move the subject', actions: [{ op: 'move', target: 1, x: 10 }] },
}
const result = (...calls: unknown[]) => ({ content: calls.map((v: any) => ({ type: 'tool_use', ...v })) })

test('Only approved read results can reach a typed draft; parallel, repeat, media and invalid calls stop', () => {
  const turn = (toolHistory: unknown[]) =>
    projectTools({ toolHistory, prompt: 'move' }, workspace, true, 'Coordinates are')
  const a = turn([])
  const b = turn([inspect])
  const short = projectTools({ toolHistory: [], turnsLeft: 2 }, workspace, true, 'Coordinates are')
  assert.ok('error' in short.result(result(reference)))
  for (const invalid of [
    result(draft),
    result(inspect, reference),
    result({ ...inspect, name: 'studio_offer' }),
    result({ ...inspect, input: { extra: 1 } }),
  ])
    assert.ok('error' in a.result(invalid))
  for (const invalid of [
    result({ ...inspect, id: 'd' }),
    result({ ...draft, input: { answer: 'Bad', actions: [{ op: 'wrong' }] } }),
    result({ ...draft, id: inspect.id }),
    result({ ...draft, input: { ...draft.input, actions: Array(25).fill(draft.input.actions[0]) } }),
  ])
    assert.ok('error' in b.result(invalid))
  assert.throws(() => turn([inspect, reference, inspect]))
  assert.throws(() => turn([inspect, inspect]))
  assert.throws(() => turn([draft]))
  assert.throws(() => projectTools({ toolHistory: [], media: [{}] }, workspace, true, ''))
  assert.throws(() =>
    projectTools({ toolHistory: [], song: { name: 'a'.repeat(96001) } }, undefined, true, ''),
  )
  const music = projectTools(
    { toolHistory: [inspect], song: { bpm: 128 } },
    undefined,
    true,
    'Each action is',
  )
  assert.ok('error' in music.result(result(draft)))
  const mix = { answer: 'Lower the drum track.', actions: [{ track: 1, mix: { volume: 0.7 } }] }
  assert.deepEqual(music.result(result({ ...draft, input: mix })), { ...mix, terminal: 'studio_draft' })
})
test('Anthropic reads the exact outline and operation schema as data. Each turn reserves once.', async (t) => {
  const settings = { ANTHROPIC_API_KEY: 'mock-only', ANTHROPIC_MODELS: 'test-tools', FORMA_DAILY_LIMIT: '3' }
  for (const [k, v] of Object.entries(settings)) {
    const old = process.env[k]
    process.env[k] = v
    t.after(() => {
      if (old === undefined) delete process.env[k]
      else process.env[k] = old
    })
  }
  const calls: any[] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, req: RequestInit) => {
    const body = JSON.parse(String(req.body))
    assert.equal(body.max_tokens, 512)
    assert.equal(body.tool_choice.disable_parallel_tool_use, true)
    assert.ok(!JSON.stringify(body).includes('mock-only'))
    calls.push(body)
    return Response.json(result([inspect, reference, draft][calls.length - 1]))
  })
  const ask = (...toolHistory: unknown[]) =>
    generate('test-tool-user', {
      model: 'Anthropic / test-tools',
      maxTokens: 512,
      prompt: 'Move item one',
      workspace,
      toolHistory,
    })
  assert.deepEqual(await ask(), { tool: inspect })
  assert.deepEqual(await ask(inspect), { tool: reference })
  assert.deepEqual(await ask(inspect, reference), { ...draft.input, terminal: 'studio_draft' })
  assert.equal(remaining('test-tool-user').remaining, 0)
  assert.match(((await ask()) as { error: string }).error, /limit/i)
  assert.equal(calls.length, 3)
  assert.ok(!JSON.stringify(calls[0]).includes(shape.name))
  const read = calls[1].messages.at(-1).content[0]
  assert.equal(read.type, 'tool_result')
  assert.equal(read.tool_use_id, 'a')
  assert.equal(JSON.parse(read.content).data.items[0].name, shape.name)
  assert.equal(JSON.parse(calls[2].messages.at(-1).content[0].content).data.properties.op.const, 'move')
})
