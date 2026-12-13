import { type Doc, type Item, nano } from '../suite/model'
import { type Plan, limit } from './beats'
import { enabled, end, unlocked } from './timeline'

type Point = { at: number; high: boolean; hold: boolean }
export type Pulse = { clip: Item; peak: number; points: Point[]; hits: number[] }

// Cuts need an opening and a closing boundary even when there's no beat.
// A motion accent needs a real hit, plus room to come back down. Work in
// sequence frames first so trimmed clips stay in phase with the soundtrack.
export function planPulse(
  d: Doc,
  selection: Item[],
  rhythm: Plan,
  amount: number,
  decay: number,
): Pulse | string {
  const [clip] = selection
  if (selection.length !== 1 || !d.items.includes(clip) || clip.type === 'audio' || clip.type === 'adjust')
    return 'Select a single picture or title on the timeline first.'
  if (!unlocked(d, clip)) return 'Unlock the clip and its track to add motion.'
  if (clip.hidden || !enabled(d).some((l) => l.id === clip.lane))
    return 'Show the picture and its track to add motion.'
  if (clip.keys?.some((k) => k.values.scale !== undefined))
    return 'This clip already has Scale keys. Choose another clip or edit its motion curves.'
  const peak = clip.scale * (1 + amount / 100)
  if (!(peak > clip.scale && peak <= 100)) return 'Lower the amount or the scale of this clip.'
  const { from, to, phase, bpm, every, mode, hits } = rhythm
  const fps = d.fps,
    a = Math.max(clip.start, from),
    b = Math.min(end(clip), to)
  if (!(a < b)) return 'Include the selected clip in the range.'
  if (mode === 'Accents' && !hits?.length) return 'Detect beats to find accents first.'
  const gap = (60 * every) / bpm
  if (!(bpm >= 20 && bpm <= 400 && every >= 0.25 && every <= 16 && Math.abs(phase) <= 4 && decay > 0))
    return 'Check the tempo and spacing.'
  const chosen: { at: number; frame: number }[] = []
  const add = (at: number) => {
    if (chosen.length > limit) return
    const f = Math.max(Math.ceil((a - 1e-7) * fps), Math.round(at * fps + 1e-9))
    if (at < a - 1e-7 || at >= b - 1e-7 || (f + 1) / fps > b + 1e-7) return
    // At 25 fps a half-second spans alternately 12 and 13 frames.
    // Enforce musical spacing in seconds; reserve one recovery frame separately.
    if (
      chosen.some(
        (hit) => Math.abs(f - hit.frame) < 2 || (mode === 'Accents' && Math.abs(at - hit.at) < gap - 1e-7),
      )
    )
      return
    chosen.push({ at, frame: f })
  }
  if (mode === 'Tempo') {
    const zero = from + phase
    for (let k = Math.ceil((a - zero - 1e-7) / gap); zero + gap * k < b && chosen.length <= limit; k++)
      add(zero + gap * k)
  } else if (mode === 'Markers') {
    for (const m of d.markers.slice().sort((x, y) => x.at - y.at)) add(m.at)
  } else {
    // The detector returns strongest first. Resolve collisions before sorting.
    for (const t of hits ?? []) add(t + phase)
  }
  const frames = chosen.map((hit) => hit.frame)
  if (!frames.length) return 'No beats fit this clip. Change the rhythm or range, or add a marker with M.'
  if (frames.length > limit) return 'Choose a shorter range or wider spacing for up to ' + limit + ' pulses.'
  frames.sort((x, y) => x - y)
  const back = Math.max(1, Math.round((decay * fps) / 1000))
  const points: Point[] = []
  const push = (time: number, high: boolean) => {
    const at = Math.max(0, Math.min(clip.duration, time - clip.start))
    // A hit on In needs a neutral anchor before it. Do not fade up
    // on earlier subframes when scrubbing or exporting a second range.
    if (at - (points.at(-1)?.at ?? -1) > 1e-7) points.push({ at, high, hold: !high && time < a - 1e-7 })
  }
  for (const [j, f] of frames.entries()) {
    const t = f / fps
    if (t > clip.start + 1e-7) push(Math.max(clip.start, (f - 1) / fps), false)
    push(t, true)
    push(Math.min(b, (f + back) / fps, ((frames[j + 1] ?? Infinity) - 1) / fps), false)
  }
  return { clip, peak, points, hits: frames.map((f) => f / fps) }
}

// Add Scale to a shared key without changing interpolation on its other
// channels. The project stores ordinary, editable keys, not a new effect.
export function withPulse(d: Doc, pulse: Pulse) {
  const { clip, peak, points } = pulse
  if (!d.items.includes(clip)) throw Error('The clip changed. Check the selection and try again.')
  const keys = [...(clip.keys ?? [])]
  for (const { at, high, hold } of points) {
    const scale = high ? peak : clip.scale
    const ease = high ? 'out' : hold ? 'hold' : 'smooth'
    const idx = keys.findIndex((k) => Math.abs(k.at - at) < 1e-7)
    if (idx === -1) keys.push({ id: nano(), at, ease, values: { scale } })
    else {
      const k = keys[idx]
      keys[idx] = { ...k, values: { ...k.values, scale }, curves: { ...k.curves, scale: { mode: ease } } }
    }
    if (keys.length > 4096) throw Error('Choose fewer beats. This clip can hold 4,096 keys.')
  }
  keys.sort((x, y) => x.at - y.at)
  return { ...d, items: d.items.map((i) => (i === clip ? { ...i, keys } : i)) }
}
