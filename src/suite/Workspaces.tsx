import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  CalendarDays,
  AudioLines,
  Image,
  Clapperboard,
  PanelsTopLeft,
  ArrowUpRight,
  Plus,
  House,
  ChevronDown,
  HardDrive,
  Trash2,
  ChevronRight,
} from 'lucide-react'
import { type Workspace, names, accents, kinds, projectURL } from './model'
import { type LocalEntry, localDelete, localList, localPreview, deviceURL } from './storage'
import { home } from '../home'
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
  choose,
  locked = false,
}: {
  folder?: number
  choose?: (app: Workspace, fresh: boolean) => void
  locked?: boolean
}) {
  function go(app: Workspace, fresh = false) {
    if (locked) {
      const target = home.oidcOnly ? '.welcome-entry button' : '.welcome-entry input'
      document.querySelector<HTMLElement>(target)?.focus()
      return
    }
    if (choose) {
      choose(app, fresh)
      return
    }
    location.assign(
      route(app, fresh ? 'new' + (folder > 0 ? '&folder=' + folder : '') : home.hosted ? 'demo' : ''),
    )
  }
  return (
    <div className="s-launchers">
      {apps.map((app, j) => {
        const Icon = appIcons[app]
        return (
          <div key={app} className="s-landing-tile" style={{ '--tile': accents[app] } as CSSProperties}>
            <button
              className="s-launch"
              onClick={() => go(app)}
              aria-label={(locked ? 'Sign in to open ' : 'Open ') + names[app]}
              title={
                app === 'studio' && !home.hosted
                  ? 'Open music studio'
                  : 'Explore ' + names[app] + ' with an editable example'
              }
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
            {!locked && (
              <button
                type="button"
                className="s-tile-add"
                onClick={() => go(app, true)}
                title={'New ' + names[app] + ' project'}
                aria-label={'New ' + names[app] + ' project'}
              >
                <Plus size={16} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
export function Switcher({ app, navigate }: { app: Workspace; navigate: (url: string) => void }) {
  const [open, toggle] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  const go = (url: string) => {
    toggle(false)
    navigate(url)
  }
  return (
    <div className="switcher" ref={ref}>
      <button className="switch-home" aria-label="Forma home" title="Studio home" onClick={() => go('/')}>
        <span className="logomark" />
      </button>
      <button
        className="suite-brand"
        aria-label="Switch workspace"
        title="Switch workspace"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <b>Forma</b>
        <span>{names[app]}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="switch-pop">
          <button onClick={() => go('/')}>
            <House size={17} />
            Studio home <ChevronRight size={14} />
          </button>
          {apps.map((a) => (
            <button
              key={a}
              disabled={a === app}
              className="switch-row"
              onClick={() => go(route(a, home.hosted ? 'demo' : ''))}
            >
              <img src={objectURL(a)} alt="" />
              <span>
                <b>{names[a]}</b>
                <small>{description[a]}</small>
              </span>
              {a === app ? (
                <span className="s-dot" style={{ background: accents[a] }} />
              ) : (
                <ArrowUpRight size={15} />
              )}
            </button>
          ))}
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
export function LocalProjects() {
  const [schedule, openPlan] = useState(false)
  const [list, show] = useState<LocalEntry[]>([]),
    [error, warn] = useState('')
  const [filter, narrow] = useState<Workspace | ''>(''),
    [search, find] = useState('')
  const filtered = list.filter(
    (a) => (!filter || a.kind === filter) && a.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const refreshId = useRef(0)
  const [loading, setLoading] = useState(true)
  const [notice, report] = useState('')
  async function refresh() {
    const id = ++refreshId.current
    try {
      const fresh = await localList()
      if (id !== refreshId.current) return
      show(fresh)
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
    document.addEventListener('visibilitychange', resume)
    return () => {
      refreshId.current++
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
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
    <div id="recent" className="s-devices">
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
      <div className="s-device-list">
        {loading && (
          <div className="s-local-empty" role="status">
            Loading local projects…
          </div>
        )}
        {!loading && !error && !filtered.length && (
          <div className="s-local-empty">
            {!list.length
              ? 'Your recent projects will appear here. Choose a workspace above to begin.'
              : 'No matching projects.'}
          </div>
        )}
        {filtered.map((a) => {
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
                <em style={{ color: accents[a.kind] }}>
                  <Icon size={13} />
                  {names[a.kind]}
                </em>
                <span>{localTime(a.updated)}</span>
                <ArrowUpRight size={15} />
              </button>
              <button title={'Delete ' + a.name} aria-label={'Delete ' + a.name} onClick={() => remove(a)}>
                <Trash2 size={15} />
              </button>
            </div>
          )
        })}
      </div>
      <p>
        These projects are stored in this browser. Download a project file to keep a backup or open it on
        another device.
      </p>
    </div>
  )
}
