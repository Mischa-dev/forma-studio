import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { ask } from '../src/assistant'
import { demo } from '../src/music'
import { handleAssistant } from '../server/ollama'

test('optional model route is opt-in, sends a summary only and interprets supported edits', async (t) => {
  const server = createServer(handleAssistant)
  const saved = process.env.FORMA_OLLAMA_MODEL
  delete process.env.FORMA_OLLAMA_MODEL
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'http://127.0.0.1:' + addr.port
  const real = globalThis.fetch
  const windowValue = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  t.after(() => {
    server.close()
    if (saved) process.env.FORMA_OLLAMA_MODEL = saved
    else delete process.env.FORMA_OLLAMA_MODEL
    if (windowValue) Object.defineProperty(globalThis, 'window', windowValue)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  let hits = 0
  let payload = ''
  t.mock.method(globalThis, 'fetch', async (address: string, options: RequestInit) => {
    if (address === '/api/assistant') return real(url + address, options)
    assert.equal(address, 'http://127.0.0.1:11434/api/chat')
    hits++
    payload = String(options.body)
    return Response.json({
      message: { content: JSON.stringify({ answer: '', commands: ['set delay to 35%'] }) },
    })
  })
  const p = demo()
  const selection = { trackId: p.tracks[0].id, clipId: p.tracks[0].clips[0].id }
  const disabled = await ask('/ai surprise me', p, selection, 0)
  assert.equal(disabled.project, undefined)
  assert.equal(hits, 0)
  process.env.FORMA_OLLAMA_MODEL = 'test-model'
  const local = await ask('add a hyperpop beat', p, selection, 0)
  assert.equal(local.source, 'Local')
  assert.equal(hits, 0)
  const translated = await ask('/ai surprise me', p, selection, 0)
  assert.equal(hits, 1)
  assert.equal(translated.source, 'Ollama')
  assert.equal(translated.project?.tracks[0].delay, 0.35)
  assert.ok(payload.includes('surprise me'))
  assert.ok(payload.includes('Glass Hook'))
  assert.ok(!payload.includes(selection.clipId))
  assert.ok(!payload.includes('/loops/'))
  assert.ok(!payload.includes('velocity'))
})
