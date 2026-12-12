import { Access, partner, type FolderInfo } from './Access'
import { useEffect, useState, useRef } from 'react'
import {
  LockKeyhole,
  ArrowUpRight,
  ChevronRight,
  FolderPlus,
  Folder,
  Users,
  Star,
  Search,
  LogOut,
  Plus,
  MessageSquare,
  Pencil,
  X,
  Clock3,
  Trash2,
  HardDrive,
  Link,
} from 'lucide-react'
import { home, request } from './home'
import { Palette } from './Landing'
import './library.css'
type Song = {
  owner: string | null
  guest: string | null
  id: string
  name: string
  updated: number
  folder: number
  bpm: number
  scale: string
  tracks: number
  editor: string
  pinned: number
  comments: number
}
type Data = { songs: Song[]; folders: FolderInfo[] }
type Note = { seq: number; created: number; author: string; message: string }
const date = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
const url = (id: string) => location.origin + '/?studio#room=' + id
function Art({ seed = 4 }: { seed?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 480 240" preserveAspectRatio="xMidYMid slice">
      {Array.from({ length: 55 }, (_, i) => (
        <ellipse
          key={i}
          cx={75 + i * 6.2}
          cy={116 + Math.sin(i / 11 + seed) * 32}
          rx={64 + Math.cos(i / 10) * 21}
          ry={108}
          transform={`rotate(${i * 3 + seed * 12} ${75 + i * 6.2} 120)`}
          stroke="currentColor"
          strokeWidth="1.4"
          fill="none"
        />
      ))}
    </svg>
  )
}
export default function Library() {
  const [data, set] = useState<Data>({ songs: [], folders: [] })
  const [filter, choose] = useState(
      () => Number(new URLSearchParams(location.hash.slice(1)).get('folder')) || -1,
    ),
    [query, search] = useState(''),
    [error, warn] = useState(''),
    [ready, loaded] = useState(false)
  const [panel, show] = useState(''),
    [busy, lock] = useState(false),
    [copied, copy] = useState('')
  const [ended, dismiss] = useState(location.search.includes('access-ended'))
  useEffect(() => {
    if (!ended) return
    window.history.replaceState(null, '', '/')
    const timer = setTimeout(() => dismiss(false), 7000)
    return () => clearTimeout(timer)
  }, [ended])
  const modal = useRef<HTMLDialogElement>(null)
  const seq = useRef(0)
  const selected = data.songs.find((x) => x.id === panel)
  const current = data.folders.find((x) => x.id === filter)
  const accessSong = data.songs.find((x) => 'access-' + x.id === panel)
  const managing = panel === 'folder-access' || panel.startsWith('access-')
  function shared(x: Song) {
    return x.owner !== home.user || x.guest || partner(data.folders.find((f) => f.id === x.folder))
  }
  const first = data.songs[0]
  const visible = data.songs.filter(
    (x) =>
      (filter === -1 || (filter === -2 && x.pinned) || x.folder === filter) &&
      x.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function refresh(change?: object) {
    const n = ++seq.current
    const result: Data = await request('library', change)
    if (n === seq.current) {
      set(result)
      loaded(true)
      if (
        panel &&
        (selected || accessSong) &&
        !result.songs.some((x) => x.id === (selected || accessSong)?.id)
      )
        show('')
      if (filter > 0 && !result.folders.some((x) => x.id === filter)) select(-1)
    }
  }
  useEffect(() => {
    const poll = () => {
      if (!document.hidden && !busy) refresh().catch((e) => warn(e.message))
    }
    poll()
    const timer = setInterval(poll, 12000)
    window.addEventListener('focus', poll)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', poll)
    }
  }, [busy, filter, panel])
  useEffect(() => {
    if (panel) modal.current?.showModal()
    else modal.current?.close()
  }, [panel])
  async function update(action: string, id?: string, folder?: number, text?: string) {
    if (busy) return
    warn('')
    lock(true)
    try {
      await refresh({ action, id, folder, text })
      if (['create', 'rename', 'remove'].includes(action)) show('')
      return true
    } catch (e) {
      warn((e as Error).message)
      return false
    } finally {
      lock(false)
    }
  }
  function select(n: number) {
    choose(n)
    search('')
    window.history.replaceState(null, '', n > 0 ? '#folder=' + n : '/')
  }
  async function shareFolder() {
    try {
      await navigator.clipboard.writeText(location.href)
      copy('folder')
      setTimeout(() => copy(''), 1800)
    } catch {
      warn('Copy the folder address from your browser.')
    }
  }
  function open(name: string) {
    warn('')
    show(name)
  }
  const notice = error && (
    <p role="alert">
      {error} <button onClick={() => location.reload()}>Reload</button>
    </p>
  )
  const meta = (x: Song) =>
    x.bpm ? [x.bpm + ' BPM', x.scale, x.tracks + ' tracks'].join('  ·  ') : 'Shared project'
  return (
    <div className="library">
      <div className="lib-inner">
        <nav>
          <b>
            <i className="logomark" />
            Forma
          </b>
          <Palette />
          <span>{home.user}</span>
          <button
            title="Sign out"
            aria-label="Sign out"
            onClick={async () => {
              try {
                await request('logout', {})
                location.replace('/')
              } catch (e) {
                warn((e as Error).message)
              }
            }}
          >
            <LogOut />
          </button>
        </nav>
        <section className="lib-heading">
          <h1>Studio home</h1>
          <button className="secondary" onClick={() => location.assign('/?studio')}>
            <HardDrive />
            Local draft
          </button>
          <button
            className="primary"
            onClick={() => location.assign('/?studio&new&folder=' + Math.max(0, filter))}
          >
            <Plus />
            New project
          </button>
        </section>
        {ended && <p role="status">This project is no longer available to your account.</p>}
        {!panel && notice}
        {ready && (
          <section className="lib-hero">
            <Art />
            <small>
              <Clock3 />
              {first ? 'LAST EDITED' : 'YOUR FIRST SESSION'}
            </small>
            <h2>{first?.name || 'Start with a sound'}</h2>
            <p>{first ? meta(first) : 'Try a private demo. Your changes save automatically.'}</p>
            <button onClick={() => location.assign(first ? url(first.id) : '/?studio&demo')}>
              {first ? 'Resume project' : 'Try Neon Drift'}
              <ArrowUpRight />
            </button>
          </section>
        )}
        <div className="lib-grid">
          <section className="lib-folders">
            <h3>
              <Users />
              Folders
              <button title="New folder" aria-label="New folder" onClick={() => open('create')}>
                <FolderPlus />
              </button>
            </h3>
            <p>New projects start private unless you choose a shared folder.</p>
            <div>
              {[
                { id: -1, title: 'All projects' },
                { id: -2, title: 'My favorites' },
                ...data.folders,
                { id: 0, title: 'Unfiled' },
              ].map((f) => (
                <button aria-pressed={filter === f.id} key={f.id} onClick={() => select(f.id)}>
                  {f.id === -2 ? (
                    <Star />
                  ) : 'owner' in f ? (
                    f.owner === home.user && !f.guest ? (
                      <LockKeyhole />
                    ) : (
                      <Users />
                    )
                  ) : (
                    <Folder />
                  )}
                  <span>{f.title}</span>
                  <small>
                    {
                      data.songs.filter((x) => f.id === -1 || (f.id === -2 && x.pinned) || x.folder === f.id)
                        .length
                    }
                  </small>
                </button>
              ))}
            </div>
          </section>
          <section className="lib-projects">
            <div>
              <h3>
                {current?.title ||
                  (filter === 0 ? 'Unfiled' : filter === -2 ? 'My favorites' : 'Recent projects')}
              </h3>
              {current && (
                <>
                  <button
                    title="Folder access"
                    aria-label="Folder access"
                    onClick={() => open('folder-access')}
                  >
                    {current.owner === home.user && !current.guest ? <LockKeyhole /> : <Users />}
                    {current.owner === home.user && !current.guest ? 'Private' : 'Shared'}
                  </button>
                  <button title="Copy folder link" aria-label="Copy folder link" onClick={shareFolder}>
                    {copied === 'folder' ? 'Copied' : <Link />}
                  </button>
                  {current.owner === home.user && (
                    <>
                      <button aria-label="Rename folder" title="Rename folder" onClick={() => open('rename')}>
                        <Pencil />
                      </button>
                      {!data.songs.some((x) => x.folder === filter) && (
                        <button
                          title="Remove empty folder"
                          aria-label="Remove empty folder"
                          onClick={() => open('remove')}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </>
                  )}{' '}
                </>
              )}
              <label>
                <Search />
                <input
                  type="search"
                  placeholder="Find a project"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            </div>
            {visible.map((x) => (
              <article key={x.id}>
                <button className="lib-song" onClick={() => location.assign(url(x.id))}>
                  <i
                    style={{
                      color: ['#bd9eff', '#f9a27a', '#83d4ff', '#ff9bb8', 'var(--lime)'][
                        parseInt(x.id[0], 16) % 5
                      ],
                    }}
                  >
                    <Art seed={parseInt(x.id[1], 16)} />
                  </i>
                  <span>
                    <strong>{x.name}</strong>
                    <small>
                      {x.editor || 'Studio'} · {date(x.updated)}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
                <select
                  aria-label={'Folder for ' + x.name}
                  disabled={busy || x.owner !== home.user}
                  value={x.folder}
                  onChange={(e) => {
                    const id = +e.target.value
                    const guest = partner(data.folders.find((f) => f.id === id))
                    if (
                      !guest ||
                      guest === x.guest ||
                      window.confirm('Move this project and share its audio and notes with ' + guest + '?')
                    )
                      void update('move', x.id, id)
                  }}
                >
                  <option value={0}>Unfiled</option>
                  {data.folders
                    .filter((f) => f.owner || f.id === x.folder)
                    .map((f) => (
                      <option value={f.id} key={f.id}>
                        {f.title}
                        {partner(f) ? ' · Shared' : ''}
                      </option>
                    ))}
                </select>
                <button
                  className={'access-button ' + (shared(x) ? 'shared' : '')}
                  aria-label={'Access for ' + x.name}
                  title={shared(x) ? 'Shared · Manage access' : 'Private · Manage access'}
                  onClick={() => open('access-' + x.id)}
                >
                  {shared(x) ? <Users /> : <LockKeyhole />}
                  <span>{shared(x) ? 'Shared' : 'Private'}</span>
                </button>
                <button title="Project notes" aria-label={'Notes for ' + x.name} onClick={() => open(x.id)}>
                  <MessageSquare />
                  {x.comments || ''}
                </button>
                <button
                  aria-label={'Favorite ' + x.name}
                  title="Favorite"
                  aria-pressed={!!x.pinned}
                  onClick={() => update(x.pinned ? 'unpin' : 'pin', x.id)}
                >
                  <Star fill={x.pinned ? 'currentColor' : 'none'} />
                </button>
                <button
                  title="Copy project link"
                  aria-label={'Copy link to ' + x.name}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(url(x.id))
                      copy(x.id)
                      setTimeout(() => copy(''), 1800)
                    } catch {
                      warn('Could not copy. Open the song and use Share.')
                    }
                  }}
                >
                  {copied === x.id ? 'Copied' : <Link />}
                </button>
              </article>
            ))}
            {!visible.length && (
              <p>
                {!ready
                  ? 'Loading projects…'
                  : query
                    ? 'No matching projects.'
                    : current
                      ? 'Start a new song here or move one from All projects.'
                      : filter === -2
                        ? 'Star a project to keep it here.'
                        : 'No projects here yet.'}
              </p>
            )}
          </section>
        </div>
        <dialog ref={modal} onCancel={() => show('')} className="lib-modal">
          <button aria-label="Close" onClick={() => show('')}>
            <X />
          </button>
          <h2>
            {managing
              ? accessSong?.name || current?.title || 'Access'
              : selected?.name ||
                (panel === 'create'
                  ? 'New private folder'
                  : panel === 'rename'
                    ? 'Rename folder'
                    : 'Remove empty folder?')}
          </h2>
          {notice}
          {managing ? (
            <Access
              key={panel}
              song={accessSong?.id}
              folder={panel === 'folder-access' ? filter : undefined}
              changed={() => refresh().catch((e) => warn(e.message))}
            />
          ) : selected ? (
            <ProjectNotes id={panel} posted={() => refresh().catch((e) => warn(e.message))} />
          ) : (
            <form
              key={panel}
              onSubmit={(e) => {
                e.preventDefault()
                void update(
                  panel,
                  undefined,
                  filter,
                  String(new FormData(e.currentTarget).get('title') || ''),
                )
              }}
            >
              {panel !== 'remove' && (
                <input
                  autoFocus
                  required
                  maxLength={56}
                  aria-label="Folder name"
                  name="title"
                  placeholder="Folder name"
                  defaultValue={panel === 'rename' ? current?.title : ''}
                />
              )}
              <button className="primary" disabled={busy}>
                {panel === 'create' ? 'Create folder' : panel === 'rename' ? 'Save name' : 'Remove folder'}
              </button>
            </form>
          )}
        </dialog>
      </div>
    </div>
  )
}

