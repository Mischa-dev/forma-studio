import { unroll } from '../regionLoops'
import type { Clip, Project, Track } from '../model'
import { meter, timing, type MeterMap } from '../conductor'
import { atChord, chordEnd, degree, rootOf, songChords, type Chord, type Symbol } from '../chords'
import { kitRow } from '../rhythm'
import type { Player } from './model'

/** One bar, counted in sixteenth notes. */
export type Bar = {
  index: number
  start: number
  size: number
  steps: number
  pulses: number[] // the steps you would tap your foot to
  back: number[] // the steps you would clap on
  compound: boolean // 6/8, 9/8 or 12/8
  common: boolean // patterns written for 4/4 fit this bar
}
export type Section = {
  name: string
  start: number // bar
  end: number
  energy: number
  busy: number
  thin: boolean // leave space, as in an intro or a breakdown
  build: boolean // grows towards the next section
}
export type Part = Clip & { player: Player }

const grouped = (beats: number) => {
  const groups: number[] = []
  let left = beats
  if (beats === 5) return [3, 2]
  while (left > 3) {
    groups.push(2)
    left -= 2
  }
  if (left) groups.push(left)
  return groups
}
export function barOf(grid: MeterMap, index: number): Bar {
  const start = grid.start(index),
    size = grid.start(index + 1) - start,
    m = grid.at(start)
  const steps = Math.max(1, Math.round(size * 4)),
    tick = Math.round(m.tick * 4)
  const compound = m.unit >= 8 && m.beats % 3 === 0 && m.beats >= 6
  const pulses: number[] = []
  if (m.unit <= 4) for (let s = 0; s < steps; s += 4) pulses.push(s)
  else {
    let s = 0
    const groups = compound ? Array(m.beats / 3).fill(3) : grouped(m.beats)
    for (const g of groups) {
      if (s < steps) pulses.push(s)
      s += g * tick
    }
  }
  const back =
    m.unit <= 4 && steps === 12
      ? [4, 8]
      : pulses.length === 3 && !compound
        ? [pulses[2]]
        : pulses.filter((_, i) => i % 2)
  return {
    index,
    start,
    size,
    steps,
    pulses,
    back,
    compound,
    common: m.unit <= 4 && (steps % 16 === 0 || steps === 8),
  }
}

const shapes: [RegExp, Partial<Section>][] = [
  [/pre[- ]?(chorus|hook)|build|lift|rise|ramp/i, { energy: 0.03, busy: 0.05, build: true }],
  [/post[- ]?chorus/i, { energy: 0.12, busy: 0.05 }],
  [/chorus|hook|drop|refrain/i, { energy: 0.2, busy: 0.12 }],
  [/break|ambient|quiet|strip/i, { energy: -0.3, busy: -0.35, thin: true }],
  [/intro|start/i, { energy: -0.16, busy: -0.22, thin: true }],
  [/outro|end|coda/i, { energy: -0.16, busy: -0.2, thin: true }],
  [/verse/i, { energy: -0.08, busy: -0.05 }],
  [/bridge|middle/i, { energy: -0.05, busy: 0.02 }],
  [/solo/i, { energy: 0.12, busy: 0.12 }],
]
function readSections(p: Project, grid: MeterMap): Section[] {
  const plain = (start: number, end: number, name = ''): Section => ({
    name,
    start,
    end,
    energy: 0,
    busy: 0,
    thin: false,
    build: false,
  })
  // Two markers inside one bar describe the same downbeat. The later one wins.
  const marks = new Map<number, string>()
  for (const m of [...(p.markers || [])].sort((a, b) => a.beat - b.beat))
    marks.set(Math.round(grid.barsAt(m.beat)), m.name)
  const starts = [...marks.keys()]
  const list = starts.map((start, i) => ({
    ...plain(start, starts[i + 1] ?? Infinity, marks.get(start)),
    ...shapes.find(([name]) => name.test(marks.get(start)!))?.[1],
  }))
  if (!starts.length || starts[0] > 0) list.unshift(plain(0, starts[0] ?? Infinity))
  return list
}

const voices = /vocal|vox|voice|sing|lyric|\blead\b|melod|topline|hook/i
const melodic = (t: Track) =>
  voices.test(t.name) || ((t.instrument === 'lead' || t.instrument === 'pluck') && !/arp|chord/i.test(t.name))

