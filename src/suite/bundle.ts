import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'
import type { Project } from '../model'
import { home } from '../home'
import { bundleName } from '../fileKinds'
import { docSchema, errorText, filesOf, kinds, nano, projectRef, type Reference, type Workspace } from './model'
import { archive, DeviceSong, Files, load, localPreview, save, songSource, unarchive } from './storage'
import { previewURL, sendPreview } from './covers'
import { createFolder, freeTitle, overview, type Available, type ProjectFolder } from './projectFolders'
import { safeFilename } from './media'

// A project folder in one file: every song, picture, video and board as its
// own ordinary project file, plus a list of how they are linked.
const limit = 512 * 1024 * 1024
const mega = (n: number) => Math.ceil(n / 1024 / 1024) + ' MB'
const id = z.string().regex(/^[a-f0-9]{32}$/)
const manifestSchema = z.object({
  title: z.string().max(200),
  projects: z
    .array(
      z.object({
        id,
        name: z.string().max(400),
        kind: z.enum(['studio', ...kinds]),
        file: z.string().max(400),
        cover: z.string().max(400).optional(),
        /** Which of its sources are renders of other projects in this file. */
        links: z.array(z.object({ source: z.int().nonnegative(), project: projectRef })).default([]),
        /** The video a song is scored to. */
        picture: id.optional(),
      }),
    )
    .min(1)
    .max(500),
})
type Manifest = z.infer<typeof manifestSchema>
type Entry = Manifest['projects'][number]
type Say = (text: string) => void

