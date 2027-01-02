import { dropped } from './dropped'
import { points } from './automation'
import { chordName, songChords, chordEnd } from './chords'
import {
  lazy,
  memo,
  Suspense,
  useId,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  type PointerEvent,
} from 'react'
import {
  Piano,
  Repeat2,
  LayoutGrid,
  Rows3,
  Flag,
  Folder,
  FolderInput,
  FolderOutput,
  AudioLines,
  MousePointer2,
  Paintbrush,
  Play,
  Pencil,
  Scissors,
  Eraser,
  Waypoints,
  Plus,
  Minus,
  Magnet,
  ChevronDown,
  Ellipsis,
  ArrowUpFromLine,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Settings2,
  VolumeX,
  Snowflake,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { clamp, uid, endBeat, type Track, type Clip, type Note } from './model'
import { type S, Btn, Menu, instrumentIcon, css, Meter } from './ui'
import { type Tool, useBeat, useRecordingExtent } from './studio'
import { LiveGrid, SceneControls } from './LiveGrid'
import { dropSound } from './soundDrag'
import './scenes.css'
import {
  ArrangeMenu,
  ArrangementContext,
  Automation,
  marquee,
  moveSelection,
  placements,
} from './ArrangeTools'
import { focusRegion, placeOf, regionKeys } from './regionFocus'
import { keyOf } from './regions'
import { MapStrip, BarGrid } from './BarGrid'
import { meter } from './conductor'
import { Undo } from './Header'
import { drag, beatAt, vol } from './utils'
import { loopCore, loopTo, passLength, passLimit, resizePass, moveStart } from './regionLoops'
import { sourceExtent, type Extent } from './sourceExtent'
import { live } from './view'
import { onFinger, usePinch } from './touch'
import { soloAlone, swipeSwitches } from './gestures'
import { nearby, nearbyRows, overlaps, useDrawn } from './visible'
import { FolderRow, headerDrag } from './TrackFolders'
import { mixFolders } from './folderMix'
import { folderView, moveTracks, trackRows } from './folders'
import { CloseGrid, CloseRuler, closeScale, CloseUp } from './CloseUp'
import { deepestZoom, fineSnap } from './zoom'
import { timing } from './conductor'
import './closeUp.css'

const tools: [Tool, LucideIcon, string, string][] = [
  ['Select', MousePointer2, 'Move and choose clips', 'select'],
  ['Draw', Pencil, 'Add a clip', 'draw'],
  ['Paint', Paintbrush, 'Repeat a clip', 'paint'],
  ['Split', Scissors, 'Cut a clip in two', 'scissors'],
  ['Erase', Eraser, 'Delete a clip', 'erase'],
  ['Mute', VolumeX, 'Silence a clip', 'muteTool'],
  ['Play', Play, 'Play from a point', 'playTool'],
]
function ToolMenu({ s }: S) {
  // Automation has its own button, and leaves the pointer tool as it was.
  const [current, Icon] = tools.find(([tool]) => tool === s.tool) ?? tools[0]
  return (
    <Menu
      label="Tool"
      cls={'tool-menu' + (s.tool === 'Select' || s.tool === 'Automate' ? '' : ' enabled')}
      button={
        <>
          <Icon size={15} />
          <span>{current}</span>
          <ChevronDown size={12} />
        </>
      }
    >
      {tools.map(([tool, Icon, text, command]) => (
        <button
          key={tool}
          aria-label={tool}
          className={s.tool === tool ? 'picked' : ''}
          onClick={() => s.setTool(tool)}
        >
          <Icon />
          {tool}
          <small>{text}</small>
          {s.keyFor(command) && <kbd>{s.keyFor(command)}</kbd>}
        </button>
      ))}
    </Menu>
  )
}
function Toolbar({ s }: S) {
  return (
    <div className="toolbar">
      <div className="tracks-title">
        <strong>{s.grid ? 'Live grid' : 'Tracks'}</strong>
        {s.grid && (
          <Btn
            cls="live-trigger"
            icon={Rows3}
            size={15}
            active
            label="Show arrangement"
            onClick={() => s.setGrid(false)}
          />
        )}
        <Menu label="More track tools" cls="btn track-more" button={<Ellipsis size={17} />}>
          <button onClick={() => s.setGrid(!s.grid)}>
            {s.grid ? <Rows3 /> : <LayoutGrid />}
            {s.grid ? 'Show arrangement' : 'Live grid'}
          </button>
          <button onClick={() => s.show('players')}>
            <UsersRound />
            Session players
          </button>
          <button onClick={() => s.folderTracks()}>
            <Folder />
            New folder {s.keyFor('folder') && <kbd>{s.keyFor('folder')}</kbd>}
          </button>
          <button onClick={() => s.pickFile()}>
            <ArrowUpFromLine />
            Import files…
          </button>
        </Menu>
        <Btn label="Add track" onClick={() => s.show('add')} icon={Plus} cls="plus" size={16}>
          <span>Add</span>
        </Btn>
      </div>
      {s.grid ? (
        <SceneControls s={s} />
      ) : (
        <div className="tools">
          <Undo s={s} />
          <i />
          <ToolMenu s={s} />
          <Btn
            label="Automation"
            icon={Waypoints}
            size={16}
            active={s.tool === 'Automate'}
            onClick={() => s.setTool(s.tool === 'Automate' ? 'Select' : 'Automate')}
          >
            <span className="lbl">Automation</span>
          </Btn>
          <ArrangeMenu s={s} />
          <Btn label="Add marker" icon={Flag} size={15} onClick={() => s.marker()}>
            <span className="lbl">Marker</span>
          </Btn>
          <div className="grow" />
          <Menu
            cls="snap"
            label="Snap to grid"
            align="right"
            button={
              <>
                <Magnet size={15} />
                <span>
                  <span className="lbl">Snap </span>
                  {s.snap === 0.01 ? 'Off' : '1/' + 4 / s.snap}
                </span>
                <ChevronDown size={13} />
              </>
            }
          >
            <label>Snap to grid</label>
            {[4, 2, 1, 0.5, 0.25, 0.125, 0.01].map((n) => (
              <button key={n} className={s.snap === n ? 'picked' : ''} onClick={() => s.setSnap(n)}>
                {n === 0.01 ? 'Off' : '1/' + 4 / n + ' note'}
              </button>
            ))}
          </Menu>
          <i />
          <div className="zoom">
            <Btn label="Zoom out" icon={Minus} size={15} onClick={() => s.setZoom((z) => z / 1.5)} />
            <input
              type="range"
              aria-label="Timeline zoom"
              min={1}
              max={1 + Math.log2(Math.max(s.zoom, s.zoomLimit.current))}
              step={0.05}
              // Each step to the right doubles the size, from the whole song to single waves.
              value={1 + Math.log2(s.zoom)}
              aria-valuetext={Math.round(s.zoom * 10) / 10 + ' times'}
              onChange={(e) => s.setZoom(2 ** (Number(e.target.value) - 1))}
              onDoubleClick={() => s.setZoom(1)}
            />
            <Btn label="Zoom in" icon={Plus} size={15} onClick={() => s.setZoom((z) => z * 1.5)} />
          </div>
        </div>
      )}
    </div>
  )
}

function ChordStrip({ s, total }: S & { total: number }) {
  const p = s.project
  const strip = useRef<HTMLDivElement>(null)
  const [width, measure] = useState(0)
  useEffect(() => {
    const see = new ResizeObserver(([e]) => measure(e.contentRect.width))
    see.observe(strip.current!)
    return () => see.disconnect()
  }, [])
  const chords = songChords(p).map((c) => ({ ...c, label: chordName(c, p.key) }))
  // Name a chord only where its whole name fits before the next name begins.
  let free = -1
  const named = new Set<string>()
  const at = (beat: number) => (beat / total) * width
  for (const c of width ? chords : []) {
    if (at(c.beat) < free) continue
    named.add(c.id)
    free = at(c.beat) + c.label.length * 6 + 3
  }
  const shares = chords.some((c) => at(c.duration) < c.label.length * 7 + 10)
  return (
    <div className="marker-row chord-strip">
      <button className="marker-title" aria-label="Edit chord track" onClick={() => s.show('harmony')}>
        <Piano size={12} /> CHORDS <Plus size={12} />
      </button>
      <div ref={strip}>
        {chords.map((c) => (
          <button
            className={'marker' + (shares ? ' shares' : '') + (width && !named.has(c.id) ? ' under' : '')}
            key={c.id}
            title={c.label + ' · Click to edit'}
            aria-label={c.label}
            onClick={() => {
              s.seek(c.beat)
              s.show('harmony')
            }}
            style={css({
              '--tone': '#b1a7ff',
              left: (100 * c.beat) / total + '%',
              width: (100 * c.duration) / total + '%',
            })}
          >
            {(!width || named.has(c.id)) && c.label}
          </button>
        ))}
      </div>
    </div>
  )
}
function Markers({ s, total }: S & { total: number }) {
  const list = [...(s.project.markers || [])].sort((a, b) => a.beat - b.beat)
  return (
    <div className="marker-row">
      <button className="marker-title" onClick={() => s.marker()}>
        <Flag size={12} />
        MARKERS <Plus size={12} />
      </button>
      <div>
        {list.map((m, i) => (
          <button
            className="marker"
            key={m.id}
            onClick={(e) => {
              if (e.shiftKey) {
                const end = list[i + 1]?.beat ?? total
                if (end > m.beat) {
                  s.patch({ loopStart: m.beat, loopEnd: end })
                  s.setLoop(true)
                }
              }
              s.seek(m.beat)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              s.marker(m.id)
            }}
            onDoubleClick={() => s.marker(m.id)}
            title={m.name + ' · Shift-click to loop this section · Double-click to edit'}
            style={css({
              '--tone': m.color,
              left: (100 * m.beat) / total + '%',
              width: (100 * ((list[i + 1]?.beat ?? total) - m.beat)) / total + '%',
            })}
          >
            {m.name}
          </button>
        ))}
      </div>
    </div>
  )
}
function wavePath(peaks: number[], reverse?: boolean) {
  const values = reverse ? [...peaks].reverse() : peaks
  const count = Math.min(3000, values.length)
  let path = ''
  for (let i = 0; i < count; i++) {
    const step = values.length / count
    let n = 0
    for (let j = Math.floor(i * step); j < (i + 1) * step; j++) n = Math.max(n, values[j] || 0)
    const amp = Math.round(Math.pow(n, 0.72) * 49) + 0.7
    path += 'M' + ((i * 1000) / count).toFixed(2) + ' ' + (50 - amp) + 'v' + amp * 2
  }
  return path
}
export function Waveform({ peaks, reverse }: { peaks: number[]; reverse?: boolean }) {
  const d = useMemo(() => wavePath(peaks, reverse), [peaks, reverse])
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="waveform">
      <path d={d} stroke="currentColor" strokeWidth={1050 / Math.min(3000, peaks.length || 1)} />
    </svg>
  )
}
// Later passes share one path, so a long loop stays as cheap as one region.
const Passes = memo(({ c }: { c: Clip }) => {
  const id = useId()
  const pass = passLength(c)
  const d = useMemo(() => {
    if (c.audio) return wavePath(c.peaks || [], c.reverse)
    const pitches = c.notes.map((n) => n.pitch)
    const min = pitches.reduce((a, b) => Math.min(a, b), 127),
      range = Math.max(6, pitches.reduce((a, b) => Math.max(a, b), 0) - min)
    return c.notes
      .slice(0, 1000)
      .filter((n) => n.start < pass)
      .map((n) => {
        const width = Math.max(4, (Math.min(n.duration, pass - n.start) / pass) * 1000)
        const top = 95 - ((n.pitch - min) / range) * 88
        return 'M' + ((n.start / pass) * 1000).toFixed(1) + ' ' + top.toFixed(1) + 'h' + width.toFixed(1)
      })
      .join('')
  }, [c.audio, c.peaks, c.reverse, c.notes, pass])
  const count = Math.ceil(c.duration / pass - 1e-6)
  return (
    <div className="region-loops" style={{ left: (pass / c.duration) * 100 + '%' }}>
      <svg
        viewBox={'0 0 ' + 1000 * (c.duration / pass - 1) + ' 100'}
        preserveAspectRatio="none"
        className={c.audio ? 'waveform' : 'pattern'}
      >
        <defs>
          <path
            id={id}
            d={d}
            stroke="currentColor"
            strokeWidth={c.audio ? 1050 / Math.min(3000, c.peaks?.length || 1) : 9}
          />
        </defs>
        {Array.from({ length: count - 1 }, (_, i) => (
          <use key={i} href={'#' + id} x={i * 1000} />
        ))}
      </svg>
      {Array.from({ length: count - 1 }, (_, i) => (
        <i key={i} style={{ left: (100 * i) / (c.duration / pass - 1) + '%' }} />
      ))}
    </div>
  )
})
// One shape for all notes. A song can show tens of thousands of them, and an
// element for each made every repaint of the timeline slow.
export const Pattern = memo(({ notes, duration }: { notes: Note[]; duration: number }) => {
  const [bars, starts] = useMemo(() => {
    const low = notes.reduce((n, x) => Math.min(n, x.pitch), 127)
    const range = Math.max(6, notes.reduce((n, x) => Math.max(n, x.pitch), 0) - low)
    let bars = '',
      starts = ''
    for (const n of notes.slice(0, 1000)) {
      const y = 95 - ((n.pitch - low) / range) * 88
      const at = 'M' + ((n.start / duration) * 1000).toFixed(1) + ' ' + y.toFixed(1) + 'h'
      bars += at + ((n.duration / duration) * 1000).toFixed(1)
      starts += at + '0'
    }
    return [bars, starts]
  }, [notes, duration])
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="pattern">
      <path d={bars} />
      {/* Keeps short notes visible however far the song is zoomed out. */}
      <path d={starts} strokeLinecap="square" />
    </svg>
  )
})

