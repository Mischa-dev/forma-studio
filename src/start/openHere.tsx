import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { destinations, importProject, planFiles, prepareFile, sortFiles } from '../openFiles'
import { errorText, type Workspace } from '../suite/model'

const waiting = { studio: 'sounds', photo: 'pictures', video: 'clips', board: 'pictures' }

/** Start a project from someone's own files and return its address. Without a workspace, the files choose one. */
export async function projectFrom(
  files: File[],
  app: Workspace | undefined,
  folder: number,
  progress: (text: string) => void,
) {
  const sorted = await sortFiles(files, progress)
  const plan = planFiles(app || 'board', sorted)
  if (plan.project) return importProject(plan.project, progress)
  const media = sorted.filter((s) => plan.use.includes(s) || plan.away.includes(s))
  if (plan.problems.length) throw Error(plan.problems.join(' '))
  if (!media.length) {
    const { fontMessage, installFonts } = await import('../suite/fonts')
    throw Error(fontMessage(await installFonts(plan.fonts.map((s) => s.file))))
  }
  const places = destinations(media)
  const to = app && places.includes(app) ? app : places[0]
  if (!to) throw Error('These belong in different workspaces. Drop them in one kind at a time.')
  if (to === 'studio' && media.length > 1)
    throw Error('Open one sound here first. Then drop the others onto its timeline, and each gets its own track.')
  const loose: File[] = []
  for (const [i, s] of media.entries()) {
    if (media.length > 1) progress('Opening ' + (i + 1) + ' / ' + media.length + '…')
    loose.push(await prepareFile(to, s))
  }
  const { transferURL } = await import('../suite/storage')
  return transferURL(to, {
    files: [],
    loose,
    name: media[0].file.name.replace(/\.[^.]+$/, '') || 'Untitled',
    ...(folder > 0 && { folder }),
  })
}

/** Lets files be dropped or pasted anywhere on a page that has no project open yet. */
export function useOpenHere(app?: Workspace, folder = 0, locked = false) {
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
      location.assign(await projectFrom(files, app, folder, work))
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
      void latest.current([...e.dataTransfer!.files])
    }
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])]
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
