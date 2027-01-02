import { Tiles, apps, appIcons, description, route, Credits } from './suite/Workspaces'
import { type Workspace, names, accents, projectURL } from './suite/model'
import { customCover, sendPreview, previewURL } from './suite/covers'
import { Access, partner, type FolderInfo } from './Access'
import { useEffect, useState, useRef, lazy, Suspense } from 'react'
import {
  Bug,
  SunMoon,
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
  CalendarDays,
  Clock3,
  Trash2,
  Disc3,
  HardDrive,
  LibraryBig,
  FolderOpen,
  Image,
  Ellipsis,
  LayoutGrid,
  List,
  Copy,
  RotateCcw,
  ImageUp,
  ArrowDownWideNarrow,
  Check,
  Grid2X2,
  Link,
} from 'lucide-react'
import { useOpenHere } from './start/openHere'
import { home, request } from './home'
import { openReport } from './report/report'
import { openLook, themed } from './look/look'
import { Palette } from './Landing'
import './library.css'
const BackupCard = lazy(() => import('./backup/BackupCard'))
const Agenda = lazy(() => import('./board/planner/Agenda'))
const Release = lazy(() => import('./release/Release'))
const FolderWindow = lazy(() => import('./suite/FolderWindow'))
const HomeShelf = lazy(() => import('./suite/Shelf'))
type Song = {
  cover?: string
  customCover?: number
  kind: Workspace
  dimensions?: string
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
  unread?: number
}
type Data = { songs: Song[]; folders: FolderInfo[] }
const ReviewPanel = lazy(() => import('./review/Panel'))
const date = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
const url = (song: Song) => projectURL(song.kind || 'studio', song.id)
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
  const preference = 'forma:home-layout:' + home.user
  const [cards, grid] = useState(() => {
    try {
      return localStorage.getItem(preference) !== 'rows'
    } catch {
      return true
    }
  })
  const [order, sort] = useState('Recent')
  function layout(cards: boolean) {
    grid(cards)
    try {
      localStorage.setItem(preference, cards ? 'cards' : 'rows')
    } catch {}
  }
  const [schedule, openPlan] = useState(false)
  const [release, showRelease] = useState(false)
  const [opened, manage] = useState(0)
  const [shelf, openShelf] = useState<number>()
  const [kind, selectKind] = useState<Workspace | 'all'>('all')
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
  const info = data.songs.find((s) => 'info-' + s.id === panel)
  const managing = panel === 'folder-access' || panel.startsWith('access-')
  function shared(x: Song) {
    return x.owner !== home.user || x.guest || partner(data.folders.find((f) => f.id === x.folder))
  }
  const first = data.songs[0]
  const include = (x: Song, n: number) =>
    n === -1 ||
    (n === -2 && x.pinned) ||
    (n === -3 && shared(x)) ||
    (n === -4 && !shared(x)) ||
    x.folder === n
  const visible = data.songs.filter(
    (x) =>
      include(x, filter) &&
      (kind === 'all' || (x.kind || 'studio') === kind) &&
      [x.name, x.editor || '', x.owner || '', names[x.kind], x.scale || '', x.bpm || '']
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  if (order === 'Name') visible.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (order === 'Oldest') visible.reverse()
  async function refresh(change?: object) {
    const n = ++seq.current
    const result: Data = await request('library', change)
    if (n === seq.current) {
      set(result)
      loaded(true)
      if (
        panel &&
        (selected || accessSong || info) &&
        !result.songs.some((x) => x.id === (selected || accessSong || info)?.id)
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
      const peer =
        action === 'move' ? (partner(data.folders.find((f) => f.id === folder)) ?? null) : undefined
      await refresh({ action, id, folder, text, peer })
      if (['create', 'rename', 'remove'].includes(action)) show('')
      return true
    } catch (e) {
      warn((e as Error).message)
      return false
    } finally {
      lock(false)
    }
  }
  async function detailsTask(fn: () => Promise<void>) {
    if (busy) return
    warn('')
    lock(true)
    try {
      await fn()
      await refresh()
      show('')
    } catch (e) {
      warn((e as Error).message)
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
    x.dimensions
      ? names[x.kind] + ' · ' + x.dimensions
      : x.bpm
        ? [x.bpm + ' BPM', x.scale, x.tracks + ' tracks'].join('  ·  ')
        : 'Shared project'
  const files = useOpenHere(undefined, Math.max(0, filter))
  return (
    <div className="library" role="main">
      {files.notice}
      <div className="lib-inner">
        <nav>
          <b>
            <i className="logomark" />
            Forma
          </b>
          <Palette />
          <button title="Appearance and size" aria-label="Appearance and size" onClick={openLook}>
            <SunMoon size={18} />
          </button>
          <button title="Report a problem" aria-label="Report a problem" onClick={openReport}>
            <Bug />
          </button>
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
          <button className="secondary" onClick={() => openPlan(true)}>
            <CalendarDays />
            Schedule
          </button>
          <button className="secondary" onClick={() => showRelease(true)}>
            <Disc3 />
            Release kit
          </button>
          <button className="secondary" onClick={() => openShelf(0)}>
            <LibraryBig />
            Media shelf
          </button>
          <button className="primary" onClick={() => open('new')}>
            <Plus />
            New project
          </button>
        </section>
        <Tiles folder={Math.max(0, filter)} />
        {ended && <p role="status">This project is no longer available to your account.</p>}
        {!panel && notice}
        {ready && (
          <section
            className="lib-hero lib-continue"
            style={{ '--hero-accent': themed(accents[first?.kind || 'studio']) } as React.CSSProperties}
          >
            {first?.cover ? (
              <img className="lib-banner" alt="" src={previewURL(first.id, first.cover)} />
            ) : (
              <Art />
            )}
            <small>
              <Clock3 />
              {first ? 'LAST EDITED' : 'JUST LOOKING?'}
            </small>
            <h2>{first?.name || 'See a finished song'}</h2>
            <p>{first ? meta(first) : 'Pick a workspace above to make something, or explore this private example first.'}</p>
            <button onClick={() => location.assign(first ? url(first) : '/?studio&demo')}>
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
                { id: -4, title: 'Private' },
                { id: -3, title: 'Shared projects' },
                ...data.folders,
                { id: 0, title: 'Unfiled' },
              ].map((f) => (
                <button aria-pressed={filter === f.id} key={f.id} onClick={() => select(f.id)}>
                  {f.id === -4 ? (
                    <LockKeyhole />
                  ) : f.id === -3 ? (
                    <Users />
                  ) : f.id === -2 ? (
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
                  <small>{data.songs.filter((x) => include(x, f.id)).length}</small>
                </button>
              ))}
            </div>
          </section>
          <section className="lib-projects">
            <div>
              <h3>
                {current?.title ||
                  (filter === 0
                    ? 'Unfiled'
                    : filter === -2
                      ? 'My favorites'
                      : filter === -3
                        ? 'Shared projects'
                        : filter === -4
                          ? 'Private projects'
                          : 'Recent projects')}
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
                  {current.owner && (
                    <button
                      aria-label="Open project folder"
                      title="Add projects or download everything"
                      onClick={() => manage(current.id)}
                    >
                      <FolderOpen />
                    </button>
                  )}
                  <button
                    aria-label="Folder media"
                    className="lib-folder-files"
                    title="Open the media shelf for this folder"
                    onClick={() => openShelf(current.id)}
                  >
                    <Image /> Media{current.mediaCount ? ' · ' + current.mediaCount : ''}
                  </button>
                  {current.owner === home.user && (
                    <>
                      <button aria-label="Rename folder" title="Rename folder" onClick={() => open('rename')}>
                        <Pencil />
                      </button>
                      {!current.mediaCount && !data.songs.some((x) => x.folder === filter) && (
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
            <nav className="lib-kinds" aria-label="Filter by workspace">
              <button aria-pressed={kind === 'all'} onClick={() => selectKind('all')}>
                All
              </button>
              {apps.map((a) => {
                const Icon = appIcons[a]
                return (
                  <button key={a} aria-pressed={kind === a} onClick={() => selectKind(a)}>
                    <Icon color={themed(accents[a])} />
                    {names[a]}
                  </button>
                )
              })}
              <div className="lib-view">
                <label className="lib-sort">
                  <ArrowDownWideNarrow />
                  <select aria-label="Sort projects" value={order} onChange={(e) => sort(e.target.value)}>
                    <option value="Recent">Recent</option>
                    <option value="Name">A – Z</option>
                    <option value="Oldest">Oldest</option>
                  </select>
                </label>
                <button
                  aria-pressed={cards}
                  aria-label="Grid view"
                  title="Grid view"
                  onClick={() => layout(true)}
                >
                  <LayoutGrid />
                </button>
                <button
                  aria-pressed={!cards}
                  aria-label="List view"
                  title="List view"
                  onClick={() => layout(false)}
                >
                  <List />
                </button>
              </div>
            </nav>
            <section className={cards ? 'lib-cards' : 'lib-rows'} aria-label="Project results">
              {visible.map((x) => (
                <article key={x.id} style={{ '--kind': themed(accents[x.kind]) } as React.CSSProperties}>
                  <button className="lib-song" onClick={() => location.assign(url(x))}>
                    <i className={x.cover ? 'lib-preview' : 'lib-fallback'}>
                      <img
                        loading="lazy"
                        src={x.cover ? previewURL(x.id, x.cover) : '/art/' + (x.kind || 'studio') + '.png'}
                        alt=""
                      />
                      {cards && <b>{names[x.kind]}</b>}
                    </i>
                    <span>
                      <strong>{x.name}</strong>
                      <small>
                        {!cards && names[x.kind || 'studio'] + ' · '}
                        {x.editor || 'Studio'} ·{' '}
                        {cards
                          ? new Date(x.updated).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : date(x.updated)}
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
                        window.confirm('Move this project and share its media and notes with ' + guest + '?')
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
                  <button
                    className={x.unread ? 'lib-unread' : ''}
                    title={x.unread ? x.unread + ' new messages' : 'Project notes'}
                    aria-label={'Notes for ' + x.name}
                    onClick={() => open(x.id)}
                  >
                    <MessageSquare />
                    {x.comments || ''}
                  </button>
                  <button
                    className="lib-star"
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
                        await navigator.clipboard.writeText(url(x))
                        copy(x.id)
                        setTimeout(() => copy(''), 1800)
                      } catch {
                        warn('Could not copy. Open the project and use Share.')
                      }
                    }}
                  >
                    {copied === x.id ? <Check /> : <Link />}
                  </button>
                  <button
                    aria-label={'Options for ' + x.name}
                    title="Project details and cover"
                    onClick={() => open('info-' + x.id)}
                  >
                    <Ellipsis />
                  </button>
                </article>
              ))}
            </section>
            {!visible.length && (
              <p>
                {!ready
                  ? 'Loading projects…'
                  : query
                    ? 'No matching projects.'
                    : current
                      ? 'Start a new project here or move one from All projects.'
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
            {panel === 'new'
              ? 'New project'
              : info
                ? info.name
                : managing
                  ? accessSong?.name || current?.title || 'Access'
                  : selected?.name ||
                    (panel === 'create'
                      ? 'New private folder'
                      : panel === 'rename'
                        ? 'Rename folder'
                        : 'Remove empty folder?')}
          </h2>
          {notice}
          {info ? (
            <div className="lib-details">
              {info.cover && <img src={previewURL(info.id, info.cover)} alt={info.name + ' cover'} />}
              <p>
                {meta(info)}
                <br />
                Edited by {info.editor || 'Studio'} · {date(info.updated)}
              </p>
              {info.owner === home.user && (
                <>
                  <label>
                    <ImageUp />
                    Choose cover image
                    <input
                      type="file"
                      aria-label="Project cover image"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp,image/heic,image/heif,.heic,.heif"
                      hidden
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file) void detailsTask(() => customCover(info.id, file))
                      }}
                    />
                  </label>
                  {!!info.customCover && (
                    <button disabled={busy} onClick={() => detailsTask(() => sendPreview(info.id, 'reset'))}>
                      <RotateCcw />
                      Use automatic preview
                    </button>
                  )}
                  <p>
                    {info.customCover
                      ? 'A custom cover is set. Automatic previews refresh when you open the editor.'
                      : 'The preview updates from your project. A custom cover replaces it for everyone with access.'}
                  </p>
                </>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  detailsTask(async () => {
                    const copy = await request('library', { action: 'copy', id: info.id })
                    select(-1)
                    selectKind('all')
                    sort('Recent')
                    location.assign(projectURL(copy.kind || 'studio', copy.id))
                  })
                }
              >
                <Copy />
                Open a private copy
              </button>
            </div>
          ) : panel === 'new' ? (
            <>
              <p>
                {current?.owner
                  ? 'Start in “' +
                    current.title +
                    '”' +
                    (partner(current) ? ' · Shared with ' + partner(current) : ' · Private')
                  : 'Choose a workspace. New projects start private.'}
              </p>
              <div className="lib-choices">
                {apps.map((a) => (
                  <button
                    aria-label={'Create in ' + names[a]}
                    key={a}
                    onClick={() =>
                      location.assign(route(a, 'new' + (current?.owner ? '&folder=' + filter : '')))
                    }
                  >
                    <img src={'/art/' + a + '.png'} alt="" />
                    <span>
                      {names[a]}
                      <small>{description[a]}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
                <button className="lib-draft" onClick={() => location.assign('/?studio')}>
                  <HardDrive />
                  Open local Music draft
                </button>
              </div>
            </>
          ) : managing ? (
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
        <Suspense fallback={null}>
          <BackupCard />
        </Suspense>
        <Credits />
      </div>
      {schedule && (
        <Suspense fallback={null}>
          <Agenda index={data.songs} close={() => openPlan(false)} />
        </Suspense>
      )}
      {release && (
        <Suspense fallback={null}>
          <Release
            close={() => {
              showRelease(false)
              void refresh().catch((e) => warn(e.message))
            }}
          />
        </Suspense>
      )}
      {opened > 0 && (
        <Suspense fallback={null}>
          <FolderWindow
            folder={opened}
            close={() => manage(0)}
            changed={() => void refresh().catch((e) => warn(e.message))}
          />
        </Suspense>
      )}
      {shelf !== undefined && (
        <Suspense fallback={null}>
          <HomeShelf
            folder={shelf}
            close={() => {
              openShelf(undefined)
              void refresh().catch((e) => warn(e.message))
            }}
          />
        </Suspense>
      )}
    </div>
  )
}

export function ProjectNotes({ id, posted }: { id: string; posted?: () => void }) {
  return (
    <Suspense fallback={<p>Opening notes…</p>}>
      <ReviewPanel key={id} id={id} posted={posted} />
    </Suspense>
  )
}
