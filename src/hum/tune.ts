import { clamp, uid, type Clip, type Note, type Project, type Track } from '../model'
import { timing, meter } from '../conductor'
import type { Doubt, Hummed } from './notes'
import { captureTiming, sourceMap } from '../tempoEdits'
import { onBeat } from './timing'

/** A note on the page, with what Forma thinks of it until someone settles it. */
export type Draft = Hummed & { id: string }
export const draft = (notes: Hummed[]): Draft[] => notes.map((n) => ({ ...n, id: uid() }))
const settle = (n: Draft): Draft => ({ ...n, doubt: undefined, risk: 0 })
const swap = (list: Draft[], id: string, change: (n: Draft) => Draft[]) =>
  list.flatMap((n) => (n.id === id ? change(n) : [n]))

export const approve = (list: Draft[], id: string) => swap(list, id, (n) => [settle(n)])
export const remove = (list: Draft[], id: string) => swap(list, id, () => [])
export const repitch = (list: Draft[], id: string, pitch: number) =>
  swap(list, id, (n) => [{ ...settle(n), pitch: clamp(Math.round(pitch), 0, 127) }])
export const octave = (list: Draft[], by: number) =>
  list.some((n) => n.pitch + 12 * by < 0 || n.pitch + 12 * by > 127)
    ? list
    : list.map((n) => ({
        ...n,
        pitch: n.pitch + 12 * by,
        other: n.other + 12 * by,
      }))
/** Cut a note where the voice dips most, or in the middle. */
export function halve(list: Draft[], id: string, level?: Float32Array, hop = 0.01) {
  return swap(list, id, (n) => {
    if (n.end - n.start < 0.12) return [n]
    let at = (n.start + n.end) / 2
    if (level) {
      const from = Math.ceil((n.start + 0.06) / hop),
        to = Math.floor((n.end - 0.06) / hop)
      let most = 1.5
      for (let i = from; i < to; i++) {
        const near = (d: number) => Math.max(level[i + d] ?? -200, level[i + 2 * d] ?? -200)
        const dip = Math.min(near(-3), near(3)) - level[i]
        if (dip > most) {
          most = dip
          at = i * hop
        }
      }
    }
    return [
      { ...settle(n), end: at },
      { ...settle(n), id: uid(), start: at },
    ]
  })
}
/** Hold a note through the one after it. The longer of the two keeps its pitch. */
export function join(list: Draft[], id: string) {
  const i = list.findIndex((n) => n.id === id),
    a = list[i],
    b = list[i + 1]
  if (!a || !b) return list
  const main = b.end - b.start > a.end - a.start ? b : a
  return [
    ...list.slice(0, i),
    { ...settle(main), id: a.id, start: a.start, end: b.end },
    ...list.slice(i + 2),
  ]
}
export const unsureOf = (list: Draft[]) => list.filter((n) => n.doubt)
/** The next note to look at, going round to the start. */
export function nextUnsure(list: Draft[], after?: string, back = false) {
  const i = list.findIndex((n) => n.id === after)
  const turn = back
    ? [...list.slice(0, Math.max(0, i)).reverse(), ...list.slice(i + 1).reverse()]
    : [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))]
  return turn.find((n) => n.doubt)
}

export const reasons: Record<Doubt, (n: Draft, name: (pitch: number) => string) => string> = {
  between: (n, name) =>
    `You sang between ${name(Math.min(n.pitch, n.other))} and ${name(Math.max(n.pitch, n.other))}.`,
  octave: () => 'This is a very big jump. It may be an octave out.',
  two: () => 'This may be two notes sung as one.',
  same: () => 'This may belong to the note before it.',
  short: () => 'This is very short. It may only be a slide or a breath.',
  faint: () => 'This was quiet or hard to hear.',
  sliding: () => 'The pitch moved a lot here.',
}

export type Placing = {
  /** Where the region starts in the song, in beats. */
  at: number
  /** Snap to this many beats, or keep the timing as hummed. */
  grid?: number
  /** Start on the first note and count beats from there, rather than lining up with the recording. */
  fresh?: boolean
  /** Reads a region that is trimmed, stretched or played at another speed. */
  beat?: (seconds: number) => number
}
/** The finished notes as a region. */
export function toClip(p: Project, list: Draft[], { at, grid, fresh, beat }: Placing): Clip {
  const clock = timing(p),
    first = fresh ? (list[0]?.start ?? 0) : 0
  const place = (s: number) => (beat && !fresh ? beat(s) : clock.advance(at, Math.max(0, s - first)) - at)
  const starts =
    grid && fresh
      ? onBeat(
          list.map((n) => n.start),
          60 / clock.span(at, at + 1),
          grid,
        )
      : list.map((n) => {
          const b = place(n.start)
          return Math.max(0, grid ? Math.round((at + b) / grid) * grid - at : b)
        })
  const notes: Note[] = []
  list.forEach((n, i) => {
    const long = place(n.end) - place(n.start)
    const start = starts[i],
      next = starts[i + 1] ?? Infinity
    // Two notes that land together were one wobble or a grace note. Keep the longer.
    const last = notes.at(-1)
    if (last && start <= last.start + 1e-6) {
      if (long > last.duration)
        Object.assign(last, {
          pitch: n.pitch,
          duration: long,
          velocity: n.velocity,
        })
      return
    }
    const whole = grid ? Math.max(grid, Math.round(long / grid) * grid) : long
    notes.push({
      id: uid(),
      pitch: n.pitch,
      start,
      duration: Math.max(0.02, Math.min(whole, next - start)),
      velocity: n.velocity,
    })
  })
  const end = notes.reduce((most, n) => Math.max(most, n.start + n.duration), 1)
  // Finish on a bar line, so the region loops.
  const bars = meter(p)
  const stop = bars.start(Math.ceil(bars.barsAt(at + end) - 1e-6))
  return {
    id: uid(),
    name: 'Hummed tune',
    start: at,
    duration: Math.max(end, stop - at),
    notes,
  }
}

/** Tracks with nothing in them leave the speed free to change. */
export const isBare = (p: Project, except?: string) =>
  !p.tempos?.length &&
  !p.meters?.length &&
  !p.chords?.length &&
  p.tracks.every((t: Track) => t.clips.every((c) => c.id === except))

/** What to keep of the recording beside the notes: silent, and starting on the first note. */
export function besideNotes(p: Project, clip: Clip, list: Draft[], at: number): Clip {
  const first = list[0]?.start ?? 0
  const seconds = sourceMap(clip, p.bpm).seconds(clip.duration)
  const moved = captureTiming(p, at, Math.max(0.05, seconds - first))
  return {
    ...clip,
    sourceTempos: undefined,
    ...moved,
    start: at,
    offset: (clip.offset || 0) + first,
    muted: true,
  }
}
