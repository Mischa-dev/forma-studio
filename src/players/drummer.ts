import type { DrumStyle } from './styles'
import { styleOf } from './styles'
import { accent, groove, loudness, shapeBar, steps, type Stage } from './stage'
import { pick, random } from './random'
import type { Player } from './model'
import type { Song } from './song'

const KICK = 36,
  RIM = 37,
  SNARE = 38,
  CLAP = 39,
  CLOSED = 42,
  PEDAL = 44,
  OPEN = 46,
  CRASH = 49,
  RIDE = 51,
  BELL = 53,
  CRASH2 = 57
const letters: Record<string, number> = {
  s: SNARE,
  h: 48,
  m: 47,
  l: 45,
  f: 43,
  k: KICK,
  c: CLAP,
  o: OPEN,
  r: RIM,
}

// Written backwards from the barline: the last character is the last sixteenth.
const fills: Record<NonNullable<DrumStyle['fill']>, [simple: string[], busy: string[], big: string[]]> = {
  toms: [
    ['s.ss', 's.hf', '.sss', 'h.f.', 's.s.hhf.'],
    ['ssss', 's.sshhff', 'sshhmmff', 's..s..hf', 'ksshksff'],
    [
      's...s...s.s.hhff',
      's.sss.hhh.mmf.ff',
      'ssssmmmmhhhhffff',
      's..s..h..h..f.f.',
      'sshsshmmhmmffkff',
      's.s.s.s.sshhmmff',
    ],
  ],
  snare: [
    ['..s.', '.s.s', 's.ss', '..ss'],
    ['s..s..s.', 'ss.ss.ss', 's.sss.ss', '..s.s.hf'],
    ['s..s..s...s.s.ss', '....s.s.s..s.sss', 's.ss.ss.s.ss.sss'],
  ],
  roll: [
    ['c.cc', '..cc', 'c..c'],
    ['s.s.ssss', 'c..c..cc', 's.sss.ss'],
    ['s...s...s.s.ssss', 's.s.s.s.ssssssss', 'c...c...c.c.cccc'],
  ],
  brush: [
    ['ssss', 's.ss', '.sss'],
    ['ssssssss', 's.sss.ss', 's.s.ssss'],
    ['s.s.s.s.ssssssss', 'ssssssss..s.s.ss'],
  ],
}

/** How many sixteenths of the bar are given to a fill, if any. Asked for the
 * previous bar too, so that a crash always answers the fill before it. */
export function fillIn(song: Song, player: Player, index: number, take: number) {
  if (player.fills < 0.04) return 0
  const { section, busy } = shapeBar(song, player, index)
  const bar = song.bar(index),
    phrase = index - section.start
  const r = random(player.seed, 'fill', index, take)
  const last = index === section.end - 1
  const every = player.fills > 0.8 ? 2 : player.fills > 0.45 ? 4 : 8
  const turn = (phrase + 1) % every === 0
  if (!last && !turn) return 0
  const large = last || (phrase + 1) % 8 === 0
  // A quiet moment is a good place to do nothing at all.
  if (section.thin && !last) return 0
  const size = large ? 0.3 + player.fills * 0.5 + busy * 0.25 : player.fills * 0.45 + busy * 0.15
  const length = size + (r() - 0.5) * 0.35 > 0.72 ? 16 : size > 0.38 ? 8 : 4
  return Math.min(length, Math.max(4, Math.floor(bar.steps / 4) * 4), bar.steps)
}

