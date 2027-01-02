import { filesOf, names, nano, projectURL, type Workspace } from './suite/model'
import { sortFile, type FileKind, type Sorted } from './fileKinds'
import { convertMedia } from './convertMedia'
import { attachCredit, creditOf } from './suite/credit'
import { Files, save, toShelf, transferURL, unarchive, DeviceSong, deviceURL } from './suite/storage'
import { home } from './home'
import { folderOf } from './dropped'

/** Where each kind of file can go, best place first. */
const places: Partial<Record<FileKind, Workspace[]>> = {
  midi: ['studio'],
  score: ['studio'],
  audio: ['studio', 'video', 'board'],
  image: ['photo', 'video', 'board'],
  photoshop: ['photo'],
  raw: ['photo'],
  vector: ['photo', 'video', 'board'],
  video: ['video', 'board'],
  captions: ['video'],
}
const does: Record<Workspace, string> = {
  studio: 'Music works with sounds, MIDI and scores.',
  photo: 'Photo works with pictures.',
  video: 'Video works with footage, pictures, sound and captions.',
  board: 'Boards work with pictures, sound and video.',
}
const quote = (s: Sorted) => '“' + s.file.name.slice(0, 80) + '”'

export type Plan = {
  /** A Forma project opens in its own workspace instead of joining this one. */
  project?: Sorted
  use: Sorted[]
  /** Good files that belong in a different workspace. */
  away: Sorted[]
  /** Fonts join this device's library, whichever workspace is open. */
  fonts: Sorted[]
  problems: string[]
}
export function planFiles(app: Workspace, sorted: Sorted[]): Plan {
  const plan: Plan = { use: [], away: [], fonts: [], problems: [] }
  for (const s of sorted) {
    if (s.kind === 'song' || s.kind === 'project' || s.kind === 'folder') {
      if (sorted.length === 1) plan.project = s
      else plan.problems.push(quote(s) + ' is ' + s.label + '. Open projects one at a time.')
    } else if (s.kind === 'look')
      plan.problems.push(
        quote(s) + ' is a color look. In Photo or Video, select a picture or clip, open its color settings and choose Load .cube.',
      )
    else if (s.kind === 'font') plan.fonts.push(s)
    else if (!places[s.kind])
      plan.problems.push(quote(s) + ' is ' + s.label + '. ' + (s.help || ''))
    else if (places[s.kind]!.includes(app)) plan.use.push(s)
    else plan.away.push(s)
  }
  return plan
}

/** Read what was dropped, pasted or picked. Keeps the credit of library files. */
export async function sortFiles(files: File[], progress?: (text: string) => void) {
  const rows: Sorted[] = []
  for (const [i, file] of files.entries()) {
    if (files.length > 1) progress?.('Reading ' + (i + 1) + ' / ' + files.length + '…')
    const s = await sortFile(file)
    if (s.kind === 'sounds') {
      const { unpackSounds } = await import('./stemImport/unpack')
      const inside = await unpackSounds(s.file, progress)
      for (const f of inside) rows.push({ ...(await sortFile(f)), from: file.name })
      continue
    }
    rows.push({ ...s, file: attachCredit(s.file, creditOf(file)), ...(folderOf.has(file) ? { from: folderOf.get(file) } : {}) })
  }
  return rows
}

/** Turn a file into something the browser and this workspace can use. */
export async function prepareFile(app: Workspace, s: Sorted) {
  let file = await convertMedia(s.file)
  if (s.kind === 'vector' && app !== 'photo') file = await drawingToPicture(file)
  return attachCredit(file, creditOf(s.file))
}
async function drawingToPicture(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => {
      throw Error('This SVG couldn’t be drawn. Open it in Photo and export a PNG instead.')
    })
    // A drawing has no fixed resolution. Keep enough detail for a full 4K frame.
    const w = image.naturalWidth || 1024,
      h = image.naturalHeight || 1024
    const scale = Math.min(4096 / Math.max(w, h), Math.max(1, 2160 / Math.max(w, h)))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w * scale))
    c.height = Math.max(1, Math.round(h * scale))
    c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done))
    if (!blob) throw Error('This SVG is too large to draw. Open it in Photo and export a PNG instead.')
    return new File([blob], file.name.replace(/\.svg$/i, '') + '.png', { type: 'image/png' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Save a Forma project file as a new project and return its address. */
export async function importProject(s: Sorted, progress: (text: string) => void) {
  if (s.kind === 'song') {
    const { readProject } = await import('./media')
    const { drawWaves } = await import('./waves')
    const song = await drawWaves(readProject(await s.file.text()))
    // A hosted song is created by Music itself, which owns the live session.
    if (home.hosted) return transferURL('studio', { files: [], loose: [s.file], name: song.name })
    const device = new DeviceSong()
    await device.save(song)
    return deviceURL(device.id)
  }
  if (s.kind === 'folder') {
    const { openFolderFile } = await import('./suite/bundle')
    const { folder, problems } = await openFolderFile(s.file, progress)
    if (problems.length) window.alert(problems.join('\n\n') + '\n\nEverything else is in “' + folder.title + '”.')
    return '/#folder=' + folder.id
  }
  const target = new Files(nano())
  try {
    const d = await unarchive(s.file, target)
    await target.persist(filesOf(d), (n) => progress('Saving media ' + Math.round(n * 100) + '%'))
    const result = await save(target.id, 0, d, 0)
    if (result.conflict) throw Error('The project couldn’t be saved. Try opening it again.')
    return projectURL(d.kind, target.id)
  } finally {
    target.dispose()
  }
}

/** Workspaces that can take every one of these files. */
export function destinations(files: Sorted[]) {
  const lists = files.map((s) => places[s.kind] || [])
  return (lists[0] || []).filter((app) => lists.every((l) => l.includes(app)))
}
export function awayText(app: Workspace, files: Sorted[]) {
  const same = files.every((s) => s.kind === files[0].kind)
  const what =
    files.length === 1
      ? quote(files[0]) + ' is ' + files[0].label + '.'
      : files.length +
        ' of these files ' +
        (same ? 'are each ' + files[0].label : 'belong in other workspaces') +
        '.'
  return what + ' ' + does[app]
}
/** Hand files to a new project in another workspace and return its address. */
export async function carryFiles(from: Workspace, to: Workspace, files: Sorted[]) {
  const ids: string[] = [],
    loose: File[] = []
  for (const s of files) {
    const file = await prepareFile(to, s)
    // Media also joins the shelf, where it can be used again. The shelf
    // cannot show MIDI, scores or layered files.
    if (/^(image|audio|video)$/.test(s.kind) || (s.kind === 'vector' && to !== 'photo'))
      ids.push((await toShelf(file, file.name, from)).id)
    else loose.push(file)
  }
  return transferURL(to, {
    files: ids,
    loose,
    name: files[0].file.name.replace(/\.[^.]+$/, '') || 'New ' + names[to] + ' project',
  })
}
