import { bridge, attachBridge } from './bridge'
import { watch, reviewWatchers } from './visual'
import { identity, restore, save, canOpen, exists, visualID, onAccessChange } from './home'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { applyDelta, projectDelta } from '../src/delta'
import { validRoom } from '../src/sync'
import { decodePacket, encodePacket } from '../src/syncPacket'
import { validateProject } from '../src/validate'
import type { Project } from '../src/model'

interface Room {
  project: Project
  peers: Map<WebSocket, string>
  seen: Set<string>
  expiry?: NodeJS.Timeout
}

const MAX_BYTES = 48 * 1024 * 1024
const EXPIRY = 30 * 60 * 1000

function checkProject(input: unknown, previous?: Project) {
  const project = validateProject(input, undefined, previous)
  // Cap serialized metadata separately so repeated inserts cannot grow a
  // room without bound. Don't stringify recordings for every control change.
  const metadata = JSON.stringify(project, (key, value) => (key === 'audio' ? undefined : value))
  if (Buffer.byteLength(metadata) > 15 * 1024 * 1024) throw new Error('Room too large')
  return project
}

function send(ws: WebSocket, message: string) {
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > MAX_BYTES) return ws.terminate()
  ws.send(message)
}

function publish(room: Room, except: WebSocket, message: object) {
  const json = encodePacket(message)
  for (const ws of room.peers.keys()) if (ws !== except) send(ws, json)
}

function presence(room: Room) {
  for (const ws of room.peers.keys()) {
    const names = [...room.peers].filter(([peer]) => peer !== ws).map(([, name]) => name)
    send(ws, JSON.stringify({ type: 'peers', names }))
  }
}

