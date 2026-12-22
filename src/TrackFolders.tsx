import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder as FolderIcon,
  FolderMinus,
  Layers,
  Pencil,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { Folder, Track } from './model'
import { Btn, Menu, Meter, css, type S } from './ui'
import {
  folderView,
  mixTogether,
  moveFolder,
  moveTracks,
  placeAt,
  setFolder,
  trackRows,
  unpack,
} from './folders'
import { busKey } from './routing'
import { overlaps } from './visible'
import { beatAt, vol } from './utils'
import './folders.css'

/** Drag track headers up and down to reorder them, and into or out of folders. */
export function headerDrag(e: PointerEvent<HTMLElement>, s: S['s'], moving: Track | Folder) {
  if (e.button || e.pointerType === 'touch' || s.recording) return
  // Menus and panels opened from a header pass their clicks on to it.
  const from = e.target as Element
  if (from.closest('button,input,select,[role=dialog]') || !e.currentTarget.contains(from)) return
  const row = e.currentTarget.closest<HTMLElement>('.track')!,
    lines = row.closest<HTMLElement>('.lines:not(.scenes)')
  if (!lines) return
  const scroller = lines.parentElement!
  const folder = !('clips' in moving)
  const ids = !folder && s.marked.includes(moving.id) ? s.marked : [moving.id]
  const { clientY: y0 } = e
  let line: HTMLElement | undefined, target: { index: number; below: boolean } | undefined
  const move = (ev: globalThis.PointerEvent) => {
    if (!line) {
      if (Math.abs(ev.clientY - y0) < 6) return
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      line = document.createElement('div')
      line.className = 'track-drop'
      lines.append(line)
      row.classList.add('lifted')
    }
    const box = scroller.getBoundingClientRect()
    if (ev.clientY > box.bottom - 16) scroller.scrollTop += 12
    if (ev.clientY < box.top + 40) scroller.scrollTop -= 12
    const rows = [...lines.querySelectorAll<HTMLElement>(':scope > .track')]
    let index = rows.findIndex((el) => ev.clientY < el.getBoundingClientRect().bottom)
    if (index < 0) index = rows.length - 1
    const r = rows[index].getBoundingClientRect()
    const below = ev.clientY > r.top + r.height / 2
    target = { index, below }
    const into =
      !folder &&
      (rows[index].classList.contains('in-folder') || (below && rows[index].classList.contains('folder')))
    line.classList.toggle('into', into)
    line.style.top = (below ? r.bottom : r.top) - lines.getBoundingClientRect().top + 'px'
  }
  const finish = (ev: Event) => {
    window.removeEventListener('pointermove', move)
    for (const type of ends) window.removeEventListener(type, finish)
    line?.remove()
    row.classList.remove('lifted')
    if (!target || ev.type !== 'pointerup') return
    const to = target
    s.rework((p) => {
      const place = trackRows(p)[to.index]
      if (!place) return p
      return folder
        ? moveFolder(p, moving.id, place, to.below)
        : moveTracks(p, ids, placeAt(p, place, to.below))
    })
  }
  const ends = ['pointerup', 'pointercancel', 'blur']
  window.addEventListener('pointermove', move)
  for (const type of ends) window.addEventListener(type, finish)
}

/** What is inside, as one thin line of clips per track. Only the part near the
 * window is drawn, so it stays sharp and cheap at any zoom. */
function Overview({ tracks, total, from, to }: { tracks: Track[]; total: number; from: number; to: number }) {
  const a = from * total,
    span = Math.max(1e-9, (to - from) * total)
  const paths = useMemo(
    () =>
      tracks.map((t) => {
        let d = ''
        for (const c of t.clips) {
          if (!overlaps(c.start, c.duration, a, a + span)) continue
          const x = Math.max(0, ((c.start - a) / span) * 1000),
            end = Math.min(1000, ((c.start + c.duration - a) / span) * 1000)
          d +=
            'M' + x.toFixed(2) + ' 0H' + Math.max(x + 0.4, end - 0.6).toFixed(2) + 'V1H' + x.toFixed(2) + 'z'
        }
        return d
      }),
    [tracks, a, span],
  )
  const height = 1 / tracks.length
  return (
    <svg
      className="folder-overview"
      viewBox="0 0 1000 1"
      preserveAspectRatio="none"
      style={{ left: from * 100 + '%', width: (to - from) * 100 + '%' }}
      aria-hidden
    >
      {paths.map(
        (d, i) =>
          d && (
            <path
              key={tracks[i].id}
              d={d}
              fill={tracks[i].color}
              transform={'translate(0 ' + (i + 0.1) * height + ') scale(1 ' + 0.8 * height + ')'}
            />
          ),
      )}
    </svg>
  )
}

