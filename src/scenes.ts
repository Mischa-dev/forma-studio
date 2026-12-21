import { uid, type Project, type Track, type Clip, type Scene, type Slot } from './model'
import { meter, timing, type MeterMap } from './conductor'
import { joinMeter, joinTempo } from './tempoEdits'
import { lanes, initial, points, orderedPoints, curvePatch, valueAt } from './automation'
import { slices, unroll } from './regionLoops'
import { sliceClip } from './utils'

export type Cell = {
  clip: string
  at: number
  once?: boolean
  origin?: string
  previous?: string
  priorAt?: number
}
export type Cells = Record<string, Cell>
export type Cue = { at: number; changes: Cells; title?: Pick<Scene, 'name' | 'color' | 'id'>; auto?: boolean }
export type SetList = Cue[]
export const barCount = 64
export const maxScenes = 64
export const quantums = ['Free', 'Beat', 'Bar', '2 bars', '4 bars'] as const
export type Quantum = (typeof quantums)[number]
export const colors = ['#bef46f', '#82dddf', '#bea6fd', '#fa9fba', '#f8bc72', '#97bbff', '#e6d27c', '#7de3aa']
const eps = 0.000001
export const ordered = (t: Track) => [...t.clips].sort((a, b) => a.start - b.start)
export const emptyScene = (i: number, id = uid()): Scene => ({
  id,
  name: 'Scene ' + String(i + 1).padStart(2, '0'),
  color: colors[i % colors.length],
  slots: [],
  bars: 4,
})
const automatic = new WeakMap<Track[], Scene[]>()
/** Older arrangements open in the original automatic grid until a scene is customized.
 * Pinned scene IDs then stay put across timeline edits and reordering. */
export function sceneList(p: Project): Scene[] {
  if (p.scenes?.length) return p.scenes
  let list = automatic.get(p.tracks)
  if (list) return list
  const rows = p.tracks.map((t) => ({ id: t.id, clips: ordered(t) }))
  const size = Math.min(maxScenes, Math.max(4, ...rows.map((t) => t.clips.length)))
  list = Array.from({ length: size }, (_, i) => ({
    ...emptyScene(i, 'column_' + i),
    slots: rows.flatMap((t) => (t.clips[i] ? [{ id: t.id, clip: t.clips[i].id }] : [])),
  }))
  automatic.set(p.tracks, list)
  return list
}
export function withSlot(s: Scene, slot: Slot) {
  const rest = s.slots.filter((r) => r.id !== slot.id)
  return { ...s, slots: slot.clip || slot.mode === 'hold' ? [...rest, slot] : rest }
}
export function fromMix(cells: Cells) {
  return Object.entries(cells).flatMap(([id, c]): Slot[] =>
    c.clip ? [{ id, clip: c.clip, ...(c.once ? { mode: 'once' } : {}) }] : [],
  )
}
export function scene(p: Project, index: number) {
  const chosen = sceneList(p)[index]
  const cells: Cells = Object.create(null)
  if (!chosen) return cells
  for (const s of chosen.slots) {
    if (
      s.clip &&
      s.mode !== 'hold' &&
      p.tracks.some((t) => t.id === s.id && t.clips.some((c) => c.id === s.clip))
    )
      cells[s.id] = { clip: s.clip, at: 0, origin: chosen.id, ...(s.mode === 'once' ? { once: true } : {}) }
  }
  return cells
}
export function launchTime(p: Project, beat: number, q: Quantum) {
  // A minimum scheduling lead in seconds works at both 30 and 300 bpm.
  const grid = meter(p),
    ready = timing(p).advance(beat, 0.042)
  if (q === 'Free') return Math.ceil(ready * 96) / 96
  if (q === 'Beat') {
    const tick = grid.at(ready).tick,
      at = grid.floor(ready)
    return Math.min(grid.ceil(ready), at + Math.ceil((ready - at) / tick) * tick)
  }
  const span = q === '2 bars' ? 2 : q === '4 bars' ? 4 : 1
  return grid.start(Math.ceil(grid.barsAt(ready) / span) * span)
}
function changes(p: Project, chosen: Cells, at: number, whole: boolean, source?: Scene) {
  const result: Cells = Object.create(null)
  const held = new Set(source?.slots.filter((c) => c.mode === 'hold').map((s) => s.id))
  for (const t of p.tracks) {
    if (held.has(t.id)) continue
    const c = Object.hasOwn(chosen, t.id) ? chosen[t.id] : undefined
    if (!whole && !c) continue
    result[t.id] = c ? { ...c, at } : { clip: '', at }
  }
  return result
}
export function queue(
  p: Project,
  existing: Cells,
  chosen: Cells,
  beat: number,
  whole: boolean,
  q: Quantum = 'Bar',
) {
  const when = launchTime(p, beat, q)
  const result: Cells = { ...existing }
  for (const [id, c] of Object.entries(changes(p, chosen, when, whole))) {
    const old = existing[id]
    const queued = old && old.at > beat
    result[id] = {
      ...c,
      previous: queued ? old.previous : old?.clip,
      priorAt: queued ? old.priorAt : old?.at,
    }
  }
  return result
}
export function restart(cells: Cells) {
  const result: Cells = Object.create(null)
  for (const [id, c] of Object.entries(cells))
    if (c.clip) result[id] = { clip: c.clip, at: 0, once: c.once, origin: c.origin }
  return result
}
function named(s: Scene) {
  return { id: s.id, name: s.name, color: s.color }
}
/** Compile the entire follow chain ahead of time. A background tab, a slow repaint
 * or a busy MIDI controller can never change the timing of a scheduled switch. */
