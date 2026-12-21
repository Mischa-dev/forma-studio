import { qualities, type Symbol } from '../chords'
import type { BassStyle } from './styles'
import { styleOf } from './styles'
import { fitted, loudness, type Stage } from './stage'
import { drift, pick } from './random'

const pc = (n: number) => ((n % 12) + 12) % 12
type Cell = { step: number; degree: string; length: number; level: number }
export function cells(line: string): Cell[] {
  return line
    .split(' ')
    .filter(Boolean)
    .map((text) => {
      const [step, degree, length, level] = text.split(':')
      return { step: +step, degree, length: +length, level: +level }
    })
}
/** The root a bass player would reach for. Low E is the bottom of the instrument. */
export function bassRoot(c: Symbol, low = false) {
  const root = c.bass ?? c.root
  return low ? 24 + pc(root) + (pc(root) < 4 ? 12 : 0) : 28 + pc(root - 4)
}
const has = (c: Symbol, list: number[]) => qualities[c.quality].find((n) => list.includes(n))
export const thirdOf = (c: Symbol) => has(c, [3, 4]) ?? has(c, [2, 5]) ?? 7
export const fifthOf = (c: Symbol) => has(c, [6, 7, 8]) ?? 7
const seventhOf = (c: Symbol, scale: number[]) =>
  has(c, [9, 10, 11]) ?? (scale.includes(pc(c.root + 10)) ? 10 : 11)

export function playBass(s: Stage) {
  const style = styleOf(s.player) as BassStyle
  const { bar, song, choose, player } = s
  const loud = loudness(s.energy)
  const line = style.lines[player.groove]
  const low = !!style.low
  const kicks = player.listen ? song.kicksIn(bar.index) : []
  const nextRoot = () => bassRoot(song.chordAt(bar.start + bar.size), low)

  if (line.startsWith('walk')) {
    walk(s, line.endsWith('+'), loud)
    return
  }
  let row = fitted(cells(line), s)
  if (!bar.common) {
    // Root on the downbeat, movement on the other pulses.
    row = bar.pulses.map((step, i) => ({
      step,
      degree: i === 0 ? 'R' : i === bar.pulses.length - 1 ? (s.busy > 0.4 ? 'A' : '5') : '5',
      length: (bar.pulses[i + 1] ?? bar.steps) - step,
      level: 1,
    }))
  }
  if (s.section.thin) row = row.filter((c) => c.level <= 2)

  // Lock to the kick: play with it, and move out of the way where it is silent.
  const lock = bar.common ? (style.lock ?? 0) : 0
  if (lock && kicks.length) {
    const hit = new Set(kicks.map((k) => k.step))
    if (lock === 1) {
      const lead = row.filter((c) => c.level > 2 && !hit.has(c.step) && c.step > 11)
      const roots = [...hit]
        .sort((a, b) => a - b)
        .map((step): Cell => {
          const own = row.find((c) => c.step === step)
          return own || { step, degree: 'R', length: 4, level: 1 }
        })
      const colour = row.filter(
        (c) => c.level > 1 && c.step <= 11 && !hit.has(c.step) && !['A', 'B'].includes(c.degree),
      )
      row = [...roots, ...colour.filter(() => choose() < s.busy * 0.7), ...lead]
      if (!row.some((c) => c.step === 0)) row.unshift({ step: 0, degree: 'R', length: 4, level: 1 })
    } else
      row = row.concat(
        [...hit]
          .filter((step) => !row.some((c) => Math.abs(c.step - step) < 2) && choose() < lock)
          .map((step) => ({ step, degree: 'R', length: 2, level: 1 })),
      )
  }
  // A chord that changes between notes still needs its root.
  for (const part of song.changes(bar.start, bar.start + bar.size).slice(1)) {
    const step = Math.round((part.from - bar.start) * 4)
    row = row.filter((c) => c.step !== step && !(c.degree === 'A' && c.step === step - 1))
    row.push({ step, degree: 'R', length: 4, level: 1 })
  }
  row.sort((a, b) => a.step - b.step)
  row = row.filter((c, i) => c.step !== row[i - 1]?.step)

  let last = bassRoot(song.chordAt(bar.start), low)
  row.forEach((c, i) => {
    const beat = bar.start + c.step / 4
    const chord = song.chordAt(beat),
      root = bassRoot(chord, low)
    const until = row[i + 1]?.step ?? bar.steps
    const target = nextRoot(),
      moves = pc(target) !== pc(root)
    let pitch = root,
      ghost = false
    // Above the root by the smallest leap, unless that climbs off the neck.
    const above = (n: number) => (root + n > 47 ? root + n - 12 : root + n)
    switch (c.degree) {
      case '3':
        pitch = above(thirdOf(chord))
        break
      case '4':
        pitch = above(5)
        break
      case '5':
        pitch = root + fifthOf(chord)
        if (pitch > 43 && root + fifthOf(chord) - 12 >= 28) pitch -= 12
        break
      case '6':
        pitch = above(song.scale.includes(pc(root + 9)) ? 9 : 8)
        break
      case '7':
        pitch = above(seventhOf(chord, song.scale))
        break
      case '8':
        pitch = root + 12
        break
      case 'A': // one step below or above where we are going
        pitch = moves ? (last > target ? scaleStep(s, target, 1) : target - 1) : root + fifthOf(chord)
        if (moves && pitch < 28 && !low) pitch = scaleStep(s, target, 1)
        break
      case 'B':
        pitch = moves ? scaleStep(s, target, 2) : root + fifthOf(chord)
        break
      case 'N': // arrive early on the next chord
        pitch = target
        break
      case 'x':
        ghost = true
        pitch = last
    }
    if (pitch < 24) pitch += 12
    const kick = kicks.find((k) => k.step === c.step)
    const short = style.short ?? 0.94
    const gate = Math.min(c.length, until - c.step) * short
    const early = c.degree === 'N' || c.degree === 'A' ? 0.88 : 1
    if (ghost) s.add(c.step, pitch, 0.06, 0.2 + 0.08 * choose())
    else
      s.add(
        c.step,
        pitch,
        gate / 4,
        loud * (c.step === 0 ? 1 : c.step % 4 === 0 ? 0.92 : 0.84) * early * (c.degree === '8' ? 0.94 : 1),
        0,
        // Bass and kick should land as one sound.
        kick?.at,
      )
    last = pitch
  })
}
function scaleStep(s: Stage, target: number, direction: 1 | 2) {
  for (let n = 1; n <= 3; n++) {
    const pitch = target + (direction === 1 ? n : n + 0)
    if (s.song.scale.includes(pc(pitch))) return pitch
  }
  return target + 1
}

