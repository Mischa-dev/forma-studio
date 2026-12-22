import type { Project } from './model'

const mixes = new WeakMap<Project, Project>()
/** What the mixer hears: each track with its folder's level, mute and solo
 * applied. The tracks keep their own settings, so they come back when the
 * folder is unmuted. Folders with a bus do this work on that bus instead. */
export function mixFolders(p: Project): Project {
  const acting = p.folders?.filter((f) => !f.bus && (f.mute || f.solo || f.volume !== 1))
  if (!acting?.length) return p
  const saved = mixes.get(p)
  if (saved) return saved
  const byId = new Map(acting.map((f) => [f.id, f]))
  const mixed = {
    ...p,
    folders: undefined,
    tracks: p.tracks.map((t) => {
      const f = t.folder && byId.get(t.folder)
      return f ? { ...t, volume: t.volume * f.volume, mute: t.mute || f.mute, solo: t.solo || f.solo } : t
    }),
  }
  mixes.set(p, mixed)
  return mixed
}