// A take is short and grows one released note at a time.
function TakeNotes({ notes, duration }: { notes: Note[]; duration: number }) {
  const min = Math.min(...notes.map((n) => n.pitch)),
    range = Math.max(6, Math.max(...notes.map((n) => n.pitch)) - min)
  return (
    <div className="pattern">
      {notes.slice(0, 1000).map((n) => (
        <b
          key={n.id}
          style={{
            left: (n.start / duration) * 100 + '%',
            width: (n.duration / duration) * 100 + '%',
            bottom: ((n.pitch - min) / range) * 88 + '%',
          }}
        />
      ))}
    </div>
  )
}

export function TrackSwitches({ s, t }: { t: Track } & S) {
  return (
    <div className="switches" data-switches={t.id} onPointerDown={(e) => swipeSwitches(e, s, t)}>
      <Btn
        label={'Mute ' + t.name}
        active={t.mute}
        toggles="mute"
        onClick={() => s.modTrack(t, { mute: !t.mute })}
      >
        M
      </Btn>
      <Btn
        label={'Solo ' + t.name}
        active={t.solo}
        toggles="solo"
        onClick={(e) => (e.altKey ? soloAlone(s, t) : s.modTrack(t, { solo: !t.solo }))}
      >
        S
      </Btn>
      <Btn
        cls="arm"
        label={'Arm ' + t.name + ' for recording'}
        active={s.arm === t.id}
        onClick={() => s.setArm(s.arm === t.id ? '' : t.id)}
      >
        <span />
      </Btn>
    </div>
  )
}
function TrackName({ s, t }: { t: Track } & S) {
  const cancelled = useRef(false)
  return (
    <input
      className="track-rename"
      aria-label={'Name of ' + t.name}
      autoFocus
      defaultValue={t.name}
      maxLength={48}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') cancelled.current = true
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.nativeEvent.isComposing)) e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const name = e.target.value.trim()
        if (!cancelled.current && name && name !== t.name) s.modTrack(t, { name })
        s.setRenaming('')
      }}
    />
  )
}
const QuickStrip = lazy(() => import('./FxRack').then((m) => ({ default: m.QuickStrip })))
export function TrackHeader({
  s,
  t,
  i,
  count = s.project.tracks.length,
}: S & { t: Track; i: number; count?: number }) {
  const Icon = instrumentIcon(t)
  const [inspecting, inspect] = useState(false)
  function focus() {
    if (t.id !== s.track.id || (s.recording && t.id !== s.arm)) s.choose(t, t.clips[0])
    else s.targetMix('')
  }
  return (
    <div
      className={'track-head' + (s.marked.includes(t.id) ? ' marked' : '')}
      id={'t-' + t.id}
      onPointerDown={(e) => headerDrag(e, s, t)}
      onClick={(e) => {
        // Shift picks everything up to here and Command adds one, as in Logic.
        if ((e.shiftKey || e.metaKey || e.ctrlKey) && !(e.target as Element).closest('button,input')) {
          if (!s.recording) s.markTrack(t, e.shiftKey)
          return
        }
        // Its own buttons and menu act on the marked tracks, so they stay marked.
        const control = (e.target as Element).closest('button,input') && s.marked.includes(t.id)
        if (s.marked.length && !control) s.clearMarks()
        if (t.id !== s.track.id || (s.recording && t.id !== s.arm)) s.choose(t, t.clips[0])
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        s.choose(t)
        s.show('track')
      }}
    >
      <div className="track-no">{String(i + 1).padStart(2, '0')}</div>
      <button
        className="track-icon strip-source"
        aria-label={'Open instrument for ' + t.name}
        title={t.kitName || 'Open instrument or audio settings'}
        onClick={() => {
          focus()
          s.openPanel(
            t.instrument === 'drums'
              ? 'Pads'
              : t.instrument === 'audio'
                ? 'Audio'
                : t.sampler
                  ? 'Sampler'
                  : 'Instrument',
          )
        }}
      >
        <Icon size={19} />
      </button>
      <div className="track-content">
        <div className="track-name">
          {s.renaming === t.id ? (
            <TrackName s={s} t={t} />
          ) : (
            <strong
              role="button"
              tabIndex={0}
              aria-label={'Track ' + (i + 1) + ', ' + t.name}
              aria-pressed={s.track.id === t.id}
              aria-description="Enter selects, F2 renames, arrows change track, Right goes to its clips"
              title={t.name + ' · Double-click to rename'}
              onDoubleClick={() => s.setRenaming(t.id)}
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
                if (e.key === 'Enter') focus()
                else if (e.key === 'F2') s.setRenaming(t.id)
                else if (e.key === 'ArrowRight' && t.clips[0]) {
                  const first = t.clips.reduce((a, b) => (b.start < a.start ? b : a))
                  s.choose(t, first)
                  focusRegion(t, first)
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  const names = Array.from(document.querySelectorAll<HTMLElement>('.track-name > strong'))
                  names[names.indexOf(e.currentTarget) + (e.key === 'ArrowUp' ? -1 : 1)]?.focus()
                } else return
                e.preventDefault()
              }}
            >
              {t.name}
            </strong>
          )}
          {t.frozen && (
            <button
              className="track-frozen"
              data-busy={s.freezing === t.id}
              aria-label={'Unfreeze ' + t.name}
              title={
                s.freezing === t.id
                  ? 'Freezing. The track plays live until its recording is ready.'
                  : 'Frozen. Plays from a recording to save power. Click to unfreeze.'
              }
              onClick={() => s.freeze(t)}
            >
              <Snowflake size={13} />
            </button>
          )}
          <button
            className="strip-trigger"
            data-used={!!t.fx?.length}
            title="Audio FX · Channel strip"
            aria-label={'Audio FX for ' + t.name}
            aria-expanded={inspecting}
            onClick={() => {
              focus()
              inspect(!inspecting)
            }}
          >
            FX{t.fx?.length ? ' ' + t.fx.length : ''}
          </button>
          {inspecting && s.track.id === t.id && (
            <Suspense fallback={null}>
              <QuickStrip s={s} close={() => inspect(false)} />
            </Suspense>
          )}
          <Menu label={t.name + ' options'} button={<Ellipsis size={16} />}>
            <button
              onClick={() => {
                s.choose(t)
                s.show('track')
              }}
            >
              <Settings2 />
              Track settings
            </button>
            <button disabled={i === 0 && !t.folder} onClick={() => s.moveTrack(t, -1)}>
              <ArrowUp />
              Move up
            </button>
            <button disabled={i === count - 1 && !t.folder} onClick={() => s.moveTrack(t, 1)}>
              <ArrowDown />
              Move down
            </button>
            <button onClick={() => s.folderTracks(false, s.marked.includes(t.id) ? s.marked : [t.id])}>
              <Folder />
              {s.marked.includes(t.id)
                ? 'Put ' + s.marked.length + ' tracks in a folder'
                : 'Put in a new folder'}
            </button>
            {s.project.folders
              ?.filter((f) => f.id !== t.folder)
              .map((f) => (
                <button
                  key={f.id}
                  onClick={() =>
                    s.rework((p) => {
                      const last = p.tracks.findLastIndex((x) => x.folder === f.id)
                      const ids = s.marked.includes(t.id) ? s.marked : [t.id]
                      return moveTracks(p, ids, { before: p.tracks[last + 1]?.id, folder: f.id })
                    })
                  }
                >
                  <FolderInput />
                  Move to {folderView(s.project, f).name}
                </button>
              ))}
            {t.folder && (
              <button
                onClick={() =>
                  s.rework((p) => {
                    const last = p.tracks.findLastIndex((x) => x.folder === t.folder)
                    return moveTracks(p, [t.id], { before: p.tracks[last + 1]?.id })
                  })
                }
              >
                <FolderOutput />
                Take out of folder
              </button>
            )}
            <button disabled={!t.clips.length} onClick={() => s.bounce(t)}>
              <AudioLines /> Bounce to audio
            </button>
            <button disabled={!t.clips.length && !t.frozen} onClick={() => s.freeze(t)}>
              <Snowflake /> {t.frozen ? 'Unfreeze track' : 'Freeze track'}
            </button>
            <button onClick={() => s.duplicateTrack(t)}>
              <Copy />
              Duplicate track
            </button>
            <button onClick={() => s.removeTrack(t)}>
              <Trash2 />
              Delete track
            </button>
          </Menu>
        </div>
        <div className="track-controls">
          <TrackSwitches s={s} t={t} />
          <input
            aria-label={t.name + ' volume'}
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={t.volume}
            style={css({ '--value': t.volume * 100 + '%' })}
            title={vol(t.volume) + ' · Double-click or Alt-click to reset'}
            onPointerDown={(e) => {
              if (!e.altKey) return
              e.preventDefault()
              s.modTrack(t, { volume: 0.76 })
            }}
            onDoubleClick={() => s.modTrack(t, { volume: 0.76 })}
            onChange={(e) => s.modTrack(t, { volume: Number(e.target.value) }, t.id + 'volume')}
          />
        </div>
      </div>
      <Meter id={t.id} />
    </div>
  )
}
type RegionProps = S & {
  t: Track
  c: Clip
  total: number
  level: { row: number; rows: number }
  selected: boolean
  /** The one clip of its track that Tab stops at. Arrows reach the others. */
  stop: boolean
  /** Far zoomed in, the beats of the song that get drawn. */
  from?: number
  to?: number
}
const Region = live(function Region({ s, t, c, total, level, selected, stop, from, to }: RegionProps) {
  const key = keyOf(t.id, c.id)
  const close = from !== undefined && to !== undefined
  const first = close ? from : c.start,
    last = close ? to : c.start + c.duration
  const atStart = first <= c.start,
    atEnd = last >= c.start + c.duration
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return
    e.stopPropagation()
    // A finger picks a clip first. Until then it scrolls the song.
    if ((!selected || s.tool !== 'Select' || s.multi) && onFinger(e, press)) return
    press(e)
  }
  const press = (e: PointerEvent<HTMLDivElement>) => {
    const parent = e.currentTarget.parentElement!,
      width = parent.clientWidth
    if (s.tool === 'Mute') {
      s.modClip(t, c, { muted: !c.muted })
      return
    }
    if (s.tool === 'Play') {
      s.playAt(beatAt(e, parent, total, s.snap))
      return
    }
    if (s.tool === 'Paint') {
      s.choose(t, c)
      return
    }
    if (s.tool === 'Erase') {
      s.remove(t, c)
      return
    }
    if (s.tool === 'Select' && (s.multi || e.shiftKey || e.ctrlKey || e.metaKey)) {
      s.toggleRegion(t, c)
      return
    }
    if (!selected || s.tool !== 'Select' || (s.recording && t.id !== s.arm)) s.choose(t, c)
    if (s.tool === 'Split') {
      s.split(t, c, beatAt(e, parent, total, s.snap))
      return
    }
    if (s.tool === 'Draw') {
      s.openPanel(c.audio ? 'Audio' : 'Piano Roll')
      return
    }
    const trim = (e.target as HTMLElement).closest<HTMLElement>('[data-trim]')?.dataset.trim
    if (!trim) {
      moveSelection(e, s, t, c, total, selected)
      return
    }
    const id = uid()
    const snap = fineSnap(s.snap, total, width)
    const { bpm } = s.project
    const pass = passLength(c),
      end = c.start + c.duration
    const min = Math.min(0.0625, snap, pass)
    // Loops stop where the next region on this track starts, as in Logic.
    const wall = Math.min(
      32768,
      ...t.clips.filter((x) => x.id !== c.id && x.start >= end - 1e-6).map((x) => x.start),
    )
    // Sound that an earlier trim hid can be pulled back out.
    let extent: Extent | undefined
    if (trim !== 'loop' && c.audio)
      sourceExtent(s.project, c)
        .then((v) => (extent = v))
        .catch(() => s.tell('Could not read this recording to make it longer.'))
    let last = 0,
      stuck = false
    drag(
      e,
      (x, _, e) => {
        const grid = e.shiftKey ? fineSnap(0.01, total, width) : snap
        const d = Math.round((x * total) / width / grid) * grid
        const wanted = pass + d
        const limit = c.audio ? pass + (extent?.room ?? 0) : 32768 - c.start
        const lead = c.audio ? Math.min(c.start, extent?.lead ?? 0) : c.start
        stuck =
          !!extent &&
          (trim === 'right' ? wanted > limit + 0.01 : trim === 'left' && lead < c.start && d < -lead - 0.01)
        const value =
          trim === 'left'
            ? clamp(d, -lead, pass - min)
            : trim === 'loop'
              ? clamp(
                  c.duration + d,
                  pass,
                  Math.max(c.duration, Math.min(wall - c.start, pass * passLimit(c))),
                )
              : clamp(wanted, min, limit)
        if (value === last) return
        last = value
        const patch =
          trim === 'left'
            ? moveStart(c, value, bpm, value < 0 ? extent?.growStart(-value) : undefined)
            : trim === 'loop'
              ? loopTo(c, value)
              : {
                  ...resizePass(c, value, bpm),
                  ...(extent && value > pass ? extent.grow(value) : {}),
                }
        s.modClip(t, c, patch, id)
      },
      () => {
        if (stuck)
          s.tell(
            trim === 'left'
              ? 'That is the start of this recording.'
              : 'That is all of this recording. Drag the top corner to loop it.',
          )
      },
    )
  }
  return (
    <div
      data-region={key}
      aria-label={t.name + ' · ' + c.name}
      role="button"
      tabIndex={stop ? 0 : -1}
      aria-pressed={selected}
      aria-roledescription="clip"
      aria-description={placeOf(s.project, c) + (c.muted ? '. Muted' : '')}
      onKeyDown={(e) => {
        regionKeys(e, s, t, c)
        if (e.key === 'Enter') {
          e.preventDefault()
          if (e.shiftKey || s.multi) s.toggleRegion(t, c)
          else {
            s.choose(t, c)
            s.openPanel(c.audio ? 'Audio' : c.player ? 'Player' : 'Piano Roll')
          }
        }
      }}
      className={
        'region ' +
        (level.rows > 1 ? 'stacked ' : '') +
        (close ? 'cut ' + (atStart ? '' : 'cut-start ') + (atEnd ? '' : 'cut-end ') : '') +
        (selected ? 'chosen ' : '') +
        (c.muted ? 'muted' : '')
      }
      style={{
        left: (first / total) * 100 + '%',
        width: ((last - first) / total) * 100 + '%',
        ...(level.rows > 1
          ? {
              top: 'calc(' + (level.row * 100) / level.rows + '% + 1px)',
              height: 'calc(' + 100 / level.rows + '% - 2px)',
            }
          : {}),
      }}
      title={c.name + ' · Shift-click to select several · Alt-drag to copy · Right-click for options'}
      onPointerDown={onDown}
      onContextMenu={(e) => {
        e.preventDefault()
        s.choose(t, c)
        s.show('clip')
      }}
      onDoubleClick={() => {
        s.choose(t, c)
        s.openPanel(c.audio ? 'Audio' : c.player ? 'Player' : 'Piano Roll')
      }}
    >
      <div className="region-inner">
        <div className="region-name">
          {c.muted && <VolumeX size={11} />}
          {c.player && <UserRound size={11} aria-label="Session player" />}
          {c.name}
        </div>
        {close ? (
          <CloseUp s={s} c={c} from={first - c.start} to={last - c.start} />
        ) : (
          <div
            className="region-pass"
            style={c.loop ? { width: (c.loop / c.duration) * 100 + '%' } : undefined}
          >
            {c.audio ? (
              <Waveform peaks={c.peaks || []} reverse={c.reverse} />
            ) : (
              <Pattern notes={loopCore(c).notes} duration={passLength(c)} />
            )}
          </div>
        )}
        {c.loop && !close && <Passes c={c} />}
        {atStart && <div className="trim" data-trim="left" title="Drag to move the start" />}
        {(c.loop ? c.start + c.loop > first && c.start + c.loop <= last : atEnd) && (
          <div
            className="trim right"
            data-trim="right"
            title="Drag to make longer or shorter"
            style={c.loop ? { right: ((last - c.start - c.loop) / (last - first)) * 100 + '%' } : undefined}
          />
        )}
        {atEnd && (
          <div className="trim loop" data-trim="loop" title="Drag to loop">
            <Repeat2 size={11} />
          </div>
        )}
      </div>
    </div>
  )
})