/** What a musician can hear from the rest of the song. */
export class Song {
  readonly grid: MeterMap
  readonly sections: Section[]
  readonly chords: Chord[]
  readonly tonic: Symbol
  readonly scale: number[]
  private bars = new Map<number, Bar>()
  private kicks = new Map<number, { at: number; step: number }[]>()
  private singing: [number, number][] = []
  private clips: { track: Track; clip: Clip }[]
  constructor(readonly project: Project) {
    this.grid = meter(project)
    this.sections = readSections(project, this.grid)
    this.chords = songChords(project)
    this.tonic = degree(project.key, 0)
    const root = Math.max(0, rootOf(project.key))
    const minor = /min|^[a-g][#b]?m$/i.test(project.key)
    this.scale = (minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((n) => (n + root) % 12)
    this.clips = project.tracks.flatMap((track) =>
      track.clips.filter((c) => !c.muted).map((clip) => ({ track, clip })),
    )
    for (const { track, clip: region } of this.clips)
      if (!melodic(track) || region.player) continue
      else if (region.audio) this.singing.push([region.start, region.start + region.duration])
      else
        for (const clip of unroll(region, project.bpm))
          for (const n of clip.notes)
            if (n.start < clip.duration)
              this.singing.push([
                clip.start + n.start,
                clip.start + Math.min(clip.duration, n.start + n.duration),
              ])
  }
  bar(index: number) {
    let bar = this.bars.get(index)
    if (!bar) this.bars.set(index, (bar = barOf(this.grid, index)))
    return bar
  }
  bpm(beat: number) {
    return timing(this.project).tempo(beat)
  }
  section(bar: number) {
    return this.sections.findLast((s) => s.start <= bar) || this.sections[0]
  }
  /** The chord to play. Hold the last one through a gap, and start from the home chord. */
  chordAt(beat: number): Symbol {
    return atChord(this.chords, beat) || this.chords.findLast((c) => chordEnd(c) <= beat + 1e-6) || this.tonic
  }
  /** Split a stretch of time where the chord changes. */
  changes(from: number, to: number) {
    const cuts = [
      from,
      ...this.chords.flatMap((c) => [c.beat, chordEnd(c)]).filter((b) => b > from + 1e-6 && b < to - 1e-6),
    ].sort((a, b) => a - b)
    const list: { from: number; to: number; chord: Symbol }[] = []
    for (const [i, a] of cuts.entries()) {
      const b = cuts[i + 1] ?? to
      if (b - a < 1e-6) continue
      const chord = this.chordAt(a),
        last = list.at(-1)
      if (last && sameChord(last.chord, chord)) last.to = b
      else list.push({ from: a, to: b, chord })
    }
    return list
  }
  /** Notes placed by the drummer change while the band is written, so read them on request. */
  hearDrums(tracks: Track[]) {
    this.kicks.clear()
    const drums = tracks.filter((t) => t.instrument === 'drums')
    const lead = drums.filter((t) => t.clips.some((c) => c.player))
    for (const t of lead.length ? lead : drums)
      for (const c of t.clips.flatMap((region) => unroll(region, this.project.bpm))) {
        if (c.muted) continue
        for (const n of c.notes) {
          if (kitRow(n.pitch) !== 36 || n.start >= c.duration || n.velocity < 0.25) continue
          const at = c.start + n.start,
            bar = this.bar(this.grid.bar(at + 0.1))
          const step = Math.round((at - bar.start) * 4 - 0.12)
          if (step < 0 || step >= bar.steps) continue
          const row = this.kicks.get(bar.index) || []
          if (!row.some((k) => k.step === step)) row.push({ at, step })
          this.kicks.set(bar.index, row)
        }
      }
  }
  kicksIn(bar: number) {
    return this.kicks.get(bar) || []
  }
  sings(from: number, to: number) {
    let sum = 0
    for (const [a, b] of this.singing) sum += Math.max(0, Math.min(b, to) - Math.max(a, from))
    return sum > (to - from) * 0.25
  }
  get hasLead() {
    return this.singing.length > 0
  }
  /** Is another musician covering this job here? */
  plays(role: 'drums' | 'bass' | 'keys' | 'guitar', from: number, to: number, except?: string) {
    const kind = role === 'keys' ? 'piano' : role
    return this.clips.some(
      ({ track, clip }) =>
        track.id !== except &&
        (clip.player ? clip.player.role === role : track.instrument === kind) &&
        clip.start < to - 0.01 &&
        clip.start + clip.duration > from + 0.01,
    )
  }
  drummer(beat: number) {
    return this.clips.find(
      ({ clip: c }) =>
        c.player?.role === 'drums' && c.start <= beat + 0.01 && c.start + c.duration > beat + 0.01,
    )?.clip.player
  }
}
export const sameChord = (a: Symbol, b: Symbol) =>
  a.root === b.root && a.quality === b.quality && (a.bass ?? a.root) === (b.bass ?? b.root)
