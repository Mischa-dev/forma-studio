import type { Project } from './model'
import { applyDelta, projectDelta, type Delta } from './delta'
import { decodePacket, encodePacket } from './syncPacket'

export function roomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
export const validRoom = (room: string) => typeof room === 'string' && /^[a-f0-9]{32}$/.test(room)

interface Callbacks {
  onProject: (p: Project) => void
  onPeers: (names: string[]) => void
  onStatus: (status: string) => void
  onNote: (trackId: string, pitch: number, velocity: number) => void
  onTransport?: (playing: boolean, beat: number, loop: boolean, elapsedSeconds: number) => void
}
interface Options {
  folder?: number
  url?: string
  WebSocket?: typeof WebSocket
}
interface Waiter {
  resolve: () => void
  reject: (err: Error) => void
}

type Change = { id: string; delta: Delta; waiters: Waiter[] }

// The server orders edits. Keep at most one unacknowledged change in transit
// and coalesce quick slider moves locally. Rebase both on incoming peer edits.
export function connect(
  room: string,
  name: string,
  initial: Project | null,
  callbacks: Callbacks,
  options: Options = {},
) {
  if (!validRoom(room)) throw new Error('Invalid room')
  const Socket = options.WebSocket ?? globalThis.WebSocket
  const url = new URL('/api/session', options.url ?? location.href)
  url.protocol = /^(https|wss):$/.test(url.protocol) ? 'wss:' : 'ws:'
  let socket: WebSocket
  let stopped = false
  let live = false
  let retry = 400
  let timer: ReturnType<typeof setTimeout> | undefined
  let committed = initial
  let inFlight: Change | undefined
  let queued: Delta | undefined
  let waiting: Waiter[] = []
  let liveNotes = false
  const sentNotes = new Map<string, [string, number]>()
  const activeNotes = new Map<string, [string, number, Set<string>]>()

  function write(data: object) {
    if (socket.readyState !== 1) return
    try {
      socket.send(encodePacket(data))
    } catch {
      close('Sync error')
      callbacks.onPeers([])
      callbacks.onStatus('Sync error')
    }
  }
  function flush() {
    if (!live || inFlight) return
    if (!queued) {
      for (const waiter of waiting) waiter.resolve()
    } else {
      inFlight = { id: roomId(), delta: queued, waiters: waiting }
      write({ type: 'edit', id: inFlight.id, delta: inFlight.delta })
      queued = undefined
    }
    waiting = []
  }
  function rebase() {
    if (committed) callbacks.onProject(applyDelta(applyDelta(committed, inFlight?.delta), queued))
  }
  function acknowledge() {
    if (!inFlight) return
    for (const waiter of inFlight.waiters) waiter.resolve()
    inFlight = undefined
  }
  function releaseNotes() {
    for (const [trackId, pitch] of activeNotes.values()) callbacks.onNote(trackId, pitch, 0)
    activeNotes.clear()
    sentNotes.clear()
  }
  function close(reason = 'Disconnected') {
    if (stopped) return
    stopped = true
    live = false
    clearTimeout(timer)
    socket.close()
    releaseNotes()
    for (const waiter of [...waiting, ...(inFlight?.waiters ?? [])]) waiter.reject(new Error(reason))
  }

  function open() {
    socket = new Socket(url.href)
    socket.onopen = () => {
      if (!stopped) write({ type: 'join', room, name, create: !!committed, pending: inFlight?.id })
    }
    socket.onmessage = ({ data }) => {
      if (stopped) return
      const packet = decodePacket(String(data))
      switch (packet.type) {
        case 'seed':
          if (committed) write({ type: 'seed', project: committed, folder: options.folder })
          break
        case 'ready':
          committed = packet.project
          if (packet.acknowledged) acknowledge()
          live = true
          retry = 400
          if (inFlight) write({ type: 'edit', id: inFlight.id, delta: inFlight.delta })
          rebase()
          flush()
          if (!stopped) callbacks.onStatus('Live')
          break
        case 'peers':
          callbacks.onPeers(packet.names)
          break
        case 'transport':
          callbacks.onTransport?.(packet.playing, packet.beat, packet.loop, packet.elapsedSeconds)
          break
        case 'edit':
          if (committed) {
            committed = applyDelta(committed, packet.delta)
            rebase()
          }
          break
        case 'ack':
          if (committed && inFlight && packet.id === inFlight.id) {
            committed = applyDelta(committed, inFlight.delta)
            acknowledge()
            flush()
          }
          break
        case 'note': {
          if (!liveNotes) break
          const { trackId, pitch, velocity, player = '' } = packet
          const key = trackId + ':' + pitch
          // A unison voice lasts until its last participating peer lets go.
          const owners = activeNotes.get(key)?.[2] ?? new Set<string>()
          if (velocity > 0) {
            owners.add(player)
            if (owners.size > 1) break
            activeNotes.set(key, [trackId, pitch, owners])
          } else {
            if (!owners.delete(player) || owners.size) break
            activeNotes.delete(key)
          }
          callbacks.onNote(trackId, pitch, velocity)
          break
        }
      }
    }
    socket.onerror = () => {} // The close event handles reconnects, including failed handshakes.
    socket.onclose = (event) => {
      if (stopped) return
      live = false
      releaseNotes()
      callbacks.onPeers([])
      if (event.code >= 4000 || event.code === 1009) {
        const status =
          event.code === 4003
            ? 'Access ended'
            : event.code === 4004
              ? 'Room not found'
              : event.code === 4008
                ? 'Room full'
                : 'Sync error'
        close(status)
        callbacks.onStatus(status)
        return
      }
      callbacks.onStatus('Reconnecting')
      timer = setTimeout(open, retry)
      retry = Math.min(8000, retry * 2)
    }
  }
  callbacks.onStatus('Connecting')
  open()

  return {
    send(project: Project) {
      const done = new Promise<void>((resolve, reject) => {
        if (stopped || !committed) {
          reject(new Error('No active room'))
          return
        }
        queued = projectDelta(applyDelta(committed, inFlight?.delta), project)
        waiting.push({ resolve, reject })
        flush()
      })
      // UI users observe onStatus, while the MCP client awaits this promise.
      void done.catch(() => {})
      return done
    },
    note(trackId: string, pitch: number, velocity: number) {
      if (!live || !liveNotes) return
      const key = trackId + ':' + pitch
      if (velocity) sentNotes.set(key, [trackId, pitch])
      else if (!sentNotes.delete(key)) return
      write({ type: 'note', trackId, pitch, velocity })
    },
    setLiveNotes(enabled: boolean) {
      liveNotes = enabled
      if (enabled) return
      for (const [trackId, pitch] of sentNotes.values())
        write({ type: 'note', trackId, pitch, velocity: 0 })
      releaseNotes()
    },
    transport(playing: boolean, beat: number, loop: boolean) {
      if (live) write({ type: 'transport', playing, beat, loop })
    },
    close: () => close(),
  }
}
