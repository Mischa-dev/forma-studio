import { uid, clamp, type Note, type Clip } from './model'
export const noteTools = [
  'Legato',
  'Glue',
  'Chop',
  'Strum',
  'Flam',
  'Flip time',
  'Flip pitch',
  'Grid lengths',
  'Scale velocity',
  'Arpeggiate',
] as const
export type NoteTool = (typeof noteTools)[number]
// Keep note IDs, expression and off-grid starts except when a transform explicitly changes them.
export function transformNotes(clip: Clip, selection: string[], tool: NoteTool, step = 0.25, amount = 1) {
  if (clip.audio || !(step >= 0.01 && step <= 16)) throw Error('Choose a MIDI region and a note grid.')
  const ids = new Set(selection)
  const target = (n: Note) => (!ids.size || ids.has(n.id)) && n.start < clip.duration
  const rows = clip.notes.filter(target).sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  if (!rows.length) throw Error('Choose notes first.')
  const changes: Note[] = []
  const upper = Math.max(...rows.map((n) => n.pitch)),
    lower = Math.min(...rows.map((n) => n.pitch))
  const last = Math.max(...rows.map((n) => Math.min(n.start + n.duration, clip.duration)))
  const groups = new Map<number, Note[]>()
  for (const n of rows) {
    if (!groups.has(n.start)) groups.set(n.start, [])
    groups.get(n.start)!.push(n)
  }
  const attacks = [...groups.keys()]
  const byPitch = new Map<number, Note>()
  for (const [ix, start] of attacks.entries()) {
    const group = groups.get(start)!
    const next = attacks[ix + 1] ?? clip.duration
    for (const [index, n] of group.entries()) {
      const duration = Math.min(n.duration, clip.duration - n.start)
      switch (tool) {
        case 'Legato':
          changes.push({ ...n, duration: next - start })
          break
        case 'Glue': {
          const prev = byPitch.get(n.pitch)
          if (prev) {
            prev.duration = Math.max(prev.duration, n.start + duration - prev.start)
          } else {
            const q = { ...n }
            byPitch.set(n.pitch, q)
            changes.push(q)
          }
          break
        }
        case 'Chop': {
          if (changes.length + Math.ceil(duration / step) > 8192)
            throw Error('Use a larger grid or a shorter selection.')
          for (let j = 0; j * step < duration - 1e-8; j++)
            changes.push({
              ...n,
              id: j ? uid() : n.id,
              start: n.start + j * step,
              duration: Math.min(step, duration - j * step),
            })
          break
        }
        case 'Strum': {
          const shift =
            index *
            Math.min(0.037 * amount, ((next - start) / group.length) * 0.8, (duration / group.length) * 0.8)
          changes.push({ ...n, start: start + shift, duration: duration - shift })
          break
        }
        case 'Arpeggiate': {
          if (index) break
          const span = Math.min(next - start, Math.max(...group.map((t) => t.duration)))
          if (changes.length + Math.ceil(span / step) > 8192) throw Error('Choose a larger grid.')
          for (let j = 0; j * step < span - 1e-8; j++) {
            const original = group[j % group.length]
            changes.push({
              ...original,
              id: j < group.length ? original.id : uid(),
              start: start + j * step,
              duration: Math.min(step * 0.88, span - j * step),
            })
          }
          break
        }
        case 'Flam': {
          const lead = Math.min(0.06 * amount, step / 3, duration / 3)
          if (lead > 0) changes.push({ ...n, id: uid(), velocity: n.velocity * 0.52, duration: lead * 0.8 })
          changes.push({ ...n, start: n.start + lead, duration: duration - lead })
          break
        }
        case 'Flip time':
          changes.push({ ...n, start: Math.max(0, rows[0].start + last - n.start - duration), duration })
          break
        case 'Flip pitch':
          changes.push({ ...n, pitch: upper + lower - n.pitch })
          break
        case 'Grid lengths':
          changes.push({ ...n, duration: Math.min(step, clip.duration - start) })
          break
        case 'Scale velocity':
          changes.push({ ...n, velocity: clamp(n.velocity * amount, 0, 1) })
          break
      }
    }
  }
  const notes = [...clip.notes.filter((n) => !target(n)), ...changes].sort(
    (a, b) => a.start - b.start || a.pitch - b.pitch,
  )
  if (notes.length > 8192) throw Error('This operation would exceed 8,192 notes. Choose fewer notes.')
  return { notes, ids: changes.map((n) => n.id) }
}