export function playDrums(s: Stage, before: number) {
  const style = styleOf(s.player) as DrumStyle
  const { bar, player, choose, energy, busy } = s
  const g = player.groove
  const loud = loudness(energy)
  const thin = s.section.thin
  const quiet = energy < 0.32
  const space = thin ? { ...s, level: Math.min(s.level, 2.5) } : s
  const fill = fillIn(s.song, player, bar.index, before >>> 8)
  const until = fill ? bar.steps - fill : bar.steps

  // Kick: the pulses without a backbeat, in any meter the patterns don't cover.
  const kick = groove(space, style.kick[g], (b) => [
    ...b.pulses.filter((p) => !b.back.includes(p)),
    ...(s.level > 5 ? [b.steps - 2] : []),
  ])
  for (const n of kick)
    if (n < until || (n % 4 === 0 && fill < 16))
      s.add(
        n,
        KICK,
        0.24,
        loud * (n === 0 ? 1 : n % 4 ? 0.84 : 0.94) * (style.triplet && energy < 0.75 ? 0.6 : 1),
      )

  // Backbeat
  const main =
    style.voice === 'rim'
      ? energy < 0.6
        ? RIM
        : SNARE
      : style.voice === 'clap'
        ? CLAP
        : quiet && style.voice !== 'brush'
          ? RIM
          : SNARE
  const snare = groove(space, style.snare[g], (b) => b.back)
  for (const n of snare) {
    if (n >= until) continue
    s.add(n, main, 0.2, loud * (style.voice === 'brush' ? 0.8 : 1), 3)
    if (style.voice === 'clap' && energy > 0.72) s.add(n, SNARE, 0.2, loud * 0.72, 3)
  }

  // Ghost notes are felt more than heard, and change a little every bar.
  if (style.ghost && !thin && bar.common && main !== CLAP)
    for (const n of steps(style.ghost, s)) {
      if (n >= until || snare.includes(n) || kick.includes(n) || choose() > 0.62 + 0.3 * busy) continue
      s.add(n, SNARE, 0.1, 0.13 + 0.13 * loud + choose() * 0.06, 2)
    }

  // Time: hats in the verse, ride when it opens up.
  const lifted = energy > 0.68 && !!style.ride && /chorus|hook|drop|solo|refrain/i.test(s.section.name)
  const cymbal = style.triplet && style.ride && g !== 2 ? RIDE : lifted ? RIDE : CLOSED
  const open = lifted || style.triplet ? [] : style.open ? steps(style.open[g], space) : []
  const every = (b: typeof bar) => Array.from({ length: Math.ceil(b.steps / 2) }, (_, i) => i * 2)
  const time = groove(space, style.time[g], every)
  const washy = energy > 0.84 && cymbal === CLOSED && player.role === 'drums' && style.name === 'Rock'
  for (const n of time) {
    if (n >= until || (bar.common && open.includes(n))) continue
    if (thin && s.phrase < 2 && n % 4 && !style.triplet) continue
    const level = loud * accent(bar, n) * (n % 2 ? 0.55 : n % 4 ? 0.66 : 0.84)
    s.add(
      n,
      washy ? OPEN : cymbal === RIDE && energy > 0.86 && n % 4 === 0 ? BELL : cymbal,
      washy ? 0.3 : 0.12,
      level,
    )
  }
  if (bar.common) {
    for (const n of open) if (n < until) s.add(n, OPEN, 0.4, loud * 0.72)
    if (style.pedal)
      for (const n of steps(style.pedal, space)) if (n < until) s.add(n, PEDAL, 0.1, loud * 0.62)
    const perc = style.perc?.[g]
    if (perc) {
      const [voice, line] = perc.split(':')
      const sound = voice === 'floor' ? 43 : voice === 'bell' ? 56 : RIM
      for (const n of steps(line, space)) if (n < until) s.add(n, sound, 0.15, loud * (n % 4 ? 0.6 : 0.78))
    }
  }
  // Fast hat rolls between the straight ones.
  if (style.rolls && busy > 0.3 && !thin && bar.common) {
    const count = busy > 0.7 ? 2 : 1
    for (let i = 0; i < count; i++) {
      if (choose() > 0.35 + busy * 0.5) continue
      const at = pick(choose, [6, 10, 12, 14]),
        hits = pick(choose, [3, 4, 6])
      if (at >= until) continue
      for (let k = 1; k < hits; k++)
        s.add(at + (k * 2) / hits, CLOSED, 0.06, loud * (0.35 + (0.35 * k) / hits))
    }
  }

  // A crash answers the last fill or opens a section.
  const arrives = s.phrase === 0 && (bar.index > 0 || energy > 0.6) && !thin
  if ((arrives || (before & 255) >= 8) && energy > 0.3 && !style.triplet && style.fill !== 'brush') {
    s.hits.splice(
      0,
      s.hits.length,
      ...s.hits.filter((h) => h.grid > bar.start || ![CLOSED, OPEN, RIDE, BELL].includes(h.pitch)),
    )
    s.add(0, bar.index % 16 >= 8 ? CRASH2 : CRASH, 1, loud * (arrives ? 0.95 : 0.8))
    if (!kick.includes(0)) s.add(0, KICK, 0.24, loud)
  }

  if (fill) {
    const kind = fills[style.fill || 'toms']
    const list = fill >= 16 ? kind[2] : fill >= 8 ? kind[1] : kind[0]
    const fits = list.filter((t) => t.length === fill)
    const text = pick(choose, fits.length ? fits : list.filter((t) => t.length <= fill))
    const from = bar.steps - text.length
    for (let i = 0; i < text.length; i++) {
      let sound = letters[text[i]]
      if (!sound) continue
      if (quiet && sound === SNARE && style.fill !== 'brush') sound = RIM
      const grow = 0.62 + (0.38 * i) / text.length
      s.add(from + i, sound, 0.16, loud * grow * (i % 4 === 0 ? 1 : 0.84))
    }
    // Keep time under a long fill.
    if (fill >= 8 && energy > 0.45)
      for (let n = until; n < bar.steps; n += 4) if (!kick.includes(n)) s.add(n, KICK, 0.2, loud * 0.72)
  }
}
