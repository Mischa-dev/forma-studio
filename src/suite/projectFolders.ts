import { home, request } from '../home'
import { projectURL, validID, type Reference, type Workspace } from './model'
import { changeFolders, deviceURL, fileProjects, localFolders, localList } from './storage'

/** One song, picture, video or board, as the lists show it. */
export type Available = {
  id: string
  name: string
  kind: Workspace
  version: number
  updated: number
  cover?: string
  details?: string
  /** The folder it is in, or 0. */
  folder: number
  /** Only its owner can move a project between folders. */
  mine: boolean
}
/** A place that keeps a song and its pictures, videos and boards together. */
export type ProjectFolder = {
  id: number
  title: string
  mine: boolean
  /** Who else can open everything in it. */
  partner: string
  /** Files kept with it on the media shelf. */
  media: number
}
export type Overview = { folders: ProjectFolder[]; pieces: Available[] }
type Listing = {
  folders: { id: number; title: string; owner: string | null; guest: string | null; mediaCount?: number }[]
  songs: {
    id: string
    kind: Workspace
    name: string
    updated: number
    owner: string | null
    folder?: number
    revision?: number
    cover?: string
    dimensions?: string
    bpm?: number
  }[]
}
const online = (data: Listing): Overview => ({
  folders: data.folders
    // Folders from before accounts had owners belong to nobody and take no new work.
    .filter((f) => f.owner)
    .map((f) => ({
      id: f.id,
      title: f.title,
      mine: f.owner === home.user,
      partner: (f.owner === home.user ? f.guest : f.owner) || '',
      media: f.mediaCount || 0,
    })),
  pieces: data.songs.map((a) => ({
    id: a.id,
    kind: a.kind,
    name: a.name,
    updated: a.updated,
    cover: a.cover,
    version: a.revision || a.updated,
    details: a.dimensions || (a.bpm ? a.bpm + ' BPM' : ''),
    folder: a.folder || 0,
    mine: a.owner === home.user,
  })),
})
/** Every project and folder this person can open, newest work first. */
export async function overview(): Promise<Overview> {
  if (home.hosted) return online((await request('library')) as Listing)
  const [list, folders] = await Promise.all([localList(), localFolders()])
  const places = new Map(folders.flatMap((f) => f.items.map((id) => [id, f.id] as const)))
  return {
    folders: folders.map(({ id, title }) => ({ id, title, mine: true, partner: '', media: 0 })),
    pieces: list.map((a) => ({
      id: a.id,
      kind: a.kind,
      name: a.name,
      updated: a.updated,
      version: a.updated,
      details: a.width ? a.width + ' × ' + a.height : undefined,
      folder: places.get(a.id) || 0,
      mine: true,
    })),
  }
}
export const projects = async () => (await overview()).pieces
export const pieceURL = (p: Pick<Available, 'id' | 'kind'>) =>
  !home.hosted && p.kind === 'studio' ? deviceURL(p.id) : projectURL(p.kind, p.id)

/** The folder an open project is in, if there is one. */
export const folderAround = ({ folders, pieces }: Overview, id: string) => {
  const place = pieces.find((p) => p.id === id)?.folder
  return place ? folders.find((f) => f.id === place) : undefined
}
/**
 * Where work sent on from a project belongs. A shared folder is left out:
 * sending a picture to Video shouldn't quietly show it to someone else.
 */
export async function folderFor(id: string) {
  const around = await overview()
    .then((all) => folderAround(all, id))
    .catch(() => undefined)
  return around && !around.partner ? around.id : 0
}
/** The project named in the address bar, whichever workspace has it open. */
export const openProject = () =>
  [...new URLSearchParams(location.hash.slice(1)).values()].find(validID) || ''
export const folderHere = async () => {
  const id = openProject()
  return id ? folderFor(id) : 0
}

/** A live link to the saved project that the first file of a handoff was made from. */
export async function linkTo(id: string, mode: Reference['mode'], more: Partial<Reference> = {}, at = 0) {
  const row = await projects()
    .then((list) => list.find((p) => p.id === id))
    .catch(() => undefined)
  return row && { [at]: { id, kind: row.kind, version: row.version, mode, live: true, ...more } satisfies Reference }
}

export const titleLimit = 56
const clean = (title: string) => {
  const text = title.trim().slice(0, titleLimit).trim()
  if (!text) throw Error('Give the folder a name.')
  return text
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** A free name near the one asked for, for folders Forma names itself. */
export function freeTitle(title: string, folders: Pick<ProjectFolder, 'title'>[]) {
  const base = title.trim().slice(0, titleLimit).trim() || 'New project'
  for (let n = 1; ; n++) {
    const end = n > 1 ? ' ' + n : ''
    const next = base.slice(0, titleLimit - end.length).trim() + end
    if (!folders.some((f) => same(f.title, next))) return next
  }
}
export async function createFolder(input: string): Promise<ProjectFolder> {
  const title = clean(input)
  if (home.hosted) {
    const { folders } = online((await request('library', { action: 'create', text: title })) as Listing)
    const made = folders.find((f) => f.mine && same(f.title, title))
    if (!made) throw Error('The folder couldn’t be made. Try again.')
    return made
  }
  let id = 0
  await changeFolders((list) => {
    if (list.some((f) => same(f.title, title))) return list
    id = Math.max(Date.now(), ...list.map((f) => f.id + 1))
    return [...list, { id, title, items: [] }]
  })
  if (!id) throw Error('Choose a different folder name.')
  return { id, title, mine: true, partner: '', media: 0 }
}
export async function renameFolder(id: number, input: string) {
  const title = clean(input)
  if (home.hosted) return void (await request('library', { action: 'rename', folder: id, text: title }))
  let taken = false
  await changeFolders((list) => {
    taken = list.some((f) => f.id !== id && same(f.title, title))
    return taken ? list : list.map((f) => (f.id === id ? { ...f, title } : f))
  })
  if (taken) throw Error('Choose a different folder name.')
}
/** Put projects in a folder, or take them out with folder 0. */
export async function moveProjects(ids: string[], to?: ProjectFolder) {
  if (!home.hosted) return void (await changeFolders((list) => fileProjects(list, ids, to?.id || 0)))
  for (const id of ids)
    await request('library', { action: 'move', id, folder: to?.id || 0, peer: to?.partner || null })
}
/** Take the folder away and keep everything that was in it. */
export async function removeFolder(folder: ProjectFolder) {
  if (!home.hosted) return void (await changeFolders((list) => list.filter((f) => f.id !== folder.id)))
  const { pieces, folders } = await overview()
  const inside = pieces.filter((p) => p.folder === folder.id)
  if (inside.some((p) => !p.mine))
    throw Error('This folder holds someone else’s work. Stop sharing it first, then remove it.')
  if (folders.find((f) => f.id === folder.id)?.media)
    throw Error('This folder has files on the media shelf. Move them out first, then remove it.')
  await moveProjects(inside.map((p) => p.id))
  await request('library', { action: 'remove', folder: folder.id })
}