// Keep room IDs in WebSocket messages instead of URLs and server access logs.
export function attachRooms(server: Server) {
  const rooms = new Map<string, Room>()
  const identities = new WeakMap<WebSocket, () => string>()
  onAccessChange(() => {
    reviewWatchers()
    for (const [id, room] of rooms)
      for (const ws of room.peers.keys())
        if (!canOpen(id, identities.get(ws)?.() || '')) ws.close(4003, 'Access ended')
  })
  const updates = new WebSocketServer({ noServer: true, maxPayload: 128 })
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES })
  // Measure both network legs with one monotonic clock on this server.
  // Keep timing per connection, never the playback state of the room.
  const pingSent = new Map<WebSocket, number>()
  const latency = new WeakMap<WebSocket, number>()
  function ping(ws: WebSocket) {
    pingSent.set(ws, performance.now())
    ws.ping()
  }
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const sent = pingSent.get(ws)
      if (sent === undefined) ping(ws)
      else if (performance.now() - sent >= 24000) ws.terminate()
    }
  }, 25000)
  heartbeat.unref()

  server.on('upgrade', (req, socket, head) => {
    if (req.url === '/api/agent') {
      const origin = req.headers.origin
      if (
        bridge.clients.size >= 64 ||
        (origin &&
          (!identity(req) ||
            ![
              process.env.PUBLIC_ORIGIN,
              'https://' + req.headers.host,
              'http://' + req.headers.host,
            ].includes(origin)))
      )
        return socket.destroy()
      return bridge.handleUpgrade(req, socket, head, (ws) => {
        ws.on('error', () => ws.terminate())
        attachBridge(ws, req)
      })
    }
    if (req.url !== '/api/session' && req.url !== '/api/updates') {
      if (req.headers['sec-websocket-protocol'] !== 'vite-hmr') socket.destroy()
      return
    }
    if (!identity(req)) return socket.destroy()
    const origin = req.headers.origin
    if (
      origin &&
      origin !== process.env.PUBLIC_ORIGIN &&
      origin !== 'https://' + req.headers.host &&
      origin !== 'http://' + req.headers.host
    ) {
      socket.destroy()
      return
    }
    if (req.url === '/api/updates') {
      if (!process.env.FORMA_DATA || updates.clients.size >= 64) return socket.destroy()
      return updates.handleUpgrade(req, socket, head, (ws) =>
        watch(
          ws,
          () => identity(req),
          (id, user) => visualID(id) && canOpen(id, user),
        ),
      )
    }
    if (wss.clients.size >= 64) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  server.once('close', () => {
    clearInterval(heartbeat)
    for (const room of rooms.values()) clearTimeout(room.expiry)
    updates.close()
    wss.close()
  })

  wss.on('connection', (ws, req) => {
    identities.set(ws, () => identity(req))
    if (process.env.FORMA_DATA) {
      const check = setInterval(() => {
        if (!identity(req)) ws.close(4001, 'Sign in again')
      }, 15000)
      ws.on('close', () => clearInterval(check))
    }
    let id = ''
    let name = ''
    let pending = ''
    let room: Room | undefined
    let budget = 500
    let last = Date.now()
    const player = randomUUID()
    const held = new Map<string, { trackId: string; pitch: number }>()
    const timeout = setTimeout(() => ws.close(4001, 'Join timed out'), 30000)
    ws.on('pong', () => {
      const sent = pingSent.get(ws)
      if (sent === undefined) return
      pingSent.delete(ws)
      latency.set(ws, Math.min(0.5, (performance.now() - sent) / 2000))
    })
    ping(ws)
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(timeout)
      pingSent.delete(ws)
      if (!room || !room.peers.delete(ws)) return
      for (const note of held.values()) publish(room, ws, { type: 'note', player, ...note, velocity: 0 })
      presence(room)
      if (!room.peers.size) {
        room.expiry = setTimeout(() => rooms.delete(id), EXPIRY)
        room.expiry.unref()
      }
    })

    ws.on('message', (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      try {
        const now = Date.now()
        budget = Math.min(500, budget + (now - last) * 0.25) - 1
        last = now
        if (binary || budget < 0) throw new Error()
        const msg = decodePacket(data.toString())
        if (!identity(req)) return ws.close(4001, 'Sign in again')
        if (!room) {
          if (!id && msg.type === 'join' && validRoom(msg.room) && typeof msg.name === 'string') {
            id = msg.room
            name = process.env.FORMA_DATA ? identity(req) : msg.name.trim().slice(0, 40) || 'Musician'
            if (visualID(id) || (exists(id) && !canOpen(id, name))) return ws.close(4003, 'Unavailable')
            pending = msg.pending
            if (!rooms.has(id)) {
              if (rooms.size >= 16) {
                const idle = [...rooms].find(([, r]) => !r.peers.size)
                if (!idle || !process.env.FORMA_DATA) return ws.close(4008, 'Server full')
                clearTimeout(idle[1].expiry)
                rooms.delete(idle[0])
              }
              const existing = restore(id)
              if (existing)
                rooms.set(id, { project: checkProject(existing), peers: new Map(), seen: new Set() })
            }
            if (!rooms.has(id)) {
              if (msg.create !== true) return ws.close(4004, 'Room not found')
              return send(ws, JSON.stringify({ type: 'seed' }))
            }
          } else if (id && msg.type === 'seed') {
            if (!rooms.has(id)) {
              if (rooms.size >= 16) return ws.close(4008, 'Server full')
              const project = checkProject(msg.project)
              save(id, project, name, undefined, msg.folder)
              rooms.set(id, { project, peers: new Map(), seen: new Set() })
            }
          } else throw new Error()
          if (!canOpen(id, name)) return ws.close(4003, 'Unavailable')
          room = rooms.get(id)!
          if (room.peers.size >= 8) return ws.close(4008, 'Room full')
          clearTimeout(timeout)
          clearTimeout(room.expiry)
          room.peers.set(ws, name)
          send(
            ws,
            encodePacket({ type: 'ready', project: room.project, acknowledged: room.seen.has(pending) }),
          )
          presence(room)
          return
        }
        if (msg.type === 'transport') {
          const { playing, beat, loop } = msg
          if (
            typeof playing !== 'boolean' ||
            typeof loop !== 'boolean' ||
            !Number.isFinite(beat) ||
            beat < 0 ||
            beat > 65536
          )
            return
          for (const peer of room.peers.keys()) {
            if (peer === ws) continue
            const elapsedSeconds = playing ? (latency.get(ws) ?? 0) + (latency.get(peer) ?? 0) : 0
            send(peer, JSON.stringify({ type: 'transport', playing, beat, loop, elapsedSeconds }))
          }
        } else if (msg.type === 'note') {
          const { trackId, pitch, velocity } = msg
          if (
            !Number.isInteger(pitch) ||
            pitch < 0 ||
            pitch > 127 ||
            typeof velocity !== 'number' ||
            velocity < 0 ||
            velocity > 1 ||
            typeof trackId !== 'string' ||
            trackId.length > 128
          )
            throw new Error()
          const key = trackId + ':' + pitch
          if (!velocity) held.delete(key)
          else {
            if (held.size >= 128 || !room.project.tracks.some((track) => track.id === trackId)) return
            held.set(key, { trackId, pitch })
          }
          publish(room, ws, { type: 'note', player, trackId, pitch, velocity })
        } else if (msg.type === 'edit' && validRoom(msg.id)) {
          if (!room.seen.has(msg.id)) {
            // Validate the entire merged result and only forward canonical fields.
            const next = checkProject(applyDelta(room.project, msg.delta), room.project)
            const delta = projectDelta(room.project, next)
            if (delta) {
              save(id, next, name, delta)
              room.project = next
              publish(room, ws, { type: 'edit', delta })
            }
            if (room.seen.size >= 1024) room.seen.delete(room.seen.values().next().value!)
            room.seen.add(msg.id)
          }
          send(ws, JSON.stringify({ type: 'ack', id: msg.id }))
        } else throw new Error()
      } catch {
        ws.close(4000, 'Invalid session data or project limit exceeded')
      }
    })
  })
  return wss
}
