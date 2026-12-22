import type { Track } from '../model'
import { sounding } from '../activity'
import { helper } from './helper'
import { hosted, settingsLimit } from './schema'
import type { News, Order } from './player.worker'

/** How a track's plugin is doing.
 * `away`: Forma Plugins isn't connected. `missing`: it is, but this plugin isn't installed.
 * `stopped`: the plugin crashed. `failed`: it wouldn't open. */
export type PluginState = {
  status: 'idle' | 'opening' | 'ready' | 'away' | 'missing' | 'stopped' | 'failed'
  window: boolean
  reason?: string
}
const idle: PluginState = { status: 'idle', window: false }

let worker: Worker | undefined
const sessions = new Map<string, Session>()
function post(order: Order, transfer: Transferable[] = []) {
  if (!worker) {
    worker = new Worker(new URL('./player.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<News>) => {
      for (const s of sessions.values()) if (s.key === data.from) s.hear(data)
    }
  }
  worker.postMessage(order, transfer)
}

const watchers = new Set<() => void>()
const changed = () => watchers.forEach((fn) => fn())
export const watchPlugins = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
/** What a plugin's own window changed, to be kept in the song. */
export const plugins: {
  onSettings?: (track: string, settings: string) => void
  onProblem?: (text: string) => void
} = {}

const modules = new WeakMap<BaseAudioContext, Promise<void>>()
const loadModule = (ctx: BaseAudioContext) => {
  let job = modules.get(ctx)
  if (!job) {
    job = import('./plugin.worklet.ts?worker&url').then((m) => ctx.audioWorklet.addModule(m.default))
    modules.set(ctx, job)
    job.catch(() => modules.delete(ctx))
  }
  return job
}

let serial = 0
/** One running plugin and the track it plays on. */
export class Session {
  key = ''
  state = idle
  latency = 0
  private node?: AudioWorkletNode
  private gate?: AudioNode
  private known?: string
  private opening?: Promise<void>
  private closed = false
  private tries = 0
  constructor(
    readonly ctx: BaseAudioContext,
    private track: Track,
  ) {}
  private set(next: Partial<PluginState>) {
    this.state = { ...this.state, ...next }
    changed()
  }
  /** Open the plugin if it isn't already. Resolves when it can play, or can't. */
  open() {
    if (this.state.status === 'ready' || this.closed) return Promise.resolve()
    if (this.state.status === 'stopped' || this.state.status === 'failed') return Promise.resolve()
    return (this.opening ??= this.begin().finally(() => (this.opening = undefined)))
  }
  /** Open it again after a crash. */
  retry() {
    this.state = idle
    return this.open()
  }
  private settle?: () => void
  private async begin() {
    const plugin = hosted(this.track)
    if (!plugin) return
    if (helper.get().status !== 'ready') {
      this.set({ status: 'away' })
      return
    }
    this.set({ status: 'opening', reason: undefined })
    try {
      await loadModule(this.ctx)
      const { port, token } = await helper.open(plugin.id)
      if (this.closed) return
      this.key = this.track.id + ':' + ++serial
      const { port1, port2 } = new MessageChannel()
      if (!this.node) {
        this.node = new AudioWorkletNode(this.ctx, 'forma-plugin', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        })
        if (this.gate) this.node.connect(this.gate)
      }
      this.node.port.postMessage(port1, [port1])
      this.known = hosted(this.track)?.settings
      const settled = new Promise<void>((done) => (this.settle = done))
      post({ open: this.key, port, token, rate: this.ctx.sampleRate, settings: this.known, sound: port2 }, [
        port2,
      ])
      await settled
    } catch (e) {
      const reason = e instanceof Error ? e.message : ''
      this.set(
        reason === 'missing'
          ? { status: 'missing' }
          : reason === 'away' || helper.get().status !== 'ready'
            ? { status: 'away' }
            : { status: 'failed', reason },
      )
    }
  }
  hear(news: News) {
    if ('ready' in news) {
      this.latency = news.ready.latency
      this.set({ status: 'ready', window: false })
      this.settle?.()
    } else if ('failed' in news) {
      this.set({ status: 'failed', reason: news.failed })
      this.settle?.()
      this.send({ to: this.key, close: true })
    } else if ('ended' in news) {
      this.key = ''
      const before = this.state.status
      this.settle?.()
      if (helper.get().status !== 'ready') this.set({ status: 'away', window: false })
      else {
        this.set({ status: 'stopped', window: false })
        if (before === 'ready') {
          const name = hosted(this.track)?.name ?? 'A plugin'
          // Once may be bad luck. A plugin that keeps crashing waits to be asked.
          if (this.tries++ < 1) {
            plugins.onProblem?.(name + ' stopped unexpectedly. Forma is opening it again.')
            void this.retry()
          } else plugins.onProblem?.(name + ' keeps stopping. Open it again from its track.')
        }
      }
    } else if ('settings' in news) {
      this.known = news.settings
      if (news.settings.length > settingsLimit)
        plugins.onProblem?.('This plugin’s settings are too large to keep in the song.')
      else plugins.onSettings?.(this.track.id, news.settings)
    } else if ('window' in news) this.set({ window: news.window })
    else if (this.gate) sounding(this.gate, this.ctx.currentTime + 1)
  }
  send(order: Order) {
    if (this.key) post(order)
  }
  listed() {
    const plugin = hosted(this.track)
    return !!plugin && helper.has(plugin.id)
  }
  showWindow(open: boolean) {
    this.send({ to: this.key, window: open })
  }
  set follows(track: Track) {
    const before = hosted(this.track),
      after = hosted(track)
    this.track = track
    if (!after || !before) return
    if (after.id !== before.id) {
      this.stop()
      this.state = idle
      this.tries = 0
      void this.open()
    } else if (after.settings && after.settings !== this.known) {
      // Undo, or someone else turning a knob.
      this.known = after.settings
      this.send({ to: this.key, settings: after.settings })
    }
  }
  /** Play through this gate from now on. */
  connect(gate: AudioNode) {
    this.node?.disconnect()
    this.gate = gate
    this.node?.connect(gate)
  }
  through(gate: AudioNode) {
    return this.gate === gate
  }
  private stop() {
    this.send({ to: this.key, close: true })
    this.key = ''
    this.settle?.()
  }
  close() {
    this.closed = true
    this.stop()
    this.node?.port.postMessage(null)
    this.node?.disconnect()
    this.node = undefined
    if (sessions.get(this.track.id) === this) sessions.delete(this.track.id)
    changed()
  }
}

