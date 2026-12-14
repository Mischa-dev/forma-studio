import { WebSocket, WebSocketServer } from 'ws'
import { randomBytes } from 'node:crypto'
import { grants, identity } from './home'
import { digest } from './grants'
import type { IncomingMessage } from 'node:http'

// A room is an ephemeral pipe between one opted-in tab and one client.
// Neither side can address another project through this channel.
export const bridge = new WebSocketServer({ noServer: true, maxPayload: 5_000_000 })
const waiting = new Map<string, (other: WebSocket) => void>()
export function attachBridge(ws: WebSocket, req: IncomingMessage) {
  if (!req.headers.origin) {
    const timeout = setTimeout(() => ws.terminate(), 8000)
    ws.once('message', (data) => {
      clearTimeout(timeout)
      const code = data instanceof Buffer && data.length <= 68 ? data.toString() : ''
      const pair = /^fg1_[0-9a-f]{64}$/.test(code)
        ? waiting.get('saved:' + digest(code))
        : /^[0-9a-f]{64}$/.test(code)
          ? waiting.get(code)
          : undefined
      if (pair) pair(ws)
      else ws.close(4003)
    })
    return
  }
  const owner = identity(req)
  if (!owner) return ws.close(4003)
  if (ws.protocol === 'forma-saved-v1') {
    const timeout = setTimeout(() => ws.terminate(), 8000)
    ws.once('message', (data) => {
      clearTimeout(timeout)
      if (
        !grants ||
        !(data instanceof Buffer) ||
        data.length > 512 ||
        ws.readyState !== 1 ||
        identity(req) !== owner
      )
        return ws.close(4003)
      try {
        pipe(ws, req, owner, JSON.parse(data.toString()))
      } catch {
        ws.close(4003)
      }
    })
  } else pipe(ws, req, owner)
}

function pipe(ws: WebSocket, req: IncomingMessage, owner: string, request?: unknown) {
  const saved = request === undefined ? undefined : grants?.listen(owner, request, end)
  if (request !== undefined && !saved) return ws.close(4003)
  const code = saved?.key ?? randomBytes(32).toString('hex')
  const allowed = () => identity(req) === owner && (!saved || saved.current())
  let peer: WebSocket | undefined
  let ended = false
  function end() {
    if (ended) return
    ended = true
    waiting.delete(code)
    saved?.release()
    ws.close()
    peer?.close()
    clearInterval(heartbeat)
    clearTimeout(ttl)
  }
  function forward(to: WebSocket | undefined, raw: Buffer, limit: number) {
    if (!to || to.readyState !== 1 || !allowed() || raw.length > limit || to.bufferedAmount > 5000000)
      return end()
    if (saved && to === ws) {
      try {
        const msg = JSON.parse(raw.toString())
        if (
          !['inspect', 'draft', 'offer', 'variants', 'library'].includes(msg.op) ||
          'code' in msg ||
          'listening' in msg ||
          'paired' in msg
        ) {
          peer?.send(JSON.stringify({ error: 'Saved connections allow metadata and drafts only.' }))
          return
        }
      } catch {
        return end()
      }
    }
    to.send(raw.toString())
  }
  const ttl = setTimeout(end, Math.min(15 * 60 * 1000, saved?.remaining ?? Infinity))
  const heartbeat = setInterval(() => {
    if (!allowed()) return end()
    ws.ping()
    peer?.ping()
  }, 20000)
  ws.on('error', end)
    .on('close', end)
    .on('message', (raw) => forward(peer, raw as Buffer, 4800000))
  waiting.set(code, (agent) => {
    waiting.delete(code)
    peer = agent
    if (!allowed() || ws.readyState !== 1) return end()
    agent.on('close', end).on('message', (raw) => forward(ws, raw as Buffer, 192000))
    ws.send(JSON.stringify({ paired: true }))
    agent.send(JSON.stringify({ paired: true }))
  })
  ws.send(JSON.stringify(saved ? { listening: true } : { code }))
}
