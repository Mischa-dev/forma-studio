import { useSyncExternalStore } from 'react'
import { helperPort } from './wire'

// The page's connection to Forma Plugins, the small app that can open the
// plugins on this computer. The app asks the person before it answers a site.
export type Listed = { id: string; name: string; maker: string; format: string }
export type HelperState = {
  /** `away` means the app isn't running here, or the browser won't let us reach it. */
  status: 'off' | 'connecting' | 'asking' | 'ready' | 'refused' | 'busy' | 'away'
  searching: boolean
  plugins: Listed[]
}
type Reply =
  | { type: 'hello' }
  | { type: 'asking' }
  | { type: 'refused'; reason: string }
  | { type: 'list'; searching: boolean; plugins: Listed[] }
  | { type: 'opened'; ticket: number; port: number; token: string }
  | { type: 'failed'; ticket: number; reason: string }
type Opened = { port: number; token: string }

const remembered = 'forma-plugins'
class Helper {
  private state: HelperState = { status: 'off', searching: false, plugins: [] }
  private listeners = new Set<() => void>()
  private socket?: WebSocket
  private tickets = new Map<number, { done(v: Opened): void; fail(e: Error): void }>()
  private serial = 0
  private retry = 0
  private wait = 2000

  readonly get = () => this.state
  readonly watch = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private set(next: Partial<HelperState>) {
    this.state = { ...this.state, ...next }
    this.listeners.forEach((fn) => fn())
  }
  /** Whether this browser has connected before, so asking again is no surprise. */
  known() {
    try {
      return localStorage.getItem(remembered) === '1'
    } catch {
      return false
    }
  }
  /** Reconnect without being asked, but only where it has worked before. */
  resume() {
    if (this.known() && (this.state.status === 'off' || this.state.status === 'away')) this.connect()
  }
  connect() {
    if (this.socket) return
    clearTimeout(this.retry)
    this.set({ status: 'connecting' })
    let socket: WebSocket
    try {
      socket = new WebSocket('ws://127.0.0.1:' + helperPort)
    } catch {
      this.set({ status: 'away' })
      return
    }
    this.socket = socket
    socket.onmessage = ({ data }) => this.hear(JSON.parse(String(data)) as Reply)
    socket.onclose = () => {
      this.socket = undefined
      for (const { fail } of this.tickets.values()) fail(Error('Forma Plugins closed.'))
      this.tickets.clear()
      const { status } = this.state
      if (status !== 'refused' && status !== 'busy') this.set({ status: 'away' })
      if (this.known() && this.state.status === 'away') {
        // It may only be restarting. Look again, less and less often.
        this.retry = window.setTimeout(() => this.connect(), this.wait)
        this.wait = Math.min(60000, this.wait * 2)
      }
    }
  }
  private hear(m: Reply) {
    if (m.type === 'asking') this.set({ status: 'asking' })
    else if (m.type === 'refused') {
      this.set({ status: m.reason === 'busy' ? 'busy' : 'refused' })
      this.forget()
    } else if (m.type === 'hello') {
      this.wait = 2000
      try {
        localStorage.setItem(remembered, '1')
      } catch {
        // Private windows only have to connect again next time.
      }
      this.set({ status: 'ready' })
    } else if (m.type === 'list') this.set({ plugins: m.plugins, searching: m.searching })
    else if (m.type === 'opened' || m.type === 'failed') {
      const ticket = this.tickets.get(m.ticket)
      this.tickets.delete(m.ticket)
      if (m.type === 'opened') ticket?.done(m)
      else ticket?.fail(Error(m.reason))
    }
  }
  private forget() {
    try {
      localStorage.removeItem(remembered)
    } catch {
      // Nothing was stored.
    }
  }
  rescan() {
    if (this.state.status !== 'ready') return
    this.set({ searching: true, plugins: [] })
    this.socket?.send(JSON.stringify({ type: 'rescan' }))
  }
  has(id: string) {
    return this.state.plugins.some((p) => p.id === id)
  }
  /** Start one plugin in a process of its own, and learn where to reach it. */
  open(id: string) {
    return new Promise<Opened>((done, fail) => {
      if (this.state.status !== 'ready' || !this.socket) {
        fail(Error('away'))
        return
      }
      const ticket = ++this.serial
      this.tickets.set(ticket, { done, fail })
      this.socket.send(JSON.stringify({ type: 'open', id, ticket }))
    })
  }
}
export const helper = new Helper()
export const useHelper = () => useSyncExternalStore(helper.watch, helper.get)

/** Why this browser can't reach the app at all, if that's so. */
export function unreachable() {
  const secure = location.protocol === 'https:'
  const safari = /^((?!chrome|chromium|android|crios|fxios).)*safari/i.test(navigator.userAgent)
  if (secure && safari)
    return 'Safari doesn’t let websites reach apps on your computer. Open Forma in Chrome or Edge.'
  if (/android|iphone|ipad/i.test(navigator.userAgent)) return 'Plugins need a computer.'
}
