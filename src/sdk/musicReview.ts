import type { Project, Selection } from '../model'

export function reviewScope(
  project: Project,
  selection: Selection,
  fallback: number,
  trackId?: string,
  approvedAt?: number,
) {
  const track = project.tracks.find((t) => t.id === (trackId ?? selection.trackId))
  if (trackId && !track) throw Error('The previously shared track is no longer available.')
  const draftBeat = track?.clips.find((c) => c.id === selection.clipId)?.start ?? fallback
  // A region or solo review never widens to a different track or time.
  const at = trackId ? (approvedAt ?? fallback) : draftBeat
  const label = trackId && track ? 'Isolated track ' + (project.tracks.indexOf(track) + 1) : 'Draft mix'
  return { at, label: label + ' from beat ' + at.toFixed(2) }
}
/** A paired edit can modify an already-playing clip or create a distant one. */
export function pairedPreview(project: Project, selection: Selection, beat: number, original?: Project) {
  const track = project.tracks.find((t) => t.id === selection.trackId)
  // Draft edits use immutable tracks. An untouched selection can belong to
  // a different section than the edited mix. Keep the user's position.
  if (track && original?.tracks.includes(track)) return beat
  const clip = track?.clips.find((c) => c.id === selection.clipId)
  if (!clip || (beat >= clip.start && beat < clip.start + clip.duration)) return beat
  return clip.start
}
export const undoCommand = /^(undo|redo)( that| it| edit| last edit)?$/
export const loopCommand = /^loop (this|it|this clip|the selection)$/
export function localAtCap(text: string, hasClip: boolean) {
  const command = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
  return undoCommand.test(command) || (hasClip && loopCommand.test(command))
}
