import { useState, useRef, useEffect, useMemo } from 'react'
import {
  Plus,
  Trash2,
  Search,
  Undo2,
  Redo2,
  Scissors,
  Combine,
  ChevronDown,
  Eye,
  EyeOff,
  Download,
  Copy,
  MoveHorizontal,
  Check,
} from 'lucide-react'
import { type Item, type Lane, timecode, errorText, nano } from '../suite/model'
import { syncText } from '../suite/karaoke'
import { replaceItems } from '../suite/geometry'
import { IconButton, Tabs, Modal, Help, Num, Popup } from '../suite/widgets'
import { safeFilename, download } from '../suite/media'
import { active, end, unlocked, caption } from './timeline'
import { usePlayer } from './Player'
import { type DeskProps } from './TimelineView'
import {
  cueTracks,
  onTrack,
  addCues,
  retime,
  splitCaption,
  joinCaption,
  applyCaptionStyle,
  captionStyle,
} from './cues'
import { type TextFormat, formats, exportText, mime } from './timedText'
import { InputPanel, StylePanel, TapPanel } from './CaptionTools'
import CaptionMonitor from './CaptionMonitor'
import './captions.css'
import SpeechPanel from './SpeechPanel'
const pages = ['Lines', 'Add text', 'Speech', 'Timing', 'Style'] as const
type Page = (typeof pages)[number]
function Captions({ desk }: DeskProps) {
  const { s, d, player: p } = desk
  const tracks = useMemo(() => cueTracks(d), [d])
  const [aim, route] = useState(desk.i?.type === 'caption' ? desk.i.lane : ''),
    [last, select] = useState(desk.i?.id)
  const target = tracks.find((l) => l.id === aim) || tracks[0]
  const list = useMemo(() => onTrack(d, target?.id || ''), [d, target?.id])
  const current = list.find((i) => i.id === last) || list.find((i) => active(i, p.time)) || list[0]
  const [page, change] = useState<Page>(list.length ? 'Lines' : 'Add text')
  const [script, set] = useState(''),
    [error, warn] = useState('')
  const [zoom, scale] = useState(0)
  const close = () => {
    p.pause()
    desk.set({ sheet: undefined })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
        return
      }
      if (mod || e.altKey) return
      if (e.key === ' ') {
        e.preventDefault()
        if (!e.repeat) p.toggle()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        p.step((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [p, s])
  const pick = (item: Item, seek = true) => {
    warn('')
    if (seek) {
      p.pause()
      p.seek(item.start, true)
    }
    route(item.lane)
    select(item.id)
    desk.select(item)
  }
  const go = (item: Item) => {
    pick(item)
    change('Lines')
  }
  const nav = (page: Page) => {
    warn('')
    change(page)
  }
  function add() {
    try {
      const a = p.time
      const next = list.find((i) => i.start > a + 1 / d.fps)
      const c = applyCaptionStyle(
        caption(d, target?.id || nano(), 'New line', a, Math.min(2, (next?.start || a + 2) - a)),
        captionStyle(d, d.style ? 'Studio' : 'Subtitles'),
      )
      const { doc } = addCues(d, [c], target)
      s.edit(doc, 'Add caption line')
      go(doc.items.at(-1)!)
    } catch (e) {
      warn(errorText(e))
    }
  }
  function resize(i: Item, a: number, b: number) {
    if (!unlocked(d, i)) return warn('This line is locked.')
    const live = desk.d.items.find((q) => q.id === i.id)
    if (!live) return
    try {
      s.patch(i.id, retime(live, a, b), 'Move caption', i.id + '-caption')
      warn('')
    } catch (e) {
      warn(errorText(e))
    }
  }
  const save = (format: TextFormat) => {
    const body = exportText(list, format)
    if (!body) return warn('Add some text to this track first.')
    download(
      new Blob([body], { type: mime[format] }),
      safeFilename(d.name + ' · ' + target?.name) + '.' + format.toLowerCase(),
    )
  }
  function clone() {
    if (!target) return
    try {
      const dup = list.map((i) => ({ ...i, id: nano(), locked: false }))
      const { doc } = addCues(d, dup, undefined, target.name + ' copy')
      if (!target.locked && !d.items.some((i) => i.lane === target.id && i.type !== 'caption')) {
        doc.lanes = doc.lanes.map((l) => (l.id === target.id ? { ...l, mute: true } : l))
      }
      s.edit(doc, 'Duplicate caption track')
      go(doc.items[doc.items.length - dup.length])
    } catch (e) {
      warn(errorText(e))
    }
  }
  const tools = { desk, list, target, current, go, warn }
  return (
    <Modal title="Lyrics & captions" subtitle="FORMA  /  VIDEO" width={1040} close={close} cls="sub-modal">
      <div className="sub-layout">
        <div className="sub-left">
          <div className="sub-head s-strip">
            {tracks.length ? (
              <>
                <select
                  aria-label="Caption track"
                  value={target?.id}
                  onChange={(e) => {
                    const a = onTrack(d, e.target.value)[0]
                    if (a) go(a)
                  }}
                >
                  {tracks.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} · {onTrack(d, l.id).length}
                    </option>
                  ))}
                </select>
                <IconButton
                  icon={target?.mute ? EyeOff : Eye}
                  label={target?.mute ? 'Show captions' : 'Hide captions'}
                  disabled={target?.locked}
                  run={() => desk.trackProp({ mute: !target?.mute }, target)}
                />
                <IconButton icon={Copy} label="Duplicate caption track" run={clone} />
              </>
            ) : (
              <span className="grow">No caption track yet</span>
            )}
            <div className="grow" />
            <IconButton icon={Undo2} label="Undo caption edit" disabled={!s.snapshot().undo} run={s.undo} />
            <IconButton icon={Redo2} label="Redo caption edit" disabled={!s.snapshot().redo} run={s.redo} />
          </div>
          <CaptionMonitor
            desk={desk}
            selected={current}
            list={list}
            pick={pick}
            resize={resize}
            zoom={zoom}
            scale={scale}
          />
          <div className="sub-foot s-strip">
            <button className="s-secondary" type="button" onClick={add}>
              <Plus size={15} />
              Add line
            </button>
            {list.length > 0 && (
              <Popup
                label="Export this track"
                className="s-secondary"
                commands={formats.map((format) => ({ name: 'Download ' + format, run: () => save(format) }))}
              >
                <Download size={14} />
                Export <ChevronDown size={12} />
              </Popup>
            )}
            <div className="grow" />
            <button className="s-action" type="button" onClick={close}>
              <Check size={14} />
              Done
            </button>
          </div>
        </div>
        <div className="sub-right">
          <Tabs label="Caption tools" value={page} options={pages} set={nav} />
          {page === 'Lines' && <Lines {...tools} pick={pick} resize={resize} />}
          <div className="sub-scroll" hidden={page !== 'Add text'}>
            <InputPanel {...tools} value={script} set={set} />
          </div>
          <div className="sub-scroll" hidden={page !== 'Speech'}>
            <SpeechPanel desk={desk} go={go} warn={warn} />
          </div>
          <div className="sub-scroll" hidden={page !== 'Timing'}>
            <TapPanel key={target?.id || 'no-track'} {...tools} open={page === 'Timing'} />
          </div>
          {page === 'Style' && (
            <div className="sub-scroll">
              <StylePanel {...tools} />
            </div>
          )}
          {error && <div role="alert">{error}</div>}
        </div>
      </div>
    </Modal>
  )
}
export default Captions
type ListProps = DeskProps & {
  current?: Item
  target?: Lane
  list: Item[]
  go: (i: Item) => void
  pick: (i: Item, go?: boolean) => void
  resize: (i: Item, a: number, b: number) => void
  warn: (v: string) => void
}
function Lines({ desk, list, current: c, pick, go, resize, warn, target }: ListProps) {
  const { s, d, player: p } = desk
  const [search, find] = useState(''),
    [sub, value] = useState(''),
    [offset, shift] = useState(0)
  const ref = useRef<HTMLTextAreaElement>(null)
  const filter = search.toLowerCase().trim()
  const view = list.filter((i) => i.text?.toLowerCase().includes(filter))
  const k = c ? list.indexOf(c) : -1
  const other = list[k + 1]
  const locked = !c || !unlocked(d, c)
  function join() {
    if (!c || !other || !unlocked(d, other)) return warn('Choose two unlocked lines.')
    try {
      const next = joinCaption(c, other)
      s.update(
        { items: d.items.filter((i) => i !== other).map((i) => (i === c ? next : i)) },
        'Join captions',
      )
      go(next)
    } catch (e) {
      warn(errorText(e))
    }
  }
  function split() {
    if (!c || d.items.length >= 3000) return warn('No space for a new line.')
    try {
      const rows = splitCaption(c, ref.current?.selectionStart || 0, p.time, d.fps)
      s.update({ items: d.items.flatMap((i) => (i === c ? rows : [i])) }, 'Split caption')
      go(rows[1])
    } catch (e) {
      warn(errorText(e))
    }
  }
  function remove() {
    if (!c) return
    s.update({ items: d.items.filter((i) => i !== c) }, 'Remove line')
    const next = other || list[k - 1]
    if (next) go(next)
  }
  function replace() {
    if (!filter) return
    const changes = view
      .filter((i) => unlocked(d, i))
      .map((i) => {
        const original = i.text || ''
        const text = original.replaceAll(
          new RegExp(search.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'gi'),
          () => sub,
        )
        return syncText(i, text)
      })
    if (changes.some((i) => !i.text.trim() || i.text.length > 4000))
      return warn('Keep 1–4,000 characters per line.')
    s.edit(replaceItems(d, changes), 'Replace lyric text')
    find('')
    value('')
    warn('')
  }
  function move() {
    try {
      const next = list.filter((i) => unlocked(d, i)).map((i) => retime(i, i.start + offset, end(i) + offset))
      if (!next.length) throw Error('Unlock the captions to move them.')
      s.edit(replaceItems(d, next), 'Shift captions')
      shift(0)
      warn('')
    } catch (e) {
      warn(errorText(e))
    }
  }
  if (!c) return <Help>Add your first line or use Add text to paste a transcript.</Help>
  const others = other && unlocked(d, other)
  return (
    <div className="sub-lines">
      <div className="sub-filter s-strip">
        <Search size={14} />
        <input
          aria-label="Find lyrics"
          placeholder="Find lyrics"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <span>{view.length} lines</span>
      </div>
      {filter && (
        <div className="s-strip">
          <input
            aria-label="Replace with"
            value={sub}
            onChange={(e) => value(e.target.value)}
            placeholder="Replace with…"
          />
          <button type="button" disabled={!view.length} className="s-chip" onClick={replace}>
            Replace all
          </button>
        </div>
      )}
      <LineList desk={desk} list={view} current={c} pick={pick} />
      <div className="sub-selected">
        <div className="s-strip">
          <small className="grow">
            {locked ? 'LOCKED' : 'LINE ' + (k + 1)} / {list.length}
          </small>
          <IconButton icon={Scissors} label="Split this line" disabled={locked} run={split}>
            Split
          </IconButton>
          <IconButton icon={Combine} label="Join next line" disabled={locked || !others} run={join}>
            Join
          </IconButton>
          <IconButton icon={Trash2} label="Remove this line" disabled={locked} run={remove} />
        </div>
        <textarea
          aria-label="Line text"
          maxLength={4000}
          disabled={locked}
          ref={ref}
          key={c.id}
          rows={2}
          value={c.text || ''}
          onChange={(e) =>
            s.patch(c.id, syncText(c, e.target.value), 'Change lyrics', 'caption-text-' + c.id)
          }
        />
        <div className="sub-edges">
          <Num
            label="Start"
            unit="s"
            min={0}
            max={Math.max(0, end(c) - 1 / d.fps)}
            step={0.001}
            value={c.start}
            set={(v) => resize(c, v, end(c))}
          />
          <Num
            label="End"
            unit="s"
            min={c.start + 1 / d.fps}
            max={86400}
            step={0.001}
            value={end(c)}
            set={(v) => resize(c, c.start, v)}
          />
          <button
            className="s-chip"
            type="button"
            disabled={locked}
            onClick={() => resize(c, p.time, end(c))}
          >
            Start here
          </button>
          <button
            className="s-chip"
            type="button"
            disabled={locked}
            onClick={() => resize(c, c.start, p.time)}
          >
            End here
          </button>
        </div>
        <div className="sub-shift s-strip">
          <MoveHorizontal size={15} />
          <Num label="Track offset" step={0.01} unit="s" value={offset} set={shift} />
          <button className="s-chip" type="button" onClick={move} disabled={!offset || target?.locked}>
            Shift lines
          </button>
        </div>
      </div>
    </div>
  )
}
function LineList({ desk, list, current, pick }: Pick<ListProps, 'desk' | 'list' | 'current' | 'pick'>) {
  const { t, running } = usePlayer(desk.player)
  const container = useRef<HTMLDivElement>(null)
  const now = list.find((c) => active(c, t))?.id
  const selected = running ? now : current?.id
  useEffect(() => {
    const el = container.current
    const row = el?.querySelector<HTMLElement>('[data-focus="true"]')
    if (!row || !el) return
    if (row.offsetTop < el.scrollTop || row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, row.offsetTop - 0.32 * el.clientHeight)
  }, [selected])
  return (
    <div className="sub-list" ref={container}>
      {list.map((row, n) => {
        const fast = (row.text?.length || 0) / row.duration > 22
        const overlap = (list[n + 1]?.start ?? 86400) < end(row) - 0.0001
        return (
          <button
            key={row.id}
            type="button"
            aria-pressed={current === row}
            title={overlap ? 'Overlaps the next line' : fast ? 'May be difficult to read in time' : row.text}
            data-focus={selected === row.id}
            data-live={now === row.id}
            onClick={() => pick(row)}
          >
            <small>{timecode(row.start, desk.d.fps)}</small>
            <span>{row.text || 'Empty line'}</span>
            {(overlap || fast) && <i aria-label={overlap ? 'Overlap' : 'Fast reading speed'} />}
          </button>
        )
      })}
    </div>
  )
}
