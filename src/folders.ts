import { uid, type Bus, type Folder, type Project, type Track } from './model'
import { createBus, removeBus } from './routing'

// A folder is a list entry on the song, and each member track names it. Members
// always sit next to each other in the track list, which `tidyFolders` restores
// after every edit. Folders do not nest.
export const members = (p: Project, id: string) => p.tracks.filter((t) => t.folder === id)

/** Keep members together, and drop folders that nothing is in. */
export function tidyFolders(p: Project): Project {
  if (!p.folders?.length && !p.tracks.some((t) => t.folder)) return p
  const folders = p.folders ?? []
  const known = new Set(folders.map((f) => f.id))
  const groups = new Set(p.buses?.filter((b) => b.kind === 'group').map((b) => b.id))
  const lists = new Map<string, Track[]>()
  let changed = false
  const tracks = p.tracks.map((t) => {
    if (!t.folder) return t
    if (!known.has(t.folder)) {
      changed = true
      return { ...t, folder: undefined }
    }
    const list = lists.get(t.folder)
    if (list) list.push(t)
    else lists.set(t.folder, [t])
    return t
  })
  const done = new Set<string>()
  const ordered = tracks.flatMap((t) => {
    if (!t.folder) return t
    if (done.has(t.folder)) return []
    done.add(t.folder)
    return lists.get(t.folder)!
  })
  if (ordered.some((t, i) => t !== tracks[i])) changed = true
  let next = changed ? { ...p, tracks: ordered } : p
  const empty = folders.filter((f) => !lists.has(f.id))
  const kept = folders
    .filter((f) => lists.has(f.id))
    .map((f) => (f.bus && !groups.has(f.bus) ? { ...f, bus: undefined } : f))
  if (kept.length !== folders.length || kept.some((f, i) => f !== folders[i]))
    next = { ...next, folders: kept.length ? kept : undefined }
  for (const f of empty) next = dropPlainBus(next, f.bus)
  return next
}
/** A folder's bus goes with it, unless that would lose mixing work. */
function dropPlainBus(p: Project, id?: string) {
  const b = p.buses?.find((b) => b.id === id)
  if (!b) return p
  const used = p.tracks.some((t) => t.output === b.id)
  const plain = b.volume === 1 && !b.pan && !b.fx?.length && !b.eq?.length
  if (plain && !(used && (b.mute || b.solo))) return removeBus(p, b.id)
  // A solo with nothing playing through it would silence the rest of the song.
  return used || !b.solo ? p : { ...p, buses: p.buses!.map((x) => (x === b ? { ...b, solo: false } : x)) }
}

/** What a folder's header shows and changes. */
export function folderView(p: Project, f: Folder): Folder {
  const b = f.bus && p.buses?.find((b) => b.id === f.bus)
  return b ? { ...f, name: b.name, volume: b.volume, mute: b.mute, solo: b.solo } : f
}
export function setFolder(p: Project, id: string, v: Partial<Folder>): Project {
  const f = p.folders?.find((f) => f.id === id)
  if (!f) return p
  const { closed: _closed, bus: _bus, id: _id, ...shared } = v
  return {
    ...p,
    folders: p.folders!.map((x) => (x === f ? { ...x, ...v } : x)),
    ...(f.bus && Object.keys(shared).length
      ? { buses: p.buses?.map((b): Bus => (b.id === f.bus ? { ...b, ...shared } : b)) }
      : {}),
  }
}

/** Put a track in a folder, or take it out, along with its route to the folder's bus. */
function join(p: Project, t: Track, id?: string): Track {
  if (t.folder === id) return t
  const bus = (id?: string) => p.folders?.find((f) => f.id === id)?.bus
  const from = bus(t.folder),
    to = bus(id)
  return { ...t, folder: id, output: to ?? (from && t.output === from ? undefined : t.output) }
}

const colors = ['#8fa3bf', '#b59f8a', '#8fb59a', '#a998c4', '#bf8f9d', '#86b0b5']
/** Gather tracks in a new folder where the first of them is. */
export function makeFolder(p: Project, ids: string[], mixed = false): Project {
  const chosen = new Set(ids)
  if (!p.tracks.some((t) => chosen.has(t.id))) throw Error('Choose the tracks to put in a folder.')
  const folders = p.folders ?? []
  const names = new Set(folders.map((f) => folderView(p, f).name))
  let n = 1
  while (names.has('Folder ' + n)) n++
  const f: Folder = {
    id: uid(),
    name: 'Folder ' + n,
    color: colors[folders.length % colors.length],
    volume: 1,
    mute: false,
    solo: false,
  }
  const song = { ...p, folders: [...folders, f] }
  const next = tidyFolders({
    ...song,
    tracks: song.tracks.map((t) => (chosen.has(t.id) ? join(song, t, f.id) : t)),
  })
  return mixed ? mixTogether(next, f.id, true) : next
}
/** Send a folder's tracks through one bus, so effects can be added to all of them at once. */
export function mixTogether(p: Project, id: string, on: boolean): Project {
  const f = p.folders?.find((f) => f.id === id)
  if (!f || !!f.bus === on) return p
  if (!on) {
    const { name, volume, mute, solo } = folderView(p, f)
    const next = removeBus(p, f.bus!)
    return {
      ...next,
      folders: next.folders!.map((x) =>
        x.id === id ? { ...x, name, volume, mute, solo, bus: undefined } : x,
      ),
    }
  }
  const { name, color, volume, mute, solo } = f
  const bus = { ...createBus(p, 'group'), name, color, volume, mute, solo }
  return {
    ...p,
    buses: [...(p.buses ?? []), bus],
    folders: p.folders!.map((x) => (x.id === id ? { ...x, bus: bus.id } : x)),
    tracks: p.tracks.map((t) => (t.folder === id ? { ...t, output: bus.id } : t)),
  }
}
/** Take the folder away and leave its tracks sounding as they do now. */
export function unpack(p: Project, id: string): Project {
  const f = p.folders?.find((f) => f.id === id)
  if (!f) return p
  const { volume, mute, solo } = folderView(p, f)
  const next = {
    ...p,
    folders: p.folders!.filter((x) => x !== f),
    tracks: p.tracks.map((t) =>
      t.folder !== id
        ? t
        : f.bus && t.output === f.bus
          ? { ...t, folder: undefined }
          : {
              ...t,
              folder: undefined,
              volume: t.volume * volume,
              mute: t.mute || mute,
              solo: t.solo || solo,
            },
    ),
  }
  return tidyFolders(dropPlainBus(next, f.bus))
}

