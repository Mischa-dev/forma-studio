import { clamp, uid, type Note } from './model'
// Match the synth's C4 computer-keyboard bank. Keep each hit's original
// pitch, velocity and microtiming when editing a different step.
export const home = [36, 37, 38, 40, 39, 42, 44, 46, 56, 45, 48, 49, 51, 53, 41, 43, 47]
export const drums: Record<number, string> = {
  36: 'Kick',
  38: 'Snare',
  42: 'Closed hat',
  46: 'Open hat',
  39: 'Clap',
  37: 'Rim',
  44: 'Pedal hat',
  40: 'Electric snare',
  41: 'Low floor tom',
  43: 'High floor tom',
  45: 'Low tom',
  47: 'Low-mid tom',
  48: 'Hi-mid tom',
  50: 'High tom',
  49: 'Crash',
  51: 'Ride',
  52: 'China',
  53: 'Ride bell',
  55: 'Splash',
  56: 'Cowbell',
  57: 'Crash 2',
  59: 'Ride 2',
}
export function kitRow(pitch: number) {
  const key = home[pitch - 60] ?? pitch
  if (key <= 36) return 36
  return drums[key] ? key : 42
}
export const drumName = (pitch: number) => drums[kitRow(pitch)]
export const kit = [36, 38, 42, 46, 39, 37, 45, 48, 49, 51, 40, 44, 41, 43, 47, 50, 52, 53, 55, 56, 57, 59]

// Keep notes as plain MIDI. An early hit up to 14% of a step before the
// gridline belongs to that step, leaving space for six- and eight-hit rolls.
export function rhythm(start: number, end: number, division: number) {
  const count = Math.max(1, Math.ceil((end - start) * division - 1e-7))
  const at = (i: number) => start + i / division
  const includes = (n: Note) => n.start >= start && n.start < end
  const step = (n: Note) => clamp(Math.floor((n.start - start) * division + 0.1400001), 0, count - 1)
  const bounds = (i: number) => {
    const base = at(i)
    const lo = i ? -0.14 : 0
    const hi = Math.max(0, Math.min(0.85, (end - base) * division - 1e-6))
    return { base, lo, hi }
  }
  return { start, end, division, count, step, includes, at, bounds }
}
export type Rhythm = ReturnType<typeof rhythm>
export type Step = { velocity: number; repeats: number; tail: number; shift: number }
export function cellSettings(grid: Rhythm, index: number, notes: Note[], velocity: number): Step {
  const row = notes.slice().sort((a, b) => a.start - b.start)
  const n = row[0]
  return {
    velocity: n ? Math.max(1, Math.round(n.velocity * 127)) : velocity,
    repeats: clamp(row.length, 1, 8),
    tail:
      row.length > 1
        ? Math.max(1, Math.round(row.at(-1)!.velocity * 127))
        : Math.max(1, Math.round((n ? n.velocity * 127 : velocity) * 0.65)),
    shift: n ? Math.round((n.start - grid.at(index)) * 100 * grid.division) : 0,
  }
}
export function writeStep(grid: Rhythm, index: number, pitch: number, cell: Note[], values: Step) {
  const { lo, hi, base } = grid.bounds(index)
  const d = clamp(values.shift / 100, lo, hi)
  const count = clamp(Math.round(values.repeats), 1, 8)
  const span = count === 1 ? 0 : Math.min((count - 1) / count, hi - d)
  const sorted = cell.slice().sort((a, b) => a.start - b.start)
  return Array.from({ length: span > 1e-5 ? count : 1 }, (_, i) => {
    const t = count === 1 ? 0 : i / (count - 1)
    const start = clamp(base + (d + span * t) / grid.division, grid.start, grid.end - 1e-10)
    const prior = sorted[i]
    const length = 1 / (grid.division * count)
    const velocity = (values.velocity * (1 - t) + values.tail * t) / 127
    return {
      id: prior?.id || uid(),
      pitch: prior?.pitch ?? pitch,
      start,
      duration: Math.min(grid.end - start, count === 1 ? (prior?.duration ?? 0.24) : length * 0.9),
      velocity: clamp(velocity, 1 / 127, 1),
    }
  })
}

/** Distribute a chosen number of pulses as evenly as possible, seeded on the downbeat. */
export function pulseSteps(count: number, hits: number, offset = 0) {
  const size = clamp(Math.round(hits), 0, count)
  return Array.from(
    { length: size },
    (_, i) => (Math.floor((i * count) / size) + (((offset % count) + count) % count)) % count,
  ).sort((a, b) => a - b)
}

export type RowEdit =
  'left' | 'right' | 'double' | 'half' | 'swing' | 'straight' | 'human' | 'accent' | 'clear'
export function rowNotes(grid: Rhythm, notes: Note[], row: number, action: RowEdit, random = Math.random) {
  const { count, step, includes, at, division, start, end } = grid
  const active = notes.filter((n) => includes(n) && kitRow(n.pitch) === row).sort((a, b) => a.start - b.start)
  const cells = new Map<number, Note[]>()
  for (const n of active) {
    const index = step(n)
    cells.set(index, [...(cells.get(index) || []), n])
  }
  const out: Note[] = []
  for (const [i, cell] of cells) {
    if (action === 'clear' || (action === 'half' && i % 2)) continue
    const to = (i + (action === 'left' ? -1 : action === 'right' ? 1 : 0) + count) % count
    const { lo, hi, base } = grid.bounds(to)
    const firstShift = (cell[0].start - at(i)) * division
    const lastShift = (cell.at(-1)!.start - at(i)) * division
    let move = 0
    if (action === 'swing' || action === 'straight')
      move = (action === 'swing' && i % 2 ? 0.28 : 0) - firstShift
    if (action === 'human') move = (random() - 0.5) * 0.22
    move = clamp(move, lo - firstShift, Math.max(lo - firstShift, hi - lastShift))
    for (const n of cell) {
      const time = clamp(
        base + (n.start - at(i)) + move / division,
        start,
        Math.min(base + hi / division, end - 1e-10),
      )
      const velocity =
        action === 'accent'
          ? i % 2
            ? 0.44
            : 0.92
          : action === 'human'
            ? clamp(n.velocity * (0.85 + random() * 0.3), 1 / 127, 1)
            : n.velocity
      out.push({ ...n, start: time, velocity, duration: Math.min(n.duration, end - time) })
    }
    if (action === 'double' && i + 1 < count && !cells.has(i + 1)) {
      const n = cell[0]
      const time = at(i + 1)
      out.push({
        ...n,
        id: uid(),
        start: time,
        velocity: n.velocity * 0.69,
        duration: Math.min(n.duration, end - time),
      })
    }
  }
  return [...notes.filter((n) => !includes(n) || kitRow(n.pitch) !== row), ...out]
}
