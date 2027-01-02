import SpaceNotice, { SpaceStatus } from '../SpaceNotice'
import { themed } from '../look/look'
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  CalendarDays,
  AudioLines,
  Image,
  Clapperboard,
  PanelsTopLeft,
  ArrowUpRight,
  House,
  ChevronDown,
  HardDrive,
  Trash2,
  ChevronRight,
  Check,
  Folder,
  FolderOpen,
  FolderPlus,
} from 'lucide-react'
import { type Workspace, names, accents, kinds, projectURL } from './model'
import {
  type LocalEntry,
  type LocalFolder,
  localDelete,
  localFolders,
  localList,
  localPreview,
  deviceURL,
} from './storage'
import { home } from '../home'
import { demo } from '../demo/flag'
import { folderAround, overview, pieceURL, type Overview } from './projectFolders'
import { openWorkspace } from '../start/recent'
import OfflineInstall from '../OfflineInstall'
import { useButtonPanel } from './useButtonPanel'
import './workspaces.css'

export const appIcons = { studio: AudioLines, photo: Image, video: Clapperboard, board: PanelsTopLeft }
export const description = {
  studio: 'Record, arrange & mix',
  photo: 'Layers, type & color',
  video: 'Edit, animate & score',
  board: 'Collect, sketch & plan',
}
export const apps: Workspace[] = ['studio', ...kinds]
export function route(app: Workspace, mode = '') {
  return '/?' + app + (mode ? '&' + mode : '')
}
export function objectURL(app: Workspace) {
  return '/art/' + app + '.png'
}
export function Tiles({
  folder = 0,
  locked = false,
}: {
  folder?: number
  locked?: boolean
}) {
  function go(app: Workspace) {
    if (locked) {
      const target = home.oidcOnly ? '.welcome-entry button' : '.welcome-entry input'
      document.querySelector<HTMLElement>(target)?.focus()
      return
    }
    location.assign(route(app, 'new' + (folder > 0 ? '&folder=' + folder : '')))
  }
  return (
    <div className="s-launchers">
      {apps.map((app, j) => {
        const Icon = appIcons[app]
        return (
          <div key={app} className="s-landing-tile" style={{ '--tile': themed(accents[app]) } as CSSProperties}>
            <button
              className="s-launch"
              onClick={() => go(app)}
              aria-label={(locked ? 'Sign in to open ' : 'Open ') + names[app]}
            >
              <span className="s-tile-code">
                <Icon size={15} />
                <span>0{j + 1}</span>
              </span>
              <img src={objectURL(app)} draggable={false} alt="" />
              <span className="s-tile-name">
                <strong>{names[app]}</strong>
                <span>{description[app]}</span>
              </span>
              <ArrowUpRight size={19} className="s-tile-arrow" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
type SwitcherProps = {
  app: Workspace
  navigate: (url: string) => void
  /** The open project, once it has an address. */
  project?: string
  /** Show the project folder window. */
  manage: () => void
}
export function Switcher({ app, navigate, project = '', manage }: SwitcherProps) {
  const { open, close, triggerProps, panelProps } = useButtonPanel('Switch workspace')
  const [all, know] = useState<Overview>()
  useEffect(() => {
    if (!open || !project) return
    let live = true
    overview()
      .then((next) => live && know(next))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [open, project])
  const folder = all && project ? folderAround(all, project) : undefined
  const beside = folder ? all!.pieces.filter((p) => p.folder === folder.id) : []
  // Inside a folder, switching stays with this piece of work.
  const next = (a: Workspace) => beside.find((p) => p.kind === a)
  const go = (url: string) => {
    close()
    navigate(url)
  }
  return (
    <div className="switcher">
      <button className="switch-home" aria-label="Forma home" title="Studio home" onClick={() => go('/')}>
        <span className="logomark" />
      </button>
      <button className="suite-brand" title="Switch workspace" {...triggerProps}>
        <b>Forma</b>
        <span>{names[app]}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="switch-pop" {...panelProps}>
          <button onClick={() => go('/')}>
            <House size={17} />
            Studio home <ChevronRight size={14} />
          </button>
          {apps.map((a) => (
            <button
              key={a}
              disabled={a === app}
              className="switch-row"
              onClick={() => {
                close()
                const there = next(a)
                if (there) navigate(pieceURL(there))
                else if (folder) navigate(route(a, 'new&folder=' + folder.id))
                else void openWorkspace(a).then(navigate)
              }}
            >
              <img src={objectURL(a)} alt="" />
              <span>
                <b>{names[a]}</b>
                <small>
                  {!folder || a === app ? description[a] : next(a)?.name || 'Start one in ' + folder.title}
                </small>
              </span>
              {a === app ? (
                <span className="s-dot" style={{ background: accents[a] }} />
              ) : (
                <ArrowUpRight size={15} />
              )}
            </button>
          ))}
          <div className="switch-folder">
            {folder && (
              <>
                <small>{folder.title}</small>
                {beside.map((p) => {
                  const Icon = appIcons[p.kind]
                  return (
                    <button
                      key={p.id}
                      className="switch-piece"
                      disabled={p.id === project}
                      aria-label={'Open ' + p.name + ' in ' + names[p.kind]}
                      onClick={() => go(pieceURL(p))}
                    >
                      <Icon size={16} color={accents[p.kind]} />
                      <span>{p.name}</span>
                      {p.id === project && <Check size={14} />}
                    </button>
                  )
                })}
              </>
            )}
            <button
              className="switch-piece"
              onClick={() => {
                close()
                manage()
              }}
            >
              {folder ? <FolderOpen size={16} /> : <FolderPlus size={16} />}
              <span>{folder ? 'Open project folder' : 'Keep in a project folder…'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
function localTime(t: number) {
  return new Date(t).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
function Thumb({ row }: { row: LocalEntry }) {
  const [img, useImage] = useState('')
  useEffect(() => {
    let src = '',
      live = true
    void localPreview(row.id)
      .then((blob) => {
        if (live && blob) {
          src = URL.createObjectURL(blob)
          useImage(src)
        }
      })
      .catch(() => {})
    return () => {
      live = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [row.id, row.updated, row.stamp])
  return (
    <img
      className={img ? 's-thumb' : 's-thumb is-empty'}
      loading="lazy"
      src={img || objectURL(row.kind)}
      alt=""
    />
  )
}
const Agenda = lazy(() => import('../board/planner/Agenda'))
export function Credits() {
  return (
    <footer className="s-credits">
      <span>FORMA / 4.0</span>
      <a target="_blank" href="/credits.txt" rel="noopener noreferrer">
        Credits &amp; licenses <ArrowUpRight size={12} />
      </a>
    </footer>
  )
}
const BackupCard = lazy(() => import('../backup/BackupCard'))
const FolderWindow = lazy(() => import('./FolderWindow'))
const folderInAddress = () => Number(new URLSearchParams(location.hash.slice(1)).get('folder')) || 0
export function LocalProjects() {
  const [schedule, openPlan] = useState(false)
  const [list, show] = useState<LocalEntry[]>([]),
    [error, warn] = useState('')
  const [filter, narrow] = useState<Workspace | ''>(''),
    [search, find] = useState('')
  const refreshId = useRef(0)
  const [loading, setLoading] = useState(true)
  const [notice, report] = useState('')
  const [folders, setFolders] = useState<LocalFolder[]>([])
  const [place, setPlace] = useState(folderInAddress)
  // The folder window: a folder's number, or the project to file.
  const [managing, manage] = useState<{ folder?: number; project?: LocalEntry }>()
  const folder = folders.find((f) => f.id === place)
  const shown = (folder ? list.filter((a) => folder.items.includes(a.id)) : list).filter(
    (a) => (!filter || a.kind === filter) && a.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  function choose(id: number) {
    setPlace(id)
    window.history.replaceState(null, '', id ? '#folder=' + id : location.pathname)
  }
  useEffect(() => {
    // Arriving from a folder link, start at its projects.
    if (place) document.getElementById('recent')?.scrollIntoView({ block: 'start' })
  }, [])
  async function refresh() {
    const id = ++refreshId.current
    try {
      const [fresh, kept] = await Promise.all([localList(), localFolders()])
      if (id !== refreshId.current) return
      show(fresh)
      setFolders(kept)
      warn('')
    } catch (e) {
      if (id === refreshId.current) warn((e as Error).message)
    } finally {
      if (id === refreshId.current) setLoading(false)
    }
  }
  useEffect(() => {
    const resume = () => {
      if (!document.hidden) void refresh()
    }
    void refresh()
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', resume)
    window.addEventListener('forma:received', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      refreshId.current++
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('forma:received', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])
  async function remove(a: LocalEntry) {
    if (
      !window.confirm(
        a.kind === 'studio'
          ? 'Delete “' + a.name + '” from this device? Manual versions stay in Music.'
          : 'Delete “' + a.name + '” and its versions from this device?',
      )
    )
      return
    try {
      const result = await localDelete(a)
      report(
        result === 'changed'
          ? 'This project changed in another tab. Nothing was deleted. Check the latest copy first.'
          : result === 'missing'
            ? 'This project was already removed in another tab.'
            : '',
      )
      await refresh()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div id="recent" className="s-devices" role="region" aria-label="On this device" tabIndex={-1}>
      <div className="s-home-line">
        <h2>On this device</h2>
        {list.some((i) => i.kind === 'board') ? (
          <button type="button" className="s-release-link" onClick={() => openPlan(true)}>
            <CalendarDays size={15} />
            Schedule <ArrowUpRight size={13} />
          </button>
        ) : (
          <span>
            <HardDrive size={15} /> Local library
          </span>
        )}
      </div>
      <SpaceNotice />
      {schedule && (
        <Suspense fallback={null}>
          <Agenda index={list} close={() => openPlan(false)} />
        </Suspense>
      )}
      {error && <p role="alert">Could not update the local library. {error}</p>}
      {notice && <p role="alert">{notice}</p>}
      {(list.length > 4 || filter || search) && (
        <div className="s-local-tools">
          <select
            aria-label="Filter local workspace"
            value={filter}
            onChange={(e) => narrow(e.target.value as Workspace | '')}
          >
            <option value="">All workspaces</option>
            {apps.map((a) => (
              <option key={a} value={a}>
                {names[a]}
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="Search projects"
            aria-label="Search local projects"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </div>
      )}
      {(!!folders.length || list.length > 1) && (
        <div className="s-folders" role="group" aria-label="Project folders">
          {!!folders.length && (
            <button aria-pressed={!folder} onClick={() => choose(0)}>
              Everything
            </button>
          )}
          {folders.map((f) => (
            <button key={f.id} aria-pressed={f === folder} onClick={() => choose(f.id)}>
              <Folder size={15} />
              <span>{f.title}</span>
              <small>{list.filter((a) => f.items.includes(a.id)).length}</small>
            </button>
          ))}
          <button onClick={() => manage({})}>
            <FolderPlus size={15} /> New folder
          </button>
          {folder && (
            <button onClick={() => manage({ folder: folder.id })}>
              <FolderOpen size={15} /> Open “{folder.title}”
            </button>
          )}
        </div>
      )}
      {managing && (
        <Suspense fallback={null}>
          <FolderWindow
            {...managing}
            close={() => manage(undefined)}
            changed={() => void refresh()}
          />
        </Suspense>
      )}
      <div className="s-device-list">
        {loading && (
          <div className="s-local-empty" role="status">
            Loading local projects…
          </div>
        )}
        {!loading && !error && !shown.length && (
          <div className="s-local-empty">
            {folder && !folder.items.length
              ? 'Nothing in this folder yet.'
              : !list.length
              ? 'Your recent projects will appear here. Choose a workspace above to begin.'
              : 'No matching projects.'}
          </div>
        )}
        {shown.map((a) => {
          const Icon = appIcons[a.kind]
          return (
            <div key={a.id} className="s-device-entry">
              <button
                onClick={() =>
                  location.assign(a.kind === 'studio' ? deviceURL(a.id) : projectURL(a.kind, a.id))
                }
              >
                <Thumb row={a} />
                <span>{a.name}</span>
                <em style={{ color: themed(accents[a.kind]) }}>
                  <Icon size={13} />
                  {names[a.kind]}
                </em>
                <span>{localTime(a.updated)}</span>
                <ArrowUpRight size={15} />
              </button>
              <button
                title={'Folder for ' + a.name}
                aria-label={'Folder for ' + a.name}
                onClick={() => manage({ project: a })}
              >
                {folders.some((f) => f.items.includes(a.id)) ? <Folder size={15} /> : <FolderPlus size={15} />}
              </button>
              <button title={'Delete ' + a.name} aria-label={'Delete ' + a.name} onClick={() => remove(a)}>
                <Trash2 size={15} />
              </button>
            </div>
          )
        })}
      </div>
      {!demo && (
        <>
          <Suspense fallback={<section className="backup-card" aria-label="Backup" aria-busy="true" />}>
            <BackupCard />
          </Suspense>
          <OfflineInstall />
        </>
      )}
      <SpaceStatus />
    </div>
  )
}
