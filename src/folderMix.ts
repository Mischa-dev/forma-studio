import type { Project } from './model'

const mixes = new WeakMap<Project, Project>()
/** What the mixer hears: each track with its folder's level, mute and solo
 * applied. The tracks keep their own settings, so they come back when the
 * folder is unmuted. A folder with a bus does this work on that bus instead,
 * except for tracks inside it that are sent somewhere else. */
export function mixFolders(p: Project): Project {
  if (!p.folders?.length) return p
  const saved = mixes.get(p)
  if (saved) return saved
  const acting = new Map(
    p.folders.flatMap((f) => {
      const { volume, mute, solo } = (f.bus && p.buses?.find((b) => b.id === f.bus)) || f
      return mute || solo || volume !== 1 ? [[f.id, { bus: f.bus, volume, mute, solo }]] : []
    }),
  )
  let changed = false
  const tracks = p.tracks.map((t) => {
    const f = t.folder && acting.get(t.folder)
    if (!f || (f.bus && t.output === f.bus)) return t
    changed = true
    return { ...t, volume: t.volume * f.volume, mute: t.mute || f.mute, solo: t.solo || f.solo }
  })
  // Without folders the result can go through here again unchanged.
  const mixed = changed ? { ...p, folders: undefined, tracks } : p
  mixes.set(p, mixed)
  return mixed
}
