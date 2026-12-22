// Runs the real helper app with the test instrument, and with any other
// instrument named in FORMA_TRY. Set FORMA_HELPER to the built program.
import { test, before, after } from 'node:test'
import { strict as assert } from 'node:assert'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import {
  askForSound,
  helperPort,
  noteOff,
  noteOn,
  readSound,
  type SoundRequest,
} from '../../src/plugins/wire'

const site = 'http://forma.test'
type Message = { type: string } & Record<string, any>

class Line {
  private messages: (Message | ArrayBuffer)[] = []
  private waiting?: () => void
  closed = false
  constructor(readonly socket: WebSocket) {
    socket.binaryType = 'arraybuffer'
    socket.on('message', (data, binary) => {
      this.messages.push(binary ? (data as ArrayBuffer) : JSON.parse(String(data)))
      this.waiting?.()
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      this.closed = true
      this.waiting?.()
    })
  }
  static async to(port: number, path = '/', origin: string | undefined = site, headers = {}) {
    const socket = new WebSocket('ws://127.0.0.1:' + port + path, { origin, headers })
    const line = new Line(socket)
    await Promise.race([once(socket, 'open'), once(socket, 'close')]).catch(() => {})
    return line
  }
  send(message: object | ArrayBuffer) {
    this.socket.send(message instanceof ArrayBuffer ? message : JSON.stringify(message))
  }
  async next<T>(pick: (m: Message | ArrayBuffer) => T | undefined | false, ms = 30000): Promise<T> {
    const end = Date.now() + ms
    for (;;) {
      for (const [i, m] of this.messages.entries()) {
        const found = pick(m)
        if (found) {
          this.messages.splice(i, 1)
          return found
        }
      }
      if (this.closed) throw Error('The connection closed.')
      if (Date.now() > end)
        throw Error('Timed out. Waiting messages: ' + JSON.stringify(this.messages).slice(0, 900))
      await Promise.race([new Promise<void>((done) => (this.waiting = done)), delay(200)])
    }
  }
  message(type: string, ms?: number) {
    return this.next((m) => !(m instanceof ArrayBuffer) && m.type === type && m, ms)
  }
  private serial = 0
  async sound(r: Partial<SoundRequest>) {
    const serial = ++this.serial
    this.send(
      askForSound({
        bpm: 120,
        beat: 0,
        beats: 4,
        unit: 4,
        playing: false,
        frames: 512,
        events: [],
        ...r,
        serial,
      }),
    )
    return this.next((m) => {
      const sound = m instanceof ArrayBuffer && readSound(m)
      return sound && sound.serial === serial && sound
    })
  }
}

let helper: ChildProcess, door: Line
const rate = 48000
async function open(id: string, settings = '') {
  door.send({ type: 'open', id, ticket: id })
  const { port, token } = await door.message('opened')
  const line = await Line.to(port, '/' + token)
  line.send({ type: 'start', rate, settings })
  const ready = await line.next(
    (m) => !(m instanceof ArrayBuffer) && ['ready', 'failed'].includes(m.type) && m,
  )
  assert.equal(ready.type, 'ready', ready.reason)
  return { line, latency: ready.latency as number, name: ready.name as string, port, token }
}
const loudest = (data: Float32Array) => data.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0)

async function startApp() {
  helper = spawn(process.env.FORMA_HELPER!, ['--allow', site], { stdio: 'inherit' })
  for (let i = 0; ; i++) {
    door = await Line.to(helperPort)
    if (!door.closed) break
    if (i > 100) throw Error('The helper did not start.')
    await delay(100)
  }
  assert.equal((await door.message('hello')).type, 'hello')
  return door.next((m) => !(m instanceof ArrayBuffer) && m.type === 'list' && !m.searching && m, 120000)
}

let probes: string[]
before(async () => {
  const list = await startApp()
  console.log(
    list.plugins.map((p: any) => p.id + ' · ' + p.name + ' · ' + p.maker + ' · ' + p.format).join('\n'),
  )
  probes = list.plugins.filter((p: any) => p.name === 'Forma Probe').map((p: any) => p.id)
  assert.equal(
    probes.length,
    process.platform === 'darwin' ? 2 : 1,
    'the test instrument is listed once per format',
  )
})
after(() => {
  door?.socket.terminate()
  helper?.kill()
})

test('turns away everything but an approved page', async () => {
  assert.ok((await Line.to(helperPort, '/', '')).closed, 'no site')
  assert.ok((await Line.to(helperPort, '/', 'null')).closed, 'a page without a site')
  assert.ok(
    (await Line.to(helperPort, '/', site, { Host: 'evil.test:' + helperPort })).closed,
    'a renamed host',
  )
  const plain = await fetch('http://127.0.0.1:' + helperPort)
  assert.equal(plain.status, 426)
  assert.equal(plain.headers.get('access-control-allow-origin'), null)

  const stranger = await Line.to(helperPort, '/', 'https://evil.test')
  assert.equal((await stranger.message('asking')).type, 'asking')
  // Only one question is shown at a time.
  const second = await Line.to(helperPort, '/', 'https://worse.test')
  assert.equal((await second.message('refused')).reason, 'busy')
  // Nothing is said or done for a site that is still waiting.
  stranger.send({ type: 'list' })
  stranger.send({ type: 'open', id: probes[0], ticket: 1 })
  await assert.rejects(stranger.next((m) => m, 800))
  stranger.socket.terminate()

  door.send({ type: 'open', id: 'vst3:../../etc', ticket: 1 })
  assert.equal((await door.message('failed')).reason, 'missing')
  // A plugin answers only the page that opened it, and only with its token.
  door.send({ type: 'open', id: probes[0], ticket: 2 })
  const { port, token } = await door.message('opened')
  assert.ok((await Line.to(port, '/' + 'f'.repeat(token.length))).closed, 'wrong token')
  assert.ok((await Line.to(port, '/' + token, 'https://evil.test')).closed, 'wrong site')
  const right = await Line.to(port, '/' + token)
  assert.ok(!right.closed)
  assert.ok((await Line.to(port, '/' + token)).closed, 'a second page')
  right.socket.terminate()
})