async function coverOf(p: Available) {
  if (!home.hosted) return localPreview(p.id)
  if (!p.cover) return
  const r = await fetch(previewURL(p.id, p.cover))
  return r.ok ? r.blob() : undefined
}
export async function packFolder(title: string, pieces: Available[], signal: AbortSignal, say: Say) {
  const data: Record<string, Uint8Array> = {},
    entries: Entry[] = [],
    inside = new Set(pieces.map((p) => p.id))
  let size = 0
  async function add(name: string, blob: Blob) {
    size += blob.size
    if (size > limit)
      throw Error('This folder is over ' + mega(limit) + '. Download its largest projects one at a time instead.')
    data[name] = new Uint8Array(await blob.arrayBuffer())
  }
  for (const [n, p] of pieces.entries()) {
    signal.throwIfAborted()
    say('Packing ' + (n + 1) + ' of ' + pieces.length + ' · ' + p.name)
    const file = String(n + 1).padStart(2, '0') + ' ' + safeFilename(p.name) + '.forma'
    const entry: Entry = { id: p.id, name: p.name.slice(0, 400), kind: p.kind, file, links: [] }
    if (p.kind === 'studio') {
      const [{ music }, { writeProject }] = await Promise.all([songSource(p.id), import('../media')])
      await add(file, writeProject(music))
      const video = music.picture?.video?.id
      if (video && inside.has(video)) entry.picture = video
    } else {
      const { doc } = await load(p.id)
      if (!doc) throw Error('“' + p.name + '” can’t be opened any more.')
      const d = docSchema.parse(doc),
        files = new Files(p.id)
      try {
        await add(file, await archive(d, files))
      } finally {
        files.dispose()
      }
      d.sources.forEach(({ project }, source) => {
        if (project && inside.has(project.id)) entry.links.push({ source, project })
      })
    }
    const cover = await coverOf(p).catch(() => undefined)
    if (cover) {
      entry.cover = 'covers/' + p.id
      await add(entry.cover, cover)
    }
    entries.push(entry)
  }
  signal.throwIfAborted()
  // Last, so that a glance at the end of the file tells what it is.
  data[bundleName] = strToU8(JSON.stringify({ title, projects: entries } satisfies Manifest))
  return new Blob([zipSync(data, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

/** Linked work comes after what it is made from, so each link can name a saved version. */
export function inOrder<T extends Pick<Entry, 'id' | 'links' | 'picture'>>(entries: T[]) {
  const done = new Set<T>(),
    byID = new Map(entries.map((e) => [e.id, e]))
  const visit = (e: T) => {
    if (done.has(e)) return
    done.add(e)
    const needs = [...e.links.map((l) => l.project.id), e.picture]
    const before = needs.flatMap((id) => (id && byID.get(id)) || [])
    before.forEach(visit)
    list.push(e)
  }
  const list: T[] = []
  entries.forEach(visit)
  return list
}
/** Save a song without opening Music. */
export async function saveSong(song: Project, folder: number) {
  if (!home.hosted) {
    const device = new DeviceSong(folder)
    await device.save(song)
    return device.id
  }
  const { connect, roomId } = await import('../sync')
  const room = roomId()
  await new Promise<void>((resolve, reject) => {
    const quiet = () => {}
    const timer = setTimeout(() => finish(Error('The server took too long to answer.')), 60000)
    const session = connect(
      room,
      home.user,
      song,
      {
        onProject: quiet,
        onPeers: quiet,
        onNote: quiet,
        onStatus: (status) => {
          if (status === 'Live') finish()
          else if (!/^(Connecting|Reconnecting)$/.test(status)) finish(Error('The song couldn’t be saved.'))
        },
      },
      { folder },
    )
    function finish(error?: Error) {
      clearTimeout(timer)
      session.close()
      if (error) reject(error)
      else resolve()
    }
  })
  return room
}
export type Opened = { folder: ProjectFolder; count: number; problems: string[] }
/** Bring a downloaded folder back as new projects, with their links intact. */
export async function openFolderFile(file: File, say: Say): Promise<Opened> {
  if (file.size > limit * 1.05) throw Error('This folder is over ' + mega(limit) + ', which is more than Forma can open at once.')
  let total = 0
  const bundle = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (x) => {
      total += x.originalSize
      if (total > limit * 1.05) throw Error('This folder holds more than Forma can open at once.')
      return true
    },
  })
  let manifest: Manifest
  try {
    manifest = manifestSchema.parse(JSON.parse(strFromU8(bundle[bundleName])))
  } catch {
    throw Error('This folder file is damaged. Try another copy, or download the folder again.')
  }
  const { folders } = await overview()
  const folder = await createFolder(freeTitle(manifest.title, folders))
  const made = new Map<string, { id: string; kind: Workspace }>(),
    problems: string[] = []
  // Board cards can point at projects saved later, so visual projects get their ids now.
  for (const e of manifest.projects) if (e.kind !== 'studio') made.set(e.id, { id: nano(), kind: e.kind })
  // Songs come first, except those scored to a video in the same folder.
  const queue = inOrder([
    ...manifest.projects.filter((e) => e.kind === 'studio'),
    ...manifest.projects.filter((e) => e.kind !== 'studio'),
  ])
  for (const [n, e] of queue.entries()) {
    say('Opening ' + (n + 1) + ' of ' + queue.length + ' · ' + e.name)
    try {
      const bytes = bundle[e.file]
      if (!bytes) throw Error('It is missing from this file.')
      const versions = e.links.length || e.picture ? (await overview()).pieces : []
      const versionOf = (id: string) => versions.find((p) => p.id === id)?.version
      if (e.kind === 'studio') {
        const { readProject } = await import('../media')
        const song = readProject(strFromU8(bytes))
        const video = made.get(e.picture || ''),
          version = video && versionOf(video.id)
        if (song.picture && video && version) song.picture.video = { id: video.id, version }
        made.set(e.id, { id: await saveSong(song, folder.id), kind: 'studio' })
      } else {
        const { id } = made.get(e.id)!,
          target = new Files(id)
        try {
          const doc = await unarchive(new File([bytes as Uint8Array<ArrayBuffer>], e.file), target)
          for (const { source, project } of e.links) {
            const from = made.get(project.id),
              version = from && versionOf(from.id)
            if (doc.sources[source] && version)
              doc.sources[source].project = { ...project, id: from.id, version } satisfies Reference
          }
          for (const item of doc.items) {
            const card = item.opens && made.get(item.opens.id)
            if (card) item.opens = card
          }
          await target.persist(filesOf(doc), () => {})
          await save(id, 0, doc, folder.id)
        } finally {
          target.dispose()
        }
      }
      const cover = e.cover && bundle[e.cover]
      if (cover)
        await sendPreview(
          made.get(e.id)!.id,
          'auto',
          new Blob([cover as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }),
          e.kind === 'studio' ? 0 : 1,
          false,
        ).catch(() => {})
    } catch (error) {
      made.delete(e.id)
      problems.push('“' + e.name + '” couldn’t be opened. ' + errorText(error))
    }
  }
  if (problems.length === queue.length) throw Error(problems[0])
  return { folder, count: queue.length - problems.length, problems }
}