export function playCue(
  p: Project,
  list: SetList,
  cells: Cells,
  at: number,
  whole = true,
  source?: Scene,
): SetList {
  const grid = meter(p),
    stop = grid.start(barCount)
  if (at >= stop - eps) throw Error('This set ends at bar 64. Rewind to start a new take.')
  const before = list.filter((e) => e.at < at - eps)
  const event: Cue = {
    at,
    changes: changes(p, cells, at, whole, source),
    ...(source ? { title: named(source) } : {}),
  }
  if (!whole) {
    const same = list.find((e) => Math.abs(e.at - at) < eps)
    const combined = same ? { ...same, changes: { ...same.changes, ...event.changes } } : event
    if (list.length >= 2048 && !same) throw Error('Capture this take before launching more cells.')
    // Manual cell launches override a single track until its next scheduled change.
    return [...before, combined, ...list.filter((e) => e.at > at + eps && e.auto)]
  }
  const result = [...before, event]
  const scenes = sceneList(p)
  while (source?.follow && result.length <= 2048) {
    at = grid.beatAt(grid.barsAt(at) + source.bars)
    if (at >= stop - eps) break
    const i =
      source.follow === 'next'
        ? (scenes.findIndex((s) => s.id === source!.id) + 1) % scenes.length
        : source.follow === 'first'
          ? 0
          : source.follow === 'jump'
            ? scenes.findIndex((s) => s.id === source!.target)
            : -1
    source = scenes[i]
    result.push({
      at,
      auto: true,
      changes: changes(p, scene(p, i), at, true, source),
      title: source ? named(source) : { id: 'end', name: 'Stop', color: '#a1a6b3' },
    })
  }
  if (result.length > 2048) throw Error('Capture this take before launching more scenes.')
  return result
}
type Lanes = Map<string, Cell[]>
const lists = new WeakMap<SetList, Lanes>()
export function laneList(list: SetList) {
  let lanes = lists.get(list)
  if (lanes) return lanes
  lanes = new Map()
  for (const cue of list)
    for (const [id, c] of Object.entries(cue.changes)) {
      const lane = lanes.get(id)
      if (lane) lane.push(c)
      else lanes.set(id, [c])
    }
  lists.set(list, lanes)
  return lanes
}
export function nextIn<T extends { at: number }>(rows: T[], beat: number) {
  let a = 0,
    b = rows.length
  while (a < b) {
    const m = (a + b) >>> 1
    if (rows[m].at <= beat + eps) a = m + 1
    else b = m
  }
  return a
}
export function liveAt(p: Project, list: SetList, at: number, includingQueue = false) {
  const cells: Cells = Object.create(null)
  const lanes = laneList(list)
  for (const t of p.tracks) {
    const row = lanes.get(t.id)
    if (!row) continue
    const i = nextIn(row, at)
    let c = row[i - 1]
    if (includingQueue && row[i] && !list.find((e) => e.at === row[i].at)?.auto) c = row[i]
    if (!c?.clip) continue
    const source = t.clips.find((r) => r.id === c.clip)
    if (source && (!c.once || at < c.at + source.duration - eps)) cells[t.id] = c
  }
  return cells
}
function playRow(p: Project, t: Track, lane: Cell[], end: number, permanent = false) {
  const result: Clip[] = []
  const lookup = new Map(t.clips.map((c) => [c.id, c]))
  for (let i = 0; i < lane.length; i++) {
    const { clip, at, once } = lane[i]
    if (at >= end - eps) break
    const c = lookup.get(clip)
    if (!c) continue
    const stop = Math.min(end, lane[i + 1]?.at ?? Infinity)
    const step = c.duration < 0.5 ? meter(p).at(at).size : c.duration
    for (let pos = at; pos < stop - eps; pos += step) {
      const part = c.duration > stop - pos + eps ? sliceClip(c, 0, stop - pos, p.bpm) : c
      const row = { ...part, id: permanent ? uid() : c.id + '_' + pos, start: pos, muted: false }
      if (permanent) result.push(row)
      else for (const piece of unroll(row, p.bpm)) result.push(piece)
      if (once) break
    }
  }
  return result
}
const repeats = new WeakMap<Track['clips'], { lane: Cell[]; grid: MeterMap; bpm: number; clips: Clip[] }>()
const silent: Cell[] = []
const laneSource = new WeakMap<Clip[], { clips: Clip[]; lane: Cell[] }>()
export function gridLane(t: Track) {
  return laneSource.get(t.clips)
}
// The length of the currently playing clip may get shorter when we queue a
// change. It should keep sounding unbroken until the actual switch.
export function switchBeat(previous: Track | undefined, next: Track) {
  const a = previous && gridLane(previous),
    b = gridLane(next)
  if (!a || !b || a.clips !== b.clips) return
  let i = 0
  while (i < a.lane.length && a.lane[i] === b.lane[i]) i++
  return Math.min(a.lane[i]?.at ?? Infinity, b.lane[i]?.at ?? Infinity)
}
export function liveProject(p: Project, list: SetList): Project {
  const grid = meter(p),
    end = grid.start(barCount)
  const lanes = laneList(list)
  const tracks = p.tracks.map((t) => {
    const lane = lanes.get(t.id) || silent
    const memo = repeats.get(t.clips)
    if (
      memo &&
      memo.grid === grid &&
      p.bpm === memo.bpm &&
      memo.lane.length === lane.length &&
      lane.every((x, i) => x === memo.lane[i])
    )
      return { ...t, clips: memo.clips, automation: undefined, curves: undefined }
    const clips = playRow(p, t, lane, end)
    repeats.set(t.clips, { lane, grid, bpm: p.bpm, clips })
    laneSource.set(clips, { clips: t.clips, lane })
    return { ...t, clips, automation: undefined, curves: undefined }
  })
  return { ...p, loopStart: 0, loopEnd: end, tracks }
}
export function performanceProject(p: Project, cells: Cells) {
  const events = new Map<number, Cells>()
  function set(id: string, c: Cell) {
    const changes = events.get(c.at) || Object.create(null)
    changes[id] = c
    events.set(c.at, changes)
  }
  for (const [id, c] of Object.entries(cells)) {
    if (c.previous) set(id, { clip: c.previous, at: c.priorAt || 0 })
    set(id, c)
  }
  return liveProject(
    p,
    [...events].map(([at, changes]) => ({ at, changes })).sort((a, b) => a.at - b.at),
  )
}

