import test from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { assemble, code, tools } from '../server/coder'
import { nodeFiles } from '../server/codeFiles'
import { partial } from '../src/code/ask'
import { readThrough } from '../src/code/check'
import { CodeSession, type Host } from '../src/code/session'
import { unfence } from '../src/code/text'
import type { Work } from '../src/code'
import { blank } from '../src/music'
import type { Project } from '../src/model'
import { blank as blankDoc, type Doc } from '../src/suite/model'

async function* list(events: object[]) {
  yield* events
}
const start = (index: number, content_block: object) => ({ type: 'content_block_start', index, content_block })
const delta = (index: number, d: object) => ({ type: 'content_block_delta', index, delta: d })
const stop = (index: number) => ({ type: 'content_block_stop', index })
const end = (stop_reason: string) => ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 9 } })
const call = (index: number, id: string, json: string[]) => [
  start(index, { type: 'tool_use', id, name: 'write_code', input: {} }),
  ...json.map((partial_json) => delta(index, { type: 'input_json_delta', partial_json })),
  stop(index),
]

test('a streamed reply is put back together exactly', async () => {
  const shown: string[] = []
  const reply = await assemble(
    list([
      { type: 'message_start', message: { usage: { input_tokens: 5 } } },
      start(0, { type: 'thinking', thinking: '', signature: '' }),
      delta(0, { type: 'thinking_delta', thinking: 'Planning' }),
      delta(0, { type: 'signature_delta', signature: 'abc' }),
      stop(0),
      ...call(1, 'a', ['{"code":"re', 'ct()"}']),
      end('tool_use'),
    ]),
    (kind, v) => shown.push(kind + ':' + v),
  )
  assert.deepEqual(reply.content, [
    { type: 'thinking', thinking: 'Planning', signature: 'abc' },
    { type: 'tool_use', id: 'a', name: 'write_code', input: { code: 'rect()' } },
  ])
  assert.deepEqual(shown, ['note:Planning', 'tool:write_code', 'code:{"code":"re', 'code:ct()"}'])
  assert.deepEqual(reply.usage, { input_tokens: 5, output_tokens: 9 })
})
test('broken, cut off and taken-over replies never pass as whole ones', async () => {
  const quiet = () => {}
  const bad = await assemble(list([...call(0, 'a', ['{"code":"re']), end('tool_use')]), quiet)
  assert.deepEqual(bad.content[0].input, { INVALID_JSON: '{"code":"re' })
  await assert.rejects(assemble(list(call(0, 'a', ['{}'])), quiet), /cut off/)
  await assert.rejects(assemble(list([{ type: 'error', error: { type: 'overloaded_error' } }]), quiet), /busy/)
  const other = await assemble(
    list([start(0, { type: 'thinking', thinking: '', signature: 'x' }), stop(0), ...call(1, 'a', ['{}']), start(2, { type: 'fallback' }), stop(2), ...call(3, 'b', ['{}']), end('tool_use')]),
    quiet,
  )
  assert.deepEqual(other.content.map((b) => b.id || b.type), ['fallback', 'b'])
})

