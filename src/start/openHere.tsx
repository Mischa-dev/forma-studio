import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { Sorted } from '../fileKinds'
import { destinations, importProject, planFiles, prepareFile, sortFiles } from '../openFiles'
import { dropped, folderOf } from '../dropped'
import { errorText, nano, type Workspace } from '../suite/model'

const waiting = { studio: 'sounds', photo: 'pictures', video: 'clips', board: 'pictures' }

/** Throws in plain words when a file can't be opened, before a project is made for it. */
async function mustOpen({ kind }: Sorted, to: Workspace, file: File) {
  if (kind === 'photoshop') {
    const { checkPsd } = await import('../photo/psd')
    return checkPsd(file).catch((e) => {
      throw /^(Choose|PSD|This)/.test(errorText(e)) ? e : Error('This Photoshop file is damaged. Save it again in Photoshop.')
    })
  }
  if (kind === 'raw') {
    const worker = new Worker(new URL('../photo/develop/raw.worker.ts', import.meta.url), { type: 'module' })
    try {
      const ok = await new Promise<boolean>((done) => {
        worker.onmessage = (e) => done(e.data.ok)
        worker.onerror = () => done(false)
        worker.postMessage({ check: file })
      })
      if (!ok) throw Error('This camera RAW photo can’t be read. Export it as a JPEG or PNG first.')
    } finally {
      worker.terminate()
    }
    return
  }
  if (!['image', 'vector', 'video', 'audio'].includes(kind)) return
  const { loadImage, openVideo, releaseMedia, when } = await import('../suite/media')
  if (kind === 'vector' && to === 'photo') {
    const { readSvg } = await import('../vector/readSvg')
    const { Resources } = await import('../suite/media')
    const { Files } = await import('../suite/storage')
    const scratch = new Files(nano())
    try {
      await readSvg(file, new Resources(scratch))
    } finally {
      scratch.dispose()
    }
    return
  }
  const url = URL.createObjectURL(file)
  try {
    if (kind === 'image' || kind === 'vector') {
      await loadImage(url)
      return
    }
    const media = kind === 'video' ? openVideo(url) : new Audio(url)
    try {
      if (media.readyState < 1) await when(media, 'loadedmetadata')
      if (media instanceof HTMLVideoElement && !media.videoWidth)
        throw Error('This browser can’t play this kind of video. Convert it to an H.264 MP4, then try again.')
    } finally {
      releaseMedia(media)
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Start a project from someone's own files and return its address. Without a workspace, the files choose one. */
export async function projectFrom(
  files: File[],
  app: Workspace | undefined,
  folder: number,
  progress: (text: string) => void,
  design?: 'meme',
) {
  const sorted = await sortFiles(files, progress)
  const plan = planFiles(app || 'board', sorted)
  if (plan.project) return importProject(plan.project, progress)
  const media = sorted.filter((s) => plan.use.includes(s) || plan.away.includes(s))
  const notes = [...plan.problems]
  let fonts = ''
  if (plan.fonts.length) {
    const { fontMessage, installFonts } = await import('../suite/fonts')
    fonts = fontMessage(await installFonts(plan.fonts.map((s) => s.file)))
    notes.push(fonts)
  }
  if (!media.length) throw Error(notes.join(' '))
  const places = destinations(media)
  const to = app && places.includes(app) ? app : places[0]
  if (!to) throw Error('These belong in different workspaces. Drop them in one kind at a time.')
  // A camera RAW photo opens in its own developing window, so it can't come in with others.
  const others = to === 'photo' && media.length > 1 ? media.filter((s) => s.kind !== 'raw') : media
  const ready = others.length ? others : media.slice(0, 1)
  const later = media.filter((s) => !ready.includes(s)).length
  if (later)
    notes.push(later === 1 ? 'Open the camera RAW photo by itself.' : 'Open camera RAW photos one at a time.')
  const loose: File[] = []
  for (const [i, s] of ready.entries()) {
    if (ready.length > 1) progress('Opening ' + (i + 1) + ' / ' + ready.length + '…')
    try {
      const file = await prepareFile(to, s)
      await mustOpen(s, to, file)
      loose.push(file)
    } catch (e) {
      notes.push('“' + s.file.name.slice(0, 80) + '” wasn’t opened. ' + errorText(e))
    }
  }
  // Nothing is made until something can be opened.
  if (!loose.length) throw Error(notes.join(' '))
  const { transferURL } = await import('../suite/storage')
  if (to === 'studio' && media.filter((s) => s.kind === 'audio' || s.kind === 'midi').length > 1) {
    // The parts of a song go on as they came. The name of their ZIP or folder often holds the song's name and
    // speed, and the stems window explains any file it can't use.
    const sent = files.filter((f) => !plan.fonts.some((s) => s.file.name === f.name))
    const folders = Object.fromEntries(sent.flatMap((f, i) => (folderOf.has(f) ? [[i, folderOf.get(f)!]] : [])))
    const url = await transferURL(to, {
      files: [],
      loose: sent,
      folders,
      name: 'My song',
      ...(folder > 0 && { folder }),
      ...(fonts && { notice: fonts }),
    })
    return url + '&stems'
  }
  return transferURL(to, {
    files: [],
    loose,
    name: loose[0].name.replace(/\.[^.]+$/, '') || 'Untitled',
    ...(folder > 0 && { folder }),
    ...(to === 'photo' && design && { design }),
    ...(notes.length && { notice: notes.join(' ') }),
  })
}

/** Lets files be dropped or pasted anywhere on a page that has no project open yet. */
export function useOpenHere(app?: Workspace, folder = 0, locked = false, leaving?: (url: string) => void, design?: 'meme') {
  const [over, hover] = useState(false)
  const [busy, work] = useState('')
  const [error, warn] = useState('')
  const running = useRef(false)
  async function open(files: File[]) {
    if (!files.length || running.current) return
    running.current = true
    warn('')
    work('Opening…')
    try {
      const url = await projectFrom(files, app, folder, work, design)
      leaving?.(url)
      location.assign(url)
    } catch (e) {
      warn(errorText(e))
      work('')
      running.current = false
    }
  }
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    if (locked) return
    // Coming back with the Back button shows this page as it was left.
    const back = () => {
      running.current = false
      work('')
    }
    // A window on top, such as the media shelf, has its own place for files.
    const ours = (e: Event) => !e.defaultPrevented && !document.querySelector('dialog[open]')
    const carries = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const drag = (e: DragEvent) => {
      if (!carries(e) || !ours(e)) return
      e.preventDefault()
      hover(true)
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) hover(false)
    }
    const drop = (e: DragEvent) => {
      hover(false)
      if (!carries(e) || !ours(e)) return
      e.preventDefault()
      void dropped(e.dataTransfer!).then((files) => latest.current(files))
    }
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])]
      // Office apps copy a picture of the words along with them. In a text field, the words are wanted.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (!files.length || !ours(e)) return
      e.preventDefault()
      void latest.current(files)
    }
    window.addEventListener('pageshow', back)
    window.addEventListener('dragover', drag)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('pageshow', back)
      window.removeEventListener('dragover', drag)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [locked])
  const notice = (
    <>
      {(over || busy) && (
        <div className="open-here" role="status">
          <span>
            {busy && <LoaderCircle size={19} />}
            {busy || 'Drop your ' + (app ? waiting[app] : 'files') + ' to start with them'}
          </span>
        </div>
      )}
      {error && (
        <p className="open-here-error" role="alert">
          {error}{' '}
          <button type="button" onClick={() => warn('')}>
            Close
          </button>
        </p>
      )}
    </>
  )
  return { open, busy, notice }
}
