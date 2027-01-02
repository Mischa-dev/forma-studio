import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AudioLines, Film, Pause, Play, Plus, Search, Shapes, Star, X } from 'lucide-react'
import { hush, listen } from '../browse'
import { type Project } from '../model'
import { Picture } from '../photo/BrushPanel'
import { mediaMimes, errorText, nano, type Grade, type Workspace } from './model'
import { mimeOf } from './media'
import { fetchEntry } from './accountShelf'
import { attachCredit, creditOf } from './credit'
import { openable } from '../convertMedia'
import { applyGrade } from './grade'
import { fontAccept, fontMessage, installFonts } from './fonts'
import { shelfFile, toShelf, type Files } from './storage'
import { showColors, useColorSource } from './moodColors'
import { Help, IconButton } from './widgets'
import {
  type LibraryItem,
  type ShelfName,
  dropPalette,
  savePalette,
  searchLibrary,
  shelfNames,
  shelves,
  toggleFavorite,
  useFavorites,
  worksIn,
} from './library'
import { usableFirst, useLibrary } from './libraryItems'
import './library.css'

/** What a click does here, or why it can't do anything yet. */
export type Use =
  | {
      label: string
      /** Returns a message when the panel stays open. */
      run: () => string | void | Promise<string | void>
    }
  | { note: string }
type Props = {
  app: Workspace
  /** The open project, which isn't offered to itself. */
  current?: string
  use: (item: LibraryItem, file: () => Promise<File>) => Use
  /** Colors what is selected. Missing when nothing here can take a color. */
  color?: (color: string) => void
  /** Where a color goes, such as "the selected layer". */
  colorUse?: string
  /** The colors of the open project, to save as a palette. */
  palette?: () => { name: string; colors: string[] }
  /** The song that sounds are heard against. */
  song: () => Project
  sync?: boolean
}