function lastRegion(p: Project) {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
}
function check(p: Project) {
  let clips = 0,
    notes = 0
  for (const t of p.tracks) {
    if (t.clips.length > 2048) throw Error('Too many regions on ' + t.name + '. Try fewer bars.')
    clips += t.clips.length
    for (const c of t.clips) notes += c.notes.length
  }
  if (clips > 16384 || notes > 250000)
    throw Error('Try a shorter performance. The song would exceed the note or region limit.')
  if ((p.markers?.length ?? 0) > 1024) throw Error('Too many markers. Try turning off scene markers.')
  return p
}
export function appendScene(p: Project, cells: Cells, bars: number, title?: Cue['title']) {
  const grid = meter(p),
    start = grid.ceil(lastRegion(p)),
    stop = grid.start(grid.bar(start) + bars)
  if (stop > 32768) throw Error('This scene would exceed the song length limit.')
  let added = 0
  const tracks = p.tracks.map((t) => {
    const c = cells[t.id]
    if (!c?.clip) return t
    const clips = playRow(p, t, [{ ...c, at: start }], stop, true).map((clip) => ({
      ...clip,
      player: undefined,
    }))
    added += clips.length
    return clips.length ? { ...t, clips: [...t.clips, ...clips] } : t
  })
  if (!added) throw Error('Launch a clip or scene to capture first.')
  const markers = [...(p.markers || [])]
  if (markers.length < 1024 && !markers.some((m) => m.beat === start))
    markers.push({
      id: uid(),
      name: title?.name || 'Scene ' + (markers.length + 1),
      beat: start,
      color: title?.color || colors[0],
    })
  return check({ ...p, tracks, markers, loopStart: start, loopEnd: stop })
}
// The live grid bypasses track automation. Match that mix inside the new bars
// and retain the original curve (including its value at both outer edges).
function neutral(t: Track, from: number, to: number) {
  let track = t
  const gap = 0.0001
  for (const param of lanes) {
    const curve = orderedPoints(points(t, param))
    if (!curve.length) continue
    const a = Math.max(0, from - gap),
      b = Math.min(32768, to + gap)
    const base = initial(t, param)
    const next = [
      ...curve.filter((p) => p.beat < a),
      ...(from > gap ? [{ beat: a, value: valueAt(curve, a) }] : []),
      { beat: from, value: base },
      { beat: to, value: base },
      ...(b > to ? [{ beat: b, value: valueAt(curve, b) }] : []),
      ...curve.filter((p) => p.beat > b),
    ]
    if (next.length > 16384) throw Error('Simplify automation on ' + t.name + ' first.')
    track = { ...track, ...curvePatch(track, param, next) }
  }
  return track
}
export type CaptureOptions = { from: number; to: number; markers: boolean; conductor: boolean }
export function captureSet(
  p: Project,
  list: SetList,
  { from, to, markers: mark, conductor }: CaptureOptions,
) {
  const grid = meter(p),
    start = grid.ceil(lastRegion(p)),
    stop = start + to - from
  if (to - from < 0.01 || from < 0 || to > grid.start(barCount) + eps) throw Error('Choose the bars to keep.')
  if (stop > 32768) throw Error('This performance would exceed the song length limit.')
  const lanes = laneList(list)
  let added = 0
  const tracks = p.tracks.map((t) => {
    const row = lanes.get(t.id)
    if (!row) return t
    const clips = playRow(p, t, row, to, true).flatMap((c) => {
      const end = c.start + c.duration
      if (end <= from + eps) return []
      const parts = c.start < from ? slices(c, from - c.start, end - from, p.bpm) : [c]
      // Keep what was heard. A player would vary its part in the new bars.
      return parts.map((part) => ({
        ...part,
        player: undefined,
        start: start + Math.max(0, part.start - from),
      }))
    })
    added += clips.length
    return clips.length ? { ...neutral(t, start, stop), clips: [...t.clips, ...clips] } : t
  })
  if (!added) throw Error('No regions in this take. Launch a scene or select a longer range.')
  const markers = [...(p.markers || [])]
  if (mark) {
    let last: Cue['title']
    for (const e of list) if (e.at <= from) last = e.title || last
    const cue = (beat: number, title?: Cue['title']) => {
      if (!markers.some((m) => Math.abs(m.beat - beat) < eps))
        markers.push({ id: uid(), name: title?.name || 'Live take', color: title?.color || colors[0], beat })
    }
    cue(start, last)
    for (const e of list)
      if (e.at > from + eps && e.at < to - eps && e.title) cue(start + e.at - from, e.title)
  }
  // Copy the exact tempo and meter map, including partial ramps, only across
  // the newly appended bars. The conductor to either side stays in place.
  const parts = [
    { from: 0, to: start },
    { from, to },
    { from: stop, to: Infinity },
  ].filter((a) => a.to > a.from)
  const map =
    conductor && (p.meters?.length || p.tempos?.length)
      ? { ...joinTempo(p, parts), ...joinMeter(p, parts) }
      : {}
  return check({ ...p, ...map, tracks, markers, loopStart: start, loopEnd: stop })
}