// Only the background follows the clock. Notes use a fixed beat scale.
function TakeBackground({ from, span }: { from: number; span: number }) {
  const beat = useBeat()
  return <div className="take-background" style={{ width: clamp((beat - from) / span, 0, 1) * 100 + '%' }} />
}

function Playhead({ s, total }: S & { total: number }) {
  const pos = useBeat(),
    el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!s.playing || !el.current || (s.zoom === 1 && window.innerWidth > 600)) return
    const parent = el.current.closest('.arrange-scroll')!
    const x = el.current.getBoundingClientRect().x,
      edge = parent.getBoundingClientRect()
    if (x > edge.right - 5 || x < edge.x + parent.querySelector('.track-head')!.clientWidth)
      parent.scrollLeft += x - edge.x - parent.clientWidth / 2
  }, [pos, s.playing, s.zoom])
  return (
    // Moving a full-width holder keeps the timeline below from being repainted.
    <div
      className="playhead-holder"
      style={{
        transform: 'translateX(' + Math.min(100, (pos / total) * 100) + '%)',
      }}
    >
      <div ref={el} className={'playhead ' + (s.recording ? 'is-rec' : '')} />
    </div>
  )
}
type Grid = ReturnType<typeof meter>
const BarNumbers = memo(
  ({ bars, total, grid, zoom }: { bars: number; total: number; grid: Grid; zoom: number }) => {
    const stride = Math.ceil(bars / 2048)
    return Array.from({ length: Math.ceil(bars / stride) }, (_, k) => {
      const i = k * stride,
        a = grid.start(i),
        b = grid.start(Math.min(i + stride, bars))
      return (
        <div
          key={i}
          style={css({
            flex: '0 0 ' + (100 * (b - a)) / total + '%',
            '--beats': (b - a) / grid.at(a).tick,
          })}
        >
          {bars / zoom <= 20 || k % Math.ceil(bars / stride / zoom / 16) === 0 ? i + 1 : ''}
        </div>
      )
    })
  },
)