type Props = S & {
  f: Folder
  tracks: Track[]
  total: number
  near: boolean
  from: number
  to: number
}
export function FolderRow({ s, f, tracks, total, near, from, to }: Props) {
  const view = folderView(s.project, f)
  const [renaming, rename] = useState(false)
  const cancelled = useRef(false)
  const channel = f.bus && busKey(f.bus)
  const current =
    (!!f.closed && tracks.includes(s.track) && !s.mixTarget) || (!!channel && s.mixTarget === channel)
  const set = (v: Partial<Folder>, group?: string) => s.rework((p) => setFolder(p, f.id, v), group)
  const toggle = () => s.toggleFolder(f)
  useEffect(() => {
    if (renaming) cancelled.current = false
  }, [renaming])
  return (
    <div
      className={
        'track folder ' +
        (f.closed ? 'closed ' : '') +
        (current ? 'current ' : '') +
        (view.mute ? 'quiet' : '')
      }
      style={css({ '--color': f.color })}
      data-folder={f.id}
    >
      <div
        className="track-head"
        onPointerDown={(e) => headerDrag(e, s, f)}
        onClick={() => channel && s.targetMix(channel)}
      >
        <button
          className="folder-toggle"
          aria-label={(f.closed ? 'Open ' : 'Close ') + view.name}
          aria-expanded={!f.closed}
          data-hint={f.closed ? 'Open folder' : 'Close folder'}
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
        >
          {f.closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          {f.bus ? <Layers size={17} /> : <FolderIcon size={17} />}
        </button>
        <div className="track-content">
          <div className="track-name">
            {renaming ? (
              <input
                className="track-rename"
                aria-label={'Name of ' + view.name}
                autoFocus
                defaultValue={view.name}
                maxLength={48}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') cancelled.current = true
                  if (e.key === 'Escape' || (e.key === 'Enter' && !e.nativeEvent.isComposing))
                    e.currentTarget.blur()
                }}
                onBlur={(e) => {
                  const name = e.target.value.trim()
                  if (!cancelled.current && name && name !== view.name) set({ name })
                  rename(false)
                }}
              />
            ) : (
              <strong title={view.name + ' · Double-click to rename'} onDoubleClick={() => rename(true)}>
                {view.name}
              </strong>
            )}
            <small className="folder-count">{tracks.length}</small>
            <Menu label={view.name + ' folder options'} button={<Ellipsis size={16} />}>
              <button onClick={toggle}>
                {f.closed ? <ChevronDown /> : <ChevronRight />}
                {f.closed ? 'Open folder' : 'Close folder'}
              </button>
              <button onClick={() => rename(true)}>
                <Pencil />
                Rename
              </button>
              <hr />
              {f.bus && (
                <button
                  onClick={() => {
                    s.targetMix(channel as string)
                    s.openPanel('Effects')
                  }}
                >
                  <SlidersHorizontal />
                  Effects for the whole folder
                </button>
              )}
              <button onClick={() => s.rework((p) => mixTogether(p, f.id, !f.bus))}>
                <Layers />
                {f.bus ? 'Stop mixing together' : 'Mix together'}
                {!f.bus && <small>Share effects</small>}
              </button>
              <hr />
              <button onClick={() => s.rework((p) => unpack(p, f.id))}>
                <FolderMinus />
                Remove folder, keep tracks
              </button>
              <button onClick={() => s.removeTracks(tracks.map((t) => t.id))}>
                <Trash2 />
                Delete folder and tracks
              </button>
            </Menu>
          </div>
          <div className="track-controls">
            <div className="switches">
              <Btn label={'Mute ' + view.name} active={view.mute} onClick={() => set({ mute: !view.mute })}>
                M
              </Btn>
              <Btn label={'Solo ' + view.name} active={view.solo} onClick={() => set({ solo: !view.solo })}>
                S
              </Btn>
            </div>
            <input
              aria-label={view.name + ' volume'}
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={view.volume}
              style={css({ '--value': view.volume * 100 + '%' })}
              title={vol(view.volume) + ' · Double-click to reset'}
              onDoubleClick={() => set({ volume: 1 })}
              onChange={(e) => set({ volume: Number(e.target.value) }, f.id + 'volume')}
            />
          </div>
        </div>
        {channel && <Meter id={channel} />}
      </div>
      <div
        className="folder-lane"
        title={f.closed ? 'Double-click to open' : 'Double-click to close'}
        onPointerDown={(e) => {
          if (!e.button) s.seek(beatAt(e, e.currentTarget, total, s.snap))
        }}
        onDoubleClick={toggle}
      >
        {near && <Overview tracks={tracks} total={total} from={from} to={to} />}
      </div>
    </div>
  )
}