/** A walking line: the root when the chord lands, a leading note before the
 * next one, and a sensible path between them. */
function walk(s: Stage, skips: boolean, loud: number) {
  const { song, bar, choose } = s
  const parts = song.changes(bar.start, bar.start + bar.size)
  for (const [i, part] of parts.entries()) {
    const root = bassRoot(part.chord)
    const next = bassRoot(parts[i + 1]?.chord ?? song.chordAt(bar.start + bar.size))
    const beats = bar.pulses
      .map((p) => bar.start + p / 4)
      .filter((b) => b > part.from - 0.01 && b < part.to - 0.01)
    // Beginning in the middle of the neck leaves room to go either way.
    const start = root < 33 && next > root + 5 ? root : root < 33 && choose() < 0.35 ? root + 12 : root
    const target = [next - 12, next, next + 12]
      .filter((n) => n >= 28 && n <= 50)
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0]
    const chordTones = qualities[part.chord.quality].map((n) => pc(n + part.chord.root))
    const line = [start]
    const last = beats.length - 1
    for (let k = 1; k <= last; k++) {
      const from = line[k - 1]
      if (k === last) {
        const options = [target - 1, target + 1, scaleStep(s, target, 1)].filter((n) => n !== from && n >= 28)
        line.push(
          options.sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[choose() < 0.75 ? 0 : 1] ??
            target + 1,
        )
        continue
      }
      const ideal =
        start +
        ((target - start) * k) / Math.max(1, last) +
        (Math.abs(target - start) < 3 ? (k === 1 ? 4 : 6) : 0)
      const pool: number[] = []
      for (let n = 28; n <= 50; n++)
        if (
          n !== from &&
          (chordTones.includes(pc(n)) || (k === 1 && song.scale.includes(pc(n)) && Math.abs(n - from) < 3))
        )
          pool.push(n)
      pool.sort((a, b) => cost(a) - cost(b))
      line.push(pick(choose, pool.slice(0, 2)) ?? from)
      function cost(n: number) {
        return Math.abs(n - ideal) + Math.max(0, Math.abs(n - from) - 5) * 1.5 + (line.includes(n) ? 2.5 : 0)
      }
    }
    beats.forEach((beat, k) => {
      const step = Math.round((beat - bar.start) * 4)
      s.add(step, line[k], bar.compound ? 1.4 : 0.92, loud * (k % 2 ? 0.96 : 0.9))
      if (skips && s.busy > 0.3 && k < last && choose() < s.busy * 0.55)
        s.add(step + 2, line[k], 0.22, loud * (0.42 + 0.1 * drift(choose)))
    })
  }
}