test('the server adds the guide, tools and key, and passes the reply on', async (t) => {
  const env = { ANTHROPIC_API_KEY: 'mock-only', FORMA_DAILY_LIMIT: '2', ANTHROPIC_MODELS: undefined, ANTHROPIC_BASE_URL: undefined }
  const old = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]))
  const put = (values: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(values)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
  put(env)
  t.after(() => put(old))
  const sent: any[] = []
  t.mock.method(globalThis, 'fetch', async (url: unknown, req: RequestInit) => {
    sent.push({ url, headers: req.headers, body: JSON.parse(String(req.body)) })
    const events = [...call(0, 'a', ['{"code":"x"}']), end('tool_use')]
    return new Response(events.map((e) => 'event: x\ndata: ' + JSON.stringify(e) + '\n\n').join(''))
  })
  const ask = async (extra: object = {}) => {
    const res = Object.assign(new PassThrough(), { writeHead() {} })
    let out = ''
    res.on('data', (d) => (out += d))
    await code('coder-user', { model: 'Anthropic / claude-opus-5-6', kind: 'photo', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }], ...extra }, res as any)
    return out.trim().split('\n').map((l) => JSON.parse(l))
  }
  const rows = await ask()
  assert.deepEqual(rows.at(-1).done, { content: [{ type: 'tool_use', id: 'a', name: 'write_code', input: { code: 'x' } }], stop: 'tool_use' })
  const { url, headers, body } = sent[0]
  assert.equal(url, 'https://api.anthropic.com/v1/messages')
  assert.equal(headers['x-api-key'], 'mock-only')
  assert.equal(body.stream, true)
  assert.match(body.system[0].text, /Forma code: Photo/)
  assert.ok(!JSON.stringify(rows).includes('mock-only'))
  assert.match((await ask({ model: 'Anthropic / other' })).at(-1).error, /can’t be sent/)
  assert.match((await ask({ messages: [] })).at(-1).error, /can’t be sent/)
  assert.equal(sent.length, 1)
  await ask()
  assert.match((await ask()).at(-1).error, /limit/)
  assert.equal(sent.length, 2)
})
test('each workspace gets the tools that suit it', () => {
  const names = (k: Parameters<typeof tools>[0]) => tools(k).map((t) => t.name)
  assert.ok(names('studio').includes('listen') && !names('studio').includes('look'))
  for (const k of ['photo', 'video', 'board'] as const) assert.ok(names(k).includes('look') && !names(k).includes('listen'))
})

test('code can be shown while it is still arriving', () => {
  const whole = JSON.stringify({ code: 'text("Hé", "a\\nb")\n// “ok” \u0001' })
  for (let i = 0; i <= whole.length; i++) assert.ok('text("Hé", "a\\nb")\n// “ok” \u0001'.startsWith(partial(whole.slice(0, i))))
  assert.equal(partial(whole), 'text("Hé", "a\\nb")\n// “ok” \u0001')
})
test('an answer pasted from a chat loses its wrapping', () => {
  assert.equal(unfence('Here you go:\n```js\nrect()\n```\nEnjoy!').trim(), 'rect()')
  assert.equal(unfence('rect()\n'), 'rect()\n')
})

function hosting(start: Work) {
  let p = start
  const host: Host = {
    current: () => p,
    editable: () => true,
    files: nodeFiles,
    add() {},
    commit: (r) => ((p = r.project), true),
    tell() {},
  }
  return { host, get: () => p, set: (v: Work) => (p = v) }
}
test('a draft is only kept against the project as it is now', async () => {
  const at = hosting(blankDoc('photo'))
  const s = new CodeSession(at.host)
  s.open('new')
  s.write("const n = knob('Count', 2, { min: 1, max: 9, step: 1 })\nrange(n).forEach((i) => rect('Card ' + i, { x: 200 + i * 90 }))")
  const before = at.get()
  assert.ok(await s.run())
  assert.equal(at.get(), before, 'running must not change the project')
  // Someone renames the project while the draft waits.
  at.set({ ...(before as Doc), name: 'Renamed' })
  assert.ok(await s.keep())
  const doc = at.get() as Doc
  assert.equal(doc.name, 'Renamed')
  assert.equal(doc.items.filter((i) => i.name?.startsWith('Card')).length, 2)
  s.turnKnob('Count', 4)
  assert.ok(await s.run())
  assert.ok(await s.keep())
  assert.equal((at.get() as Doc).items.filter((i) => i.name?.startsWith('Card')).length, 4)
  s.remove(s.place)
  assert.equal(at.get().scripts, undefined)
  assert.equal((at.get() as Doc).items.filter((i) => i.name?.startsWith('Card')).length, 4)
  s.write('nope(')
  assert.equal(await s.run(), undefined)
  assert.equal(s.trouble.length, 1)
})
test('a song is read back in words, and a wrong sound gets a hint', async () => {
  const at = hosting(blank())
  const s = new CodeSession(at.host)
  s.open('new')
  s.write("song({ bpm: 90, key: 'C minor' })\ntrack('Bass', { sound: 'Fingered Bass' }, [clip('Line', 0, mini('c2 eb2 g2 c3'))])")
  assert.ok(await s.run(), JSON.stringify(s.trouble))
  assert.ok(await s.keep())
  assert.match(readThrough(at.get() as Project), /Bass/)
  s.write("track('Bass', { sound: 'Fingred Bass' }, [])")
  assert.equal(await s.run(), undefined)
  assert.match(s.trouble[0].message, /fingered bass/i)
})
