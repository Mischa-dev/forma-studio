import type { Track } from './model'

// These are the existing song file / room limits, not a limit on visible
// notes. A later trim can reveal every note kept past a clip's right edge.
export const songLimits = {
  tracks: 128,
  clipsPerTrack: 2048,
  notesPerClip: 32768,
  clips: 16384,
  notes: 250000,
}

function totals(tracks: Track[]) {
  let clips = 0,
    notes = 0
  for (const t of tracks) {
    clips += t.clips.length
    for (const c of t.clips) notes += c.notes.length + (c.head?.length ?? 0)
  }
  return { clips, notes }
}

export function notesRemaining(tracks: Track[]) {
  return Math.max(0, songLimits.notes - totals(tracks).notes)
}

// Decide after punch trims, not during performance. A pass with only
// controller movement needs no note budget. Never drop the first excess note.
export function takeSizeError(tracks: Track[], count: number) {
  if (count > songLimits.notesPerClip) return 'This take would exceed 32,768 notes in one clip.'
  if (count > notesRemaining(tracks)) return 'This take would exceed 250,000 notes in the song.'
}

// Validate before an edit enters history, device storage, or a room. Inspect
// lengths, not the note data: this path also runs on every fader movement.
// Older device drafts may be over budget; let users repair them in steps.
export function editSizeError(before: Track[], after: Track[]): string | undefined {
  if (after === before) return
  if (after.length > songLimits.tracks && after.length > before.length)
    return 'A project can have up to 128 tracks.'
  let clips = 0,
    notes = 0
  for (const t of after) {
    clips += t.clips.length
    const oldTrack = () => before.find((row) => row.id === t.id)
    if (t.clips.length > songLimits.clipsPerTrack && t.clips.length > (oldTrack()?.clips.length ?? 0))
      return 'This track would exceed 2,048 clips. Use a different track.'
    for (const c of t.clips) {
      notes += c.notes.length + (c.head?.length ?? 0)
      const oldClip = () => oldTrack()?.clips.find((part) => part.id === c.id)
      const hidden = c.head?.length ?? 0
      if (
        (c.notes.length > songLimits.notesPerClip && c.notes.length > (oldClip()?.notes.length ?? 0)) ||
        (hidden > songLimits.notesPerClip && hidden > (oldClip()?.head?.length ?? 0))
      )
        return 'This clip would exceed 32,768 notes, including trimmed notes. Use a new clip or remove some notes.'
    }
  }
  if (clips > songLimits.clips || notes > songLimits.notes) {
    const old = totals(before)
    if (clips > songLimits.clips && clips > old.clips)
      return 'This song would exceed 16,384 clips. Remove some clips first.'
    if (notes > songLimits.notes && notes > old.notes)
      return 'This song would exceed 250,000 notes. Remove some notes first.'
  }
}
