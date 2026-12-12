import { clamp, type Clip } from './model'

export type Shape = 'Build' | 'Fade' | 'Swell'

// Scale the performance rather than drawing a flat line through it.
// Time is measured between note attacks, not by index or sustain length.
export function velocityDraft(clip: Clip, ids: ReadonlySet<string> | undefined, shape: Shape, soft: number) {
  const before = clip.notes.filter(
    (n) => n.start < clip.duration && n.velocity > 0 && (!ids || ids.has(n.id)),
  )
  let first = clip.duration,
    last = 0,
    end = 0
  for (const n of before) {
    first = Math.min(first, n.start)
    last = Math.max(last, n.start)
    end = Math.max(end, Math.min(clip.duration, n.start + n.duration))
  }
  const enough = first < last && (shape !== 'Swell' || before.some((n) => n.start > first && n.start < last))
  const changes = new Map<string, number>()
  const depth = 1 - clamp(soft, 0, 100) / 100
  const after = before.map((n) => {
    if (!enough) return n
    const position = (n.start - first) / (last - first)
    const amount = shape === 'Build' ? 1 - position : shape === 'Fade' ? position : Math.abs(2 * position - 1)
    // Do not turn an attack into MIDI note-off, or raise a sub-step value.
    const velocity = Math.max(Math.min(n.velocity, 1 / 127), n.velocity * (1 - amount * depth))
    if (velocity === n.velocity) return n
    changes.set(n.id, velocity)
    return { ...n, velocity }
  })
  return { before, after, first, end, enough, changes }
}