type RowProps = S & {
  t: Track
  i: number
  count: number
  total: number
  current: boolean
  quiet: boolean
  /** Near the visible part of the song. Other lanes keep their size and stay empty. */
  near: boolean
  from: number
  to: number
  /** Width of the whole timeline, once it is wide enough for clips to be cut. */
  width: number
  rail?: string
}
const TrackRow = live(function TrackRow({
  s,
  t,
  i,
  count,
  total,
  current,
  quiet,
  near,
  from,
  to,
  width,
  rail,
}: RowProps) {
  const preview = s.midiPreview
  const take = preview?.notes.get(t.id)
  const levels = placements(t.clips)
  const selected = s.selectedKeys
  const clips = near ? t.clips.filter((c) => overlaps(c.start, c.duration, from * total, to * total)) : []
  const stop = clips.find((c) => selected.has(keyOf(t.id, c.id))) ?? clips[0]
  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (s.tool === 'Select') {
      marquee(e, s, t, total)
      return
    }
    const beat = beatAt(e, e.currentTarget, total, s.snap)
    if (s.tool === 'Paint') {
      s.paintRegion(t, beat)
      return
    }
    if (s.tool === 'Play') {
      s.playAt(beat)
      return
    }
    s.choose(t)
    if (s.tool === 'Draw') s.addClip(t, beat)
    else s.seek(beat)
  }
  return (
    <div
      className={'track ' + (rail ? 'in-folder ' : '') + (current ? 'current ' : '') + (quiet ? 'quiet' : '')}
      style={css({ '--color': t.color, ...(rail ? { '--rail': rail } : {}) })}
    >
      <TrackHeader s={s} t={t} i={i} count={count} />
      <div
        className="lane"
        data-lane={t.id}
        data-beats={total}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.some((t) => t === 'application/x-forma' || t === 'Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          const pos = beatAt(e, e.currentTarget, total, s.snap)
          e.currentTarget.style.setProperty('--drop', (pos / total) * 100 + '%')
          e.currentTarget.classList.add('drop-zone')
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            e.currentTarget.classList.remove('drop-zone')
        }}
        onDrop={(e) => {
          e.currentTarget.classList.remove('drop-zone')
          if (e.dataTransfer.files.length) {
            e.preventDefault()
            e.stopPropagation()
            const at = beatAt(e, e.currentTarget, total, s.snap)
            void dropped(e.dataTransfer).then((files) => s.importFiles(files, { at, track: t }))
            return
          }
          if (!e.dataTransfer.types.includes('application/x-forma')) return
          e.preventDefault()
          e.stopPropagation()
          dropSound(s, t, beatAt(e, e.currentTarget, total, s.snap))
        }}
        onPointerDown={(e) => {
          if (e.button) return
          const box = (e: PointerEvent<HTMLDivElement>) => marquee(e, s, t, total)
          if (!onFinger(e, press, s.tool === 'Select' ? box : undefined)) press(e)
        }}
        onContextMenu={(e) => {
          // Holding a finger here selects several clips instead.
          if (e.target === e.currentTarget) e.preventDefault()
        }}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget && s.tool === 'Select')
            s.addClip(t, beatAt(e, e.currentTarget, total, s.snap))
        }}
      >
        {take && preview && total > preview.from && (
          <div
            className="midi-take"
            role="img"
            aria-label="Recording MIDI take"
            style={{ left: (preview.from / total) * 100 + '%' }}
          >
            <TakeBackground from={preview.from} span={total - preview.from} />
            <TakeNotes notes={take} duration={total - preview.from} />
          </div>
        )}
        {!take && !t.clips.length && s.tool === 'Select' && (
          <span className="empty-lane">
            {t.instrument === 'audio' ? 'Double-click to import audio' : 'Double-click to add a MIDI clip'}
          </span>
        )}
        {clips.map((c) => (
          <Region
            key={c.id}
            s={s}
            t={t}
            c={c}
            total={total}
            level={levels.get(c)!}
            selected={selected.has(keyOf(t.id, c.id))}
            stop={c === stop}
            {...((c.duration / total) * width > (c.audio ? 1500 : 8000)
              ? { from: Math.max(c.start, from * total), to: Math.min(c.start + c.duration, to * total) }
              : {})}
          />
        ))}
        {near && s.tool === 'Automate' && <Automation s={s} t={t} total={total} />}
      </div>
    </div>
  )
})
/** Matches the height of .cycle-strip. */
const cycleHeight = 12
function Arrangement({ s }: S) {
  const p = s.project,
    scroll = useRef<HTMLDivElement>(null)
  const grid = meter(p)
  const hasMap = !!(p.tempos?.length || p.meters?.length)
  const harmony = !!p.chords?.length
  // Imported controller passes can start beyond the last region. Reveal
  // the active lane without adding dummy regions or lengthening a mixdown.
  const laneEnd = useMemo(() => {
    let end = 0
    if (s.tool === 'Automate') {
      for (const track of p.tracks) for (const point of points(track, s.lane)) end = Math.max(end, point.beat)
    }
    return end
  }, [s.tool, p.tracks, s.lane])
  const songBars = Math.max(
    16,
    grid.bar(laneEnd) + 1,
    ...(p.chords || []).map((c) => Math.ceil(grid.barsAt(chordEnd(c)))),
    Math.ceil(grid.barsAt(endBeat(p)) - 1e-8),
    ...[...(p.markers || []), ...(p.tempos || []), ...(p.meters || [])].map((m) => grid.bar(m.beat) + 1),
  )
  const extent = useRecordingExtent(!!s.midiPreview, grid.start(songBars))
  const bars = extent ? Math.ceil(grid.barsAt(extent)) : songBars
  const total = grid.start(bars)
  const rows = useMemo(() => trackRows(p), [p.tracks, p.folders])
  // A folder's mute and solo dim its tracks too.
  const heard = mixFolders(p).tracks
  const solo = heard.some((t) => t.solo) || !!p.buses?.some((b) => b.kind === 'group' && b.solo)
  const silent = (i: number) => {
    const t = heard[i],
      group = t.output && p.buses?.find((b) => b.id === t.output)
    return t.mute || !!(group && group.mute) || (solo && !t.solo && !(group && group.solo))
  }
  const drawn = useDrawn(
    scroll,
    (el) => {
      const row = el.querySelector<HTMLElement>('.track'),
        lane = el.querySelector<HTMLElement>('.ruler')
      if (!row || !lane) return
      const side = row.clientWidth - lane.clientWidth
      const [from, to] = nearby(el.scrollLeft, el.clientWidth - side, lane.clientWidth)
      const [first, last] = nearbyRows(el.scrollTop - row.offsetTop, el.clientHeight, row.offsetHeight)
      return { from, to, first, last, width: lane.clientWidth }
    },
    [s.zoom, s.grid, rows.length, hasMap, harmony, !!p.markers?.length],
  )
  // The top edge of the ruler is the cycle area, as in Logic. Drag to draw it,
  // drag its middle to move it or its ends to resize it, and click to switch it.
  function cycleDown(e: PointerEvent) {
    const el = e.currentTarget,
      width = el.getBoundingClientRect().width,
      snap = fineSnap(s.snap, total, width)
    const part = (e.target as HTMLElement).closest<HTMLElement>('[data-cycle]')?.dataset.cycle
    const { loopStart: a, loopEnd: b } = p
    const from = beatAt(e, el, total, snap)
    const least = Math.max(0.25, Math.min(snap, 1))
    const id = uid()
    let moved = false
    drag(
      e,
      (x, _, move) => {
        if (!moved && Math.abs(x) < 4) return
        moved = true
        const at = beatAt(move, el, total, snap)
        let start = a,
          end = b
        if (part === 'start') start = Math.min(at, b - least)
        else if (part === 'end') end = Math.max(at, a + least)
        else if (part) {
          const by = clamp(Math.round((x * total) / width / snap) * snap, -a, Math.max(0, total - b))
          start = a + by
          end = b + by
        } else {
          start = Math.min(from, at)
          end = Math.max(from, at)
        }
        if (start < 0 || end - start < least - 1e-6) return
        s.patch({ loopStart: start, loopEnd: end }, id)
        s.setLoop(true)
      },
      () => {
        if (!moved) s.setLoop(!s.loop)
      },
    )
  }
  function rulerDown(e: PointerEvent) {
    if (e.button) return
    const el = e.currentTarget,
      snap = s.snap
    if (!e.shiftKey && e.clientY - el.getBoundingClientRect().top < cycleHeight) return cycleDown(e)
    const start = beatAt(e, el, total, snap)
    const id = uid()
    if (!e.shiftKey) s.seek(start)
    drag(e, (_, __, move) => {
      const end = beatAt(move, el, total, snap)
      if (!e.shiftKey) s.seek(end)
      else if (end !== start) {
        s.patch({ loopStart: Math.min(start, end), loopEnd: Math.max(start, end) }, id)
        s.setLoop(true)
      }
    })
  }
  // Pinching a trackpad arrives as a scroll with Control held.
  const view = useRef(s)
  view.current = s
  const hold = useRef<{ part: number; x: number } | null>(null)
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.altKey) return
      e.preventDefault()
      const lane = el.querySelector('.ruler')!.getBoundingClientRect()
      const by = (e.deltaY || e.deltaX) * (e.deltaMode ? 16 : 1)
      hold.current = { part: clamp((e.clientX - lane.x) / lane.width, 0, 1), x: e.clientX }
      view.current.setZoom((z) => z * Math.exp(-clamp(by, -60, 60) * 0.008))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [s.grid])
  usePinch(
    scroll,
    (factor, x) => {
      const lane = scroll.current!.querySelector('.ruler')!.getBoundingClientRect()
      hold.current = { part: clamp((x - lane.x) / lane.width, 0, 1), x }
      s.setZoom((z) => z * factor)
    },
    s.grid,
  )
  const seen = useRef<{ left: number; width: number } | null>(null)
  // Keep the beat under the pointer where it was.
  useLayoutEffect(() => {
    const el = scroll.current,
      at = hold.current
    hold.current = null
    const ruler = el?.querySelector('.ruler')
    if (!el || !ruler) return
    const lane = ruler.getBoundingClientRect()
    if (at) el.scrollLeft += lane.x + at.part * lane.width - at.x
    else if (seen.current && Math.abs(seen.current.width - lane.width) > 1) {
      // The buttons and keys zoom around the playhead, or the middle if it is out of view.
      const { left, width } = seen.current
      const view = el.clientWidth - (el.scrollWidth - ruler.clientWidth)
      const head = (s.beat() / total) * width - left
      const x = head >= 0 && head <= view ? head : view / 2
      el.scrollLeft = ((left + x) / width) * lane.width - x
    }
    seen.current = { left: el.scrollLeft, width: lane.width }
  }, [s.zoom])
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const note = () => {
      const width = el.querySelector('.ruler')?.getBoundingClientRect().width
      if (width) seen.current = { left: el.scrollLeft, width }
    }
    note()
    el.addEventListener('scroll', note, { passive: true })
    return () => el.removeEventListener('scroll', note)
  }, [s.grid])
  // Longer songs and bigger windows change how far in there is to go.
  useLayoutEffect(() => {
    const width = scroll.current?.querySelector('.ruler')?.clientWidth
    if (!width) return
    s.zoomLimit.current = deepestZoom(width / s.zoom, timing(p).seconds(total))
    if (s.zoom > s.zoomLimit.current * 1.001) s.setZoom(s.zoomLimit.current)
  })
  const scale = drawn.width / total
  const close = scale > closeScale
  const part = { from: drawn.from * total, to: drawn.to * total }
  return (
    <section className="arrangement">
      <Toolbar s={s} />
      {!s.grid && <ArrangementContext s={s} />}
      {s.grid ? (
        <LiveGrid s={s} />
      ) : (
        <div className="arrange-scroll" ref={scroll}>
          <div
            className={
              'lines tool-' +
              s.tool +
              (p.markers?.length ? ' marked' : '') +
              (close ? ' close' : '') +
              (hasMap || harmony ? ' with-map' : '') +
              (p.meters?.length ? ' var-meter' : '')
            }
            style={css({
              '--global': (hasMap ? 29 : 0) + (harmony ? 23 : 0) + (p.markers?.length ? 23 : 0) + 'px',
              '--chordtop': (hasMap ? 29 : 0) + 'px',
              '--marktop': (hasMap ? 29 : 0) + (harmony ? 23 : 0) + 'px',
              '--bars': bars,
              '--beats': p.beats,
              '--length': Math.max(rows.length, 6),
              width: 'calc(var(--side) + (100% - var(--side)) * ' + s.zoom + ')',
            })}
            // Dragging stops the browser from moving the focus here. Without this
            // a button clicked earlier would still take Enter and the arrows.
            onPointerDownCapture={(e) => {
              const focus = document.activeElement
              if (focus instanceof HTMLElement && (e.target as Element).closest('.lane,.ruler')) focus.blur()
            }}
          >
            {close && <CloseGrid s={s} grid={grid} total={total} scale={scale} {...part} />}
            {hasMap && <MapStrip s={s} total={total} />}
            {!!p.meters?.length && <BarGrid grid={grid} to={total} />}
            {harmony && <ChordStrip s={s} total={total} />}
            {!!p.markers?.length && <Markers s={s} total={total} />}
            <div className="ruler-row">
              <div className="ruler-label">
                <span>
                  {s.recording ? '● REC · ' : ''}
                  {p.tracks.length} TRACK{p.tracks.length === 1 ? '' : 'S'}
                </span>
                <span className="ruler-right">VOL</span>
              </div>
              <div
                className="ruler"
                onDoubleClick={(e) => {
                  if (e.clientY - e.currentTarget.getBoundingClientRect().top >= cycleHeight) s.marker()
                }}
                onPointerDown={rulerDown}
              >
                <BarNumbers bars={bars} total={total} grid={grid} zoom={s.zoom} />
                {close && <CloseRuler s={s} grid={grid} total={total} scale={scale} {...part} />}
                <span
                  className="cycle-strip"
                  title="Drag to choose a part to repeat · Click to turn repeat on or off"
                >
                  <span
                    className={'loop-line' + (s.loop ? '' : ' off')}
                    data-cycle="move"
                    style={{
                      left: (p.loopStart / total) * 100 + '%',
                      width: ((p.loopEnd - p.loopStart) / total) * 100 + '%',
                    }}
                  >
                    <i data-cycle="start" />
                    <i data-cycle="end" />
                  </span>
                </span>
              </div>
            </div>
            {rows.map((row, k) =>
              'folder' in row ? (
                <FolderRow
                  key={'folder-' + row.folder.id}
                  s={s}
                  f={row.folder}
                  tracks={row.tracks}
                  total={total}
                  near={k >= drawn.first && k < drawn.last}
                  from={drawn.from}
                  to={drawn.to}
                />
              ) : (
                <TrackRow
                  key={row.track.id}
                  s={s}
                  t={row.track}
                  i={row.index}
                  rail={row.inside?.color}
                  count={p.tracks.length}
                  total={total}
                  current={s.track === row.track}
                  quiet={silent(row.index)}
                  near={k >= drawn.first && k < drawn.last}
                  width={drawn.width > 1500 ? drawn.width : 0}
                  from={drawn.from}
                  to={drawn.to}
                />
              ),
            )}
            {rows.length < 6 && (
              <div className="filler">
                <button onClick={() => s.show('players')}>
                  <UsersRound size={15} /> Session players
                </button>
                <button onClick={() => s.show('add')}>
                  <Plus size={15} /> Add track
                </button>
              </div>
            )}
            <div className="play-layer">
              <Playhead total={total} s={s} />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
export default live(Arrangement)