/** The session for a live track, made the first time it's needed. */
export function sessionFor(ctx: BaseAudioContext, track: Track) {
  let session = sessions.get(track.id)
  if (session && session.ctx !== ctx) {
    session.close()
    session = undefined
  }
  if (!session) sessions.set(track.id, (session = new Session(ctx, track)))
  return session
}
export const findSession = (track: string) => sessions.get(track)
export const pluginState = (track: string) => sessions.get(track)?.state ?? idle
// Open what was waiting once the app connects or finds the plugin.
let connected = false
helper.watch(() => {
  const now = helper.get().status === 'ready'
  for (const s of sessions.values()) {
    if (now && !connected && s.state.status === 'away') void s.open()
    // The list can arrive a little after the connection does.
    else if (now && s.state.status === 'missing' && s.listed()) void s.retry()
  }
  connected = now
})

let warning: ReturnType<typeof setTimeout> | undefined
const warned = new Set<string>()
/** Open every plugin a song uses. Playback waits a little for them, not forever. */
export async function preparePlugins(ctx: BaseAudioContext, tracks: Track[]) {
  const used = tracks.filter(hosted)
  if (!used.length || 'startRendering' in ctx) return
  helper.resume()
  const jobs = used.map((t) => sessionFor(ctx, t).open())
  await Promise.race([Promise.all(jobs), new Promise((done) => setTimeout(done, 8000))])
  clearTimeout(warning)
  // Connecting takes a moment. Only speak up about tracks that stay silent.
  warning = setTimeout(() => {
    const quiet = used.find((t) => ['away', 'missing'].includes(sessions.get(t.id)?.state.status ?? ''))
    if (!quiet || warned.has(quiet.id)) return
    for (const t of used) warned.add(t.id)
    plugins.onProblem?.(
      quiet.name +
        ' is silent. ' +
        (sessions.get(quiet.id)!.state.status === 'away'
          ? 'Open Forma Plugins to hear it.'
          : 'Its plugin, ' + quiet.plugin!.name + ', isn’t on this computer.'),
    )
  }, 3000)
}
/** How long before the first beat plugins need to hear about it, in seconds.
 * More than the feed works ahead, so no first note arrives after its time was asked for. */
export function pluginLead(tracks: Track[]) {
  let lead = 0
  for (const t of tracks) {
    const s = hosted(t) && sessions.get(t.id)
    if (s && s.state.status === 'ready') lead = Math.max(lead, 0.11 + s.latency / s.ctx.sampleRate)
  }
  return Math.min(lead, 1)
}
