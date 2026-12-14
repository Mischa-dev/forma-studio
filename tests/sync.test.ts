import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms'
import { connect, roomId } from '../src/sync'
import type { Project } from '../src/model'
import { applyDelta, projectDelta } from '../src/delta'
import { decodePacket, encodePacket } from '../src/syncPacket'
import { validateProject } from '../src/validate'
import { makeFx } from '../src/fx'

const initial: Project = {
  name: 'Shared',
  bpm: 140,
  beats: 4,
  master: 0.6,
  key: 'C major',
  loopStart: 0,
  loopEnd: 16,
  tracks: [
    {
      id: 'abc',
      name: 'My track',
      color: '#f8ffa1',
      instrument: 'lead',
      volume: 0.7,
      pan: 0,
      mute: false,
      solo: false,
      wave: 'sine',
      attack: 0.05,
      decay: 0.3,
      sustain: 0.4,
      release: 0.9,
      cutoff: 8000,
      resonance: 0.2,
      detune: 0,
      delay: 0.3,
      drive: 0,
      reverb: 0.2,
      clips: [
        {
          id: 'chord',
          name: 'Chord',
          start: 0,
          duration: 4,
          notes: [
            { id: 'a', start: 0, duration: 1, pitch: 60, velocity: 0.8 },
            { id: 'b', start: 0, duration: 1, pitch: 64, velocity: 0.8 },
          ],
        },
        { id: 'clip', name: 'Sample', start: 4, duration: 4, notes: [], audio: 'data:audio/wav;base64,AAAA' },
      ],
    },
  ],
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (predicate()) return
    await sleep(10)
  }
  assert.fail('Timed out waiting for room')
}

