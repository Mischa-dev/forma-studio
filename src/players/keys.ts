import type { KeysStyle } from './styles'
import { styleOf } from './styles'
import { accent, fitted, groove, loudness, type Stage } from './stage'
import { voicing } from './harmony'
import { bassRoot, cells, fifthOf, thirdOf } from './bass'
import { pick } from './random'

export function playKeys(s: Stage) {
  const style = styleOf(s.player) as KeysStyle
  const { bar, song, player, choose } = s
  const end = bar.start + bar.size
  const loud = loudness(s.energy) * 0.86
  const hasBass = player.listen && song.plays('bass', bar.start, end)
  const hasGuitar = player.listen && song.plays('guitar', bar.start, end)
  const chordAt = (step: number) => {
    const chord = song.chordAt(bar.start + step / 4)
    return {
      chord,
      pitches: voicing(song, chord, player.color, !!style.rootless && hasBass),
    }
  }
  const changes = song
    .changes(bar.start, end)
    .slice(1)
    .map((c) => Math.round((c.from - bar.start) * 4))

  // The left hand steps aside for a bass player.
  if (!hasBass || style.play === 'broken') {
    let left = bar.common
      ? fitted(cells(style.left[player.groove]), s)
      : style.left[player.groove]
        ? bar.pulses.map((step, i) => ({
            step,
            degree: i ? '5' : 'R',
            length: bar.steps - step,
            level: 1,
          }))
        : []
    if (
      !style.left[player.groove] &&
      !hasBass &&
      style.play !== 'arp' &&
      !['Reggae skank', 'Synth pulse'].includes(style.name)
    )
      left = [{ step: 0, degree: 'R', length: bar.steps, level: 1 }]
    for (const step of changes)
      if (left.length && !left.some((c) => c.step === step))
        left.push({ step, degree: 'R', length: bar.steps, level: 1 })
    left.sort((a, b) => a.step - b.step)
    for (const [i, c] of left.entries()) {
      const { chord } = chordAt(c.step)
      let root =
        bassRoot(chord) + (hasBass ? 12 : 8 < bassRoot(chord) - 28 ? 0 : style.play === 'broken' ? 12 : 0)
      if (root < 33 && style.play !== 'hold') root += 12
      const add =
        {
          R: 0,
          '5': fifthOf(chord),
          '8': 12,
          '10': 12 + thirdOf(chord),
          '12': 12 + fifthOf(chord),
          A: 0,
        }[c.degree] ?? 0
      if (c.degree === 'A') continue
      const change = changes.find((n) => n > c.step) ?? bar.steps
      // Broken chords ring together under the pedal until the harmony moves.
      const stop = style.play === 'broken' ? change : Math.min(change, left[i + 1]?.step ?? bar.steps)
      const length = Math.min(c.length, stop - c.step) * (style.gate < 0.5 ? 0.7 : 0.96)
      s.add(c.step, root + add, length / 4, loud * (c.step ? 0.74 : 0.9))
      if (s.energy > 0.72 && c.degree === 'R' && root - 12 >= 28 && style.play === 'hit')
        s.add(c.step, root - 12, length / 4, loud * 0.82)
    }
  }

  if (style.play === 'arp') {
    arpeggio(s, loud, chordAt)
    return
  }
  let right = groove(s, style.right[player.groove], (b) =>
    style.play === 'hit' ? b.pulses.concat(s.level > 5 ? b.pulses.map((p) => p + 2) : []) : [0],
  )
  right = [...new Set([...right, ...(right.length || style.play === 'hold' ? changes : [])])].sort(
    (a, b) => a - b,
  )
  if (style.play === 'hold' && right[0] !== 0 && player.groove !== 3) right.unshift(0)
  // Two busy chord players get in each other's way.
  if (hasGuitar && style.play === 'hit' && s.busy < 0.75)
    right = right.filter((n) => n % 4 === 0 || right.length < 4 || choose() < 0.7)
  if (s.section.thin && style.play === 'hit')
    right = right.filter((n, i) => i === 0 || n % 8 === 0 || changes.includes(n))
  right.forEach((step, i) => {
    const { pitches } = chordAt(step)
    const change = changes.find((n) => n > step) ?? bar.steps
    const next = Math.min(right[i + 1] ?? bar.steps, change)
    const length = ((style.play === 'broken' ? change : next) - step) * style.gate
    const light = i > 0 && step % 4 ? 0.88 : 1
    const rolled = style.play === 'hold' && player.groove === 3
    // Broken style answers with the top of the chord instead of repeating all of it.
    const notes = style.play === 'broken' && i ? [pick(choose, pitches.slice(-2))] : pitches
    notes.forEach((n, k) =>
      s.add(
        step,
        n + (style.play === 'broken' && i && n < 65 && !s.sings ? 12 : 0),
        Math.max(0.12, length / 4),
        loud * accent(bar, step) * light * (k === notes.length - 1 ? 1 : 0.84),
        rolled ? k * 26 : k * 2.2 * player.human,
      ),
    )
  })

  // Fill the gap at the end of a phrase, but never talk over the singer.
  const turn = (s.phrase + 1) % 4 === 0
  if (
    turn &&
    !s.sings &&
    s.busy > 0.5 &&
    player.fills > 0.3 &&
    bar.steps >= 12 &&
    (style.play === 'broken' || style.play === 'hit') &&
    style.gate > 0.5 &&
    choose() < player.fills
  ) {
    const { pitches } = chordAt(bar.steps - 1)
    const run = pitches.map((n) => n + 12).filter((n) => n < 90)
    const line = choose() < 0.5 ? run : [...run].reverse()
    line.slice(0, 4).forEach((n, k) => s.add(bar.steps - 4 + k, n, 0.3, loud * (0.6 + k * 0.05)))
  }
}

function arpeggio(s: Stage, loud: number, chordAt: (step: number) => { pitches: number[] }) {
  const { bar, player } = s
  const fast = s.busy > 0.5 && !bar.compound
  const every = fast ? 1 : 2
  for (let step = 0, k = 0; step < bar.steps; step += every, k++) {
    const { pitches } = chordAt(step)
    const ladder = [
      ...pitches,
      pitches[0] + 12,
      ...(s.energy > 0.6 && !s.sings && pitches[1] ? [pitches[1] + 12] : []),
    ]
    const n = ladder.length
    const index =
      player.groove === 0
        ? k % (2 * n - 2) < n
          ? k % (2 * n - 2)
          : 2 * n - 2 - (k % (2 * n - 2))
        : player.groove === 1
          ? k % n
          : player.groove === 2
            ? k % 3
            : k % 2
              ? 0
              : 1 + ((k / 2) % (n - 1))
    s.add(step, ladder[index], (every * 1.5) / 4, loud * accent(bar, step) * 0.86)
  }
}
