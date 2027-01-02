/** The speed someone hummed at, from when their notes start. Undefined when there are too few to tell. */
export function speedOf(starts: number[]): number | undefined {
  if (starts.length < 5) return
  let best = 0,
    score = -Infinity
  for (let bpm = 50; bpm <= 190; bpm += 0.5) {
    const beat = 60 / bpm
    let sum = 0,
      weight = 0
    // Compare notes only with their neighbours, because nobody keeps perfect time for a whole tune.
    for (let i = 0; i < starts.length; i++)
      for (let j = i + 1; j < starts.length && starts[j] - starts[i] < 3.2; j++) {
        const beats = (starts[j] - starts[i]) / beat
        const w = 1 / (j - i)
        sum += w * (0.75 * Math.cos(2 * Math.PI * beats) + 0.45 * Math.cos(4 * Math.PI * beats))
        weight += w
      }
    const value = sum / (weight || 1) - 0.22 * Math.log2(bpm / 105) ** 2
    if (value > score) {
      score = value
      best = bpm
    }
  }
  // Twice the speed fits just as well. When nearly every note would last two beats, it was counted double.
  const gaps = starts.slice(1).map((s, i) => s - starts[i]).sort((a, b) => a - b)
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