/** One line of the track list. */
export type Row = { folder: Folder; tracks: Track[] } | { track: Track; index: number; inside?: Folder }
export function trackRows(p: Project): Row[] {
  const index = new Map(p.tracks.map((t, i) => [t, i]))
  const folders = new Map(p.folders?.map((f) => [f.id, f]))
  const lists = new Map<string, Track[]>()
  for (const t of p.tracks) {
    if (!t.folder || !folders.has(t.folder)) continue
    const list = lists.get(t.folder)
    if (list) list.push(t)
    else lists.set(t.folder, [t])
  }
  return p.tracks.flatMap((track): Row[] => {
    const f = track.folder && folders.get(track.folder)
    if (!f) return [{ track, index: index.get(track)! }]
    const tracks = lists.get(f.id)!
    if (tracks[0] !== track) return []
    return [
      { folder: f, tracks },
      ...(f.closed ? [] : tracks.map((track) => ({ track, index: index.get(track)!, inside: f }))),
    ]
  })
}
export const shownTracks = (p: Project) =>
  p.folders?.length ? trackRows(p).flatMap((r) => ('track' in r ? r.track : [])) : p.tracks

type Place = { before?: string; folder?: string }
/** Where a drop on the upper or lower half of a row lands. */
export function placeAt(p: Project, row: Row, below: boolean): Place {
  const after = (t: Track) => p.tracks[p.tracks.indexOf(t) + 1]?.id
  if ('track' in row) return { before: below ? after(row.track) : row.track.id, folder: row.inside?.id }
  if (!below) return { before: row.tracks[0].id }
  return { before: row.folder.closed ? after(row.tracks.at(-1)!) : row.tracks[0].id, folder: row.folder.id }
}
function insert(p: Project, ids: Set<string>, before: string | undefined, fn: (t: Track) => Track): Project {
  // The marked place can itself be one of the tracks that move.
  let at = before ? p.tracks.findIndex((t) => t.id === before) : -1
  while (at >= 0 && at < p.tracks.length && ids.has(p.tracks[at].id)) at++
  const anchor = at < 0 ? undefined : p.tracks[at]
  const rest = p.tracks.filter((t) => !ids.has(t.id))
  const index = anchor ? rest.indexOf(anchor) : rest.length
  const moved = p.tracks.filter((t) => ids.has(t.id)).map(fn)
  const tracks = [...rest.slice(0, index), ...moved, ...rest.slice(index)]
  return tracks.every((t, i) => t === p.tracks[i]) ? p : tidyFolders({ ...p, tracks })
}
export const moveTracks = (p: Project, ids: string[], to: Place) =>
  insert(p, new Set(ids), to.before, (t) => join(p, t, to.folder))
export function moveFolder(p: Project, id: string, row: Row, below: boolean): Project {
  const inside = 'track' in row ? row.inside : row.folder
  if (inside?.id === id) return p
  // Folders do not nest, so a drop inside another one lands beside it.
  const list = inside ? members(p, inside.id) : 'track' in row ? [row.track] : row.tracks
  const before = below ? p.tracks[p.tracks.indexOf(list.at(-1)!) + 1]?.id : list[0].id
  return insert(p, new Set(members(p, id).map((t) => t.id)), before, (t) => t)
}
/** One place up or down. At the edge of a folder the track first steps out of it. */
export function stepTrack(p: Project, t: Track, by: 1 | -1): Project {
  const at = p.tracks.findIndex((x) => x.id === t.id)
  if (at < 0) return p
  const own = p.tracks[at],
    next = p.tracks[at + by]
  if (own.folder && next?.folder !== own.folder)
    return tidyFolders({ ...p, tracks: p.tracks.map((x) => (x === own ? join(p, x) : x)) })
  if (!next) return p
  const list = !own.folder && next.folder ? members(p, next.folder) : [next]
  const before = by < 0 ? list[0].id : p.tracks[p.tracks.indexOf(list.at(-1)!) + 1]?.id
  return insert(p, new Set([own.id]), before, (x) => x)
}
