import { loopCore } from './regionLoops'
import { uid, type Clip, type Note, type Project } from './model'
import { quantizedStart } from './regions'

export type LayerOptions = {
  interval: -12 | 12
  velocity: number
  step: number
  strength: 0 | 0.5 | 1
}

export function samePhrase(first: Clip, second: Clip) {
  // An editor holds one pass of a looped region.
  const a = loopCore(first),
    b = loopCore(second)
  return (
    a === b ||
    (a.id === b.id &&
      a.duration === b.duration &&
      a.start === b.start &&
      a.notes.length === b.notes.length &&
      a.notes.every((note, i) => {
        const n = b.notes[i]
        return (
          n.id === note.id &&
          n.pitch === note.pitch &&
          n.start === note.start &&
          n.velocity === note.velocity &&
          n.duration === note.duration
        )
      }))
  )
}

// Never replace or retime an unselected note. Hidden notes past a trim are
// deliberately kept in the writeback, but are not part of the layer or preview.
export function octaveDraft(clip: Clip, ids: ReadonlySet<string>, q: LayerOptions) {
  const before: Note[] = [],
    phrase: Note[] = [],
    layer: Note[] = []
  const edited = clip.notes.map((n) => {
    if (!ids.has(n.id) || n.start >= clip.duration || n.velocity <= 0) return n
    const start = q.strength ? quantizedStart(n.start, clip.duration, q.step, q.strength) : n.start
    const next = start === n.start ? n : { ...n, start }
    before.push(n)
    phrase.push(next)
    return next
  })

  // Match the 480 ticks per beat in a new MIDI export, including the clip offset.
  const key = (n: Note, pitch = n.pitch) => Math.round((clip.start + n.start) * 480) * 128 + pitch
  // A coarse grid must not turn distinct attacks into one MIDI event. Preserve
  // already-coincident takes; only block new collisions introduced by alignment.
  const occupied = new Map<number, number>()
  let collision = false
  edited.forEach((n, i) => {
    if (n.start >= clip.duration || n.velocity <= 0) return
    const slot = key(n)
    const from = key(clip.notes[i])
    if (occupied.has(slot) && occupied.get(slot) !== from) collision = true
    occupied.set(slot, from)
  })
  let outside = 0,
    duplicates = 0
  for (const n of phrase) {
    const pitch = n.pitch + q.interval
    if (pitch < 0 || pitch > 127) {
      outside++
      continue
    }
    const slot = key(n, pitch)
    if (occupied.has(slot)) {
      duplicates++
      continue
    }
    occupied.set(slot, slot)
    layer.push({ ...n, id: uid(), pitch, velocity: (n.velocity * q.velocity) / 100 })
  }
  return {
    before,
    phrase,
    layer,
    outside,
    duplicates,
    collision,
    notes: !collision && layer.length ? [...edited, ...layer] : clip.notes,
  }
}

export function roomForLayer(p: Project, clip: Clip, added: number) {
  if (clip.notes.length + added > 32768) return false
  let count = added
  for (const t of p.tracks) for (const c of t.clips) count += c.notes.length
  return count <= 250000
}
