import { type AutomationPoint as Point, type Parameter, type Project, type Track, clamp, uid } from './model'
import { lanes, laneNames, points, curvePatch, orderedPoints, initial, toValue, valueAt } from './automation'
import { fxCatalog, type FxParam } from './fx'

export type MidiSource = { device: string; channel: number }
export type ControlMessage = MidiSource & { cc: number; raw: number }
export const targets = {
  ...laneNames,
  attack: 'Attack',
  decay: 'Decay',
  sustain: 'Sustain',
  release: 'Release',
  mute: 'Mute',
  solo: 'Solo',
  master: 'Main volume',
  insert: 'Insert control',
  play: 'Play / pause',
  rewind: 'Stop & rewind',
  loop: 'Toggle loop',
  metro: 'Toggle click',
  prev: 'Previous track',
  next: 'Next track',
  scene: 'Launch scene',
} as const
export type Target = keyof typeof targets
export type Binding = {
  id: string
  target: Target
  slot: number
  fx: number
  param: string
  mode: 'Jump' | 'Pickup' | 'Relative'
  inverse: boolean
}
export type Mapping = Binding & MidiSource & { cc: number }
export type Rig = { device: string; channel: number; write: boolean; maps: Mapping[] }
export const blankRig = (): Rig => ({ device: '', channel: 0, write: false, maps: [] })
export const standard = (target: Target = 'volume'): Binding => ({
  id: uid(),
  target,
  slot: 0,
  fx: 0,
  param: 'mix',
  mode: 'Jump',
  inverse: false,
})
export const pitchWheel = 128
export const trigger = (target: Target) =>
  ['scene', 'play', 'rewind', 'loop', 'metro', 'prev', 'next', 'mute', 'solo'].includes(target)
export const globalControl = (target: Target) =>
  ['scene', 'play', 'rewind', 'loop', 'metro', 'prev', 'next', 'master'].includes(target)
export const automated = (t: Target): t is Parameter => lanes.some((k) => t === k)
export const portName = (input: MIDIInput) => input.id || input.name || 'MIDI keyboard'
const validInt = (x: unknown, end: number) =>
  typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= end
export function loadRig(raw: string | null): Rig {
  try {
    const r = JSON.parse(raw || '{}')
    if (
      !Array.isArray(r.maps) ||
      !validInt(r.channel, 16) ||
      typeof r.device !== 'string' ||
      r.device.length > 255
    )
      throw Error()
    const maps = r.maps
      .filter(
        (m: Mapping) =>
          m &&
          typeof m.id === 'string' &&
          Object.hasOwn(targets, m.target) &&
          m.target !== 'bend' &&
          typeof m.device === 'string' &&
          validInt(m.channel, 16) &&
          validInt(m.cc, 119) &&
          m.cc !== 64 &&
          validInt(m.slot, 128) &&
          validInt(m.fx, 15) &&
          typeof m.param === 'string' &&
          ['Jump', 'Pickup', 'Relative'].includes(m.mode) &&
          typeof m.inverse === 'boolean',
      )
      .slice(0, 96)
    return { device: r.device, channel: r.channel, write: r.write === true, maps }
  } catch {
    return blankRig()
  }
}
export function resolveControl(binding: Binding, p: Project, t: Track) {
  const k = binding.target
  const insert = t.fx?.[binding.fx]
  const parameter =
    insert && binding.param !== 'mix' && Object.hasOwn(fxCatalog[insert.type].params, binding.param)
      ? (fxCatalog[insert.type].params as Record<string, FxParam>)[binding.param]
      : undefined
  const knob = parameter && parameter.log && parameter.min > 0
  const value = () => {
    if (k === 'master') return p.master
    if (k === 'volume') return t.volume
    if (automated(k)) return initial(t, k)
    if (k === 'sustain') return t.sustain
    if (k === 'attack' || k === 'release' || k === 'decay') return Math.sqrt(clamp(t[k] / 5, 0, 1))
    if (k === 'insert') {
      if (!insert) return
      if (binding.param === 'mix') return insert.mix
      if (!parameter) return
      const { min, max } = parameter,
        n = insert.params[binding.param]
      return knob ? Math.log(n / min) / Math.log(max / min) : (n - min) / (max - min)
    }
    return 0
  }
  const edit = (v: number): Partial<Track> => {
    if (k === 'mute' || k === 'solo') return { [k]: !t[k] }
    if (automated(k))
      return { [k]: clamp(toValue(k, v), k === 'cutoff' ? 20 : -Infinity, k === 'cutoff' ? 24000 : Infinity) }
    if (k === 'sustain') return { sustain: v }
    if (k === 'attack' || k === 'release' || k === 'decay') return { [k]: v * v * 5 }
    if (k === 'insert' && insert) {
      let fx = { ...insert }
      if (parameter) {
        const { min, max, integer } = parameter
        const n = clamp(knob ? min * (max / min) ** v : min + (max - min) * v, min, max)
        fx.params = { ...insert.params, [binding.param]: integer ? Math.round(n) : n }
      } else fx.mix = v
      return { fx: t.fx?.map((q) => (q === insert ? fx : q)) }
    }
    return {}
  }
  return { current: value(), edit }
}
export type Travel = { previous?: number; applied?: number }
export function moveControl(b: Binding, raw: number, current: number, state: Travel) {
  const v = (b.inverse ? 127 - raw : raw) / 127,
    previous = state.previous
  state.previous = v
  if (trigger(b.target)) return v >= 0.5 && (previous ?? 0) < 0.5 ? 1 : undefined
  if (b.mode === 'Relative') {
    const d = raw === 64 ? 0 : raw <= 63 ? raw : raw - 128
    return d ? clamp(current + (b.inverse ? -d : d) / 100, 0, 1) : undefined
  }
  if (b.mode === 'Pickup') {
    const close = Math.abs((state.applied ?? -1) - current) < 0.016 || Math.abs(current - v) < 0.016
    if (!close && (previous === undefined || (previous - current) * (v - current) > 0)) return
  }
  state.applied = v
  return v
}

