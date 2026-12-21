import { clamp } from '../model'
import type { Player } from './model'
import { unit } from './model'
import { drift, random, type Random } from './random'
import type { Bar, Section, Song } from './song'
import { styleOf } from './styles'

/** `grid` is where the note is written, `at` is where the hands put it. */
export type Hit = {
  grid: number
  at: number
  pitch: number
  length: number
  velocity: number
}

/** One bar in front of one musician, with the song's shape already applied. */
export type Stage = {
  song: Song
  player: Player
  bar: Bar
  section: Section
  phrase: number // bar within the section
  energy: number
  busy: number
  level: number // compare with the digits in a pattern
  sings: boolean
  choose: Random
  hits: Hit[]
  /** Write a note at a step. Offsets are milliseconds. */
  add(step: number, pitch: number, length: number, velocity: number, late?: number, snapTo?: number): void
}

export function shapeBar(song: Song, player: Player, index: number) {
  const section = song.section(index)
  let energy = player.energy,
    busy = player.busy
  if (player.sections) {
    energy += section.energy
    busy += section.busy
    if (section.build && Number.isFinite(section.end)) {
      const span = Math.max(1, section.end - section.start)
      energy += 0.16 * ((index - section.start + 1) / span)
    }
  }
  return { section, energy: unit(energy), busy: unit(busy) }
}

export function stage(song: Song, player: Player, index: number, take: number): Stage {
  const bar = song.bar(index)
  const shape = shapeBar(song, player, index)
  const style = styleOf(player)
  const sings = player.listen && player.role !== 'drums' && song.sings(bar.start, bar.start + bar.size)
  if (sings && (player.role === 'keys' || player.role === 'guitar')) {
    shape.busy *= 0.7
    shape.energy *= 0.93
  }
  // The whole band shares the drummer's swing. Two swings at once sound like a mistake.
  const leader = player.listen && player.role !== 'drums' ? song.drummer(bar.start) : undefined
  const swing = (leader || player).swing
  const eighths = (leader ? styleOf(leader) : style).triplet
  const touch = random(player.seed, player.role, index, take, 'touch')
  const beatsPerMs = song.bpm(bar.start) / 60000
  const place = -player.feel * (player.feel > 0 ? 13 : 24)
  const hits: Hit[] = []
  function swung(step: number) {
    if (bar.compound || !swing) return 0
    const part = ((step % 4) + 4) % 4
    if (eighths) return part === 2 ? swing / 6 : part === 1 || part === 3 ? swing / 12 : 0
    return part % 2 === 1 ? swing / 12 : 0
  }
  return {
    song,
    player,
    bar,
    ...shape,
    phrase: index - shape.section.start,
    level: 1 + shape.busy * 8.4,
    sings,
    choose: random(player.seed, player.role, index, take),
    hits,
    add(step, pitch, length, velocity, late = 0, snapTo) {
      if (step < -0.001 || step >= bar.steps - 0.001) return
      const grid = bar.start + step / 4
      const wobble = drift(touch) * player.human
      // Never drift far enough to belong to the bar before.
      const at =
        snapTo === undefined
          ? grid + swung(step) + clamp((place + late + wobble * 8) * beatsPerMs, -0.07, 0.12)
          : snapTo + clamp((late + wobble * 2) * beatsPerMs, -0.02, 0.04)
      hits.push({
        grid,
        at,
        pitch: clamp(Math.round(pitch), 0, 127),
        length: Math.max(0.03, length),
        velocity: clamp(velocity * (1 + drift(touch) * 0.09 * player.human), 0.04, 1),
      })
    },
  }
}

/** Patterns are sixteen sixteenths. A digit is how busy the player has to be
 * for that hit to appear, from 1 (always) to 9. Two bars can alternate.
 * A pair of 2/4 bars shares one pattern. */
export function steps(pattern: string, s: Pick<Stage, 'bar' | 'level' | 'phrase'>) {
  const bars = pattern.split('|')
  const short = s.bar.steps === 8
  const row = bars[(short ? s.phrase >> 1 : s.phrase) % bars.length]
  const from = short ? (s.phrase % 2) * 8 : 0
  const out: number[] = []
  for (let i = 0; i < s.bar.steps; i++) {
    const n = Number(row[(from + i) % 16])
    if (n && n <= s.level) out.push(i)
  }
  return out
}
/** The same fitting for parts written as a list of steps. */
export function fitted<T extends { step: number; level: number }>(row: T[], s: Stage): T[] {
  const list = row.filter((c) => c.level <= s.level)
  const { steps: size } = s.bar
  if (size === 8) {
    const from = (s.phrase % 2) * 8
    return list.filter((c) => c.step >= from && c.step < from + 8).map((c) => ({ ...c, step: c.step - from }))
  }
  return Array.from({ length: Math.ceil(size / 16) }, (_, i) =>
    list.map((c) => ({ ...c, step: c.step + i * 16 })),
  )
    .flat()
    .filter((c) => c.step < size)
}
/** A 4/4 pattern where it fits, or a plain one built from the bar's own pulse. */
export function groove(s: Stage, pattern: string, other: (bar: Bar) => number[]) {
  return s.bar.common ? steps(pattern, s) : other(s.bar).filter((n) => n < s.bar.steps)
}
/** Loud on the downbeat, lighter in between. */
export function accent(bar: Bar, step: number) {
  if (step === 0) return 1
  if (bar.pulses.includes(step)) return 0.93
  return step % 2 ? 0.7 : 0.82
}
export const loudness = (energy: number) => 0.4 + 0.52 * energy
