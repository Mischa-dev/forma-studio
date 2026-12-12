import {
  type Doc,
  type Item,
  type Lane,
  type Keyframe,
  type Source,
  linearChannels,
  clamp,
  round,
  nano,
  item,
  lane,
} from '../suite/model'
import { trimLyrics } from '../suite/karaoke'
import { trimWindows } from '../suite/windows'
// A last shot may be shorter than a frame. Use the monitor's tiny
// end margin, not a whole frame, for both display and still exports.
export const monitorTime = (at: number, duration: number) => clamp(at, 0, Math.max(0, duration - 0.00001))
export const frame = (n: number, fps: number) => round(Math.round(n * fps) / fps, 7)
export const end = (i: Item) => i.start + i.duration
export const active = (i: Item, t: number) => t >= i.start - 1e-7 && t < end(i) - 1e-7
export const sourceTime = (i: Item, t: number) => Math.max(0, i.offset + (t - i.start) * i.speed)
export const canHear = (i: Item) => i.type === 'video' || i.type === 'audio'
export const hasAudio = (d: Doc, i: Item) =>
  canHear(i) && d.sources.find((s) => s.id === i.source)?.hasAudio !== false
export const byTrack = (d: Doc, i: Item) => d.lanes.find((l) => l.id === i.lane)
export const unlocked = (d: Doc, i: Item) => !i.locked && !byTrack(d, i)?.locked
export const available = (i: Item, l: Lane) => (i.type === 'audio' ? l.type === 'audio' : l.type !== 'audio')
export const local = (i: Item, t: number) => clamp(t - i.start, 0, i.duration)
export function sorted(items: Item[]) {
  return items.slice().sort((a, b) => a.start - b.start)
}
export function enabled(d: Doc) {
  const solo = d.lanes.some((l) => l.solo)
  return d.lanes.filter((l) => !l.mute && (!solo || l.solo))
}
export function audible(d: Doc, i: Item) {
  const track = byTrack(d, i)
  return (
    !i.muted &&
    !i.hidden &&
    canHear(i) &&
    !!track &&
    !track.mute &&
    (track.solo || !d.lanes.some((l) => l.solo))
  )
}
export function stack(d: Doc, t: number) {
  const show = new Map(enabled(d).map((x, k) => [x.id, k]))
  return d.items
    .filter((i) => i.type !== 'audio' && !i.hidden && i.lane && show.has(i.lane) && active(i, t))
    .sort((a, b) => show.get(b.lane!)! - show.get(a.lane!)! || a.start - b.start)
}
import { atValue, slicedKeys } from './animation/curves'
export { atValue, ease } from './animation/curves'
export function tween(i: Item, t: number) {
  if (!i.keys?.length) return i
  const o = { ...i }
  for (const ch of linearChannels) o[ch] = atValue(i, ch, local(i, t))
  return o
}
function exactKey(i: Item, offset: number) {
  return i.keys?.find((k) => Math.abs(k.at - offset) < 1e-7)
}
export function keyAt(i: Item, t: number, fps: number) {
  // The time inspector seeks to an exact offset, including halfway between
  // frames. Prefer that key before falling back to the usual snapped lookup.
  const offset = local(i, t)
  const exact = exactKey(i, offset)
  if (exact) return exact
  const at = clamp(frame(t - i.start, fps), 0, i.duration)
  // A preset can sit on the frame beside an unrelated subframe key.
  // Preserve frame eligibility but choose the closest key to the playhead,
  // even when the clip starts between project frames.
  let match: Keyframe | undefined
  let distance = Infinity
  for (const key of i.keys ?? []) {
    if (Math.abs(key.at - at) >= 0.49 / fps) continue
    const delta = Math.abs(key.at - offset)
    if (delta < distance) {
      match = key
      distance = delta
    }
  }
  return match
}
export function setKey(
  i: Item,
  t: number,
  fps: number,
  values: Keyframe['values'],
  mode?: Keyframe['ease'],
  target: 'playhead' | 'frame' = 'playhead',
) {
  const at = clamp(frame(t - i.start, fps), 0, i.duration)
  // Generated presets belong on the frame grid, not on a nearby position
  // or audio key. Direct edits still follow an exact keyframe seek.
  const old = target === 'frame' ? exactKey(i, at) : keyAt(i, t, fps)
  if (!old && (i.keys?.length || 0) >= 4096)
    throw Error('Split this clip before adding more than 4,096 keys.')
  const curves = { ...old?.curves }
  // A position preset can share a frame with an opacity or audio curve.
  // Preserve the other channels, including their legacy interpolation.
  const ease = mode || old?.ease || 'smooth'
  if (old)
    for (const ch of linearChannels) {
      if (values[ch] !== undefined) {
        if (mode || old.values[ch] === undefined) delete curves[ch]
      } else if (old.values[ch] !== undefined && !curves[ch] && ease !== old.ease)
        curves[ch] = { mode: old.ease }
    }
  const key: Keyframe = {
    id: old?.id || nano(),
    at: old?.at ?? at,
    ease,
    curves: Object.keys(curves).length ? curves : undefined,
    values: { ...old?.values, ...values },
  }
  const keys = [...(i.keys || []).filter((k) => k !== old), key].sort((a, b) => a.at - b.at)
  return { ...i, keys }
}
export function modify(i: Item, patch: Partial<Item>, t: number, fps: number, autokey: boolean) {
  const next = { ...i, ...patch },
    add: Keyframe['values'] = {}
  for (const channel of linearChannels) {
    const value = patch[channel]
    if (value === undefined || value === atValue(i, channel, local(i, t))) continue
    if (autokey || i.keys?.some((k) => k.values[channel] !== undefined)) {
      add[channel] = value
      next[channel] = i[channel]
    }
  }
  return Object.keys(add).length ? setKey(next, t, fps, add) : next
}
export function fadeValue(inTime: number, outTime: number, at: number, duration: number) {
  return clamp(Math.min(inTime > 0 ? at / inTime : 1, outTime > 0 ? (duration - at) / outTime : 1), 0, 1)
}
export function audioGain(i: Item, t: number) {
  const at = local(i, t)
  return atValue(i, 'volume', at) * fadeValue(i.audioIn || 0, i.audioOut || 0, at, i.duration)
}
export function trim(i: Item, from: number, to: number, fps: number, src?: Source) {
  const min = Math.min(i.duration, 1 / fps)
  const source = !!src?.duration && canHear(i)
  const first = source ? i.start - i.offset / i.speed : 0
  const last = source ? i.start + ((src?.duration || 0) - i.offset) / i.speed : 86400
  const start = clamp(from, Math.max(0, first), last - min)
  const stop = clamp(to, start + min, last)
  const offset = source ? Math.max(0, i.offset + (start - i.start) * i.speed) : 0
  const duration = Math.max(0.001, stop - start)
  return {
    ...i,
    start: Math.max(0, start),
    duration,
    offset,
    fadeIn: Math.min(i.fadeIn || 0, duration),
    fadeOut: Math.min(i.fadeOut || 0, duration),
    audioIn: Math.min(i.audioIn || 0, duration),
    audioOut: Math.min(i.audioOut || 0, duration),
    lyrics: trimLyrics(i, start, stop),
    windows: trimWindows(i, start - i.start, stop - i.start),
    keys: slicedKeys(i, start - i.start, stop - i.start),
  }
}
export function split(d: Doc, ids: string[], t: number) {
  t = frame(t, d.fps)
  const right: string[] = [],
    items: Item[] = []
  for (const i of d.items) {
    if (
      !unlocked(d, i) ||
      (ids.length && !ids.includes(i.id)) ||
      t - i.start < 0.98 / d.fps ||
      end(i) - t < 0.98 / d.fps
    ) {
      items.push(i)
      continue
    }
    const src = d.sources.find((a) => a.id === i.source)
    const a = trim(i, i.start, t, d.fps, src),
      b = trim(i, t, end(i), d.fps, src)
    const id = nano()
    right.push(id)
    items.push(
      { ...a, transitionOut: 'none', fadeOut: 0, audioOut: 0 },
      { ...b, id, transitionIn: 'none', fadeIn: 0, audioIn: 0 },
    )
  }
  return { doc: right.length ? { ...d, items } : d, ids: right }
}
export function changeSpeed(i: Item, speed: number) {
  const ratio = i.speed / speed
  return {
    ...i,
    speed,
    duration: clamp(i.duration * ratio, 0.001, 86400),
    audioIn: (i.audioIn || 0) * ratio,
    audioOut: (i.audioOut || 0) * ratio,
    fadeIn: (i.fadeIn || 0) * ratio,
    fadeOut: (i.fadeOut || 0) * ratio,
    windows: i.windows?.map((m) => ({
      ...m,
      keys: m.keys.map((k) => ({ ...k, at: Math.min(86400, k.at * ratio) })),
    })),
    keys: i.keys?.map((k) => ({ ...k, at: k.at * ratio })),
  }
}
export function removeClips(d: Doc, ids: string[], ripple = false) {
  const gone = d.items.filter((i) => ids.includes(i.id) && unlocked(d, i))
  if (!gone.length) return d
  const items = d.items.filter((i) => !gone.includes(i))
  if (!ripple) return { ...d, items }
  // Collapse only the union of deleted intervals on each affected track.
  const ranges = new Map<string, Array<[number, number]>>()
  for (const i of sorted(gone)) {
    const row = ranges.get(i.lane!) || [],
      last = row.at(-1)
    if (last && last[1] >= i.start) last[1] = Math.max(last[1], end(i))
    else row.push([i.start, end(i)])
    ranges.set(i.lane!, row)
  }
  return {
    ...d,
    items: items.map((i) => {
      const list = ranges.get(i.lane!)
      if (!list || !unlocked(d, i)) return i
      const shift = list.reduce((a, [from, to]) => a + (to <= i.start + 0.00001 ? to - from : 0), 0)
      return shift ? { ...i, start: Math.max(0, i.start - shift) } : i
    }),
  }
}
export function slip(i: Item, src: Source, delta: number) {
  return {
    ...i,
    offset: clamp(i.offset + delta * i.speed, 0, Math.max(0, src.duration - i.duration * i.speed)),
  }
}
export function snapTime(
  d: Doc,
  t: number,
  zoom: number,
  ignored: string[],
  play: number,
  beat = false,
  extra = 0,
) {
  const unit = 60 / d.bpm,
    threshold = 8 / zoom
  let best = threshold,
    delta = 0
  const points = [0, play, ...d.markers.map((m) => m.at)]
  for (const i of d.items) if (!ignored.includes(i.id)) points.push(i.start, end(i))
  for (const cur of extra ? [t, t + extra] : [t]) {
    if (beat) points.push(Math.round(cur / unit) * unit)
    for (const at of points) {
      const diff = Math.abs(at - cur)
      if (diff < best) {
        best = diff
        delta = at - cur
      }
    }
  }
  return { time: Math.max(0, frame(t + delta, d.fps)), matched: best < threshold }
}
export function laneFor(d: Doc, type: Lane['type'], preferred?: string) {
  const row = d.lanes.find((l) => l.id === preferred && l.type === type && !l.locked)
  const matches = d.lanes.filter((l) => l.type === type && !l.locked)
  return row || (type === 'picture' ? matches.at(-1) : matches[0])
}
export function ensureLane(d: Doc, type: Lane['type'], preferred?: string) {
  let target = laneFor(d, type, preferred)
  if (!target) {
    if (d.lanes.length >= 64) throw Error('Unlock a track or remove one first.')
    target = lane(type, type === 'picture' ? 'Video' : type === 'audio' ? 'Audio' : 'Graphics')
    d = { ...d, lanes: type === 'audio' ? [...d.lanes, target] : [target, ...d.lanes] }
  }
  return { d, track: target }
}
export function detach(d: Doc, i: Item) {
  if (i.type !== 'video' || !hasAudio(d, i) || !unlocked(d, i)) return d
  const { track, d: doc } = ensureLane(d, 'audio')
  const sound = item('audio', i.name + ' · Audio', {
    ...i,
    id: nano(),
    name: (i.name + ' · Audio').slice(0, 240),
    type: 'audio',
    lane: track.id,
    muted: false,
    windows: undefined,
    keys: i.keys
      ?.filter((k) => k.values.volume !== undefined)
      .map((k) => ({
        ...k,
        curves: k.curves?.volume ? { volume: k.curves.volume } : undefined,
        values: { volume: k.values.volume },
      })),
  })
  return { ...doc, items: [...doc.items.map((q) => (q === i ? { ...q, muted: true } : q)), sound] }
}
export function bins(d: Doc) {
  return {
    pictures: d.sources.filter((s) => !s.mime.startsWith('audio/')),
    sounds: d.sources.filter((s) => s.mime.startsWith('audio/')),
  }
}
export { caption, captions, subtitles } from './timedText'