// Received messages and held positions are transient. Only the input
// filter and explicit mappings are stored, separately for each local user.
type Snapshot = {
  rig: Rig
  ports: { id: string; name: string }[]
  event?: ControlMessage
  listen?: Binding
  feedback: string
}
export class Controller {
  private state: Snapshot
  private listeners = new Set<() => void>()
  private travel = new Map<string, Travel>()
  intercept?: (message: ControlMessage, mapping?: Mapping) => boolean
  onInput: (message: ControlMessage, mapping?: Mapping) => void = () => {}
  constructor(private storage: string) {
    let rig = blankRig()
    try {
      rig = loadRig(localStorage.getItem(storage))
    } catch {}
    this.state = { rig, ports: [], feedback: '' }
  }
  get rig() {
    return this.state.rig
  }
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private set(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }
  configure = (fields: Partial<Rig>, feedback = '') => {
    const rig = { ...this.rig, ...fields }
    this.travel.clear()
    try {
      localStorage.setItem(this.storage, JSON.stringify(rig))
    } catch {
      feedback = 'Mapped for this session. Browser storage is unavailable.'
    }
    this.set({ rig, listen: undefined, feedback })
  }
  learn = (binding?: Binding) =>
    this.set({ listen: binding, feedback: binding ? 'Move one knob or fader on your device.' : '' })
  ports = (ports: { id: string; name: string }[]) => {
    this.travel.clear()
    this.set({ ports })
  }
  matches = ({ device, channel }: MidiSource) =>
    (!this.rig.device || this.rig.device === device) && (!this.rig.channel || this.rig.channel === channel)
  receive = (event: ControlMessage) => {
    if (!this.matches(event)) return
    const { channel, device, cc } = event
    this.set({ event })
    if (cc === pitchWheel) {
      if (!this.intercept?.(event)) this.onInput(event)
      return
    }
    if (cc >= 120 || cc === 64) return
    const { listen, rig } = this.state
    const found = rig.maps.find((m) => m.cc === cc && m.device === device && m.channel === channel)
    if (this.intercept?.(event, found)) return
    if (listen) {
      const rest = rig.maps.filter((m) => m !== found && m.id !== listen.id)
      if (rest.length >= 96) {
        this.set({ listen: undefined, feedback: 'Remove a mapping first. The limit is 96.' })
        return
      }
      this.configure(
        { maps: [...rest, { ...listen, channel, device, cc }] },
        'CC ' + cc + ' controls ' + targets[listen.target] + '.',
      )
      return
    }
    if (found) this.onInput(event, found)
  }
  motion = (m: Mapping, id: string, raw: number, current: number) => {
    const key = m.id + ':' + id
    const state = this.travel.get(key) || {}
    if (this.travel.size > 1024) this.travel.clear()
    this.travel.set(key, state)
    const result = moveControl(m, raw, current, state)
    this.set({
      feedback:
        result === undefined && m.mode === 'Pickup' && !trigger(m.target)
          ? 'Move to ' + Math.round(current * 127) + ' to take over.'
          : targets[m.target],
    })
    return result
  }
}

export type Performance = Map<Parameter, Point[]>
export function capture(control: Performance, param: Parameter, beat: number, value: number, step = false) {
  if (beat < 0 || beat > 32768) return
  const rows = control.get(param) || []
  const point = { beat: Math.round(beat * 960) / 960, value }
  const last = rows.at(-1)
  if (last && point.beat - last.beat < 0.008) rows[rows.length - 1] = point
  else if (rows.length < 16000) {
    // Playback interpolates between samples. Hold until one tick before a
    // forced reset, always reserving room for the reset itself.
    if (step && last && rows.length < 15999) rows.push({ beat: point.beat - 1 / 960, value: last.value })
    rows.push(point)
  }
  control.set(param, rows)
}
export function recorded(t: Track, moves: Performance, start: number, end: number) {
  let next = t
  for (const [key, events] of moves) {
    const old = orderedPoints(points(t, key))
    const exit = valueAt(old, end, initial(t, key))
    const list = events
      .filter((e) => e.beat >= start - 0.001 && e.beat < end)
      .map((q) => ({ ...q, beat: Math.max(start, q.beat) }))
    if (!list.length) continue
    // Latch from the first movement, leaving any earlier automation untouched.
    const first = list[0].beat,
      eps = Math.min(0.001, (end - first) / 4)
    const before = Math.max(0, first - eps)
    const join = orderedPoints([
      ...old.filter((p) => p.beat < before || p.beat > end),
      ...(first > 0 ? [{ beat: before, value: valueAt(old, before, initial(t, key)) }] : []),
      ...list,
      { beat: Math.max(list.at(-1)!.beat, end - eps), value: list.at(-1)!.value },
      { beat: end, value: exit },
    ])
    if (join.length > 16384 || end > 32768)
      throw Error('This performance exceeds the automation limit. Record a shorter pass.')
    next = { ...next, ...curvePatch(next, key, join) }
  }
  return next
}