export function ProjectNotes({ id, posted }: { id: string; posted?: () => void }) {
  const [notes, list] = useState<Note[]>([])
  const [draft, write] = useState(''),
    [error, warn] = useState(''),
    [pending, lock] = useState(false)
  const seq = useRef(0)
  async function read() {
    const n = ++seq.current
    try {
      const rows = await request('notes', { id })
      if (seq.current === n) list(rows)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  useEffect(() => {
    void read()
    const timer = setInterval(() => {
      if (!document.hidden) void read()
    }, 8000)
    return () => {
      clearInterval(timer)
      seq.current++
    }
  }, [id])
  async function post() {
    if (!draft.trim() || pending) return
    lock(true)
    warn('')
    try {
      await request('library', { action: 'note', id, text: draft })
      write('')
      posted?.()
      await read()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <div className="project-notes">
      <p>Project notes · Visible to project editors</p>
      <textarea
        maxLength={500}
        aria-label="Project note"
        disabled={pending}
        value={draft}
        onChange={(e) => write(e.target.value)}
        placeholder="What should we try next?"
      />
      <button type="button" className="primary" onClick={post} disabled={pending || !draft.trim()}>
        Post note
      </button>
      {error && <p role="alert">{error}</p>}
      {notes.map((n) => (
        <article key={n.seq}>
          <strong>{n.author}</strong> · {date(n.created)}
          <p>{n.message}</p>
        </article>
      ))}
    </div>
  )
}
