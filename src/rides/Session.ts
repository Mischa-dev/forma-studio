import { errorText } from '../explain'
import { type Project, type Track, type Parameter, type AutomationPoint as Point, endBeat } from '../model'
import { AudioEngine } from '../audio'
import { type Mapping, type ControlMessage, pitchWheel, moveControl, type Travel } from '../controller'
import { timing, meter } from '../conductor'
import { initial, valueAt } from '../automation'
import {
  type Channel,
  type Target,
  type Range,
  type Take,
  type Mode,
  Gesture,
  travel,
  laneId,
  getTrack,
  mergePass,
  curveFor,
  baseChannels,
  split,
  spliceCurve,
  maxLanes,
  channelsFor,
  denormalized,
  normalized,
} from './moves'

type Active = { gesture: Gesture; expires?: number }
type Run = 'Stopped' | 'Original' | 'Preview' | 'Record'
type Manual = { device: string; channel: number; cc: number }
type Snapshot = {
  run: Run
  loading: boolean
  range: Range
  loop: boolean
  click: boolean
  count: boolean
  returnMs: number
  master: number
  absolute: number
  beat: number
  elapsed: number
  cycle: number
  takes: number
  future: number
  writing: number
  lanes: Channel[]
  learn: string
  status: string
  version: number
  edits: number
}
const message = (e: unknown) => errorText(e)
const match = (a: Manual, b: Manual) => a.channel === b.channel && a.device === b.device && a.cc === b.cc
export type Transport = Pick<
  AudioEngine,
  'ready' | 'play' | 'ride' | 'stop' | 'level' | 'elapsed' | 'dispose'
>