// A small sunset, so that each look can show what it does.
const scene = () => {
  const c = document.createElement('canvas')
  c.width = 88
  c.height = 88
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 60)
  sky.addColorStop(0, '#3f6fa8')
  sky.addColorStop(1, '#f0b98a')
  g.fillStyle = sky
  g.fillRect(0, 0, 88, 88)
  g.fillStyle = '#fff0c8'
  g.beginPath()
  g.arc(60, 40, 11, 0, 7)
  g.fill()
  g.fillStyle = '#5c7a52'
  g.beginPath()
  g.moveTo(0, 58)
  g.quadraticCurveTo(30, 38, 88, 64)
  g.lineTo(88, 88)
  g.lineTo(0, 88)
  g.fill()
  g.fillStyle = '#c4473a'
  g.fillRect(20, 60, 16, 14)
  return c
}
const LookPicture = memo(function LookPicture({ look }: { look: Grade }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => {
      const c = scene()
      applyGrade(c, look)
      ref.current?.getContext('2d')?.drawImage(c, 0, 0)
    })
    return () => clearTimeout(timer)
  }, [look])
  return <canvas ref={ref} width={88} height={88} aria-hidden="true" />
})
function MediaPicture({ item, files }: { item: LibraryItem; files: Map<string, Files> }) {
  const { file, pinned } = item
  const [url, set] = useState(file?.thumb || '')
  const mime = file?.mime || pinned!.src.mime
  useEffect(() => {
    if (file?.thumb) return
    let live = true,
      made = ''
    const found = pinned
      ? files.get(pinned.board)?.url(pinned.src)
      : file!.owner
        ? Promise.resolve('/api/files/shelf/' + file!.id)
        : shelfFile(file!.id).then((f) => (made = URL.createObjectURL(f)))
    found?.then((v) => (live ? set(v) : made && URL.revokeObjectURL(made))).catch(() => {})
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [item.id])
  if (!url) return <i />
  return mime.startsWith('video/') && !file?.thumb ? (
    <video src={url} muted playsInline preload="metadata" />
  ) : (
    <img src={url} alt="" loading="lazy" draggable={false} />
  )
}

const few = 5,
  many = 60
type View = ShelfName | 'All'
export default function LibraryPanel({ app, current, use, color, colorUse, palette, song, sync = false }: Props) {
  const library = useLibrary(current)
  const favorite = useFavorites()
  const pickers = useColorSource()
  const [query, search] = useState(''),
    [view, choose] = useState<View>('All'),
    [starred, only] = useState(false),
    [limit, more] = useState(many)
  const [playing, play] = useState(''),
    [busy, wait] = useState(false),
    [message, tell] = useState(''),
    [error, warn] = useState('')
  const words = useDeferredValue(query)
  const live = useRef(true),
    turn = useRef(0),
    player = useRef<{ audio: HTMLAudioElement; url: string }>(null),
    input = useRef<HTMLInputElement>(null),
    body = useRef<HTMLDivElement>(null)
  function stop() {
    turn.current++
    hush()
    if (player.current) {
      player.current.audio.pause()
      URL.revokeObjectURL(player.current.url)
      player.current = null
    }
    play('')
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      stop()
    }
  }, [])
  useEffect(() => {
    more(many)
    body.current?.scrollTo(0, 0)
  }, [words, view, starred])
  const ordered = useMemo(() => usableFirst(library.items, app), [library.items, app])
  const found = useMemo(() => searchLibrary(ordered, words), [ordered, words])
  const shown = starred ? found.filter(favorite) : found
  const groups = shelves
    .map((name) => ({ name, items: shown.filter((i) => i.shelf === name) }))
    .filter((g) => (view === 'All' ? g.items.length : g.name === view))
    // What can be used here comes before what is only kept here.
    .sort((a, b) => +!!b.items[0]?.works.includes(app) - +!!a.items[0]?.works.includes(app))

  const fileOf = async (item: LibraryItem) => {
    if (item.file) return fetchEntry(item.file)
    const { board, src } = item.pinned!
    const files = library.files.get(board)
    if (!files) throw Error('This board is still opening. Try again in a moment.')
    return attachCredit(new File([await files.blob(src)], src.name, { type: src.mime }), src.credit)
  }
  async function task(run: () => string | void | Promise<string | void>) {
    if (busy) return
    wait(true)
    warn('')
    tell('')
    try {
      const said = await run()
      if (live.current && said) tell(said)
    } catch (e) {
      if (live.current) warn(errorText(e))
    } finally {
      if (live.current) wait(false)
    }
  }
  async function hear(item: LibraryItem) {
    const same = playing === item.id
    stop()
    if (same) return
    const mine = turn.current
    const done = () => mine === turn.current && stop()
    play(item.id)
    warn('')
    try {
      if (item.sound) return await listen(item.sound, song(), sync, done)
      const file = await fileOf(item)
      if (mine !== turn.current) return
      const url = URL.createObjectURL(file),
        audio = new Audio(url)
      player.current = { audio, url }
      audio.onended = done
      await audio.play()
    } catch (e) {
      if (mine !== turn.current) return
      stop()
      warn(errorText(e))
    }
  }
  function star(item: LibraryItem) {
    if (item.file?.owner) return void task(() => library.pin(item.file!))
    void task(() => toggleFavorite(item))
  }
  async function pickColor(c: string) {
    if (color) {
      color(c)
      warn('')
      return tell('Used ' + c.toUpperCase() + '.')
    }
    const next = ' Select something first to color it directly.'
    await navigator.clipboard.writeText(c).then(
      () => tell('Copied ' + c.toUpperCase() + '.' + next),
      () => tell(c.toUpperCase() + '.' + next),
    )
  }
  async function add(files: File[]) {
    const media: File[] = [],
      type: File[] = []
    for (const picked of files) {
      const file = await openable(picked)
      const f = file === picked ? file : attachCredit(file, creditOf(picked))
      ;(mediaMimes.has(mimeOf(f) || '') ? media : type).push(f)
    }
    for (const f of media) {
      const mime = mimeOf(f)!
      const from = mime.startsWith('image/') ? 'photo' : mime.startsWith('audio/') ? 'studio' : 'video'
      await toShelf(f.slice(0, f.size, mime), f.name, from, undefined, undefined, creditOf(f))
    }
    await library.refresh()
    const said = media.length
      ? 'Added ' + (media.length === 1 ? '“' + media[0].name + '”' : media.length + ' files') + '. '
      : ''
    return said + (type.length ? fontMessage(await installFonts(type)) : '')
  }

  function row(item: LibraryItem): ReactNode {
    const able: Use = item.works.includes(app) ? use(item, () => fileOf(item)) : { note: worksIn(item.works) }
    const run = 'run' in able ? able : undefined
    const go = run && (() => (stop(), void task(run.run)))
    const liked = favorite(item)
    const heart = (
      <button
        type="button"
        className="lib-star"
        aria-pressed={liked}
        aria-label={(liked ? 'Remove from favorites: ' : 'Add to favorites: ') + item.name}
        title={liked ? 'Remove from favorites' : 'Add to favorites'}
        disabled={busy}
        onClick={() => star(item)}
      >
        <Star size={15} fill={liked ? 'currentColor' : 'none'} />
      </button>
    )
    if (item.shelf === 'Pictures')
      return (
        <li key={item.id} className={'lib-tile' + (run ? '' : ' off')}>
          <button
            type="button"
            className="lib-open"
            disabled={busy || !run}
            title={run ? run.label + ' “' + item.name + '”' : 'note' in able ? able.note : ''}
            aria-label={(run?.label || 'Add') + ' ' + item.name}
            onClick={go}
          >
            <MediaPicture item={item} files={library.files} />
            {(item.file?.mime || item.pinned?.src.mime)?.startsWith('video/') && <Film size={13} />}
          </button>
          {heart}
          <span title={item.name}>{item.name}</span>
          <small>{'note' in able ? able.note : item.about}</small>
        </li>
      )
    const active = pickers?.id === item.id
    return (
      <li key={item.id} className={'lib-row' + (run || item.colors ? '' : ' off')}>
        {item.shelf === 'Sounds' ? (
          <button
            type="button"
            className="lib-play"
            aria-label={(playing === item.id ? 'Stop ' : 'Play ') + item.name}
            onClick={() => void hear(item)}
          >
            {playing === item.id ? <Pause size={15} /> : <Play size={15} />}
          </button>
        ) : item.look ? (
          <LookPicture look={item.look} />
        ) : item.brush ? null : item.asset ? (
          <Shapes size={18} />
        ) : item.chain ? (
          <AudioLines size={18} />
        ) : null}
        <div className="lib-name">
          {item.font ? (
            <span style={{ fontFamily: '"' + item.font + '", "Inter Variable"', fontSize: 18 }}>{item.name}</span>
          ) : (
            <span>{item.name}</span>
          )}
          <small>{item.about}</small>
        </div>
        {item.brush && (
          <span className="lib-brush">
            <Picture brush={item.brush} />
          </span>
        )}
        {item.colors && (
          <span className="lib-colors">
            {item.colors.map((c, n) => (
              <button
                key={n}
                type="button"
                style={{ background: c }}
                title={c.toUpperCase()}
                aria-label={'Use ' + c}
                onClick={() => void pickColor(c)}
              />
            ))}
          </span>
        )}
        {item.colors ? (
          app !== 'studio' && (
            <button
              type="button"
              className="s-chip"
              aria-pressed={active}
              title="Show these colors first in every color picker"
              onClick={() => {
                showColors(active ? undefined : { id: item.id, name: item.name, colors: item.colors! })
                tell(
                  active
                    ? 'Color pickers are back to normal.'
                    : 'These colors now come first in every color picker.',
                )
              }}
            >
              {active ? 'In color pickers' : 'Add to color pickers'}
            </button>
          )
        ) : run ? (
          <button
            type="button"
            className="s-chip"
            disabled={busy}
            aria-label={run.label + ' ' + item.name}
            onClick={go}
          >
            {run.label}
          </button>
        ) : (
          <small className="lib-note">{'note' in able && able.note}</small>
        )}
        {item.own && (
          <IconButton
            icon={X}
            label={'Remove ' + item.name + ' from the library'}
            run={() =>
              void task(() => {
                dropPalette(item.id.slice('palette:'.length))
                return 'Removed “' + item.name + '”. Projects that use these colors keep them.'
              })
            }
          />
        )}
        {heart}
      </li>
    )
  }
  const fault = error || library.error
  const nothing = !groups.some((g) => g.items.length)
  return (
    <div className="lib">
      <div className="s-strip">
        <div className="s-find grow">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search the library"
            placeholder="Search sounds, pictures, fonts, colors and presets"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <button type="button" className="s-chip" aria-pressed={starred} onClick={() => only(!starred)}>
          <Star size={14} fill={starred ? 'currentColor' : 'none'} /> Favorites
        </button>
        <button type="button" className="s-chip" disabled={busy} onClick={() => input.current?.click()}>
          <Plus size={14} /> Add files
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label="Files for the library"
          accept={'image/*,audio/*,video/*,' + fontAccept}
          onChange={(e) => {
            const files = [...(e.target.files || [])]
            e.target.value = ''
            if (files.length) void task(() => add(files))
          }}
        />
      </div>
      <div className="lib-tabs" role="group" aria-label="Library sections">
        {(['All', ...shelves] as const).map((v) => (
          <button key={v} type="button" className="s-chip" aria-pressed={view === v} onClick={() => (tell(''), choose(v))}>
            {v === 'All' ? 'All' : shelfNames[v]}
          </button>
        ))}
      </div>
      {fault && <p role="alert">{fault}</p>}
      <p role="status" className="s-help">
        {message}
      </p>
      <div className="lib-body" ref={body}>
        {groups.map(({ name, items }) => {
          const all = view !== 'All'
          const count = all ? limit : name === 'Pictures' ? few + 1 : few
          return (
            <section key={name} aria-label={shelfNames[name]}>
              <div className="lib-head">
                <h3>{shelfNames[name]}</h3>
                {!all && items.length > count && (
                  <button type="button" className="s-chip" onClick={() => choose(name)}>
                    See all {items.length.toLocaleString()}
                  </button>
                )}
                {all && name === 'Colors' && palette && (
                  <button
                    type="button"
                    className="s-chip"
                    onClick={() =>
                      void task(() => {
                        const p = palette()
                        savePalette({ id: nano(), ...p })
                        only(false)
                        search('')
                        return 'Saved the colors of “' + p.name + '” to your library.'
                      })
                    }
                  >
                    <Plus size={13} /> Save this project’s colors
                  </button>
                )}
              </div>
              {name === 'Colors' && !!items.length && (
                <Help>{color ? 'Click a color to use it for ' + colorUse + '.' : 'Click a color to copy it.'}</Help>
              )}
              <ul className={name === 'Pictures' ? 'lib-grid' : 'lib-list'}>
                {items.slice(0, count).map(row)}
              </ul>
              {all && items.length > count && (
                <button type="button" className="s-chip" onClick={() => more(limit + many)}>
                  Show more
                </button>
              )}
            </section>
          )
        })}
        {nothing && (
          <Help>
            {starred
              ? query
                ? 'None of your favorites match. Turn off Favorites to search everything.'
                : 'No favorites here yet. Click the star next to anything you want to find again.'
              : query
                ? 'Nothing matches “' + query + '”. Try a shorter word.'
                : 'Nothing here yet. Use Add files to put pictures, sounds, videos or fonts in your library.'}
          </Help>
        )}
      </div>
    </div>
  )
}