test('plays notes on their exact frame, in every format', async () => {
  for (const id of probes) {
    const { line, latency } = await open(id)
    assert.equal(latency, 100, id)
    const sound = await line.sound({
      frames: 2048,
      events: [
        { at: 700, bytes: noteOn(69, 1) },
        { at: 1500, bytes: noteOff(69) },
      ],
    })
    const first = sound.left.findIndex((v) => Math.abs(v) > 1e-4)
    assert.equal(first, 700 + latency, id)
    assert.ok(Math.abs(sound.left[first] - 0.5) < 0.01, 'full level at once')
    assert.deepEqual(sound.left, sound.right)
    assert.equal(loudest(sound.left.subarray(1500 + latency)), 0, 'silent after the note')
    assert.ok(sound.loud && !(await line.sound({})).loud)

    // Song position reaches the plugin, and moves on inside one request.
    const steady = await line.sound({
      frames: 8192,
      beat: 8,
      playing: true,
      restart: true,
      events: [{ at: 0, bytes: noteOn(1, 1) }],
    })
    assert.ok(Math.abs(steady.left[200] - 0.08) < 1e-5, id + ' beat ' + steady.left[200])
    const later = 8 + (15 * 512) / 24000
    assert.ok(Math.abs(steady.left[15 * 512 + 200] - later / 100) < 1e-5)
    line.socket.terminate()
  }
})

test('keeps settings, and a crash stops only one plugin', async () => {
  const { line } = await open(probes[0])
  line.send({ type: 'report' })
  const original = (await line.message('settings')).settings as string
  assert.ok(original)
  const other = await open(probes[0], original)
  // Same sound from the same settings.
  const ask = { events: [{ at: 0, bytes: noteOn(60, 0.8) }] }
  assert.deepEqual((await line.sound(ask)).left, (await other.line.sound(ask)).left)

  line.send({ type: 'window', open: true })
  assert.equal((await line.message('window')).open, true)
  assert.ok((await line.sound(ask)).loud, 'plays with its window open')
  if (process.env.FORMA_SHOT) {
    await delay(1500)
    const [command, ...args] = process.env.FORMA_SHOT.split(' ')
    await once(spawn(command, args), 'exit')
  }
  line.send({ type: 'window', open: false })
  assert.equal((await line.message('window')).open, false)

  line.send(
    askForSound({
      serial: 99,
      frames: 512,
      bpm: 120,
      beat: 0,
      beats: 4,
      unit: 4,
      playing: false,
      events: [{ at: 0, bytes: noteOn(0, 1) }],
    }),
  )
  await assert.rejects(
    line.next(() => undefined),
    /closed/,
  )
  assert.ok((await other.line.sound(ask)).loud, 'the other one still plays')
  other.line.socket.terminate()
  const again = await open(probes[0], original)
  assert.ok((await again.line.sound(ask)).loud, 'and it opens again')

  // How long a live note waits for the helper, apart from the sound card.
  const times: number[] = []
  for (let i = 0; i < 400; i++) {
    const from = performance.now()
    await again.line.sound({ frames: 256 })
    times.push(performance.now() - from)
  }
  times.sort((a, b) => a - b)
  console.log('256 frames in ' + times[200].toFixed(2) + ' ms, 99% within ' + times[396].toFixed(2) + ' ms')
  again.line.socket.terminate()
})

for (const name of (process.env.FORMA_TRY ?? '').split(',').filter(Boolean))
  test('plays ' + name, async () => {
    door.send({ type: 'list' })
    const found = await door.next(
      (m) => !(m instanceof ArrayBuffer) && m.type === 'list' && m.plugins.find((p: any) => p.name === name),
    )
    const { line, latency } = await open(found.id)
    let peak = 0
    for (let i = 0; i < 12; i++) {
      const { left } = await line.sound({
        frames: 4096,
        events: i ? [] : [{ at: 0, bytes: noteOn(60, 0.9) }],
      })
      peak = Math.max(peak, loudest(left))
    }
    line.send({ type: 'window', open: true })
    assert.equal((await line.message('window')).open, true)
    line.send({ type: 'report' })
    const { settings } = await line.message('settings')
    console.log(
      name + ' · peak ' + peak.toFixed(3) + ' · latency ' + latency + ' · settings ' + settings.length,
    )
    assert.ok(peak > 0.01, 'makes sound')
    line.socket.terminate()
  })

test('starts again after a crash, even with a plugin still playing', async () => {
  const { line } = await open(probes[0])
  helper.kill('SIGKILL')
  await once(helper, 'exit')
  await startApp()
  assert.ok(!line.closed, 'the plugin outlived the app')
  line.socket.terminate()
  const again = await open(probes[0])
  again.line.socket.terminate()
})