export class Session {
  private listeners = new Set<() => void>()
  private snap: Snapshot
  private player: Transport
  private active = new Map<string, Active>()
  private draft: Take = { segments: [], duration: 0, loops: 0 }
  private preview = new Map<string, Point[]>()
  private original = new Map<string, Point[]>()
  private future: Take[] = []
  private token = 0
  private timer?: number
  private here = new Map<string, Travel>()
  private map = new Map<string, Manual>()
  private selected: string
  readonly takes: Take[] = []
  constructor(
    readonly base: Project,
    t: Track,
    key: Parameter,
    click = false,
    player: Transport = new AudioEngine(),
  ) {
    this.player = player
    this.selected = t.id
    const start = base.loopStart,
      end = base.loopEnd
    const useLoop = end - start > 0.05
    const range = useLoop ? { start, end } : { start: 0, end: Math.min(32768, endBeat(base)) }
    this.snap = {
      run: 'Stopped',
      loading: false,
      range,
      loop: useLoop,
      click,
      count: false,
      master: 0,
      returnMs: 180,
      absolute: range.start,
      beat: range.start,
      elapsed: 0,
      cycle: 1,
      takes: 0,
      future: 0,
      writing: 0,
      lanes: baseChannels(base, t, key),
      learn: '',
      status: '',
      version: 0,
      edits: 0,
    }
    this.refresh()
  }
  snapshot = () => this.snap
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private update(values: Partial<Snapshot> = {}) {
    this.snap = {
      ...this.snap,
      ...values,
      takes: this.takes.length,
      future: this.future.length,
      writing: this.active.size,
      version: this.snap.version + 1,
    }
    for (const callback of this.listeners) callback()
  }
  tell = (status: string) => this.update({ status })
  get running() {
    return this.snap.run !== 'Stopped'
  }
  get recording() {
    return this.snap.run === 'Record'
  }
  get dirty() {
    return !!(this.takes.length || this.active.size || this.draft.segments.length)
  }
  private refresh() {
    this.preview.clear()
    this.original.clear()
    for (const c of this.snap.lanes) {
      const t = getTrack(this.base, c.track),
        id = laneId(c)
      this.original.set(id, curveFor(t, c.key, []))
      this.preview.set(id, curveFor(t, c.key, this.takes))
    }
    const edited = new Set(this.takes.flatMap((t) => t.segments.map(laneId)))
    this.update({ edits: edited.size })
  }
  curve = (c: Target, original = false) => (original ? this.original : this.preview).get(laneId(c))!
  value = (c: Target) => {
    const active = this.active.get(laneId(c))
    if (active) return active.gesture.value
    return valueAt(
      this.curve(c, this.snap.run === 'Original'),
      this.snap.beat,
      initial(getTrack(this.base, c.track), c.key),
    )
  }
  gesture = (c: Target) => this.active.get(laneId(c))?.gesture
  level = (id: string) => (this.running ? this.player.level(id) : 0)
  isWritten = (c: Target) => this.takes.some((t) => t.segments.some((s) => laneId(s) === laneId(c)))
  configure = (changes: Partial<Pick<Snapshot, 'range' | 'loop' | 'count' | 'click' | 'returnMs'>>) => {
    if (this.running || this.snap.loading) return
    if (changes.range)
      this.update({ beat: changes.range.start, absolute: changes.range.start, cycle: 1, elapsed: 0 })
    this.update({ ...changes, status: '' })
  }
  mode = (mode: Mode, c?: Target) => {
    if (!this.running)
      this.update({ lanes: this.snap.lanes.map((q) => (!c || laneId(q) === laneId(c) ? { ...q, mode } : q)) })
  }
  remove = (c: Target) => {
    if (this.running || this.isWritten(c) || this.snap.lanes.length <= 1) return
    this.update({ lanes: this.snap.lanes.filter((q) => laneId(q) !== laneId(c)), learn: '' })
    this.refresh()
  }
  add = (t: Track, key?: Parameter, replace?: Channel) => {
    if (this.running || this.snap.loading || (replace && this.isWritten(replace))) return
    if (!replace && this.snap.lanes.length >= maxLanes) return
    const available = channelsFor(t).filter(
      (k) => !this.snap.lanes.some((q) => q !== replace && q.track === t.id && q.key === k),
    )
    const choice = key && available.includes(key) ? key : available[0]
    if (!choice) {
      this.tell('All the available controls for this track are already in the list.')
      return
    }
    const lane: Channel = { key: choice, track: t.id, mode: replace?.mode || 'Touch' }
    this.update({
      lanes: replace ? this.snap.lanes.map((c) => (c === replace ? lane : c)) : [...this.snap.lanes, lane],
      learn: '',
      status: '',
    })
    this.refresh()
  }
  history = (redo = false) => {
    if (this.running || this.snap.loading) return
    const from = redo ? this.future : this.takes,
      to = redo ? this.takes : this.future
    const t = from.at(-1)
    if (!t) return
    if (redo) {
      const pending = t.segments.filter((s) => !this.snap.lanes.some((q) => laneId(s) === laneId(q)))
      const lanes = [
        ...new Map(
          pending.map((q) => [laneId(q), { track: q.track, key: q.key, mode: 'Touch' as const }]),
        ).values(),
      ]
      if (this.snap.lanes.length + lanes.length > maxLanes) {
        this.tell('Remove an unused lane to restore this pass.')
        return
      }
      this.update({ lanes: [...this.snap.lanes, ...lanes] })
    }
    from.pop()
    to.push(t)
    this.refresh()
    this.tell(redo ? 'Pass restored.' : 'Last pass removed.')
  }
  learn = (c: Target) => {
    const k = laneId(c)
    const next = this.snap.learn === k ? '' : k
    this.update({
      learn: next,
      status: next ? 'Move a MIDI fader or knob to assign it for this session.' : '',
    })
  }
  unlearn = (c: Target) => {
    this.map.delete(laneId(c))
    this.update({ learn: '', status: '' })
  }
  binding = (c: Target) => this.map.get(laneId(c))
  input = (m: ControlMessage, mapping?: Mapping) => {
    if (this.snap.learn) {
      for (const [id, source] of this.map) if (match(source, m)) this.map.delete(id)
      this.map.set(this.snap.learn, { device: m.device, cc: m.cc, channel: m.channel })
      this.update({
        learn: '',
        status: (m.cc === pitchWheel ? 'Pitch wheel' : 'CC ' + m.cc) + ' assigned for this session.',
      })
      return true
    }
    const key = this.snap.lanes.find((c) => {
      const manual = this.binding(c)
      return manual && match(manual, m)
    })
    if (key) {
      this.set(key, denormalized(key.key, m.raw / (m.cc === pitchWheel ? 16384 : 127)), true)
      return true
    }
    const t = mapping?.slot ? this.base.tracks[mapping.slot - 1]?.id : this.selected
    const channel = this.snap.lanes.find(
      (c) => c.track === t && !this.binding(c) && c.key === (m.cc === pitchWheel ? 'bend' : mapping?.target),
    )
    if (channel) {
      let value: number | undefined
      if (m.cc === pitchWheel) value = m.raw / 16384
      else if (mapping) {
        const state = this.here.get(mapping.id) || {}
        this.here.set(mapping.id, state)
        value = moveControl(mapping, m.raw, normalized(channel.key, this.value(channel)), state)
      }
      if (value !== undefined) this.set(channel, denormalized(channel.key, value), true)
    }
    // Do not send accidental edits through to the shared mixer while listening.
    return true
  }
  private at() {
    const elapsed = this.player.elapsed()
    return { ...travel(timing(this.base), this.snap.range, elapsed, this.snap.loop), elapsed }
  }
  private write(c: Channel, n: number, absolute: number, expires?: number) {
    const id = laneId(c)
    let entry = this.active.get(id)
    if (!entry) {
      entry = { gesture: new Gesture(c, absolute, n) }
      this.active.set(id, entry)
    } else entry.gesture.capture(absolute, n)
    entry.expires = expires
    this.player.ride(c.track, c.key, n)
    this.update({ status: '' })
  }
  set = (c: Channel, n: number, temporary = false) => {
    if (!this.recording || c.mode === 'Read' || !Number.isFinite(n)) return
    const { elapsed, absolute } = this.at()
    if (elapsed < 0) return
    this.write(c, n, absolute, temporary && c.mode === 'Touch' ? elapsed + 0.3 : undefined)
  }
  private release(c: Target, absolute: number, schedule = true) {
    const id = laneId(c),
      entry = this.active.get(id)
    if (!entry) return
    const parts = split(
      entry.gesture,
      timing(this.base),
      this.snap.range,
      absolute,
      this.snap.returnMs * 0.001,
    )
    const origin = initial(getTrack(this.base, c.track), c.key)
    let next = this.curve(c)
    for (const seg of parts) next = spliceCurve(next, seg, origin)
    this.draft.segments.push(...parts)
    this.preview.set(id, next)
    this.active.delete(id)
    if (schedule && parts.length) this.player.ride(c.track, c.key, next)
  }
  end = (c: Channel) => {
    if (!this.recording || c.mode !== 'Touch') return
    this.release(c, this.at().absolute)
    this.update()
  }
  punch = (c?: Target) => {
    if (!this.recording) return
    const pos = this.at().absolute
    for (const q of this.snap.lanes) if (!c || laneId(c) === laneId(q)) this.release(q, pos)
    this.update()
  }
  tick = () => {
    if (!this.running) return
    const { beat, absolute, loops, elapsed } = this.at()
    if (this.recording) {
      for (const row of this.snap.lanes) {
        const release = this.active.get(laneId(row))?.expires
        if (release !== undefined && elapsed >= release) this.release(row, absolute)
      }
    }
    if (!this.snap.loop && beat >= this.snap.range.end - 0.00001) {
      this.stop()
      return
    }
    if (elapsed > 3600 || loops > 4096) {
      this.stop()
      this.tell('Pass complete. Start a new take to keep recording.')
      return
    }
    this.update({ beat, absolute, elapsed, cycle: loops + 1, master: this.player.level() })
  }
  start = async (run: Exclude<Run, 'Stopped'>) => {
    if (this.snap.loading || this.running) return
    const { range, loop, click, count, lanes } = this.snap
    if (run === 'Record' && !lanes.some((c) => c.mode !== 'Read')) {
      this.tell('Select Touch, Latch or Write for a control.')
      return
    }
    const token = ++this.token
    this.update({
      loading: true,
      status: '',
      learn: '',
      beat: range.start,
      absolute: range.start,
      elapsed: 0,
      cycle: 1,
    })
    try {
      if (timing(this.base).span(range.start, range.end) < 0.08)
        throw Error('Choose a range of at least 80 ms.')
      const original = run === 'Original'
      const p = original ? this.base : mergePass(this.base, this.base, this.takes).project
      // Bend wires connect when the note is created. Prime newly armed bend
      // lanes with a zero signal, even when the track has never used a wheel.
      const prime = new Set(lanes.filter((c) => c.key === 'bend' && c.mode !== 'Read').map((c) => c.track))
      const tracks =
        run !== 'Record' || !prime.size
          ? p.tracks
          : p.tracks.map((t) =>
              prime.has(t.id) && !t.curves?.bend?.length
                ? { ...t, curves: { ...t.curves, bend: [{ beat: 0, value: 0.5 }] } }
                : t,
            )
      const project = { ...p, tracks, loopStart: range.start, loopEnd: range.end }
      await this.player.ready(project)
      if (token !== this.token) return
      this.here.clear()
      const ticks = run === 'Record' && count ? meter(this.base).at(range.start).beats : 0
      this.player.play(project, range.start, loop, click, ticks)
      this.update({ run, loading: false })
      if (this.recording)
        for (const c of lanes) if (c.mode === 'Write') this.write(c, this.value(c), range.start)
      this.timer = window.setInterval(this.tick, 32)
      this.tick()
    } catch (e) {
      if (this.token === token) {
        this.stop()
        this.tell(message(e))
      }
    }
  }
  stop = () => {
    this.token++
    if (this.timer !== undefined) window.clearInterval(this.timer)
    this.timer = undefined
    if (!this.running) {
      this.update({ loading: false })
      return
    }
    const { absolute, beat, elapsed, loops } = this.at()
    let status = ''
    if (this.recording) {
      if (elapsed > 0) {
        for (const q of this.snap.lanes) this.release(q, absolute, false)
        if (this.draft.segments.length) {
          this.takes.push({ ...this.draft, duration: elapsed, loops: loops + 1 })
          this.future = []
          status = 'Preview your changes, record another pass or keep the automation.'
        } else status = 'No moves recorded. Drag a Touch or Latch fader during playback.'
      }
      this.active.clear()
      this.draft = { segments: [], duration: 0, loops: 0 }
    }
    this.player.stop()
    this.refresh()
    this.update({
      beat,
      absolute,
      elapsed,
      cycle: loops + 1,
      run: 'Stopped',
      loading: false,
      status,
      master: 0,
    })
  }
  dispose = () => {
    this.stop()
    this.player.dispose()
    this.listeners.clear()
  }
}
