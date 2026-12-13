import { WebSocket, WebSocketServer } from 'ws'
import { randomBytes } from 'node:crypto'
import { identity } from './home'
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
      const pair = data instanceof Buffer && data.length === 64 ? waiting.get(data.toString()) : undefined
      if (pair) pair(ws)
      else ws.close(4003)
    })
    return
  }
  const owner = identity(req)
  if (!owner) return ws.close(4003)
  const code = randomBytes(32).toString('hex')
  let peer: WebSocket | undefined
  function end() {
    waiting.delete(code)
    ws.close()
    peer?.close()
    clearInterval(heartbeat)
    clearTimeout(ttl)
  }
  function forward(to: WebSocket | undefined, raw: Buffer, limit: number) {
    if (
      !to ||
      to.readyState !== 1 ||
      identity(req) !== owner ||
      raw.length > limit ||
      to.bufferedAmount > 5000000
    )
      return end()
    to.send(raw.toString())
  }
  const ttl = setTimeout(end, 15 * 60 * 1000)
  const heartbeat = setInterval(() => {
    if (identity(req) !== owner) return end()
    ws.ping()
    peer?.ping()
  }, 20000)
  ws.on('error', end)
    .on('close', end)
    .on('message', (raw) => forward(peer, raw as Buffer, 4800000))
  waiting.set(code, (agent) => {
    waiting.delete(code)
    peer = agent
    agent.on('close', end).on('message', (raw) => forward(ws, raw as Buffer, 192000))
    ws.send(JSON.stringify({ paired: true }))
    agent.send(JSON.stringify({ paired: true }))
  })
  ws.send(JSON.stringify({ code }))
}
