import type { Clip, Note, Project, Track } from './model'

export type Guide = { track: Track; clip: Clip }

// Subtracting fractional clip offsets can leave a tiny negative time
// for an onset shared with the start of the target.
function localStart(part: Clip, clip: Clip, n: Note) {
  const t = part.start + n.start - clip.start
  return Math.abs(t) < 1e-8 ? 0 : t
}

export function guides(p: Project, trackId: string, clip: Clip) {
  const choices: Guide[] = []
  for (const track of p.tracks) {
    if (track.id === trackId || track.instrument === 'audio') continue
    for (const part of track.clips) {
      if (part.audio || part.start >= clip.start + clip.duration || part.start + part.duration <= clip.start)
        continue
      if (
        part.notes.some(
          (n) =>
            n.velocity > 0 &&
            n.start < part.duration &&
            localStart(part, clip, n) >= 0 &&
            localStart(part, clip, n) < clip.duration - 1e-8,
        )
      )
        choices.push({ track, clip: part })
    }
  }
  return choices.sort(
    (a, b) => Number(b.track.instrument === 'drums') - Number(a.track.instrument === 'drums'),
  )
}

// Listen to both instruments on a shared time axis. Keep the guide's trim,
// not just its untrimmed MIDI events. Nothing here changes the source clip.
function align(part: Clip, clip: Clip) {
  const result: Note[] = []
  for (const n of part.notes) {
    if (n.velocity <= 0 || n.start >= part.duration) continue
    const start = localStart(part, clip, n)
    if (start < 0 || start >= clip.duration - 1e-8) continue
    result.push({ ...n, start, duration: Math.min(n.duration, part.duration - n.start) })
  }
  return result.sort((a, b) => a.start - b.start)
}

export function grooveDraft(clip: Clip, ids: ReadonlySet<string>, part: Clip | undefined, strength: number) {
  const before = clip.notes.filter((n) => n.velocity > 0 && n.start < clip.duration && ids.has(n.id))
  const times = [...new Set(before.map((n) => n.start))].sort((a, b) => a - b)
  const guide = part ? align(part, clip) : []
  const hits = [...new Set(guide.map((n) => n.start))]
  const blocked = (reason: string) => ({
    reason,
    before,
    guide,
    after: [] as Note[],
    changes: new Map<string, number>(),
  })
  if (!part) return blocked('Add another MIDI part over this phrase to use it as a guide.')
  if (times.length < 2) return blocked('Select notes with at least two different start times.')
  // Walk the sorted attacks once. Chords move as a unit. Never silently
  // squeeze two attacks onto one hit or guess across a gap in the guide.
  const shifts = new Map<number, number>()
  let index = 0,
    last = -1
  for (const t of times) {
    const distance = (i: number) => Math.abs(hits[i] - t)
    while (index + 1 < hits.length && distance(index + 1) < distance(index)) index++
    if (!hits.length || distance(index) > 0.25 + 1e-8 || last === index)
      return blocked('Not enough matching hits. Try another guide or select a shorter phrase.')
    if (
      (index + 1 < hits.length && distance(index + 1) - distance(index) < 0.02) ||
      (index > 0 && distance(index - 1) - distance(index) < 0.02)
    )
      return blocked('Two hits are nearly as close. Choose a clearer guide or a shorter phrase.')
    last = index
    const start = strength === 1 ? hits[index] : t + (hits[index] - t) * strength
    if (Math.abs(start - t) > 1e-8) shifts.set(t, start)
  }
  const changes = new Map<string, number>()
  const after = before.map((n) => {
    const start = shifts.get(n.start)
    if (start === undefined) return n
    changes.set(n.id, start)
    return { ...n, start }
  })
  // Compare the new MIDI slots with the old ones, including unselected
  // notes. Do not collapse two previously distinct same-pitch attacks.
  const slots = new Map<number, number>()
  for (const n of clip.notes) {
    if (n.velocity <= 0 || n.start >= clip.duration) continue
    const from = Math.round((clip.start + n.start) * 480)
    const slot = Math.round((clip.start + (changes.get(n.id) ?? n.start)) * 480) * 128 + n.pitch
    if (slots.has(slot) && slots.get(slot) !== from)
      return blocked('Two notes would land on the same pitch at once. Try another strength.')
    slots.set(slot, from)
  }
  return { reason: '', before, guide, after, changes }
}
