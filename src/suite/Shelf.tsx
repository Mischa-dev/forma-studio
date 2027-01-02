import { useState, useEffect, useRef } from 'react'
import { themed } from '../look/look'
import { type Workspace, names, accents, sizeText, errorText } from './model'
import { type ShelfItem, shelfList, shelfFile, forgetShelf, toShelf, sendTo } from './storage'
import {
  HardDrive,
  Download,
  Trash2,
  Image,
  Film,
  Music2,
  Plus,
  Search,
  ArrowUpRight,
  Cloud,
  CloudUpload,
  CloudDownload,
  Pencil,
  Star,
  LockKeyhole,
  Users,
  RefreshCcw,
  X,
  Check,
} from 'lucide-react'
import { download, mimeOf, videoAccept } from './media'
import { IconButton, Help, Tabs, Modal } from './widgets'
import { home } from '../home'
import { partner, type FolderInfo } from '../Access'
import {
  type Entry,
  type AccountShelf,
  accountURL,
  accountList,
  addFile,
  localCopy,
  fetchEntry,
  shareCheck,
} from './accountShelf'
import './workspace.css'
import './shelf.css'
import { Discover } from './Discover'
import { Credits } from './Credits'
import { attachCredit, creditOf, creditText } from './credit'
import { setShelfCredit } from './storage'
import { openable } from '../convertMedia'

function Sample({ entry }: { entry: Entry }) {
  const [url, set] = useState('')
  useEffect(() => {
    let live = true,
      u = ''
    if (entry.owner) set(accountURL(entry))
    else if (!entry.thumb || !entry.mime.startsWith('image/'))
      shelfFile(entry.id)
        .then((f) => {
          if (live) {
            u = URL.createObjectURL(f)
            set(u)
          }
        })
        .catch(() => {})
    return () => {
      live = false
      if (u) URL.revokeObjectURL(u)
    }
  }, [entry.id])
  if (entry.mime.startsWith('audio/')) return <audio controls preload="none" src={url || undefined} />
  if (entry.mime.startsWith('video/'))
    return <video controls playsInline preload="metadata" poster={entry.thumb} src={url || undefined} />
  return <img src={entry.thumb || url || undefined} alt={entry.name} />
}
type Props = {
  app?: Workspace
  builtins?: (query: string) => import('react').ReactNode
  bring?: (file: File, entry: ShelfItem) => void | Promise<void>
  beforeSwitch?: () => Promise<void>
  close: () => void
  folder?: number
}
const accepts = (app: Workspace, type: string) =>
  app === 'video' ||
  app === 'board' ||
  (app === 'studio' ? type === 'audio' || type === 'video' : type === 'image')
