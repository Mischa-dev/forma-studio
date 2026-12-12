import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms'
import { demo } from '../src/music'
import { connect, roomId } from '../src/sync'

test(
  'MCP joins an existing room and writes acknowledged MIDI, mix and pitch changes',
  { timeout: 20000 },
  async (t) => {
    const server = createServer()
    attachRooms(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert.ok(addr && typeof addr === 'object')
    const url = 'http://127.0.0.1:' + addr.port
    const room = roomId()
    const p = demo()
    const connected = Promise.withResolvers<void>()
    const host = connect(
      room,
      'Host',
      p,
      {
        onProject() {
          connected.resolve()
        },
        onPeers() {},
        onStatus() {},
        onNote() {},
      },
      { url, WebSocket: WebSocket as unknown as typeof globalThis.WebSocket },
    )
    const client = new Client({ name: 'forma-tests', version: '1' })
    t.after(async () => {
      await client.close()
      host.close()
      server.close()
    })
    await connected.promise
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'server/mcp.ts'],
        env: { FORMA_ROOM: room, FORMA_URL: url },
      }),
    )
    const tools = await client.listTools()
    assert.equal(tools.tools.length, 9)
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const info = await client.callTool({ name, arguments: args })
      const value = (info.content as { text: string }[])[0].text
      assert.ok(!info.isError, value)
      return JSON.parse(value)
    }
    const snapshot = await call('project_overview')
    const first = snapshot.tracks[0]
    assert.equal(first.id, p.tracks[0].id)
    const target = { trackId: first.id, clipId: first.clips[0].id }
    await call('studio_command', { ...target, prompt: 'transpose down 2 semitones' })
    assert.equal((await call('clip_notes', target)).notes[0].pitch, 71)
    const added = await call('write_midi', {
      instrument: 'piano',
      name: 'Test',
      start: 0,
      duration: 2,
      notes: [{ start: 0, duration: 1, pitch: 60, velocity: 0.8 }],
    })
    assert.equal((await call('clip_notes', added)).notes[0].pitch, 60)
    await call('mix_track', { trackId: added.trackId, delay: 0.4 })
    assert.equal((await call('project_overview', { trackId: added.trackId })).tracks[0].delay, 0.4)
    const violin = (await call('search_library', { kind: 'instrument', query: 'violin' })).items[0]
    await call('load_sound', { trackId: added.trackId, kind: 'instrument', soundId: violin.id })
    assert.equal((await call('project_overview', { trackId: added.trackId })).tracks[0].programName, 'Violin')
    const loop = (await call('search_library', { kind: 'loop', query: 'hyperpop bass' })).items[0]
    const inserted = await call('load_sound', { kind: 'loop', soundId: loop.id, start: 16 })
    assert.ok((await call('clip_notes', inserted.selection)).count > 0)
    const vocal = snapshot.tracks[1]
    const tuned = await call('tune_audio', {
      trackId: vocal.id,
      clipId: vocal.clips[0].id,
      mode: 'hard',
      root: 4,
      scale: 'minor',
    })
    assert.equal(tuned.speed, 0)
    assert.equal(tuned.root, 4)
    const master = await call('edit_effects', {
      target: 'master',
      action: 'insert',
      type: 'limiter',
      params: { ceiling: -2 },
    })
    const result = await call('edit_effects', { target: 'master', action: 'bypass', id: master.fx[0].id })
    assert.equal(result.fx[0].bypass, true)
    const checked = await call('project_overview')
    assert.equal(checked.fx[0].params.ceiling, -2)
    assert.equal(checked.tracks[1].clips[0].tuning.root, 4)
  },
)
