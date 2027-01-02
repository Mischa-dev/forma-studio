import { demo } from './demo/flag'
import { errorText } from './explain'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  LibraryBig,
  SlidersHorizontal,
  PanelRightClose,
  Search,
  FolderPlus,
  Play,
  Square,
  LoaderCircle,
  Plus,
  ChevronLeft,
  ChevronRight,
  Heart,
  X,
  Cloud,
  CloudOff,
  Music2,
  Disc3,
  KeyboardMusic,
  Link2,
  ArrowUpRight,
  AudioWaveform,
} from 'lucide-react'
import { type S, LogoIcon, Btn, css } from './ui'
import type { LibraryPage } from './studio'
import {
  instrumentEntries,
  studioPack,
  loopEntries,
  presetEntries,
  sampleEntry,
  localEntry,
  type Entry,
  findSounds,
  insert,
  listen,
  hush,
  type InsertMode,
} from './browse'
import { getSounds, onlineEnabled, searchOnline } from './soundSources'
import './sounds.css'
import { setDrag } from './soundDrag'

const tint = ['#c6fb73', '#b2a1ff', '#67dbbd', '#ff9a74', '#86cfff', '#f7a4c7', '#f5d674']
const shades = ['#bbfa54', '#b39bff', '#ff8c5a', '#82d6ff', '#f681aa', '#84efc7']
const icons = [Music2, AudioWaveform, KeyboardMusic]
const tabs: LibraryPage[] = ['All', 'Loops', 'Samples', 'Instruments']
const fmtKey = (key?: string) => key?.replace(' minor', 'm').replace(' major', '')
let mine: Entry[] = []
let bundled: Entry[] = []
function retrieve() {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem('forma-hearts') || '[]'))
  } catch {
    return new Set<string>()
  }
}
const packList = [...new Map(loopEntries.map((e) => [e.pack, e])).values()]

// Miniature screen-printed covers. Rotate the grouped curves as a unit, so
// the artwork remains crisp when the browser is opened on a high-DPI display.
const Cover = memo(function Cover({
  number,
  entry,
  onClick,
}: {
  number: number
  entry: Entry
  onClick: () => void
}) {
  const shape = number % 6
  return (
    <button
      className="pack-art"
      style={{ background: shades[shape] }}
      onClick={onClick}
      title={entry.pack + ' · ' + entry.tags[0]}
    >
      <svg viewBox="0 0 155 114" preserveAspectRatio="none" fill="none">
        {shape === 0 ? (
          <g transform="translate(108 6) rotate(-29) scale(0.90)">
            {Array.from({ length: 46 }, (_, i) => {
              const a = (i * Math.PI) / 23
              return (
                <ellipse
                  key={i}
                  cx={38 * Math.cos(a)}
                  cy={22 * Math.sin(a)}
                  rx={35}
                  ry={15 + Math.sin(a) * 8}
                  transform={
                    'rotate(' + (i * 360) / 46 + ' ' + 38 * Math.cos(a) + ' ' + 22 * Math.sin(a) + ')'
                  }
                  stroke="currentColor"
                  strokeWidth={1.15}
                />
              )
            })}
          </g>
        ) : shape === 1 ? (
          <g transform="translate(119 1) rotate(22) scale(.95)">
            {Array.from({ length: 28 }, (_, i) => (
              <ellipse
                key={i}
                cx={-i * 2.15}
                cy={i * 0.92}
                rx={27 + i * 0.65}
                ry={61 - i * 0.52}
                transform={'rotate(' + i * 2.95 + ')'}
                stroke="currentColor"
                strokeWidth={1.55}
              />
            ))}
          </g>
        ) : shape === 2 ? (
          <g>
            {Array.from({ length: 36 }, (_, i) => (
              <path
                key={i}
                d={'M ' + (i * 6 - 80) + ' -5 Q ' + (180 - i * 4) + ' 50 ' + (i * 7 - 10) + ' 70'}
                stroke="currentColor"
                strokeWidth="2"
              />
            ))}
          </g>
        ) : shape === 3 ? (
          <g>
            {Array.from({ length: 30 }, (_, i) => (
              <rect
                key={i}
                x={55 - i}
                y={-38 + i * 0.8}
                width={94 - i}
                height={90 - i}
                transform={'rotate(' + i * 4 + ' 85 25)'}
                stroke="currentColor"
              />
            ))}
          </g>
        ) : (
          <g transform={'translate(95 8) rotate(' + shape * 4 + ')'}>
            {Array.from({ length: 52 }, (_, i) => (
              <ellipse
                key={i}
                cx={Math.sin(i * 0.17) * 42}
                cy={i * 0.76}
                rx={i * 0.52}
                ry={31}
                stroke="currentColor"
              />
            ))}
          </g>
        )}
      </svg>
      <span>F / {String(number + 1).padStart(2, '0')}</span>
      <b>{entry.tags[0]}</b>
      <small>{entry.pack}</small>
    </button>
  )
})

