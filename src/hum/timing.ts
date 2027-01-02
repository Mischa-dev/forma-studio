/** The speed someone hummed at, from when their notes start. Undefined when there are too few to tell. */
export function speedOf(starts: number[]): number | undefined {
  if (starts.length < 5) return
  // Compare notes only with their neighbours, because nobody keeps perfect time for a whole tune.
  const fit = (bpm: number) => {
    let sum = 0,
      weight = 0
    for (let i = 0; i < starts.length; i++)
      for (let j = i + 1; j < starts.length && starts[j] - starts[i] < 3.2; j++) {
        const turn = (2 * Math.PI * (starts[j] - starts[i]) * bpm) / 60
        const w = 1 / (j - i)
        sum += w * (0.75 * Math.cos(turn) + 0.45 * Math.cos(2 * turn))
        weight += w
      }
    return sum / (weight || 1)
  }
  const strongest = (from: number, to: number, step: number, value: (bpm: number) => number) => {
    let best = from
    for (let bpm = from; bpm <= to; bpm += step) if (value(bpm) > value(best)) best = bpm
    return best
  }
  // Ordinary speeds win a close call. Then settle the exact speed by fit alone.
  const rough = strongest(50, 190, 0.5, (bpm) => fit(bpm) - 0.22 * Math.log2(bpm / 105) ** 2)
  let best = strongest(rough * 0.97, rough * 1.03, 0.1, fit)
  // Twice the speed fits just as well. When nearly every note would last two beats, it was counted double.
  const gaps = starts
    .slice(1)
    .map((s, i) => s - starts[i])
    .sort((a, b) => a - b)
  if (best > 130 && (gaps[gaps.length >> 1] * best) / 60 > 1.8) best /= 2
  return Math.round(best)
}

/** Put notes on the beat by counting from each to the next, so slowing down doesn't push them off. */
export function onBeat(starts: number[], bpm: number, grid: number): number[] {
  if (!starts.length) return []
  // Listen to the recent pace and lean on it, without letting one late note set it.
  let beat = 60 / bpm,
    place = 0,
    late = 0
  const out = [0]
  for (let i = 1; i < starts.length; i++) {
    const gap = (starts[i] - starts[i - 1]) / beat + late
    const steps = Math.max(i && gap > grid / 2 ? 1 : 0, Math.round(gap / grid))
    place += steps * grid
    // What rounding left over belongs to the next gap, or small errors would add up.
    late = Math.max(-grid / 3, Math.min(grid / 3, gap - steps * grid)) * 0.6
    if (steps * grid >= 0.5) {
      const pace = (starts[i] - starts[i - 1]) / (steps * grid)
      if (Math.abs(pace / beat - 1) < 0.15) beat += 0.15 * (pace - beat)
    }
    out.push(place)
  }
  return out
}
