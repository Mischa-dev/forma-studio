import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Check, Download, FolderMinus, FolderPlus, LoaderCircle, Plus, Search, Users } from 'lucide-react'
import { home } from '../home'
import { accents, errorText, names, type Workspace } from './model'
import { apps, appIcons, route } from './Workspaces'
import {
  createFolder,
  folderAround,
  freeTitle,
  moveProjects,
  overview,
  pieceURL,
  removeFolder,
  renameFolder,
  titleLimit,
  type Available,
  type Overview,
  type ProjectFolder,
} from './projectFolders'
import { ProjectThumb } from './ProjectThumb'
import { download, safeFilename } from './media'
import { Help, IconButton } from './widgets'
import './folders.css'

const thing: Record<Workspace, string> = { studio: 'song', photo: 'picture', video: 'video', board: 'board' }

type Props = {
  /** The project that is open, if this was opened from one. */
  project?: string
  /** Its name, for a new folder. */
  name?: string
  /** Show this folder instead of the one around the project. */
  folder?: number
  /** Save the open project first, so that it has a place to be filed. */
  prepare?: () => Promise<void>
  navigate: (url: string) => void
  changed?: () => void
}
/** Everything one piece of work is made of: its song, pictures, videos and boards. */
export default function FolderPanel({ project = '', name = '', folder: start, prepare, navigate, changed }: Props) {
  const [all, set] = useState<Overview>()
  const [error, warn] = useState(''),
    [busy, work] = useState('')
  const [shown, open] = useState(start || 0)
  const [adding, add] = useState(false),
    [query, search] = useState(''),
    [removing, confirmRemoval] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const alive = useRef(true)
  async function run(label: string, fn?: () => Promise<unknown>) {
    if (busy) return
    work(label)
    warn('')
    try {
      await fn?.()
      const next = await overview()
      if (!alive.current) return
      set(next)
      if (fn) changed?.()
    } catch (e) {
      if (alive.current && (e as Error).name !== 'AbortError') warn(errorText(e))
    } finally {
      if (alive.current) work('')
    }
  }
  useEffect(() => {
    alive.current = true
    void run('Loading…', prepare && !start ? () => prepare() : undefined)
    return () => {
      alive.current = false
      abort.current?.abort()
    }
  }, [])
  if (!all) return error ? <p role="alert">{error}</p> : <Help>Opening your folders…</Help>
  const folder = all.folders.find((f) => f.id === shown) || (project ? folderAround(all, project) : undefined)
  const current = all.pieces.find((p) => p.id === project)
  const agree = (to: ProjectFolder, what: string) =>
    !to.partner ||
    window.confirm(to.partner + ' can open and edit everything in “' + to.title + '”. Add ' + what + '?')
  const put = (p: Available, to: ProjectFolder) => {
    if (agree(to, '“' + p.name + '”')) void run('Moving…', () => moveProjects([p.id], to))
  }
  const status = (
    <>
      {error && <p role="alert">{error}</p>}
      {busy && (
        <p className="pf-status" role="status">
          <LoaderCircle size={15} />
          <span>{busy}</span>
          {abort.current && (
            <button className="s-chip" onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          )}
        </p>
      )}
    </>
  )
  if (!folder) {
    const theirs = current && !current.mine
    return (
      <>
        <Help>
          Keep a song and its cover, video and boards together. The menu beside the Forma logo then moves
          between them, and you can download the whole folder as one file.
        </Help>
        {theirs ? (
          <Help>This project belongs to someone else, so only they can put it in a folder.</Help>
        ) : (
          <>
            <form
              className="s-strip"
              onSubmit={(e) => {
                e.preventDefault()
                const title = String(new FormData(e.currentTarget).get('name') || '')
                void run('Making the folder…', async () => {
                  const made = await createFolder(title)
                  if (project) await moveProjects([project], made)
                  open(made.id)
                })
              }}
            >
              <input
                className="grow pf-name"
                name="name"
                aria-label="Folder name"
                defaultValue={freeTitle(name || 'New folder', all.folders)}
                maxLength={titleLimit}
                required
              />
              <button className="s-action" disabled={!!busy}>
                <FolderPlus size={15} /> Make folder
              </button>
            </form>
            {project && !!all.folders.length && (
              <>
                <h3 className="pf-heading">Or add it to one you have</h3>
                <div className="pf-list">
                  {all.folders.map((f) => (
                    <button
                      key={f.id}
                      className="pf-row"
                      disabled={!!busy || !current}
                      onClick={() => current && put(current, f)}
                    >
                      <FolderPlus size={17} />
                      <span>
                        {f.title}
                        <small>
                          {count(all.pieces.filter((p) => p.folder === f.id).length)}
                          {f.partner && ' · Shared with ' + f.partner}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {status}
      </>
    )
  }
  const pieces = all.pieces.filter((p) => p.folder === folder.id)
  const words = query.trim().toLowerCase()
  const others = all.pieces.filter(
    (p) =>
      p.folder !== folder.id && p.mine && (p.name + ' ' + names[p.kind]).toLowerCase().includes(words),
  )
  const save = () =>
    void run('Packing…', async () => {
      const controller = (abort.current = new AbortController())
      try {
        const { packFolder } = await import('./bundle')
        const file = await packFolder(folder.title, pieces, controller.signal, work)
        controller.signal.throwIfAborted()
        download(file, safeFilename(folder.title) + '.forma')
      } finally {
        abort.current = null
      }
    })
  return (
    <>
      <form
        className="s-strip"
        key={folder.id + folder.title}
        onSubmit={(e) => {
          e.preventDefault()
          const title = String(new FormData(e.currentTarget).get('name') || '').trim()
          if (title !== folder.title) void run('Renaming…', () => renameFolder(folder.id, title))
        }}
      >
        <input
          className="grow pf-name"
          name="name"
          aria-label="Folder name"
          defaultValue={folder.title}
          readOnly={!folder.mine}
          maxLength={titleLimit}
          required
        />
        {folder.mine && (
          <button className="s-chip" disabled={!!busy}>
            Rename
          </button>
        )}
      </form>
      {folder.partner && (
        <p className="pf-shared">
          <Users size={14} /> Shared with {folder.partner}. They can edit everything here, and anything you add.
        </p>
      )}
      <div className="pf-list" role="list" aria-label="In this folder">
        {pieces.map((p) => (
          <div role="listitem" key={p.id} className="pf-item">
            <button
              className="pf-row"
              aria-label={'Open ' + p.name}
              aria-current={p.id === project || undefined}
              disabled={!!busy || p.id === project}
              onClick={() => navigate(pieceURL(p))}
            >
              <ProjectThumb row={p} />
              <span>
                {p.name}
                <small style={{ color: accents[p.kind] }}>
                  {names[p.kind]}
                  {p.id === project && ' · Open now'}
                </small>
              </span>
              {p.id !== project && <ArrowUpRight size={15} />}
            </button>
            {p.mine && (
              <IconButton
                icon={FolderMinus}
                label={'Take ' + p.name + ' out of this folder'}
                disabled={!!busy}
                run={() => void run('Moving…', () => moveProjects([p.id]))}
              />
            )}
          </div>
        ))}
        {!pieces.length && <Help>Nothing here yet. Start something new, or add a project you have.</Help>}
      </div>
      <div className="pf-new" role="group" aria-label="Start something new here">
        {apps.map((app) => {
          const Icon = appIcons[app]
          return (
            <button
              key={app}
              disabled={!!busy}
              style={{ '--tile': accents[app] } as CSSProperties}
              onClick={() => navigate(route(app, 'new&folder=' + folder.id))}
            >
              <Icon size={18} />
              New {thing[app]}
            </button>
          )
        })}
      </div>
      <button className="s-secondary" aria-expanded={adding} onClick={() => add(!adding)}>
        <Plus size={15} /> Add a project you have
      </button>
      {adding && (
        <>
          <div className="s-find">
            <Search size={15} />
            <input
              type="search"
              aria-label="Find a project to add"
              placeholder="Find a project"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <div className="pf-list pf-choices">
            {others.map((p) => (
              <button
                key={p.id}
                className="pf-row"
                aria-label={'Add ' + p.name}
                disabled={!!busy}
                onClick={() => put(p, folder)}
              >
                <ProjectThumb row={p} />
                <span>
                  {p.name}
                  <small style={{ color: accents[p.kind] }}>
                    {names[p.kind]}
                    {p.folder > 0 && ' · Now in ' + (all.folders.find((f) => f.id === p.folder)?.title || 'another folder')}
                  </small>
                </span>
                <Plus size={15} />
              </button>
            ))}
            {!others.length && <Help>{words ? 'No matching projects.' : 'Everything you have is already here.'}</Help>}
          </div>
        </>
      )}
      {status}
      <div className="s-strip pf-foot">
        <button className="s-secondary" disabled={!!busy || !pieces.length} onClick={save}>
          <Download size={15} /> Download everything
        </button>
        <span className="grow" />
        {home.hosted && folder.mine && (
          <button className="s-chip" onClick={() => navigate('/#folder=' + folder.id)}>
            Sharing
          </button>
        )}
        {folder.mine &&
          (removing ? (
            <>
              <button className="s-chip" onClick={() => confirmRemoval(false)}>
                Keep it
              </button>
              <button
                className="s-chip"
                disabled={!!busy}
                onClick={() =>
                  void run('Removing…', async () => {
                    await removeFolder(folder)
                    confirmRemoval(false)
                    open(0)
                  })
                }
              >
                <Check size={14} /> Remove folder, keep projects
              </button>
            </>
          ) : (
            <button className="s-chip" disabled={!!busy} onClick={() => confirmRemoval(true)}>
              <FolderMinus size={14} /> Remove folder
            </button>
          ))}
      </div>
    </>
  )
}
export const count = (n: number) => (n === 1 ? '1 project' : n + ' projects')