function SoundBrowser({ s }: S) {
  const [query, setQuery] = useState(s.sounds?.search || '')
  const [kind, setKind] = useState<LibraryPage>(s.sounds?.tab || 'All')
  const [cat, category] = useState('')
  const [pack, setPack] = useState('')
  const [bpm, tempo] = useState('')
  const [key, setKey] = useState('')
  const [folders, toggle] = useState(false)
  const [offset, turn] = useState(0)
  const [filters, expand] = useState(false)
  const [likes, hearts] = useState(retrieve)
  const [liked, favorites] = useState(false)
  const [locals, setLocal] = useState<Entry[]>(mine)
  const [bank, setBank] = useState<Entry[]>(bundled)
  const [selected, pick] = useState<Entry>()
  const [current, play] = useState('')
  const [sync, lock] = useState(true)
  const [pending, wait] = useState('')
  const [limit, show] = useState(50)
  const [web, goOnline] = useState(false)
  const [available, allow] = useState<boolean>()
  const [remote, receive] = useState<Entry[]>([])
  const [page, step] = useState(1)
  const [more, next] = useState(false)
  const [finding, search] = useState(false)
  const [status, inform] = useState('')
  const [notice, notify] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const previewRef = useRef(0)
  useEffect(() => {
    let alive = true
    if (!bundled.length)
      getSounds()
        .then((items) => {
          bundled = items.map(sampleEntry)
          if (alive) setBank(bundled)
        })
        .catch(() => notify('Bundled audio unavailable. Check your studio files.'))
    onlineEnabled().then((ok) => {
      if (alive) allow(ok)
    })
    return () => {
      alive = false
      hush()
      previewRef.current++
    }
  }, [])
  useEffect(() => {
    if (!s.sounds) return
    stop()
    reset()
    setKind(s.sounds.tab)
    setQuery(s.sounds.search)
    pick(undefined)
    goOnline(false)
  }, [s.sounds])
  useEffect(() => {
    if (!web || !available || query.trim().length < 2) {
      search(false)
      receive([])
      next(false)
      return
    }
    let alive = true
    search(true)
    inform('')
    const timer = setTimeout(async () => {
      try {
        const result = await searchOnline(query.trim(), page)
        if (!alive) return
        receive((prev) => [...(page > 1 ? prev : []), ...result.items.map(sampleEntry)])
        next(result.more)
      } catch (e) {
        if (alive) inform(errorText(e, 'Could not reach Freesound.'))
      } finally {
        if (alive) search(false)
      }
    }, 450)
    return () => {
      clearTimeout(timer)
      alive = false
    }
  }, [web, query, page, available])
  useEffect(() => {
    show(web ? 500 : 50)
    if (!web || page === 1) list.current?.scrollTo(0, 0)
  }, [query, kind, cat, key, bpm, pack, liked, web])
  const all = useMemo(() => {
    const starters = [
      loopEntries[0],
      loopEntries[1],
      instrumentEntries[0],
      loopEntries[16],
      presetEntries[0],
      bank.find((x) => x.category === 'Kick'),
      loopEntries[2],
      instrumentEntries.find((x) => x.name === 'Studio Solo Violin'),
      loopEntries[4],
      presetEntries[3],
      bank.find((x) => x.category === 'Snare'),
    ].filter(Boolean) as Entry[]
    return [
      ...new Set([
        ...starters,
        ...locals,
        ...loopEntries,
        // Recorded instruments, then synth presets, then the General MIDI bank.
        ...instrumentEntries.filter((x) => x.pack === studioPack),
        ...presetEntries,
        ...instrumentEntries,
        ...bank,
      ]),
    ]
  }, [locals, bank])
  const pool = useMemo(
    () => (web ? remote : all.filter((x) => kind === 'All' || x.kind === kind)),
    [all, kind, web, remote],
  )
  const cats = useMemo(() => [...new Set(pool.map((x) => x.category))].sort(), [pool])
  const packs = useMemo(() => [...new Set(pool.map((x) => x.pack))].sort(), [pool])
  const keys = useMemo(() => [...new Set(pool.flatMap((x) => (x.key ? [x.key] : [])))].sort(), [pool])
  const [rows, near] = useMemo(() => {
    const found = web ? { list: pool, near: false } : findSounds(pool, query)
    const kept = found.list.filter(
      (e) =>
        (!liked || likes.has(e.id)) &&
        (!pack || e.pack === pack) &&
        (!key || e.key === key) &&
        (!cat || e.category === cat) &&
        (!bpm || (e.bpm && Math.abs(e.bpm - Number(bpm)) <= 5)),
    )
    return [kept, found.near && kept.length > 0] as const
  }, [web, pool, query, liked, likes, pack, key, bpm, cat])
  function reset() {
    category('')
    setPack('')
    tempo('')
    setKey('')
    favorites(false)
  }
  function filterTab(tab: LibraryPage) {
    reset()
    setKind(tab)
    expand(false)
  }
  function selectPack(name: string) {
    filterTab('All')
    setQuery('')
    setPack(name)
    pick(undefined)
    toggle(false)
  }
  function like(e: Entry) {
    // Read the saved list again. Another tab or a backup may have added to it.
    const next = retrieve()
    if (next.has(e.id)) next.delete(e.id)
    else next.add(e.id)
    hearts(next)
    try {
      localStorage.setItem('forma-hearts', JSON.stringify([...next]))
    } catch {}
  }
  function stop() {
    hush()
    previewRef.current++
    play('')
    wait('')
  }
  async function audition(e: Entry) {
    const active = e.id === current
    stop()
    pick(e)
    if (active) return
    const token = ++previewRef.current
    play(e.id)
    wait(e.id)
    try {
      await listen(e, s.project, sync, () => {
        if (previewRef.current === token) play('')
      })
    } catch (err) {
      if (previewRef.current === token) {
        play('')
        s.tell(errorText(err, 'Preview unavailable'))
      }
    } finally {
      if (previewRef.current === token) wait('')
    }
  }
  async function add(e: Entry, mode: InsertMode = 'new') {
    stop()
    pick(e)
    wait(e.id)
    try {
      await insert(s, e, sync, mode)
      if (mode === 'new') s.tell(e.name + ' added')
    } catch (err) {
      s.tell(errorText(err, 'Could not add that sound'))
    } finally {
      wait('')
    }
  }
  const cloud = web && available
  const showPacks =
    !web &&
    !query &&
    !pack &&
    !liked &&
    !cat &&
    !key &&
    !bpm &&
    !filters &&
    (kind === 'All' || kind === 'Loops')
  const second = offset % (packList.length || 1),
    third = (offset + 1) % (packList.length || 1)
  const activeFilters = !!cat || !!key || !!bpm
  const hide = () => s.setSounds(null)
  return (
    <aside className="assistant sounds-panel">
      <div className="assist-head">
        <button
          className="side-tab active"
          onClick={() => {
            setQuery('')
            filterTab('All')
            goOnline(false)
          }}
        >
          <LibraryBig size={16} />
          Sounds
        </button>
        <button className="side-tab" onClick={() => s.setAi(true)}>
          <LogoIcon size={18} />
          Assistant
        </button>
        <div className="grow" />
        <Btn label="Hide sound library" icon={PanelRightClose} size={17} onClick={hide} />
      </div>
      <div className="sound-top">
        <div className="search-row">
          <div className="sound-search">
            <Search size={15} />
            <input
              type="search"
              ref={input}
              spellCheck={false}
              value={query}
              aria-label="Search sounds"
              placeholder={
                web ? 'Search Freesound CC0…' : 'Search ' + all.length.toLocaleString('en-US') + ' sounds…'
              }
              onChange={(ev) => {
                setQuery(ev.target.value)
                step(1)
                pick(undefined)
                if (web) receive([])
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'Escape') {
                  if (query) setQuery('')
                  else input.current?.blur()
                }
                if (ev.key === 'Enter' && rows[0]) audition(rows[0])
              }}
            />
            {query && (
              <button
                onClick={() => {
                  setQuery('')
                  step(1)
                }}
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <Btn
            icon={SlidersHorizontal}
            label="Sound filters"
            size={16}
            active={filters || activeFilters}
            onClick={() => expand(!filters)}
          />
          <Btn
            icon={Heart}
            label="Favorite sounds"
            active={liked}
            onClick={() => favorites(!liked)}
            size={16}
          />
        </div>
        {filters && (
          <div className="sound-filters">
            <select value={pack} aria-label="Filter by pack" onChange={(e) => setPack(e.target.value)}>
              <option value="">Any pack</option>
              {packs.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select value={cat} aria-label="Filter by category" onChange={(e) => category(e.target.value)}>
              <option value="">Any category</option>
              {cats.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select value={key} aria-label="Filter by key" onChange={(e) => setKey(e.target.value)}>
              <option value="">Any key</option>
              {keys.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <input
              placeholder="BPM ±5"
              type="number"
              value={bpm}
              aria-label="Filter by tempo"
              min={20}
              max={400}
              onChange={(e) => tempo(e.target.value)}
            />
            <button onClick={reset}>Reset filters</button>
            <button onClick={() => expand(false)}>Done</button>
          </div>
        )}
        {showPacks && packList.length >= 2 && (
          <>
            <div className="pack-title">
              <button onClick={() => toggle(!folders)}>{folders ? 'Hide packs' : 'Sound packs'}</button>
              <div className="grow" />
              {!folders && (
                <button className="all-packs" onClick={() => toggle(true)}>
                  View all
                </button>
              )}
              {folders ? (
                <Btn label="Close packs" icon={X} size={14} onClick={() => toggle(false)} />
              ) : (
                <>
                  <Btn
                    label="Previous sound packs"
                    icon={ChevronLeft}
                    size={16}
                    onClick={() => turn((offset - 2 + packList.length) % packList.length)}
                  />
                  <Btn
                    label="Next sound packs"
                    icon={ChevronRight}
                    size={16}
                    onClick={() => turn((offset + 2) % packList.length)}
                  />
                </>
              )}
            </div>
            <div className={'pack-grid ' + (folders ? 'is-open' : '')}>
              {(folders ? packList.map((_, i) => i) : [second, third]).map((i) => (
                <Cover key={i} number={i} entry={packList[i]} onClick={() => selectPack(packList[i].pack)} />
              ))}
            </div>
          </>
        )}
        <div className="sound-tabs">
          {web ? (
            <>
              <strong>Freesound · CC0</strong>
              <div className="grow" />
              <button
                onClick={() => {
                  reset()
                  goOnline(false)
                  setQuery('')
                  pick(undefined)
                }}
              >
                Back to library
              </button>
            </>
          ) : (
            tabs.map((tab) => (
              <button key={tab} className={kind === tab ? 'active' : ''} onClick={() => filterTab(tab)}>
                {tab}
              </button>
            ))
          )}
        </div>
        {(!!pack || liked || activeFilters) && (
          <div className="sound-chips">
            {[pack, cat, key, bpm && bpm + ' BPM', liked ? 'Favorites' : ''].map((label, i) =>
              label ? (
                <button
                  key={i}
                  onClick={() =>
                    [
                      () => setPack(''),
                      () => category(''),
                      () => setKey(''),
                      () => tempo(''),
                      () => favorites(false),
                    ][i]()
                  }
                >
                  {label}
                  <X size={12} />
                </button>
              ) : null,
            )}
            <span>{rows.length}</span>
          </div>
        )}
      </div>
      <div
        ref={list}
        className="sounds-list"
        onScroll={(e) => {
          const n = e.currentTarget
          if (n.scrollTop + n.clientHeight >= n.scrollHeight - 110 && limit < rows.length) show((v) => v + 50)
        }}
      >
        {web && (!available || query.length < 2) && (
          <div className="lib-info">
            {cloud ? (
              <>
                <Cloud size={24} />
                <b>Find a sound on Freesound</b>
                <p>Search terms go to Freesound through the studio host. Only CC0 previews appear here.</p>
              </>
            ) : (
              <>
                <CloudOff size={24} />
                <b>Connect Freesound</b>
                <p>
                  For online CC0 search, your host can set <code>FORMA_FREESOUND_TOKEN</code> with a free API
                  token. See SOUNDS.md for terms and setup.
                </p>
                <button
                  onClick={() => {
                    goOnline(false)
                    setQuery('')
                  }}
                >
                  Browse offline sounds
                </button>
              </>
            )}
          </div>
        )}
        {!!notice && !web && <p className="lib-info">{notice}</p>}
        {web && finding && (
          <div className="lib-info">
            <LoaderCircle className="loading" />
          </div>
        )}
        {web && status && <div className="lib-info">{status}</div>}
        {!rows.length && (!web || (cloud && query.length >= 2 && !finding && !status)) && (
          <div className="lib-info">
            <Disc3 size={24} />
            <b>{liked ? 'No favorites here yet' : 'No matching sounds'}</b>
            <p>{activeFilters || pack || liked ? 'Try other words or remove filters.' : 'Try one of these instead.'}</p>
            {!activeFilters && !pack && !liked && (
              <div className="sound-ideas">
                {['Piano', 'Sad guitar', 'Chill beat', '808', 'Strings'].map((idea) => (
                  <button
                    key={idea}
                    onClick={() => {
                      filterTab('All')
                      setQuery(idea)
                    }}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={() => {
                reset()
                setQuery('')
                filterTab('All')
              }}
            >
              Clear search
            </button>
          </div>
        )}
        {near && <p className="sound-near">Nothing fits “{query.trim()}” exactly. These are the closest.</p>}
        {rows.slice(0, limit).map((e) => {
          const active = current === e.id
          const Icon = active ? Square : Play
          const k = tabs.indexOf(e.kind) - 1,
            Type = icons[k]
          const color = tint[(k + e.category.charCodeAt(0) + e.pack.length) % tint.length]
          return (
            <div
              key={e.id}
              className={'sound-row ' + (selected === e ? 'selected ' : '') + (active ? 'listening' : '')}
              style={css({ '--ink': color })}
              draggable
              onDragStart={(ev) => {
                stop()
                setDrag((studio, lane, pos) => {
                  insert(studio, e, sync, 'lane', pos, lane).catch((err) => studio.tell(err.message))
                }, e)
                ev.dataTransfer.effectAllowed = 'copy'
                ev.dataTransfer.setData('application/x-forma', e.id)
              }}
              onDragEnd={() => setDrag()}
            >
              <button
                title={active ? 'Stop preview' : 'Preview ' + e.name}
                aria-label={(active ? 'Stop ' : 'Preview ') + e.name}
                className="listen"
                onClick={() => audition(e)}
              >
                {pending === e.id ? (
                  <LoaderCircle size={15} className="loading" />
                ) : (
                  <Icon fill="currentColor" size={12} />
                )}
              </button>
              <button
                className="sound-name"
                title={e.name + ' · ' + e.pack + ' · Drag to the timeline'}
                onClick={() => {
                  if (e === selected) pick(undefined)
                  else pick(e)
                }}
                onDoubleClick={() => audition(e)}
              >
                <b>{e.name}</b>
                <small>
                  <Type size={11} />
                  {e.category}
                  {e.bpm ? ' · ' + e.bpm + ' BPM' : ''}
                  {e.key ? ' · ' + fmtKey(e.key) : ''}
                </small>
              </button>
              <button
                className={'sound-heart ' + (likes.has(e.id) ? 'loved' : '')}
                title={likes.has(e.id) ? 'Remove from favorites' : 'Save favorite'}
                onClick={() => like(e)}
              >
                <Heart size={14} fill={likes.has(e.id) ? 'currentColor' : 'none'} />
              </button>
              <button
                className="add-sound"
                title={'Add ' + e.name + ' on a new track'}
                disabled={pending === e.id}
                onClick={() => add(e)}
              >
                <Plus size={16} />
              </button>
            </div>
          )
        })}
        {web && more && !finding && (
          <button className="web-more" onClick={() => step(page + 1)}>
            Load more results
          </button>
        )}
      </div>
      {selected && (
        <div className="sound-detail">
          <div>
            <strong>{selected.name}</strong>
            <Btn
              icon={X}
              size={14}
              label="Close sound details"
              onClick={() => {
                stop()
                pick(undefined)
              }}
            />
          </div>
          <p>
            {selected.pack} ·{' '}
            {selected.phrase
              ? selected.phrase.bars + ' bars · Editable MIDI'
              : selected.sample
                ? selected.sample.license + ' · ' + selected.sample.credit
                : selected.local
                  ? 'Personal file'
                  : selected.preset
                    ? 'Synth preset'
                    : 'Sampled instrument'}
          </p>
          {selected.sample && selected.sample.source.startsWith('https://') && (
            <a href={selected.sample.source} target="_blank" rel="noreferrer">
              Source <ArrowUpRight size={12} />
            </a>
          )}
          <div className="detail-actions">
            <button onClick={() => add(selected)}>
              <Plus size={13} />
              Add track
            </button>
            {selected.kind === 'Instruments' ? (
              <button disabled={s.track.instrument === 'audio'} onClick={() => add(selected, 'replace')}>
                Replace instrument
              </button>
            ) : selected.phrase ? (
              <button onClick={() => add(selected, 'lane')}>Insert on track</button>
            ) : (
              <button onClick={() => add(selected, 'sampler')}>Play as instrument</button>
            )}
          </div>
        </div>
      )}
      <div className="sound-footer">
        <button
          className={sync ? 'active' : ''}
          onClick={() => {
            stop()
            lock(!sync)
          }}
          title="Follow project BPM and key for loops"
          aria-pressed={sync}
        >
          <Link2 size={14} />
          Sync
        </button>
        <button onClick={() => files.current?.click()} title="Add audio files to the browser for this visit">
          <FolderPlus size={14} />
          Files
        </button>
        <input
          ref={files}
          hidden
          type="file"
          multiple
          accept="audio/*"
          onChange={(ev) => {
            const list = Array.from(ev.target.files || [], localEntry)
            if (!list.length) return
            stop()
            mine = [...new Map([...mine, ...list].map((e) => [e.id, e])).values()]
            setLocal(mine)
            goOnline(false)
            selectPack('My files')
            ev.target.value = ''
          }}
        />
        {!demo && (
          <button
            className={web ? 'active' : ''}
            onClick={() => {
              stop()
              reset()
              expand(false)
              goOnline(!web)
              pick(undefined)
              step(1)
              setQuery('')
              input.current?.focus()
            }}
            title="Optional online search"
          >
            <Cloud size={14} />
            Online
          </button>
        )}
      </div>
    </aside>
  )
}
export default SoundBrowser
