import { replaceMedia } from './replace'
import { home, request } from '../home'
import { type Reference, type Mark, type Source, type Workspace, validID, docSchema, getTime } from './model'
import { Resources, encode, safeFilename } from './media'
import { Painter } from './render'
import { Files, load, localList, songSource } from './storage'
import type { Workbench } from './workbench'
export type Available = {
  id: string
  name: string
  kind: Workspace
  version: number
  updated: number
  cover?: string
  details?: string
}
export async function projects() {
  if (!home.hosted)
    return (await localList()).map((a) => ({
      ...a,
      version: a.updated,
      details: a.width ? a.width + ' × ' + a.height : undefined,
    })) as Available[]
  const data = (await request('library')) as {
    songs: {
      id: string
      kind: Workspace
      name: string
      updated: number
      revision?: number
      cover?: string
      dimensions?: string
      bpm?: number
    }[]
  }
  return data.songs.map((a) => ({
    ...a,
    version: a.revision || a.updated,
    details: a.dimensions || (a.bpm ? a.bpm + ' BPM' : ''),
  })) as Available[]
}
export type Render = (message: string) => void
export type Asset = {
  project: Reference
  file: File
  sequence?: { duration: number; fps: number; cues: Mark[] }
}
export function supported(kind: Workspace, target: Workspace): Reference['mode'][] {
  if (kind === 'studio') return target === 'video' || target === 'board' ? ['mix'] : []
  if (kind === 'video')
    return target === 'board'
      ? ['frame', 'movie']
      : target === 'video'
        ? ['movie', 'frame']
        : target === 'studio'
          ? ['movie']
          : ['frame']
  return target === 'studio' ? [] : ['image']
}
export const labels = { movie: 'Video clip', frame: 'Still frame', image: 'Image', mix: 'Stereo mix' }
export async function renderReference(
  input: Reference,
  signal: AbortSignal,
  set: Render,
  proxy = false,
): Promise<Asset> {
  if (!validID(input.id)) throw Error('This project link is damaged. Remove it and link the project again.')
  const project = { ...input }
  const result = (blob: Blob, name: string, ext: string) => {
    signal.throwIfAborted()
    return { project, file: new File([blob], safeFilename(name) + '.' + ext, { type: blob.type }) }
  }
  if (input.kind === 'studio') {
    if (input.mode !== 'mix') throw Error('A song can be linked as a stereo mix.')
    set('Preparing instruments…')
    const [{ music, updated }, { validateProject, LOCAL_LIMIT }, { engine }] = await Promise.all([
      songSource(input.id),
      import('../validate'),
      import('../audio'),
    ])
    signal.throwIfAborted()
    const song = validateProject(music, LOCAL_LIMIT)
    if (!song.tracks.some((t) => t.clips.some((c) => !c.muted)))
      throw Error('Add audio or MIDI to this song first.')
    project.version = updated
    set('Rendering a 48 kHz stereo mix…')
    let region = song
    if (input.beats) {
      const [loopStart, loopEnd] = input.beats
      if (loopStart >= loopEnd) throw Error('Choose a valid beat range.')
      region = (await import('../range')).loopProject({ ...song, loopStart, loopEnd })
    }
    const wav = await engine.render(region, { bits: 24, rate: 48000, signal, fixed: !!input.beats })
    return result(wav, song.name, 'wav')
  }
  const row = await load(input.id)
  if (!row.doc || row.doc.kind !== input.kind) throw Error('Open the original project to check access.')
  const d = docSchema.parse(row.doc)
  project.version = home.hosted ? row.revision : (row as { updated?: number }).updated || input.version
  const files = new Files(input.id)
  const media = new Resources(files),
    paint = new Painter(media)
  try {
    set('Preparing ' + d.name + '…')
    signal.throwIfAborted()
    if (!d.items.length) throw Error('This source is empty. Add some content first.')
    if (d.kind === 'video') {
      const duration = getTime(d)
      if (!duration) throw Error('Add clips to the sequence first.')
      const { still, encodeMovie } = await import('../video/encode')
      if (input.mode === 'frame') {
        const t = Math.min(Math.max(0, duration - 1 / d.fps), Math.max(0, input.at || 0))
        project.at = t
        const frame = await still(media, d, t, Math.min(1, 4096 / Math.max(d.width, d.height)))
        return result(await encode(frame), d.name + ' · ' + t.toFixed(2) + ' s', 'png')
      }
      if (input.mode !== 'movie') throw Error('Choose a movie or a single frame.')
      const scale = Math.min(1, (proxy ? 960 : 1920) / Math.max(d.width, d.height))
      const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
      const cfg = {
        width: even(d.width),
        height: even(d.height),
        fps: d.fps,
        format: 'WebM' as const,
        from: 0,
        to: duration,
        mbps: proxy ? 3 : 10,
        audio: true,
      }
      const { blob } = await encodeMovie(media, d, cfg, signal, (n, msg) =>
        set(msg + ' · ' + Math.round(n * 100) + '%'),
      )
      return {
        ...result(blob!, d.name + (proxy ? ' · Reference' : ''), 'webm'),
        sequence: { fps: d.fps, duration, cues: d.markers },
      }
    }
    if (input.mode !== 'image') throw Error('Choose a rendered image.')
    if (d.kind === 'board') {
      const { boardBounds, boardImage } = await import('../board/operations')
      const bounds = boardBounds(d)
      const img = await boardImage(
        { media, paint },
        d,
        bounds,
        Math.min(1, 4096 / Math.max(bounds.w, bounds.h)),
      )
      return result(await encode(img), d.name, 'png')
    }
    await media.ready(d)
    signal.throwIfAborted()
    const scale = Math.min(1, 4096 / Math.max(d.width, d.height))
    const img = paint.render(d, {
      width: Math.max(1, Math.round(d.width * scale)),
      height: Math.max(1, Math.round(d.height * scale)),
    })
    return result(await encode(img), d.name, 'png')
  } finally {
    paint.clear()
    files.dispose()
  }
}

export async function addReference(w: Workbench, asset: Asset) {
  if (!w.tools) throw Error('Open the editor first.')
  // Mark this exact import so a concurrent collaborator upload cannot be linked by mistake.
  w.media.links.set(asset.file, asset.project)
  await w.tools.bring([asset.file])
}
export async function refreshReference(w: Workbench, asset: Asset, old: Source, fit: boolean) {
  const fresh = await w.media.add(asset.file)
  if (!w.d.sources.includes(old)) throw Error('The source changed during rendering. Reopen project links.')
  const next = replaceMedia(w.d, old, { ...fresh, project: asset.project }, fit)
  w.s.edit(next, 'Refresh linked project')
}