export function Shelf({ app, bring, beforeSwitch, close, folder, builtins }: Props) {
  const [explore, discover] = useState(false)
  const [browse, showCatalog] = useState(false)
  const signed = !!(home.hosted && home.user)
  const [account, scope] = useState(signed && folder !== undefined)
  const [list, items] = useState<Entry[]>([]),
    [folders, dirs] = useState<FolderInfo[]>([]),
    [ready, done] = useState(false)
  const [filter, choose] = useState(folder && folder > 0 ? folder : -1)
  const [kind, tab] = useState('All'),
    [query, search] = useState(''),
    [err, warn] = useState('')
  const [focus, view] = useState(''),
    [busy, working] = useState(false),
    [progress, step] = useState(0)
  const [renaming, rename] = useState(''),
    [message, tell] = useState('')
  const abort = useRef<AbortController | null>(null)
  const serial = useRef(0)
  const apply = ({ items: rows, folders: map }: AccountShelf) => {
    items(rows)
    dirs(map)
    done(true)
    if (filter > 0 && !map.some((f) => f.id === filter)) choose(-1)
  }
  async function refresh() {
    const n = ++serial.current
    try {
      const result = account ? await accountList() : { items: await shelfList(), folders: [] }
      if (n === serial.current) apply(result)
    } catch (e) {
      if (n !== serial.current) return
      if (account) items([])
      warn(errorText(e))
      done(true)
    }
  }
  useEffect(() => {
    let tick = 0
    const poll = () => {
      if (!document.hidden && !busy) void refresh()
    }
    if (!busy) {
      poll()
      if (account) tick = window.setInterval(poll, 12000)
    }
    window.addEventListener('focus', poll)
    return () => {
      ++serial.current
      clearInterval(tick)
      window.removeEventListener('focus', poll)
    }
  }, [account, busy, filter])
  useEffect(() => () => abort.current?.abort(), [])
  function change(next: boolean, selected = '', inFolder = -1) {
    if (account !== next) {
      items([])
      done(false)
    }
    scope(next)
    tab('All')
    choose(inFolder)
    search('')
    view(selected)
    warn('')
    rename('')
    tell('')
  }
  async function task(fn: (signal: AbortSignal) => Promise<void>) {
    if (busy) return
    ++serial.current
    const controller = new AbortController()
    abort.current = controller
    warn('')
    tell('')
    working(true)
    step(0)
    try {
      await fn(controller.signal)
    } catch (e) {
      warn(
        controller.signal.aborted
          ? 'Transfer cancelled.'
          : errorText(e) || 'This file is unavailable. Check your account.',
      )
    } finally {
      working(false)
      abort.current = null
    }
  }
  function del(e: Entry) {
    const where = e.owner ? 'your account' : 'this device'
    if (
      !window.confirm(
        'Remove “' + e.name + '” from ' + where + '? Copies already used in projects will stay in place.',
      )
    )
      return
    void task(async () => {
      if (e.owner) apply(await accountList({ action: 'remove', id: e.id }))
      else {
        await forgetShelf(e.id)
        items(await shelfList())
      }
      view('')
    })
  }
  function move(entry: Entry, to: number) {
    const f = folders.find((x) => x.id === to)
    if ((to && !f) || !shareCheck(f, 1)) return
    void task(async () => {
      apply(await accountList({ action: 'move', id: entry.id, folder: to, peer: partner(f) }))
      choose(-1)
      tell(
        partner(f)
          ? 'Shared with ' + partner(f) + ' through ' + f?.title + '.'
          : 'Only you can access this shelf item.',
      )
    })
  }
  const folderOf = (entry: Entry) => folders.find((f) => f.id === entry.folder)
  const available = list.filter(
    (a) =>
      (kind === 'All' || a.mime.startsWith(kind.toLowerCase())) &&
      (!account ||
        filter === -1 ||
        (filter === -2 && a.pinned) ||
        (filter === -3 && partner(folderOf(a))) ||
        a.folder === filter) &&
      [a.name, a.owner || '', folderOf(a)?.title || '', a.credit ? creditText(a.credit) : '']
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const entry = available.find((a) => a.id === focus) || available[0]
  const type = entry?.mime.split('/')[0] || ''
  const mine = entry && (!entry.owner || entry.owner === home.user)
  const selected = folders.find((f) => f.id === filter)
  async function reuse(target: Workspace) {
    if (!entry) return
    await task(async (signal) => {
      const file = await fetchEntry(entry, signal)
      if (target === app && bring) {
        const local = target === 'studio' && type === 'video' ? await localCopy(entry, file) : entry
        await bring(file, local)
        close()
      } else {
        await beforeSwitch?.()
        const local = await localCopy(entry, file)
        await sendTo(target, {
          files: [local.id],
          name: entry.name.replace(/\.[^.]+$/, ''),
          bpm: entry.bpm || undefined,
        })
      }
    })
  }
  function imported(files: File[]) {
    if (!files.length || (account && !shareCheck(selected, files.length))) return
    void task(async (signal) => {
      let id = ''
      for (let i = 0; i < files.length; i++) {
        signal.throwIfAborted()
        const picked = files[i],
          file = await openable(picked),
          f = file === picked ? file : attachCredit(file, creditOf(picked)),
          mime = mimeOf(f)
        signal.throwIfAborted()
        if (!mime) throw Error('Choose an image, video or audio file.')
        const source =
          app || (mime.startsWith('image/') ? 'photo' : mime.startsWith('audio/') ? 'studio' : 'video')
        if (account) {
          const result = await addFile(f, app, selected, signal, (n) => step((i + n) / files.length))
          apply(result.data)
          id = result.id
        } else
          id = (await toShelf(f.slice(0, f.size, mime), f.name, source, undefined, undefined, creditOf(f))).id
      }
      change(account, id, selected?.id || -1)
      discover(false)
    })
  }
  const destinations = (['studio', 'photo', 'video', 'board'] as const).filter(
    (k) => k !== app && accepts(k, type),
  )
  if (explore)
    return (
      <>
        {err && <p role="alert">{err}</p>}
        <Discover
          save={imported}
          busy={busy}
          back={() => discover(false)}
          destination={account ? selected?.title || 'private shelf' : 'this device'}
        />
      </>
    )
  const options = folders.map((f) => (
    <option key={f.id} value={f.id}>
      {f.title}
      {partner(f) ? ' · Shared' : ''}
    </option>
  ))
  return (
    <>
      {signed ? (
        <div className="sh-head">
          <div className="sh-places">
            <button disabled={busy} aria-pressed={!account} onClick={() => change(false)}>
              <HardDrive size={15} /> This device
            </button>
            <button disabled={busy} aria-pressed={account} onClick={() => change(true)}>
              <Cloud size={16} /> Account
            </button>
          </div>
          {account && (
            <select
              aria-label="Filter shelf folder"
              value={filter}
              disabled={busy}
              onChange={(e) => {
                choose(+e.target.value)
                rename('')
              }}
            >
              <option value={-1}>All media</option>
              <option value={-2}>Favorites</option>
              <option value={-3}>Shared</option>
              <option value={0}>Unfiled</option>
              {options}
            </select>
          )}
          <IconButton
            label="Refresh shelf"
            disabled={busy}
            icon={RefreshCcw}
            run={() => {
              warn('')
              void refresh()
            }}
          />
        </div>
      ) : null}
      <Help>
        {account
          ? selected && partner(selected)
            ? 'Shared with ' + partner(selected) + '. Imports go into “' + selected.title + '”.'
            : 'Files stay private unless you move them to a shared folder. Using a file in a project makes an independent copy.'
          : signed
            ? 'These files stay in this browser until you save them to your account or use them in a project.'
            : 'Files stay in this browser. Adding one to a project makes an independent copy.'}
      </Help>
      <div className="s-find">
        <Search size={16} />
        <input
          type="search"
          aria-label="Search shelf"
          placeholder="Search the shelf"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button className="s-chip" disabled={busy} onClick={() => discover(true)}>
          Discover
        </button>
        <label className="s-chip">
          <Plus size={14} />
          Import
          <input
            aria-label="Import shelf files"
            type="file"
            multiple
            hidden
            disabled={busy || !ready}
            accept={videoAccept.replace(',.srt,.vtt', '')}
            onChange={(e) => {
              const files = [...(e.target.files || [])]
              e.target.value = ''
              imported(files)
            }}
          />
        </label>
      </div>
      <Tabs value={kind} options={['All', 'Audio', 'Image', 'Video']} set={tab} label="Media type" />
      {builtins && (
        <div style={{ minWidth: 0, marginBlock: '8px' }}>
          <button
            type="button"
            className="s-chip"
            aria-expanded={browse}
            disabled={busy}
            onClick={() => showCatalog(!browse)}
          >
            {browse ? 'Hide catalog' : app === 'studio' ? 'Browse sounds & patches' : 'Browse artwork & type'}
          </button>
          {browse && !busy && (
            <>
              <Help>
                Search above to filter both the catalog and your shelf. Folder and file filters apply only to
                shelf files.
              </Help>
              {builtins(query)}
            </>
          )}
        </div>
      )}
      {err && <p role="alert">{err}</p>}
      {message && !busy && (
        <p role="status" className="sh-success">
          <Check size={14} />
          {message}
        </p>
      )}
      {busy && (
        <div className="sh-upload">
          <progress value={progress || undefined} max={1} />
          {progress > 0 ? Math.round(100 * progress) + '%' : 'Working…'}
          <IconButton icon={X} label="Cancel transfer" run={() => abort.current?.abort()} />
        </div>
      )}
      {!available.length ? (
        <div className="s-empty-shelf">
          {account ? <Cloud /> : <HardDrive />}
          <b>{!ready ? 'Reading shelf…' : list.length ? 'No matching items' : 'Your shelf is empty'}</b>
          <Help>
            {selected
              ? 'Import media or move files here from All media.'
              : 'Export a mix, save a frame or import files here.'}
          </Help>
        </div>
      ) : (
        <div className="s-shelf">
          <div className="s-shelf-rows">
            {available.map((a) => {
              const Icon = a.mime.startsWith('video') ? Film : a.mime.startsWith('audio') ? Music2 : Image
              return (
                <button
                  key={a.id}
                  aria-pressed={entry.id === a.id}
                  onClick={() => {
                    view(a.id)
                    rename('')
                    tell('')
                  }}
                >
                  <Icon size={16} color={themed(accents[a.app])} />
                  <span>
                    {a.name}
                    <small>
                      {account ? folderOf(a)?.title || 'Private' : names[a.app]} · {sizeText(a.bytes)}
                    </small>
                  </span>
                  {!!a.pinned ? (
                    <Star size={13} fill="currentColor" />
                  ) : a.owner && partner(folderOf(a)) ? (
                    <Users size={14} />
                  ) : null}
                </button>
              )
            })}
          </div>
          <div className="s-sample">
            <div>
              <Sample key={(entry.owner || '') + entry.id} entry={entry} />
            </div>
            {renaming === entry.id ? (
              <form
                className="s-strip"
                onSubmit={(e) => {
                  e.preventDefault()
                  const name = String(new FormData(e.currentTarget).get('name') || '').trim()
                  if (name)
                    void task(async () => {
                      apply(await accountList({ action: 'rename', id: entry.id, name }))
                      rename('')
                      search('')
                    })
                }}
              >
                <input
                  autoFocus
                  name="name"
                  required
                  defaultValue={entry.name}
                  maxLength={256}
                  aria-label="File name"
                />
                <button className="s-action" disabled={busy}>
                  Save
                </button>
                <IconButton label="Cancel rename" icon={X} run={() => rename('')} />
              </form>
            ) : (
              <div className="s-strip">
                <strong title={entry.name}>{entry.name}</strong>
                {mine && entry.owner && (
                  <IconButton
                    icon={Pencil}
                    size={14}
                    label="Rename account file"
                    disabled={busy}
                    run={() => rename(entry.id)}
                  />
                )}
                {entry.owner && (
                  <IconButton
                    icon={Star}
                    active={!!entry.pinned}
                    size={15}
                    label="Favorite file"
                    disabled={busy}
                    run={() =>
                      task(async () =>
                        apply(await accountList({ action: entry.pinned ? 'unpin' : 'pin', id: entry.id })),
                      )
                    }
                  />
                )}
              </div>
            )}
            <Credits
              key={(entry.owner || '') + entry.id}
              entry={entry}
              canEdit={mine}
              busy={busy}
              save={(credit, expected) =>
                task(async () => {
                  if (entry.owner)
                    apply(await accountList({ action: 'credit', id: entry.id, credit, expected }))
                  else {
                    await setShelfCredit(entry.id, credit, expected)
                    items(await shelfList())
                  }
                  tell('Credits saved.')
                })
              }
            />
            {entry.owner && (
              <div className="sh-dest">
                {partner(folderOf(entry)) ? <Users size={15} /> : <LockKeyhole size={14} />}
                <span>
                  {mine
                    ? partner(folderOf(entry))
                      ? 'Shared with ' + partner(folderOf(entry))
                      : 'Private'
                    : 'From ' + entry.owner}
                </span>
                <select
                  aria-label="Move shelf file"
                  disabled={busy || !mine}
                  value={entry.folder}
                  onChange={(e) => move(entry, +e.target.value)}
                >
                  <option value={0}>Unfiled · Private</option>
                  {options}
                </select>
              </div>
            )}
            <div className="s-strip">
              {app && (
                <button
                  className="s-action grow"
                  disabled={!accepts(app, type) || busy}
                  onClick={() => reuse(app)}
                >
                  {accepts(app, type) ? 'Use in ' + names[app] : 'Incompatible media'}
                </button>
              )}
              {signed && (!app || !accepts(app, type)) && <span className="grow" />}
              {signed && (
                <IconButton
                  icon={entry.owner ? CloudDownload : CloudUpload}
                  label={entry.owner ? 'Copy to this device' : 'Save to account'}
                  disabled={busy}
                  run={() =>
                    task(async (signal) => {
                      const file = await fetchEntry(entry, signal)
                      if (entry.owner) {
                        const copy = await localCopy(entry, file)
                        change(false, copy.id)
                        tell('Copied to this device.')
                      } else {
                        const result = await addFile(file, entry.app, undefined, signal, step, entry)
                        const found = result.data.items.find((x) => x.id === result.id)
                        change(true, result.id)
                        tell(
                          found?.folder
                            ? 'Already saved to your account.'
                            : 'Saved privately to your account.',
                        )
                      }
                    })
                  }
                >
                  {!app && (entry.owner ? 'Copy to device' : 'Save to account')}
                </IconButton>
              )}
              <IconButton
                icon={Download}
                label="Download file"
                disabled={busy}
                run={() => task(async (signal) => download(await fetchEntry(entry, signal), entry.name))}
              />
              {mine && (
                <IconButton icon={Trash2} label="Remove from shelf" disabled={busy} run={() => del(entry)} />
              )}
            </div>
            <div className="s-strip sh-reuse">
              {destinations.map((a) => (
                <button key={a} className="s-chip grow" disabled={busy} onClick={() => reuse(a)}>
                  {names[a]} <ArrowUpRight size={13} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
export default function HomeShelf({ close, folder = 0 }: { close: () => void; folder?: number }) {
  return (
    <Modal close={close} title="Media shelf" subtitle="FORMA  /  LIBRARY" width={755}>
      <Shelf folder={folder} close={close} />
    </Modal>
  )
}
