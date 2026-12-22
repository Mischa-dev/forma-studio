import { createServer, type IncomingMessage } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { helperPort } from '../../src/plugins/wire'

// Stands in for the Forma Plugins app where it can't be built. It has one
// instrument, which plays a tone 100 frames after it's asked, as it declares.
// The app itself is tested in helper/tests.
export const latency = 100
export const tone = { id: 'vst3:1:Test Tone', name: 'Test Tone', maker: 'Forma Tests', format: 'VST3' }
type Heard = { frame: number; bytes: number[]; beat: number; bpm: number; playing: boolean }

export class Tone {
  frame = 0
  heard: Heard[] = []
  private note = 0
  private phase = 0
  private line = new Float32Array(latency)
  answer(data: ArrayBuffer) {
    const view = new DataView(data),
      u32 = (at: number) => view.getUint32(at, true)
    const frames = u32(8),
      flags = u32(12),
      events = u32(40)
    if (flags & 2) {
      this.note = 0
      this.line.fill(0)
    }
    const reply = new ArrayBuffer(16 + frames * 8),
      out = new Float32Array(reply, 16)
    let next = 0,
      loud = 0
    for (let i = 0; i < frames; i++) {
      for (; next < events && u32(48 + next * 8) <= i; next++) {
        const bytes = [52, 53, 54].map((n) => view.getUint8(n + next * 8))
        const bpm = view.getFloat64(16, true)
        this.heard.push({
          frame: this.frame + i,
          bytes,
          bpm,
          beat: view.getFloat64(24, true) + ((i / 48000) * bpm) / 60,
          playing: !!(flags & 1),
        })
        if (bytes[0] === 0x90) {
          this.note = bytes[1]
          this.phase = 0
        } else if (bytes[1] === this.note) this.note = 0
      }
      const v = this.note
        ? 0.5 * Math.cos((this.phase += 440 * 2 ** ((this.note - 69) / 12) * (Math.PI / 24000)))
        : 0
      const at = (this.frame + i) % latency
      out[i] = out[frames + i] = this.line[at]
      this.line[at] = v
      if (out[i]) loud = 1
    }
    this.frame += frames
    new Uint32Array(reply, 0, 4).set([1, u32(4), frames, loud])
    return reply
  }
}

export async function startHelper() {
  const server = createServer()
  const sockets = new WebSocketServer({ server })
  const players: { socket: WebSocket; tone: Tone; told: any[]; offline: boolean }[] = []
  let serial = 0
  let allow = () => {}
  const allowed = new Promise<void>((done) => (allow = done))
  sockets.on('connection', (socket: WebSocket, request: IncomingMessage) => {
    socket.binaryType = 'arraybuffer'
    const say = (message: object) => socket.send(JSON.stringify(message))
    if (request.url === '/') {
      say({ type: 'asking' })
      void allowed.then(() => {
        say({ type: 'hello' })
        say({ type: 'list', searching: false, plugins: [tone] })
      })
      socket.on('message', (data) => {
        const m = JSON.parse(String(data))
        if (m.type === 'open')
          say({ type: 'opened', ticket: m.ticket, port: helperPort, token: 'player' + ++serial })
      })
      return
    }
    const player = { socket, tone: new Tone(), told: [] as any[], offline: false }
    players.push(player)
    socket.on('message', (data, binary) => {
      if (binary) return void socket.send(player.tone.answer(data as ArrayBuffer))
      const m = JSON.parse(String(data))
      player.told.push(m)
      if (m.type === 'start') {
        player.offline = !!m.offline
        say({ type: 'ready', name: tone.name, latency })
      }
      if (m.type === 'window') say({ type: 'window', open: m.open })
    })
  })
  await new Promise<void>((done) => server.listen(helperPort, '127.0.0.1', done))
  return {
    players,
    allow,
    live: () => players.filter((p) => !p.offline).at(-1)!,
    close() {
      for (const socket of sockets.clients) socket.terminate()
      return new Promise((done) => server.close(done))
    },
  }
}
