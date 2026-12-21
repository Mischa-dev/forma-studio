import type { GuitarStyle } from './styles'
import { styleOf } from './styles'
import { accent, fitted, groove, loudness, type Stage } from './stage'
import { enrich, fretted, type Shape } from './harmony'

export function playGuitar(s: Stage) {
  const style = styleOf(s.player) as GuitarStyle
  const { bar, song, player, choose } = s
  const end = bar.start + bar.size
  const loud = loudness(s.energy) * 0.88
  const changes = song
    .changes(bar.start, end)
    .slice(1)
    .map((c) => Math.round((c.from - bar.start) * 4))
  const shapeAt = (step: number): Shape => {
    const chord = song.chordAt(bar.start + step / 4)
    return fretted(chord, enrich(chord, song.scale, player.color), style.shape)
  }
  const gate = style.gate ?? 0.98
  const line = style.lines[player.groove]

  if (style.play === 'pick') {
    pickStrings(s, line, loud, shapeAt, changes)
    return
  }
  const every = (b: typeof bar) =>
    b.compound
      ? b.pulses.flatMap((p) => [p, p + 4])
      : [...b.pulses, ...(s.level > 3 ? b.pulses.map((p) => p + 2) : [])]
  let hits = groove(s, line, style.play === 'swell' ? () => [0] : every)
  hits = [...new Set([...hits, ...(hits.length ? changes : [])])].sort((a, b) => a - b)
  if (s.section.thin && style.play !== 'swell')
    hits = hits.filter((n) => n % 8 === hits[0] % 8 || changes.includes(n))
  if (style.bass && bar.common)
    for (const text of style.bass.split(' ')) {
      const [at, thumb] = text.split(':')
      const played = shapeAt(+at).filter((n): n is number => n !== null)
      s.add(+at, thumb === 'T' ? played[0] : (played[1] ?? played[0]), 0.9, loud * 0.8)
    }

  hits.forEach((step, i) => {
    const shape = shapeAt(step)
    const next = Math.min(hits[i + 1] ?? bar.steps, changes.find((n) => n > step) ?? bar.steps)
    if (style.play === 'power') {
      const chug =
        player.groove !== 1 && !(player.groove === 3 && step % 4 === 0) && step !== 0 && s.energy < 0.9
      const notes = shape.filter((n): n is number => n !== null)
      const length = chug ? 0.14 : ((next - step) / 4) * 0.95
      ;(chug ? notes.slice(0, 2) : notes).forEach((n, k) =>
        s.add(step, n, length, loud * (chug ? 0.74 : 1), k * 3),
      )
      return
    }
    // Hands keep moving down on the beat and up between beats.
    const down =
      style.sixteenths || line.includes('.32')
        ? step % 2 === 0
        : step % 4 === 0 || (bar.compound && step % 6 === 0)
    const swell = style.play === 'swell'
    let notes = shape.filter((n): n is number => n !== null)
    if (style.bass) notes = notes.slice(-4)
    // An upstroke only catches the thin strings.
    if (!down && !swell) notes = notes.slice(-(s.energy > 0.6 ? 4 : 3)).reverse()
    else if (down && step % 8 !== 0 && notes.length > 4 && choose() < 0.5) notes = notes.slice(1)
    const sweep = swell ? 58 : (down ? 11 : 8) * (1.35 - s.energy * 0.6)
    const length = Math.max(0.08, ((next - step) / 4) * gate)
    notes.forEach((n, k) =>
      s.add(
        step,
        n,
        swell ? length : length - 0.01 * k,
        loud * accent(bar, step) * (down ? 1 : 0.8) * (1 - k * 0.035),
        k * sweep,
      ),
    )
  })
  // Muted strings between the chords are what makes a funk part move.
  if (style.play === 'scratch' && !s.section.thin) {
    const notes = shapeAt(0)
      .filter((n): n is number => n !== null)
      .slice(-3)
    for (let step = 0; step < bar.steps; step++) {
      if (hits.includes(step) || choose() > s.busy * 1.05) continue
      notes.forEach((n, k) => s.add(step, n, 0.035, 0.16 + 0.1 * s.energy, k * 4))
    }
  }
}

function pickStrings(
  s: Stage,
  line: string,
  loud: number,
  shapeAt: (step: number) => Shape,
  changes: number[],
) {
  const { bar } = s
  let row = fitted(
    line
      .split(' ')
      .map((text) => text.split(':'))
      .map(([step, finger, level]) => ({ step: +step, finger, level: +level })),
    s,
  )
  if (!bar.common)
    row = Array.from({ length: Math.ceil(bar.steps / 2) }, (_, i) => ({
      step: i * 2,
      finger: bar.pulses.includes(i * 2) ? (i ? 't' : 'T') : ['3', '2', '1', '2'][i % 4],
      level: 1,
    }))
  for (const step of changes)
    row = [...row.filter((c) => c.step !== step || !/t/i.test(c.finger)), { step, finger: 'T', level: 1 }]
  if (s.section.thin) row = row.filter((c) => c.step % 4 === 0)
  row.sort((a, b) => a.step - b.step)
  const sounded = new Set<string>()
  row.forEach((c, i) => {
    const played = shapeAt(c.step).filter((n): n is number => n !== null)
    const pitch =
      c.finger === 'T'
        ? played[0]
        : c.finger === 't'
          ? (played[1] ?? played[0])
          : (played.at(-Number(c.finger)) ?? played.at(-1)!)
    if (sounded.has(c.step + '/' + pitch)) return
    sounded.add(c.step + '/' + pitch)
    // A string rings until it is played again or the hand moves.
    const change = changes.find((n) => n > c.step) ?? bar.steps
    const again = row.slice(i + 1).find((o) => o.finger === c.finger)?.step ?? bar.steps
    s.add(
      c.step,
      pitch,
      ((Math.max(Math.min(change, again), c.step + 1) - c.step) / 4) * 0.97,
      loud * (/t/i.test(c.finger) ? 0.92 : 0.78 + (c.finger === '1' ? 0.1 : 0)),
    )
  })
}