async function fixture(t: TestContext) {
  const server = createServer()
  const wss = attachRooms(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  const room = roomId()
  const clients: ReturnType<typeof connect>[] = []
  t.after(() => {
    for (const client of clients) client.close()
    for (const socket of wss.clients) socket.terminate()
    server.close()
  })
  function join(name: string, seed: Project | null = null, id = room) {
    const state = {
      project: initial,
      messages: 0,
      peers: [] as string[],
      status: '',
      notes: [] as [string, number, number][],
      players: [] as string[],
      transport: [] as [boolean, number, boolean, number][],
    }
    const client = connect(
      id,
      name,
      seed,
      {
        onProject(p) {
          state.project = p
          state.messages++
        },
        onPeers(names) {
          state.peers = names
        },
        onNote(track, pitch, velocity, player) {
          state.notes.push([track, pitch, velocity])
          state.players.push(player)
        },
        onTransport(...cue) {
          state.transport.push(cue)
        },
        onStatus(status) {
          state.status = status
        },
      },
      { url, WebSocket: WebSocket as unknown as typeof globalThis.WebSocket },
    )
    clients.push(client)
    return { state, ...client }
  }
  const host = join('Host', initial)
  await until(() => host.state.status === 'Live')
  return { host, join, wss }
}

test('patches avoid resending unchanged audio and respect list order and removals', () => {
  const next = structuredClone(initial)
  next.tracks[0].clips.reverse()
  next.tracks[0].clips[0].start = 9
  next.tracks[0].clips[1].notes.splice(0, 1)
  next.tracks[0].pan = 0.3
  const delta = projectDelta(initial, next)!
  assert(!JSON.stringify(delta).includes('base64'))
  assert.deepEqual(applyDelta(initial, delta), next)
  assert.deepEqual(applyDelta(next, delta), next)
  const other = structuredClone(initial)
  other.tracks[0].clips[0].notes[0].pitch++
  assert.deepEqual(applyDelta(next, projectDelta(initial, other)), next)
})

test('a validated fader change leaves nested sampler audio and controls out of the delta', () => {
  const song = structuredClone(initial)
  song.tracks[0].sampler = {
    name: 'Hit',
    offset: 0,
    length: 0.5,
    peaks: [0.3, 0.9],
    audio: 'data:audio/wav;base64,AAAA',
  }
  song.tracks[0].mapping = {
    mode: 'one-shot',
    from: 0,
    to: 1,
    cuts: [],
    reverse: false,
    root: 60,
  }
  song.tracks[0].fx = [makeFx('filter')]
  const change = validateProject(song)
  assert.equal(projectDelta(song, change), undefined)
  change.tracks[0].volume = 0.5
  const delta = projectDelta(song, change)
  assert.deepEqual(delta, { update: [['abc', { fields: { volume: 0.5 } }]] })
  assert.deepEqual(applyDelta(song, delta), change)
  change.tracks[0].sampler!.audio = 'data:audio/wav;base64,BBBB'
  assert.deepEqual(applyDelta(song, projectDelta(song, change)), change)
})

test('concurrent marker and effect inserts survive later edits to individual knobs', async (t) => {
  const { host, join } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  const left = structuredClone(initial)
  const right = structuredClone(initial)
  left.markers = [{ id: 'intro', beat: 0, color: '#fee900', name: 'Intro' }]
  right.markers = [{ id: 'verse', beat: 4, color: '#afa833', name: 'Verse' }]
  left.fx = [makeFx('eq')]
  right.fx = [makeFx('compressor')]
  left.tracks[0].fx = [makeFx('filter')]
  right.tracks[0].fx = [makeFx('tilt')]
  await Promise.all([host.send(left), guest.send(right)])
  await until(() => host.state.messages === 2 && guest.state.messages === 2)
  const combined = host.state.project
  assert.deepEqual(combined, guest.state.project)
  assert.equal(combined.fx!.length, 2)
  assert.equal(combined.markers!.length, 2)
  assert.equal(combined.tracks[0].fx!.length, 2)
  const first = structuredClone(combined)
  const second = structuredClone(combined)
  first.fx!.find((f) => f.type === 'eq')!.params.freq = 840
  second.fx!.find((f) => f.type === 'eq')!.params.gain = 6
  first.tracks[0].fx!.find((f) => f.type === 'filter')!.params.high = 5500
  second.tracks[0].fx!.find((f) => f.type === 'filter')!.params.low = 220
  first.markers![0].name = 'Hook'
  second.markers![0].beat = 7
  await Promise.all([host.send(first), guest.send(second)])
  await until(() => host.state.messages === 3 && guest.state.messages === 3)
  const observer = join('Observer')
  await until(() => observer.state.status === 'Live')
  const final = observer.state.project
  assert.deepEqual(host.state.project, final)
  assert.deepEqual(guest.state.project, final)
  assert.equal(final.markers![0].name, 'Hook')
  assert.equal(final.markers![0].beat, 7)
  const master = final.fx!.find((f) => f.type === 'eq')!
  assert.equal(master.params.freq, 840)
  assert.equal(master.params.gain, 6)
  const filter = final.tracks[0].fx!.find((f) => f.type === 'filter')!
  assert.equal(filter.params.low, 220)
  assert.equal(filter.params.high, 5500)
  // Undoing the first person's additions leaves the other inserts in place.
  const undo = projectDelta(left, initial)
  assert.deepEqual(applyDelta(left, undo), initial)
  assert.deepEqual(applyDelta(combined, undo), right)
})

test('shared snapshots send repeated takes once and restore every clip', async (t) => {
  const next = structuredClone(initial)
  const track = next.tracks[0]
  const recording = track.clips[1].audio!
  track.clips.push({ ...track.clips[1], id: 'repeat', start: 8, duration: 2 })
  const packet = encodePacket({ type: 'ready', project: next })
  assert.equal(packet.split(recording).length, 2)
  assert.deepEqual(decodePacket(packet).project, next)
  assert.deepEqual(validateProject(next, recording.length), next)
  assert.throws(() => decodePacket('{"audio":"sample:0"}'), /Missing recording/)
  const { host, join } = await fixture(t)
  await host.send(next)
  const guest = join('Listener')
  await until(() => guest.state.status === 'Live')
  assert.deepEqual(guest.state.project, next)
})

test('only existing rooms accept guests, and held notes stop upon disconnect', async (t) => {
  const { host, join } = await fixture(t)
  const unknown = join('Unknown', null, roomId())
  const guest = join('Guest')
  await until(() => unknown.state.status === 'Room not found' && host.state.peers.length === 1)
  assert.deepEqual(guest.state.project, initial)
  assert.equal(guest.state.messages, 1)
  assert.deepEqual(host.state.peers, ['Guest'])
  assert.deepEqual(guest.state.peers, ['Host'])
  guest.setLiveNotes(true)
  host.setLiveNotes(true)
  guest.note('abc', 66, 0.7)
  await until(() => host.state.notes.length === 1)
  guest.close()
  await until(() => host.state.notes.length === 2 && host.state.peers.length === 0)
  assert.deepEqual(host.state.notes, [
    ['abc', 66, 0.7],
    ['abc', 66, 0],
  ])
  assert.deepEqual(guest.state.notes, [])
})

test('concurrent note edits and a fast slider sweep converge without echoes', async (t) => {
  const { host, join } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  const left = structuredClone(host.state.project)
  const right = structuredClone(guest.state.project)
  left.tracks[0].clips[0].notes[0].pitch = 61
  right.tracks[0].clips[0].notes[1].pitch = 65
  const changes = [host.send(left), guest.send(right)]
  for (let i = 1; i <= 100; i++) changes.push(host.send({ ...left, master: i / 100 }))
  await Promise.all(changes)
  await until(() => host.state.messages === 2 && guest.state.messages === 3)
  assert.equal(guest.state.project.master, 1)
  assert.equal(host.state.project.tracks[0].clips[0].notes[1].pitch, 65)
  assert.equal(guest.state.project.tracks[0].clips[0].notes[0].pitch, 61)
  const observer = join('Observer')
  await until(() => observer.state.status === 'Live')
  assert.deepEqual(guest.state.project, observer.state.project)
})

test('playback cues reach other peers once and never become room state', async (t) => {
  const { host, join } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  host.transport(true, -1, true)
  host.transport(true, 8.75, true)
  await until(() => guest.state.transport.length === 1)
  const [playing, beat, loop, elapsed] = guest.state.transport[0]
  assert.deepEqual([playing, beat, loop], [true, 8.75, true])
  assert(elapsed >= 0 && elapsed <= 1)
  assert.deepEqual(host.state.transport, [])
  const late = join('Late arrival')
  await until(() => late.state.status === 'Live')
  guest.transport(false, 10, false)
  await until(() => late.state.transport.length === 1 && host.state.transport.length === 1)
  assert.deepEqual(late.state.transport, [[false, 10, false, 0]])
  assert.deepEqual(host.state.transport, late.state.transport)
  assert.equal(guest.state.transport.length, 1)
  assert.equal(guest.state.messages, 1)
})

test('reconnect preserves disconnected changes and merges concurrent guest edits', async (t) => {
  const { host, join, wss } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  const [socket] = wss.clients
  socket.terminate()
  await until(() => host.state.status === 'Reconnecting')
  await Promise.all([
    host.send({ ...initial, bpm: 180 }),
    guest.send({ ...initial, name: 'After disconnect' }),
  ])
  await until(() => host.state.status === 'Live' && guest.state.project.bpm === 180)
  assert.equal(host.state.project.name, 'After disconnect')
  assert.equal(guest.state.project.name, 'After disconnect')
})

test('invalid changes are rejected without replacing the shared project', async (t) => {
  const { host, join } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  await assert.rejects(guest.send({ ...guest.state.project, bpm: 0 }), /Sync error/)
  const next = join('New guest')
  await until(() => next.state.status === 'Live')
  assert.deepEqual(next.state.project, initial)
  assert.equal(host.state.messages, 1)
})

test('live notes need both players to opt in and release in both directions on opt-out', async (t) => {
  const { host, join } = await fixture(t)
  const guest = join('Guest')
  await until(() => guest.state.status === 'Live')
  host.setLiveNotes(true)
  guest.note('abc', 61, 1)
  host.note('abc', 62, 1)
  // A transport packet is ordered after the notes on the same connection.
  host.transport(true, 1, false)
  guest.transport(true, 1, false)
  await until(() => host.state.transport.length === 1 && guest.state.transport.length === 1)
  assert.deepEqual(host.state.notes, [])
  assert.deepEqual(guest.state.notes, [])
  guest.setLiveNotes(true)
  guest.note('abc', 63, 1)
  host.note('abc', 63, 1)
  await until(() => host.state.notes.length === 1 && guest.state.notes.length === 1)
  guest.setLiveNotes(false)
  await until(() => host.state.notes.length === 2)
  for (const player of [guest, host]) assert.deepEqual(player.state.notes, [['abc', 63, 1], ['abc', 63, 0]])
})

test('one peer leaving a unison does not cut the remaining player off', async (t) => {
  const { host, join } = await fixture(t)
  const a = join('A'), b = join('B')
  await until(() => host.state.peers.length === 2)
  for (const client of [host, a, b]) client.setLiveNotes(true)
  a.note('abc', 60, 1)
  await until(() => host.state.notes.length === 1)
  b.note('abc', 60, 1)
  await until(() => a.state.notes.length === 1)
  a.setLiveNotes(false)
  await until(() => b.state.notes.length === 2)
  await until(() => host.state.notes.length === 3)
  assert.deepEqual(host.state.notes.map((n) => n[2]), [1, 1, 0])
  const [first, second] = host.state.players
  assert.notEqual(first, second)
  assert.equal(host.state.players[2], first)
  b.close()
  await until(() => host.state.notes.length === 4)
  assert.deepEqual(host.state.notes[3], ['abc', 60, 0])
  assert.equal(host.state.players[3], second)
})
