import { maxChords, replaceChords, songChords, type Chord } from '../chords'
import { meter, timing } from '../conductor'
import { sourceClock } from '../drumHits'
import { uid, type Clip, type Project, type TempoPoint } from '../model'
import { loopCore, passLength } from '../regionLoops'
import { captureTiming } from '../tempoEdits'
import type { Ask, Heard, Listening } from './listen'

const together = (a: Clip, b: Clip) =>
  !!b.audio &&
  Math.abs(a.start - b.start) < 1e-6 &&
  Math.abs(a.duration - b.duration) < 1e-6 &&
  a.sourceBpm === b.sourceBpm &&
  JSON.stringify(a.sourceTempos) === JSON.stringify(b.sourceTempos) &&
  !!a.reverse === !!b.reverse
/** The recording and any parts split from it, which must move as one. */
const family = (p: Project, clip: Clip) =>
  p.tracks.flatMap((t) => t.clips).filter((c) => c.id === clip.id || together(clip, c))

/** The song can take its speed from a recording when nothing else depends on the old one. */
export function canLead(p: Project, clip: Clip) {
  const all = p.tracks.flatMap((t) => t.clips)
  return !clip.loop && !clip.reverse && !p.meters?.length && family(p, clip).length === all.length
}

/** Ask about the beats the song already has under a region. */
export function songGrid(p: Project, region: Clip): Ask {
  const clip = loopCore(region),
    clock = sourceClock(p, clip),
    map = meter(p)
  const first = Math.ceil(clip.start - 1e-6),
    end = clip.start + clip.duration
  const total = clock.seconds(clip.duration)
  const heardAt = (beat: number) =>
    clip.reverse ? total - clock.seconds(clip.duration - beat) : clock.seconds(beat)
  const grid: number[] = []
  for (let b = first; b <= end + 1e-6; b++) grid.push(heardAt(Math.min(clip.duration, b - clip.start)))
  const bar = map.at(clip.start).size
  const next = map.start(Math.ceil(map.barsAt(first) - 1e-6))
  return { bar, grid, pickup: Math.round(next - first) }
}

const toChords = (heard: Heard[], at: (beat: number) => number, semitones: number): Chord[] =>
  heard.slice(0, maxChords).map(({ from, to, root, quality, bass }) => ({
    id: uid(),
    root: (((root + semitones) % 12) + 12) % 12,
    quality,
    ...(bass === undefined ? {} : { bass: (((bass + semitones) % 12) + 12) % 12 }),
    beat: at(from),
    duration: at(to) - at(from),
  }))

/** Lay the chords over a region without moving anything. */
export function placeChords(p: Project, region: Clip, heard: Listening): Project {
  const first = Math.ceil(region.start - 1e-6)
  const once = toChords(heard.chords, (b) => first + b, region.pitch ?? 0)
  const end = region.start + region.duration,
    pass = passLength(region)
  const found: Chord[] = []
  // A looped region plays the same chords again on every pass.
  for (
    let ahead = 0;
    once.length && ahead < region.duration - 1e-6 && found.length < maxChords;
    ahead += pass
  )
    for (const c of once) {
      const beat = c.beat + ahead,
        duration = Math.min(c.duration, end - beat)
      if (duration > 0.01) found.push(ahead ? { ...c, id: uid(), beat, duration } : { ...c, duration })
    }
  return { ...p, chords: replaceChords(songChords(p), found) }
}

/** Give the song the recording's speed, then line its first full bar up with a bar line. */
export function followRecording(p: Project, clip: Clip, heard: Listening): Project {
  const { runs, pickup } = heard
  if (!runs.length) throw Error('No clear beat was found. Turn off matching the speed, then try again.')
  if (runs.some((r) => !(r.bpm >= 20 && r.bpm <= 400)))
    throw Error('The speed changes too much to follow. Turn off matching the speed, then try again.')
  const count = heard.beats.length
  const tidy = (bpm: number) => {
    // Most songs were made at a whole number. Use it if it holds to the end.
    const whole = Math.round(bpm)
    return runs.length === 1 && Math.abs(60 / whole - 60 / bpm) * count < 0.04 ? whole : +bpm.toFixed(3)
  }
  const bpm = tidy(runs[0].bpm)
  const seconds = sourceClock(p, clip).seconds(clip.duration)
  const lead = (runs[0].at * bpm) / 60 // beats of recording before the first beat
  const bar = meter(p).at(0).size
  let zero = ((-pickup % bar) + bar) % bar // the first beat's place in the song
  // A sliver before the bar line is only the breath before the first note.
  while (zero - lead < -0.2) zero += bar
  let start = zero - lead,
    trim = 0
  if (start < 0) {
    trim = (-start * 60) / bpm
    start = 0
  }
  const tempos: TempoPoint[] = runs
    .slice(1)
    .map((r) => ({ id: uid(), beat: zero + r.beat, bpm: +r.bpm.toFixed(3) }))
  const next = { ...p, bpm, tempos: tempos.length ? tempos : undefined }
  const moved = captureTiming(next, start, seconds - trim)
  const members = new Set(family(p, clip).map((c) => c.id))
  const tracks = p.tracks.map((t) => ({
    ...t,
    clips: t.clips.map((c) =>
      members.has(c.id)
        ? { ...c, sourceTempos: undefined, ...moved, start, offset: (c.offset || 0) + trim }
        : c,
    ),
  }))
  // Beats are whole numbers now, wherever the recording's speed went.
  const end = start + moved.duration
  const found = toChords(heard.chords, (b) => Math.min(end, zero + b), clip.pitch ?? 0).filter(
    (c) => c.duration > 0.01,
  )
  const whole = p.loopStart === 0
  return {
    ...next,
    tracks,
    chords: replaceChords(songChords(p), found, 0, Math.max(end, timing(next).beat(seconds))),
    ...(whole ? { loopEnd: Math.max(p.loopEnd, Math.ceil(end / bar) * bar) } : {}),
  }
}
