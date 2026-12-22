import { Feed, type Mark, type Timed } from './feed'

// Carries sound between the plugins and the audio thread, away from the page,
// so drawing never holds it up. Each plugin has its own connection.
export type Order =
  | { open: string; port: number; token: string; rate: number; settings?: string; sound: MessagePort }
  | { to: string; events: Timed[]; at: number }
  | { to: string; marks: Mark[] }
  | { to: string; cut: true }
  | { to: string; withdraw: number }
  | { to: string; settings: string }
  | { to: string; window: boolean }
  | { to: string; close: true }
export type News = { from: string } & (
  | { ready: { name: string; latency: number } }
  | { failed: string }
  | { ended: true }
  | { settings: string }
  | { window: boolean }
  | { loud: true }
)
const say = (news: News) => postMessage(news)

class Line {
  private socket: WebSocket
  private feed: Feed
  private ready = false
  private frame = 0
  private seen = performance.now()
  private told = 0
  constructor(
    readonly id: string,
    { port, token, rate, settings, sound }: Extract<Order, { open: string }>,
  ) {
    const socket = (this.socket = new WebSocket('ws://127.0.0.1:' + port + '/' + token))
    socket.binaryType = 'arraybuffer'
    this.feed = new Feed(
      rate,
      (data) => socket.readyState === WebSocket.OPEN && socket.send(data),
      (piece) => sound.postMessage(piece, [piece.left.buffer]),
      () => {
        if (performance.now() - this.told < 300) return
        this.told = performance.now()
        say({ from: id, loud: true })
      },
    )
    sound.onmessage = ({ data }: MessageEvent<number>) => {
      this.frame = data
      this.seen = performance.now()
      if (this.ready) this.feed.tick(data)
    }
    this.sound = sound
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', rate, settings: settings ?? '' }))
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data !== 'string') this.feed.receive(data, this.now())
      else this.hear(JSON.parse(data))
    }
    socket.onclose = () => {
      if (lines.get(id) !== this) return
      this.close()
      say({ from: id, ended: true })
    }
  }
  private sound: MessagePort
  // The audio thread reports its clock now and then. Fill in the time since.
  private now() {
    return this.frame + Math.min(0.1, (performance.now() - this.seen) / 1000) * this.feed.rate
  }
  private hear(m: { type: string } & Record<string, unknown>) {
    const from = this.id
    if (m.type === 'ready') {
      this.ready = true
      this.feed.latency = Number(m.latency) || 0
      say({ from, ready: { name: String(m.name), latency: this.feed.latency } })
    } else if (m.type === 'failed') say({ from, failed: String(m.reason ?? '') })
    else if (m.type === 'settings') say({ from, settings: String(m.settings) })
    else if (m.type === 'window') {
      this.feed.awake = !!m.open
      say({ from, window: !!m.open })
    }
  }
  private send(message: object) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }
  obey(order: Order) {
    if ('events' in order) this.feed.add(order.events, this.now())
    else if ('marks' in order) this.feed.mark(order.marks, this.now())
    else if ('cut' in order) {
      this.sound.postMessage(null)
      if (this.ready) this.feed.cut(this.now())
    } else if ('withdraw' in order) this.feed.withdraw(order.withdraw, this.now())
    else if ('settings' in order) this.send({ type: 'settings', settings: order.settings })
    else if ('window' in order) this.send({ type: 'window', open: order.window })
    else if ('close' in order) this.close()
  }
  close() {
    lines.delete(this.id)
    this.socket.close()
    this.sound.postMessage(null)
    this.sound.close()
  }
}
const lines = new Map<string, Line>()
onmessage = ({ data }: MessageEvent<Order>) => {
  if ('open' in data) lines.set(data.open, new Line(data.open, data))
  else lines.get(data.to)?.obey(data)
}
