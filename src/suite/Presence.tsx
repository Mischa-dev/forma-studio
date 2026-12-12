import { useSyncExternalStore } from 'react'
import { MousePointer2, LocateFixed } from 'lucide-react'
import { type Point, round, timecode } from './model'
import { type View, toScreen } from './geometry'
import type { WorkProps } from './workbench'
import type { Session } from './session'

export type Peer = { slot: string; name: string; point?: Point | null; time?: number | null }
const colors = ['#7be5e0', '#ffa980', '#ff8ecd', '#a3ef86', '#beaeff']
const color = (peer: Peer) => colors[parseInt(peer.slot.slice(-2), 16) % colors.length]
export class Presence {
  private peers: Peer[] = []
  private listeners = new Set<() => void>()
  private next = 0
  private timer = 0
  private point?: Point
  private time?: number
  enabled = true
  constructor(private send: (data: string) => void) {}
  snapshot = () => this.peers
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private update(list: Peer[]) {
    this.peers = list
    for (const fn of this.listeners) fn()
  }
  set(list: Peer[]) {
    const joined = list.some((row) => !this.peers.some((x) => x.slot === row.slot))
    this.update(list.map((row) => ({ ...this.peers.find((x) => x.slot === row.slot), ...row })))
    if (joined && this.enabled) this.schedule()
  }
  receive(data: Peer) {
    if (!this.enabled) return
    this.update(
      this.peers.map((p) => (p.slot === data.slot ? { ...p, point: data.point, time: data.time } : p)),
    )
  }
  toggle = () => {
    this.enabled = !this.enabled
    this.update(this.peers.map((p) => ({ ...p, time: null, point: null })))
    this.schedule()
  }
  private schedule() {
    if (this.timer || !this.peers.length) return
    this.timer = window.setTimeout(
      () => {
        this.timer = 0
        this.next = performance.now() + 80
        if (!this.peers.length) return
        const pt = this.point
        this.send(
          this.enabled
            ? JSON.stringify({
                x: pt && round(pt.x, 1),
                y: pt && round(pt.y, 1),
                at: this.time === undefined ? undefined : round(this.time, 3),
              })
            : '{}',
        )
      },
      Math.max(0, this.next - performance.now()),
    )
  }
  pointer(p?: Point) {
    this.point = p ? { x: p.x, y: p.y } : undefined
    if (this.enabled) this.schedule()
  }
  frame(t: number) {
    this.time = t
    if (this.enabled) this.schedule()
  }
  close() {
    clearTimeout(this.timer)
    this.timer = 0
    this.update([])
  }
}
const usePeers = (s: Session) => useSyncExternalStore(s.presence.subscribe, s.presence.snapshot)
export function PeerTools({ w }: WorkProps) {
  const { s } = w
  const peers = usePeers(s)
  return (
    <>
      {peers.map((peer) => (
        <div className="s-connection" key={peer.slot}>
          <i style={{ background: color(peer) }} />
          {peer.name}
          {peer.time != null && <small>{timecode(peer.time, w.d.fps)}</small>}
          {(peer.point || peer.time != null) && w.tools?.locate && (
            <button
              className="s-chip"
              onClick={() => {
                w.tools?.locate?.(peer)
                w.close()
              }}
            >
              <LocateFixed size={13} /> Go to
            </button>
          )}
        </div>
      ))}
      <label className="s-peer-option">
        <input type="checkbox" checked={s.presence.enabled} onChange={s.presence.toggle} />
        Share live pointers{w.d.kind === 'video' ? ' and playhead' : ''} in this session
      </label>
    </>
  )
}
export function PeerCursors({ s, view }: { s: Session; view: View }) {
  const peers = usePeers(s)
  return (
    <>
      {peers.map((peer) => {
        if (!peer.point) return null
        const { x, y } = toScreen(view, peer.point)
        return (
          <div
            aria-hidden
            className="s-remote-pointer"
            key={peer.slot}
            style={{ left: x, top: y, color: color(peer) }}
          >
            <MousePointer2 size={20} fill="currentColor" stroke="#08090bec" strokeWidth={1.3} />
            <span style={{ background: color(peer) }}>{peer.name}</span>
          </div>
        )
      })}
    </>
  )
}
export function PeerHeads({ s, scale, header }: { s: Session; scale: number; header: number }) {
  const peers = usePeers(s)
  return (
    <>
      {peers.map(
        (peer) =>
          peer.time != null && (
            <div
              key={peer.slot}
              aria-hidden
              className="s-remote-head"
              style={{ left: header + peer.time * scale, borderColor: color(peer) }}
            >
              <b style={{ background: color(peer) }}>{peer.name}</b>
            </div>
          ),
      )}
    </>
  )
}
