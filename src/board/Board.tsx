import { demo } from '../demo/flag'
import { LinkedNote } from '../suite/LinkedNote'
import { DockEdge } from '../suite/Dock'
import { lazy, Suspense, useEffect, useRef, useState, useReducer } from 'react'
import {
  CalendarDays,
  Headphones,
  AudioLines,
  Mic,
  MousePointer2,
  Hand,
  StickyNote,
  ImagePlus,
  ListChecks,
  Type,
  Frame,
  Link,
  Waypoints,
  Palette,
  PenLine,
  Square,
  PanelRight,
  PanelRightClose,
  Film,
  Clapperboard,
  Plus,
  ArrowDown,
  Trash2,
  ExternalLink,
  Copy,
  Play,
  Presentation,
  Layers as LayerIcon,
  Scan,
  LayoutGrid,
  MonitorPlay,
  Map as MapIcon,
} from 'lucide-react'
import {
  type Doc,
  type Item,
  type Point,
  item,
  names,
  nano,
  clamp,
  round,
  accents,
  errorText,
} from '../suite/model'
import { useDoc } from '../suite/session'
import { fontLabel, useFontVersion } from '../suite/fonts'
import { type WorkProps, useTools, editKey, editCommands } from '../suite/workbench'
import {
  type Box,
  type View,
  area,
  bounds,
  enclose,
  middle,
  fromScreen,
  pick,
  contains,
  toLocal,
  dist,
  move,
  replaceItems,
  withFrameContents,
} from '../suite/geometry'
import { type StagePoint, type Gesture, Stage, ZoomControls, useViewport } from '../suite/Stage'
import { type Ctx, outline } from '../suite/render'
import {
  type Update,
  Appearance,
  Grading,
  Selection,
  ShapeTools,
  Transform,
  TypeTools,
} from '../suite/Inspector'
import {
  type Command,
  IconButton,
  Help,
  Group,
  Color,
  Num,
  Tabs,
  Select,
  Popup,
  cx,
  useHotkeys,
} from '../suite/widgets'
import { Layers } from '../suite/Layers'
import { ImageOutput } from '../suite/ImageOutput'
import { anyFile } from '../fileKinds'
import { vectorPath } from '../photo/operations'
import { lines, toggleJob } from './planner/jobs'
import {
  addReferences,
  paintBoard,
  arrow,
  story,
  loadBoard,
  webURL,
  extract,
  tones,
  fallback,
  boardBounds,
  boardImage,
  taskY,
} from './operations'
import { sequence } from '../suite/shotPlan'
import { ShotFields, ShotLog } from '../suite/ShotFields'
import { ExportShots, ShotList, FrameList, Screening } from './Storyboard'
import { Templates } from './Templates'
import { cue, isClip, playButton } from './media'
import { canPlay, openButton, projectOf, refreshProjects } from './live'
import { openCard } from './open'
import { fillLink, fontCard, linkCard, projectAt, projectCard, readText, spread } from './drop'
import { makeRoughCut, type Shape } from './roughCut'
import { renderReference, addReference } from '../suite/links'
import { FontPicker } from '../suite/FontPicker'
import { colorSource, showColors, useColorSource } from '../suite/moodColors'
import LivePlayer from './LivePlayer'
import './live.css'
import './board.css'
const SongPlan = lazy(() => import('./SongPlan'))
const Planner = lazy(() => import('./planner/Planner'))
const Deck = lazy(() => import('./Deck'))
const Timing = lazy(() => import('./Timing'))
const Voice = lazy(() => import('./Voice'))
const Present = lazy(() => import('./Present'))
const AddProject = lazy(() => import('./AddProject'))

const tools = [
  ['move', 'Select', 'V', MousePointer2],
  ['pan', 'Hand', 'H', Hand],
  ['note', 'Note', 'N', StickyNote],
  ['tasks', 'Checklist', 'K', ListChecks],
  ['text', 'Text', 'T', Type],
  ['image', 'Image', 'I', ImagePlus],
  ['palette', 'Palette', 'P', Palette],
  ['link', 'Link card', 'L', Link],
  ['shape', 'Shape', 'U', Square],
  ['draw', 'Freehand', 'B', PenLine],
  ['connector', 'Connect', 'C', Waypoints],
  ['frame', 'Frame', 'F', Frame],
] as const
type Tool = (typeof tools)[number][0]
function BoardOutput({ w, send = false }: WorkProps & { send?: boolean }) {
  const soundtrack = cue(w.d)
  const [useAudio, sound] = useState(true)
  const frames = story(w.d),
    selected = w.selected.filter((i) => !i.from)
  const [view, choose] = useState(selected[0]?.type === 'frame' ? selected[0].id : 'Full board')
  const [timing, adjust] = useState<'Shot lengths' | 'Uniform'>('Shot lengths')
  const [seconds, duration] = useState(3)
  const [moveCamera, animateCamera] = useState(true),
    [subtitles, dialogue] = useState(true)
  const [footage, film] = useState(true)
  const [labels, label] = useState(false),
    [lossless, quality] = useState(false)
  const [fps, rate] = useState(String(w.d.fps))
  const cuts = sequence(frames, +fps, timing === 'Uniform' ? seconds : undefined)
  const total = cuts.at(-1)?.end || 0
  const [format, shape] = useState<Shape>('Landscape')
  const box =
    view === 'Selection' && selected.length
      ? enclose(selected.map(bounds))
      : view === 'Full board'
        ? boardBounds(w.d)
        : bounds(frames.find((f) => f.id === view) || frames[0])
  const render = (s: number, bg?: string) => boardImage(w, w.d, box, s, bg)
  const animate = () =>
    makeRoughCut(w, {
      shape: format,
      fps: +fps,
      uniform: timing === 'Uniform' ? seconds : undefined,
      footage,
      soundtrack: useAudio,
      animate: moveCamera,
      subtitles,
      labels,
      lossless,
    })
  return (
    <>
      {frames.length > 0 && <ExportShots w={w} />}
      {send && frames.length > 0 && (
        <div className="bd-export">
          <b>
            Storyboard · {frames.length} {frames.length === 1 ? 'shot' : 'shots'} · {round(total, 2)}s
          </b>
          <Help>
            Send visible shots with their notes and markers to a new video timeline. A shot built around a
            video keeps the real footage. The others become stills.
          </Help>
          <Tabs
            options={['Landscape', 'Vertical', 'Square']}
            value={format}
            set={shape}
            label="Movie aspect"
          />
          <Select
            label="Frames per second"
            values={Array.from(new Set(['24', '25', '30', '50', '60', String(w.d.fps)]))}
            value={fps}
            set={rate}
          />
          <Tabs options={['Shot lengths', 'Uniform']} value={timing} set={adjust} label="Timing" />
          {timing === 'Uniform' && (
            <Num
              label="Seconds per frame"
              value={seconds}
              min={0.2}
              max={60}
              step={0.2}
              set={duration}
              unit="s"
            />
          )}
          <Tabs
            options={['High quality JPEG', 'Lossless PNG']}
            value={lossless ? 'Lossless PNG' : 'High quality JPEG'}
            set={(v) => quality(v === 'Lossless PNG')}
            label="Still format"
          />
          {w.d.items.some((i) => i.shotLabel) && (
            <label className="bd-option">
              <input type="checkbox" checked={labels} onChange={(e) => label(e.target.checked)} /> Include
              template labels over images
            </label>
          )}
          {frames.length > 0 && w.d.items.some((i) => i.type === 'video' && !i.hidden) && (
            <label className="bd-option">
              <input type="checkbox" checked={footage} onChange={(e) => film(e.target.checked)} /> Use the
              video clips in my shots
            </label>
          )}
          <label className="bd-option">
            <input type="checkbox" checked={moveCamera} onChange={(e) => animateCamera(e.target.checked)} />{' '}
            Animate push, pull, pan and tilt
          </label>
          {frames.some((f) => f.shot?.dialogue?.trim()) && (
            <label className="bd-option">
              <input type="checkbox" checked={subtitles} onChange={(e) => dialogue(e.target.checked)} /> Add
              dialogue as editable captions
            </label>
          )}
          {soundtrack && (
            <label className="bd-option">
              <input type="checkbox" checked={useAudio} onChange={(e) => sound(e.target.checked)} />
              Include soundtrack · {soundtrack.item.name}
            </label>
          )}
          <button className="s-action" onClick={animate}>
            <Clapperboard size={16} /> Build animatic in Video
          </button>
        </div>
      )}
      <Select
        label="Still area"
        value={view}
        set={choose}
        values={['Full board', ...(selected.length ? ['Selection'] : []), ...frames.map((f) => f.id)]}
        format={(v) => frames.find((f) => f.id === v)?.name || v}
      />
      <ImageOutput
        key={view}
        w={w}
        send={send}
        render={render}
        width={Math.ceil(box.w)}
        height={Math.ceil(box.h)}
        name={
          w.d.name +
          (view === 'Full board' ? '' : ' · ' + (frames.find((f) => f.id === view)?.name || 'Selection'))
        }
      />
    </>
  )
}

function toggle(i: Item, n: number, set: Update) {
  set(toggleJob(i, n), 'Update checklist')
}
function CardTools({ w, i, set, plan }: { i: Item; set: Update; plan: () => void } & WorkProps) {
  const tasks = i.type === 'tasks',
    link = i.type === 'link'
  return (
    <Group title={tasks ? 'Checklist' : link ? 'Reference link' : i.specimen ? 'Font' : 'Note'} always>
      {i.specimen && (
        <>
          <FontPicker
            label="Font"
            value={i.font}
            set={(font) => font && set({ font, name: fontLabel(font) }, 'Font')}
          />
          <Num
            label="Weight"
            min={100}
            max={1000}
            step={50}
            value={i.weight || 500}
            set={(weight) => set({ weight }, 'Weight', 'weight')}
          />
        </>
      )}
      <input
        aria-label="Card heading"
        value={i.name}
        maxLength={160}
        onChange={(e) => set({ name: e.target.value }, 'Card heading', 'name')}
      />
      <textarea
        aria-label="Card body"
        rows={tasks ? 6 : 4}
        value={i.text || ''}
        maxLength={tasks ? 32000 : 12000}
        onChange={(e) => {
          const text = e.target.value
            .split('\n')
            .slice(0, tasks ? 1000 : 300)
            .join('\n')
          set(tasks ? lines(i, text, nano) : { text }, 'Edit card', 'text')
        }}
      />
      {link && (
        <>
          <input
            aria-label="Link address"
            placeholder="https://…"
            type="url"
            maxLength={2048}
            value={i.url || ''}
            onChange={(e) => set({ url: e.target.value }, 'Link', 'url')}
          />
          <button
            className="s-chip"
            disabled={!webURL(i.url || '')}
            onClick={() => window.open(webURL(i.url || '')?.href, '_blank', 'noopener,noreferrer')}
          >
            <ExternalLink size={13} /> Open link
          </button>
          <button
            className="s-chip"
            hidden={demo}
            disabled={!webURL(i.url || '')}
            onClick={() =>
              void w.s.task('Reading the page…', async () => {
                if (!(await fillLink(w, i.id, i.url!)))
                  w.s.tell('That page doesn’t offer a title or picture.')
              })
            }
          >
            <ImagePlus size={13} /> Get title and picture
          </button>
          {i.source && (
            <button className="s-chip" onClick={() => set({ source: undefined }, 'Remove picture')}>
              Remove picture
            </button>
          )}
        </>
      )}
      {tasks && (
        <>
          <button className="s-chip" onClick={plan}>
            <CalendarDays size={14} />
            Plan this checklist
          </button>
          <Help>One task per line. Click a checkbox here or directly on the board.</Help>
          <div className="bd-checklist">
            {(i.text || '').split('\n').map((line, k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  aria-label={line.trim() ? undefined : 'Empty task ' + (k + 1)}
                  checked={!!i.checks?.[k]}
                  onChange={() => toggle(i, k, set)}
                />
                <span>{line}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <Num
        label="Text size"
        min={4}
        max={400}
        value={i.size || 24}
        set={(size) => set({ size }, 'Card size', 'size')}
      />
      <Color label="Card color" value={i.color} set={(color) => set({ color }, 'Card color', 'color')} />
      <div className="bd-chips">
        {tones.map((color) => (
          <button
            key={color}
            style={{ background: color }}
            aria-label={color}
            onClick={() => set({ color }, 'Card color')}
          />
        ))}
      </div>
    </Group>
  )
}
/** A card for another Forma project. */
function ProjectTools({ w, i, play }: { i: Item; play: () => void } & WorkProps) {
  const row = projectOf(i),
    kind = i.opens!.kind
  const mode = kind === 'studio' ? 'mix' : kind === 'video' ? 'movie' : 'image'
  const copy = async () => {
    const controller = (w.abort = new AbortController())
    try {
      await w.s.task('Making a copy…', async () => {
        const asset = await renderReference(
          { id: row!.id, kind, version: row!.version, mode },
          controller.signal,
          w.s.setBusy,
        )
        await addReference(w, asset)
      })
    } finally {
      w.abort = undefined
    }
  }
  return (
    <Group title={names[kind] + ' project'} always>
      <b>{row?.name || i.name}</b>
      {row ? (
        <>
          <button className="s-secondary" onClick={() => openCard(i)}>
            <ExternalLink size={14} /> Open project
          </button>
          {canPlay(i) && (
            <button className="s-chip" onClick={play}>
              <Play size={14} /> Play here
            </button>
          )}
          <button className="s-chip" onClick={() => void copy()}>
            <Copy size={14} /> Add a copy to the board
          </button>
          <Help>
            This card always shows the latest version.{' '}
            {kind === 'studio'
              ? 'Add a copy to use the song as your storyboard’s soundtrack.'
              : 'Add a copy to use it in a storyboard shot.'}
          </Help>
        </>
      ) : (
        <Help>
          This project isn’t available here. It may be on another device, deleted, or not shared with you.
        </Help>
      )}
    </Group>
  )
}
function PaletteTools({ i, set, w }: { i: Item; set: Update } & WorkProps) {
  const list = i.colors || fallback
  const everywhere = useColorSource()?.id === i.id
  // A palette in use elsewhere follows the edits made to it here.
  useEffect(() => {
    if (colorSource()?.id === i.id) showColors({ id: i.id, name: i.name, colors: list })
  }, [i.colors])
  return (
    <Group title="Swatches" always>
      {list.map((v, k) => (
        <div className="s-strip" key={k}>
          <Color
            label={String(k + 1).padStart(2, '0')}
            value={v}
            set={(color) =>
              set({ colors: list.map((x, j) => (j === k ? color : x)) }, 'Change swatch', 'color' + k)
            }
          />
          <IconButton
            icon={Copy}
            label={'Copy ' + v}
            run={() =>
              navigator.clipboard
                .writeText(v)
                .then(() => w.s.tell('Copied ' + v))
                .catch(() => w.s.tell(v))
            }
            size={14}
          />
          <IconButton
            icon={Trash2}
            disabled={list.length < 2}
            label={'Remove swatch ' + (k + 1)}
            run={() => set({ colors: list.filter((x, j) => k !== j) })}
            size={14}
          />
        </div>
      ))}
      <button
        className="s-chip"
        disabled={list.length >= 12}
        onClick={() => set({ colors: [...list, '#eeeeee'] }, 'Add color')}
      >
        <Plus size={14} /> Add swatch
      </button>
      <button
        className="s-chip"
        onClick={() =>
          navigator.clipboard
            .writeText(list.join(', '))
            .then(() => w.s.tell('Copied palette'))
            .catch(() => w.s.tell('Allow clipboard access first.'))
        }
      >
        Copy palette as hex
      </button>
      <button
        className="s-chip"
        aria-pressed={everywhere}
        onClick={() => {
          showColors(everywhere ? undefined : { id: i.id, name: i.name, colors: list })
          w.s.tell(
            everywhere
              ? 'Color pickers are back to normal.'
              : 'These colors now come first in every color picker.',
          )
        }}
      >
        <Palette size={14} /> {everywhere ? 'Stop using in color pickers' : 'Use in every color picker'}
      </button>
    </Group>
  )
}
function MiniMap({ d, view, jump }: { d: Doc; view: Box; jump: (p: Point) => void }) {
  const box = enclose([view, boardBounds(d)])
  return (
    <svg
      className="bd-nav"
      viewBox={[box.x, box.y, box.w, box.h].join(' ')}
      aria-label="Board overview"
      role="application"
      onPointerDown={(e) => {
        const m = e.currentTarget.getScreenCTM()
        if (m) jump(new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()))
      }}
    >
      {d.items
        .filter((i) => !i.hidden && !i.from)
        .map((i) => {
          const b = bounds(i)
          return (
            <rect
              key={i.id}
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              fill={i.type === 'frame' ? 'none' : i.type === 'image' ? '#8992a0' : i.color}
              opacity=".75"
            />
          )
        })}
      <rect
        x={view.x}
        y={view.y}
        width={view.w}
        height={view.h}
        stroke="#79d4f6"
        strokeWidth={1.2}
        vectorEffect="non-scaling-stroke"
        fill="#79d4f613"
      />
    </svg>
  )
}
export default function Board({ w }: WorkProps) {
  const { s, d } = w
  const { selection } = useDoc(s)
  const i = w.record,
    frames = story(d)
  const v = useViewport(d.width, d.height, 18)
  const [tool, mode] = useState<Tool>('move')
  const [open, panel] = useState(false),
    [hidden, hide] = useState(false)
  const [tab, show] = useState<'Properties' | 'Frames'>('Properties')
  const [color, paint] = useState('#ffb997'),
    [width, thick] = useState(6),
    [count, number] = useState(5)
  const [refresh, again] = useReducer((k) => k + 1, 0)
  const [attach, connect] = useState<Item>()
  const [mini, map] = useState(false),
    [present, slide] = useState(-1)
  const [playing, play] = useState(''),
    [showing, exhibit] = useState<string>(),
    [adding, addProject] = useState(false),
    [over, hover] = useState(false)
  // The cards that were copied when someone left Forma, perhaps to copy something elsewhere.
  const left = useRef<Item[]>(undefined),
    copied = useRef('')
  const [deck, openDeck] = useState<string>(),
    [timing, timeShots] = useState(false),
    [memo, record] = useState(false)
  const soundtrack = cue(d)
  function deckItem(q: Item) {
    s.select(q.id)
    play('')
    openDeck(q.id)
  }
  function syncShots() {
    if (!soundtrack || !frames.length) {
      s.tell('Add a soundtrack and a frame first.')
      return
    }
    timeShots(true)
  }
  const [mapping, setMapping] = useState(false)
  const [planner, plan] = useState<string | null>(() =>
    new URLSearchParams(location.hash.slice(1)).get('plan'),
  )
  function exitPlanner() {
    plan(null)
    if (new URLSearchParams(location.hash.slice(1)).has('plan')) {
      const url = new URL(location.href),
        fragment = new URLSearchParams(url.hash.slice(1))
      fragment.delete('plan')
      url.hash = fragment.toString()
      history.replaceState(null, '', url)
    }
  }
  const [list, log] = useState(false),
    [templates, starter] = useState(false)
  const sketch = useRef<Point[]>([]),
    editing = useRef<HTMLDivElement>(null)
  const [outlineColor, setOutline] = useState('#9cdaf9')
  const screen = {
    ...fromScreen(v.view, 0, 0),
    w: v.size.width / v.view.zoom,
    h: v.size.height / v.view.zoom,
  }
  const center = middle(screen)
  const lookAt = (p: Point) =>
    v.camera({
      zoom: v.view.zoom,
      x: v.size.width / 2 - p.x * v.view.zoom,
      y: v.size.height / 2 - p.y * v.view.zoom,
    })
  const fit = () => v.show(boardBounds(d))
  const selected = selection.length
  const props =
    (o: Item): Update =>
    (p, label = 'Edit card', key = '') => {
      if (o.shotLabel && p.text !== undefined) p = { ...p, shotLabel: undefined }
      if (o.type === 'frame' && (p.x !== undefined || p.y !== undefined)) {
        const dx = (p.x ?? o.x) - o.x,
          dy = (p.y ?? o.y) - o.y
        const changed = withFrameContents(d.items, [o]).map((i) =>
          i === o ? { ...o, ...p } : move(i, dx, dy),
        )
        s.edit(replaceItems(d, changed), label, key ? o.id + key : '')
      } else s.patch(o.id, p, label, key ? o.id + key : '')
    }
  const focus = (q: Item) => {
    s.select(q.id)
    v.show(bounds(q))
  }
  const fonts = useFontVersion()
  useEffect(() => {
    let live = true
    loadBoard(w.media, d)
      .then(() => {
        if (live) again()
      })
      .catch((e) => live && s.tell(errorText(e)))
    return () => {
      live = false
    }
  }, [
    d.sources,
    fonts,
    d.items
      .map((i) =>
        i.type === 'video'
          ? [i.source, i.poster, i.hidden].join('-')
          : i.opens
            ? i.opens.id + i.hidden
            : i.font + '-' + i.weight + '-' + i.italic,
      )
      .join('/'),
  ])
  // Other projects can change in another tab or on another computer.
  const linked = d.items.some((q) => q.opens && !q.hidden)
  useEffect(() => {
    const check = () => {
      if (linked && !document.hidden)
        void refreshProjects(w.d)
          .then((changed) => changed && again())
          .catch(() => {})
    }
    const leave = () => (left.current = w.clipboard)
    check()
    const timer = window.setInterval(check, 20000)
    window.addEventListener('focus', check)
    window.addEventListener('blur', leave)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('blur', leave)
    }
  }, [linked])
  useEffect(() => {
    if (!i) return
    editing.current?.scrollTo(0, 0)
    if (i.type === 'frame') show('Frames')
    else show('Properties')
  }, [i?.id])
  useEffect(() => {
    if (v.size.width <= 1 || v.size.height <= 1) return
    if (v.auto && d.items.length) v.show(boardBounds(d))
  }, [v.size.width > 1])
  function edit(q: Item) {
    if (isClip(q)) {
      deckItem(q)
      return
    }
    if (q.opens) {
      openCard(q)
      return
    }
    if (!['note', 'link', 'tasks', 'text'].includes(q.type)) return
    s.select(q.id)
    show('Properties')
    hide(false)
    panel(true)
    window.setTimeout(() => {
      const t = editing.current?.querySelector('textarea')
      t?.focus()
      t?.select()
    }, 35)
  }
  function add(t: Tool, p: Point = center, b?: Box) {
    const a = { x: round(p.x), y: round(p.y) }
    const pos = b ? { ...middle(b), w: b.w, h: b.h } : { ...a }
    if (t === 'image') {
      w.import()
      return
    }
    const layer =
      t === 'note'
        ? item('note', 'Note', { ...a, w: 386, h: 277, color, size: 25, text: 'Write an idea…' })
        : t === 'tasks'
          ? item('tasks', 'Checklist', {
              ...a,
              w: 423,
              h: 328,
              color: '#32353e',
              text: 'First step\nNext step\nFinal check',
              checks: [false, false, false],
              size: 23,
            })
          : t === 'link'
            ? item('link', 'Link', {
                ...a,
                w: 463,
                h: 240,
                color: '#333745',
                size: 22,
                text: 'Add a reference or a track link.',
              })
            : t === 'text'
              ? item('text', 'Heading', {
                  ...a,
                  w: 665,
                  h: 132,
                  font: 'Space Grotesk Variable',
                  size: 72,
                  weight: 600,
                  text: 'Heading',
                })
              : t === 'palette'
                ? item('palette', 'Palette', { ...a, w: 640, h: 181, color: '#31343a', colors: fallback })
                : t === 'shape'
                  ? item('shape', 'Shape', { w: 328, h: 232, ...pos, color, radius: 12 })
                  : item('frame', 'Shot ' + String(frames.length + 1).padStart(2, '0'), {
                      w: 800,
                      h: 450,
                      ...pos,
                      order: (frames.at(-1)?.order || 0) + 1,
                    })
    w.add([layer], 'Add ' + layer.name)
    mode('move')
    edit(layer)
  }
  function addCards(cards: Item[], label: string, p?: Point) {
    const placed = spread(cards, p || center, d.items, !!p)
    w.add(placed, label)
    if (!p) v.show(enclose([screen, ...placed.map(bounds)]))
    mode('move')
    return placed
  }
  /** Text from the clipboard, or dragged in from another window. */
  function takeText(value: string, p?: Point) {
    const found = readText(value)
    if (!found) return false
    if (found.kind === 'colors')
      addCards(
        [
          item('palette', 'Palette', {
            w: Math.max(240, found.colors.length * 128),
            h: 181,
            color: '#31343a',
            colors: found.colors,
          }),
        ],
        'Add colors',
        p,
      )
    else if (found.kind === 'note')
      addCards([item('note', 'Note', { w: 420, h: 300, color, size: 24, text: found.text })], 'Add note', p)
    else {
      const cards = found.links.map((url) => {
        const opens = projectAt(url)
        return opens ? projectCard(opens) : linkCard(url)
      })
      const pages = addCards(cards, 'Add links', p).filter((c) => c.url)
      if (!demo)
        void Promise.all(pages.map((c) => fillLink(w, c.id, c.url!).catch((e) => e as Error))).then(
        (results) => {
          const failed = results.find((r) => r instanceof Error)
          if (failed) s.tell(errorText(failed))
        },
      )
    }
    return true
  }
  function select(t: Tool) {
    if (t === 'image') {
      w.import()
      return
    }
    if (t === 'palette' && i?.type === 'image') {
      palette(i)
      return
    }
    if (t !== 'connector') connect(undefined)
    mode(t)
  }
  function palette(q: Item) {
    void s.task('Sampling colors…', async () => {
      const colors = await extract(w, q, count)
      const b = bounds(q)
      const chips = item('palette', 'Sampled palette', {
        x: q.x,
        y: b.y + b.h + 104,
        w: clamp(b.w, 420, 1100),
        h: 163,
        color: '#303339',
        colors,
      })
      w.add([chips], 'Extract palette')
      v.show(enclose([b, bounds(chips)]))
      mode('move')
    })
  }
  function frameSelection() {
    const items = w.selected.filter((a) => !a.from && a.type !== 'frame')
    if (!items.length) {
      add('frame')
      return
    }
    const b = enclose(items.map(bounds)),
      gap = Math.max(b.w, b.h) * 0.04
    add('frame', middle(b), { x: b.x - gap, y: b.y - gap, w: b.w + gap * 2, h: b.h + gap * 2 })
  }
  function reorderFrame(q: Item, by: number) {
    const a = frames.slice(),
      j = a.indexOf(q),
      k = clamp(j + by, 0, a.length - 1)
    a.splice(k, 0, a.splice(j, 1)[0])
    s.edit(
      replaceItems(
        d,
        a.map((f, index) => ({ ...f, order: index + 1 })),
      ),
      'Storyboard order',
    )
  }
  function tile() {
    const list = w.movable.filter((q) => !q.from)
    if (!list.length) return
    const b = enclose(list.map(bounds)),
      cols = Math.max(1, Math.round(Math.sqrt(list.length)))
    const width = Math.max(...list.map((q) => bounds(q).w)) + 44,
      height = Math.max(...list.map((q) => bounds(q).h)) + 44
    const updated = list.map((q, k) =>
      move(q, b.x + width * ((k % cols) + 0.5) - q.x, b.y + height * (Math.floor(k / cols) + 0.5) - q.y),
    )
    s.edit(replaceItems(d, updated), 'Arrange as grid')
    v.show(enclose(updated.map(bounds)))
  }
  function start(p: StagePoint): Gesture | true | void {
    const hit = pick(
      d.items.filter((a) => !a.from && a.type !== 'frame'),
      p,
      p.z,
    )
    if (tool === 'move') {
      if (hit && canPlay(hit) && playButton(hit, toLocal(hit, p))) {
        s.select(hit.id)
        play(hit.id)
        return true
      }
      if (hit && openButton(hit, toLocal(hit, p))) {
        s.select(hit.id)
        // Wait for the release: a drag that starts here isn't a click.
        return {
          end: (q, cancelled) => {
            if (!cancelled && dist(p.screen, q.screen) < 6) openCard(hit)
          },
        }
      }
      if (hit?.type === 'tasks') {
        const a = toLocal(hit, p)
        const task = (hit.text || '')
          .split('\n')
          .findIndex((_, k) => Math.abs(a.y - taskY(hit, k)) < (hit.size || 24) * 0.78)
        if (a.x < Math.min(28, hit.w * 0.071, hit.h * 0.15) + (hit.size || 24) * 1.4 && task >= 0) {
          toggle(hit, task, props(hit))
          return true
        }
      }
      return
    }
    if (tool === 'connector') {
      if (!hit) {
        connect(undefined)
        return true
      }
      if (!attach) {
        connect(hit)
        return true
      }
      if (attach.id !== hit.id) {
        const b = area(attach, hit)
        w.add(
          [
            item('path', 'Connector', {
              from: attach.id,
              to: hit.id,
              ...middle(b),
              w: Math.max(1, b.w),
              h: Math.max(1, b.h),
              outline: width,
              arrow: true,
              color: outlineColor,
            }),
          ],
          'Connect cards',
        )
      }
      connect(undefined)
      mode('move')
      return true
    }
    if (tool === 'draw' || tool === 'shape' || tool === 'frame') {
      const point = (q: StagePoint) => ({ x: round(q.x, 2), y: round(q.y, 2) })
      sketch.current = [point(p)]
      return {
        move: (q) => {
          if (tool === 'draw' && sketch.current.length < 11999 && dist(sketch.current.at(-1)!, q) > 0.8 / p.z)
            sketch.current.push(point(q))
          if (tool !== 'draw') sketch.current = [point(p), point(q)]
        },
        end: (q, cancelled) => {
          const path = sketch.current
          sketch.current = []
          if (cancelled) return
          if (tool === 'draw') {
            if (path.length > 1) w.add([vectorPath(path, color, width, false, true)], 'Draw')
          } else {
            const b = area(p, q)
            add(tool, p, b.w > 4 && b.h > 4 ? b : undefined)
          }
        },
      }
    }
    if (tool !== 'pan') {
      add(tool, p)
      return true
    }
  }

  function overlay(c: Ctx, view: View, p?: StagePoint) {
    const z = view.zoom
    const path = sketch.current
    if (tool === 'connector' && attach && p) arrow(c, attach, p, outlineColor, width, true)
    if (path.length > 1) {
      if (tool === 'draw') {
        c.strokeStyle = color
        c.lineCap = 'round'
        c.lineJoin = 'round'
        c.lineWidth = width
        c.beginPath()
        outline(c, path, true)
        c.stroke()
      } else {
        const b = area(path[0], path[1])
        c.fillStyle = tool === 'frame' ? '#ffffff10' : color + '88'
        c.strokeStyle = '#fff'
        c.lineWidth = 1 / z
        c.fillRect(b.x, b.y, b.w, b.h)
        c.strokeRect(b.x, b.y, b.w, b.h)
      }
    }
  }
  const addTools: Command[] = tools
    .filter(([id]) => !['move', 'pan', 'connector', 'draw'].includes(id))
    .map(([id, name, keys, icon]) => ({ name: 'Add ' + name.toLowerCase(), icon, run: () => add(id) }))
  addTools.push(
    { name: 'Add Forma project', icon: MonitorPlay, run: () => addProject(true) },
    {
      name: 'Add font',
      icon: Type,
      run: () => {
        addCards([fontCard('Space Grotesk Variable')], 'Add font')
        show('Properties')
        hide(false)
      },
    },
  )
  function exhibitBoard() {
    play('')
    exhibit(i?.type === 'frame' ? i.id : '')
  }
  const arrange: Command[] = [
    {
      name: 'Play reference',
      keys: 'Enter',
      icon: Play,
      disabled: !i || !isClip(i),
      run: () => i && deckItem(i),
    },
    { name: 'Record voice memo', icon: Mic, run: () => record(true) },
    {
      name: 'Time shots to music',
      icon: AudioLines,
      disabled: !soundtrack || !frames.length,
      run: syncShots,
    },
    { name: 'Frame selection', icon: Frame, run: frameSelection },
    { name: 'Fit everything', keys: '⌘ 0', icon: Scan, run: fit },
    { name: 'Arrange as grid', icon: LayoutGrid, disabled: w.movable.length < 2, run: tile },
    { name: 'Extract palette', icon: Palette, disabled: i?.type !== 'image', run: () => i && palette(i) },
    { name: 'Storyboard templates', icon: Film, run: () => starter(true) },
    { name: 'Song & project map', icon: MapIcon, run: () => setMapping(true) },
    { name: 'Production planner', icon: CalendarDays, keys: '⇧ P', run: () => plan('') },
    { name: 'Shot list', icon: ListChecks, disabled: !frames.length, run: () => log(true) },
    { name: 'Play storyboard', icon: MonitorPlay, disabled: !frames.length, run: () => slide(0) },
    { name: 'Present board', icon: Presentation, disabled: !d.items.length, run: exhibitBoard },
    {
      name: 'Make rough cut',
      icon: Clapperboard,
      disabled: !frames.length,
      run: () => void makeRoughCut(w),
    },
    { name: 'Send to Video', icon: Clapperboard, run: () => w.show('send') },
  ]
  useTools(w, {
    center: () => center,
    cover: async () => {
      const b = boardBounds(w.d)
      return boardImage(w, w.d, b, Math.min(1, 640 / b.w, 448 / b.h))
    },
    afterPlan: () => v.show(boardBounds(w.d)),
    locate: ({ point }) => {
      if (point)
        v.camera({
          zoom: v.view.zoom,
          x: v.size.width / 2 - point.x * v.view.zoom,
          y: v.size.height / 2 - point.y * v.view.zoom,
        })
    },
    commands: [
      ...tools.map(([id, name, keys, icon]) => ({ name, group: 'Tools', keys, icon, run: () => select(id) })),
      ...addTools.map((c) => ({ ...c, group: 'Insert' })),
      ...arrange.map((c) => ({ ...c, group: 'Board' })),
      ...editCommands(w),
    ],
    accept: anyFile,
    bring: async (files, p) => {
      await addReferences(w, files, p || center, !!p)
      if (!p) v.show(enclose(w.selected.map(bounds)))
      mode('move')
    },
    paste: (data) => {
      const text = data.getData('text/plain').replace(/\r\n?/g, '\n')
      const ours = w.clipboard.length > 0 && text === copied.current
      if (!ours && takeText(data.getData('text/uri-list').replace(/^#.*$/gm, '') || text)) return true
      if (w.clipboard.length) w.paste()
      return true
    },
    copied: (items) => {
      // Other apps get the words. They also show later whether anything was copied since.
      copied.current = items.map((q) => q.url || q.text || q.name).join('\n')
      void navigator.clipboard?.writeText(copied.current).catch(() => {})
    },
    fonts: (families, p) => {
      addCards(
        families.slice(0, 12).map((f) => fontCard(f)),
        'Add fonts',
        p,
      )
    },
    export: () => <BoardOutput w={w} />,
    send: () => <BoardOutput w={w} send />,
  })
  function exitPlay() {
    slide(-1)
  }
  useHotkeys((k, e) => {
    if (k === 'escape') {
      select('move')
      s.select([])
      return true
    }
    if (k === 'shift+p') {
      plan('')
      return true
    }
    if (k === 'mod+0') {
      fit()
      return true
    }
    if (k === 'mod+=' || k === 'mod+-') {
      v.zoom(v.view.zoom * (k === 'mod+-' ? 0.8 : 1.25))
      return true
    }
    if (k === 'mod+1') {
      v.zoom(1)
      return true
    }
    if (k === 'enter' && i) {
      edit(i)
      return true
    }
    // Let the browser hand over what was copied in another app.
    if (k === 'mod+v' && (!w.clipboard.length || left.current === w.clipboard)) return false
    const t = tools.find((c) => c[2].toLowerCase() === k)
    if (t) {
      select(t[0])
      return true
    }
    return editKey(w, k, e)
  })
  function hit(p: Point, z: number) {
    const object = pick(
      d.items.filter((a) => !a.from && a.type !== 'frame'),
      p,
      z,
    )
    if (object) return object
    return frames.findLast((q) => contains(q, p, 20 / z))
  }
  const values = i && { i, set: props(i) }
  const addFrame = () => {
    hide(false)
    panel(false)
    show('Frames')
    mode('frame')
  }
  function addSequence(items: Item[]) {
    w.add(items, 'Storyboard template')
    s.select(items.filter((f) => f.type === 'frame')[0].id)
    v.show(enclose(items.map(bounds)))
    mode('move')
    show('Frames')
    hide(false)
    panel(false)
  }
  const controls = { w, focus, preview: slide, reorder: reorderFrame }
  const player =
    present < 0 && !deck && showing === undefined && d.items.find((q) => q.id === playing && !q.hidden)
  return (
    <div className={cx('s-editor board-editor', hidden && 'inspector-hidden', open && 'inspector-open')}>
      <Suspense>
        {mapping && <SongPlan w={w} focus={focus} play={deckItem} close={() => setMapping(false)} />}
        {planner !== null && (
          <Planner w={w} initial={planner} focus={focus} center={center} close={exitPlanner} />
        )}
        {deck && (
          <Deck
            w={w}
            id={deck}
            close={() => openDeck(undefined)}
            open={openDeck}
            focus={focus}
            timing={() => {
              openDeck(undefined)
              timeShots(true)
            }}
          />
        )}
        {timing && (
          <Timing
            w={w}
            close={() => timeShots(false)}
            preview={() => {
              timeShots(false)
              slide(0)
            }}
          />
        )}
        {showing !== undefined && <Present w={w} first={showing} close={() => exhibit(undefined)} />}
        {adding && (
          <AddProject
            current={s.id}
            close={() => addProject(false)}
            add={(row) => {
              addProject(false)
              addCards([projectCard({ id: row.id, kind: row.kind }, row.name)], 'Add project')
            }}
          />
        )}
        {memo && <Voice w={w} close={() => record(false)} focus={focus} />}
      </Suspense>
      {templates && <Templates w={w} close={() => starter(false)} done={addSequence} />}
      {list && <ShotList {...controls} close={() => log(false)} />}
      {present >= 0 && <Screening w={w} start={present} close={exitPlay} />}
      <div className="s-context">
        <div className="s-context-scroll">
          <span className="s-tool-name">{tools.find((t) => t[0] === tool)?.[1]}</span>
          <i />
          {tool === 'connector' ? (
            <>
              <Color compact label="Line color" value={outlineColor} set={setOutline} />
              <Num label="Line width" min={1} max={80} value={width} set={thick} />
              <span>{attach ? 'Choose a second card' : 'Choose a starting card'}</span>
            </>
          ) : tool === 'draw' || tool === 'shape' ? (
            <>
              <Color compact label="Tool color" value={color} set={paint} />
              {tool === 'draw' && <Num label="Width" min={1} max={140} value={width} set={thick} />}
            </>
          ) : tool === 'frame' ? (
            <>
              <span>Drag around the cards for this shot</span>
              <button className="s-chip" onClick={frameSelection}>
                Frame selection
              </button>
            </>
          ) : (
            <>
              <Popup label="Insert" commands={addTools}>
                <Plus size={15} />
                Insert
              </Popup>
              <IconButton label="Pin images" icon={ImagePlus} run={w.import}>
                Media
              </IconButton>
              <IconButton label="Record voice memo" icon={Mic} run={() => record(true)} />
              {soundtrack && (
                <IconButton
                  label="Time shots to music"
                  icon={AudioLines}
                  run={syncShots}
                  active={true}
                  disabled={!frames.length}
                >
                  Timing
                </IconButton>
              )}
              <IconButton label="New note" icon={StickyNote} run={() => add('note')}>
                Note
              </IconButton>
              <Popup label="Board actions" commands={arrange}>
                Arrange
                <ArrowDown size={12} />
              </Popup>
            </>
          )}
        </div>
        <div className="s-strip">
          <IconButton icon={CalendarDays} label="Production planner" run={() => plan('')}>
            <span className="s-optional">Plan</span>
          </IconButton>
          <IconButton
            icon={ListChecks}
            label={frames.length ? 'Shot list' : 'Storyboard templates'}
            run={() => (frames.length ? log(true) : starter(true))}
          >
            <span className="s-optional">{frames.length ? 'Shots' : 'Templates'}</span>
          </IconButton>
          <IconButton icon={Frame} label="Frame selection" run={frameSelection}>
            <span className="s-optional">Frame</span>
          </IconButton>
          <IconButton
            icon={MonitorPlay}
            disabled={!frames.length}
            label="Play storyboard"
            run={() => slide(0)}
          >
            <span className="s-optional">Play</span>
          </IconButton>
          <IconButton icon={Presentation} disabled={!d.items.length} label="Present board" run={exhibitBoard}>
            <span className="s-optional">Present</span>
          </IconButton>
          <IconButton
            icon={PanelRight}
            label="Toggle properties and frames"
            run={() => {
              if (matchMedia('(max-width: 860px)').matches) panel(!open)
              else hide(!hidden)
            }}
          />
        </div>
      </div>
      <div className="s-main">
        <div className="s-rail">
          {tools.map(([id, name, key, Icon], index) => (
            <div key={id}>
              {[2, 8].includes(index) && <hr />}
              <IconButton
                icon={Icon}
                label={name + '  ' + key}
                size={18}
                active={tool === id}
                run={() => select(id)}
              />
            </div>
          ))}
          <hr />
          <Color compact label="New card color" value={color} set={paint} />
        </div>
        <div className="s-center">
          <Stage
            s={s}
            label="Creative board"
            items={d.items.filter((i) => !i.from)}
            v={v}
            board
            taps
            tool={tool}
            accent={accents.board}
            start={start}
            hit={hit}
            dbl={(p, q) => {
              if (q) edit(q)
              else add('note', p)
            }}
            overlay={overlay}
            cursor={tool === 'move' ? (over ? 'pointer' : undefined) : tool === 'text' ? 'text' : 'crosshair'}
            paint={(c, view) => {
              paintBoard(c, d, w.paint, screen, view.zoom, true)
            }}
            style={{ background: d.background }}
            hover={(p) => {
              const q = tool === 'move' && p ? hit(p, p.z) : undefined,
                l = q && toLocal(q, p!)
              const next = !!q && !!l && ((canPlay(q) && playButton(q, l)) || openButton(q, l))
              if (next !== over) hover(next)
            }}
            onDrop={(p, dt) => {
              if (dt.files.length) void w.bring([...dt.files], p)
              else takeText(dt.getData('text/uri-list').replace(/^#.*$/gm, '') || dt.getData('text/plain'), p)
            }}
          />
          {player && <LivePlayer key={player.id} w={w} i={player} view={v.view} stop={() => play('')} />}
          {!d.items.length && tool === 'move' && (
            <div className="s-empty-stage">
              <button className="s-secondary" onClick={() => add('note')}>
                <StickyNote size={16} />
                Start with a note
              </button>
            </div>
          )}
          {mini && <MiniMap d={d} view={screen} jump={lookAt} />}
          <div className="s-status">
            <IconButton label="Show minimap" active={mini} run={() => map(!mini)} icon={MapIcon} size={14} />
            <span className="s-optional">
              {d.items.length} objects · {frames.length} frames
            </span>
            <span className="grow" />
            <ZoomControls v={v} fit={fit} />
          </div>
        </div>
        {open && <button className="s-dismiss" aria-label="Close inspector" onClick={() => panel(false)} />}
        <div className="s-inspector">
          <DockEdge />
          <div className="s-section-tabs">
            <Tabs value={tab} options={['Properties', 'Frames']} set={show} />
            <IconButton
              label="Close panels"
              icon={PanelRightClose}
              size={15}
              run={() => {
                panel(false)
                if (!matchMedia('(max-width: 860px)').matches) hide(true)
              }}
            />
          </div>
          <div ref={editing} className="s-scroll">
            {tab === 'Frames' ? (
              <>
                <FrameList
                  {...controls}
                  open={() => log(true)}
                  addFrame={addFrame}
                  starter={() => starter(true)}
                  stamp={refresh}
                />
                {values && i?.type === 'frame' && (
                  <>
                    {i.locked ? (
                      <button className="s-secondary" onClick={() => values.set({ locked: false }, 'Unlock')}>
                        Unlock {i.name}
                      </button>
                    ) : (
                      <>
                        <Group
                          title="Shot"
                          always
                          trail={
                            <IconButton
                              icon={Copy}
                              label="Duplicate shot"
                              run={() => {
                                w.duplicate()
                                if (w.record) v.show(bounds(w.record))
                              }}
                            />
                          }
                        >
                          <input
                            maxLength={160}
                            aria-label="Frame title"
                            value={i.name}
                            onChange={(e) => values.set({ name: e.target.value }, 'Title', 'name')}
                          />
                          <ShotFields {...values} board />
                          <label className="bd-option">
                            <input
                              type="checkbox"
                              checked={i.carry !== false}
                              onChange={(e) => values.set({ carry: e.target.checked }, 'Frame movement')}
                            />{' '}
                            Move content with frame
                          </label>
                          <div className="s-strip">
                            {[
                              [16, 9],
                              [9, 16],
                              [1, 1],
                              [4, 3],
                            ].map(([a, b]) => (
                              <button
                                className="s-chip grow"
                                key={a + '-' + b}
                                onClick={() => values.set({ h: (i.w * b) / a }, 'Set ratio')}
                              >
                                {a}:{b}
                              </button>
                            ))}
                          </div>
                        </Group>
                        <ShotLog {...values} />
                        <Transform {...values} doc={d} align={w} />
                      </>
                    )}
                  </>
                )}
              </>
            ) : selected > 1 ? (
              <>
                <Selection w={w} />
                <div className="s-pad">
                  <button className="s-chip" onClick={tile}>
                    <LayoutGrid size={14} /> Arrange as grid
                  </button>
                  <button className="s-chip" onClick={frameSelection}>
                    <Frame size={14} /> Frame selection
                  </button>
                </div>
              </>
            ) : values && i ? (
              i.locked ? (
                <div className="s-pad">
                  <button className="s-secondary" onClick={() => values.set({ locked: false }, 'Unlock')}>
                    Unlock {i.name}
                  </button>
                </div>
              ) : (
                <>
                  <LinkedNote w={w} />
                  {i.opens && <ProjectTools w={w} i={i} play={() => play(i.id)} />}
                  {['tasks', 'note', 'link'].includes(i.type) && !i.opens && (
                    <CardTools w={w} {...values} plan={() => plan(i.id)} />
                  )}
                  {i.type === 'text' && <TypeTools {...values} />}
                  {i.type === 'palette' && <PaletteTools w={w} {...values} />}
                  {isClip(i) && (
                    <Group title={i.type === 'audio' ? 'Audio reference' : 'Video reference'} always>
                      <input
                        aria-label="Reference name"
                        value={i.name}
                        maxLength={160}
                        onChange={(e) => values.set({ name: e.target.value }, 'Reference name', 'name')}
                      />
                      <button className="s-secondary" onClick={() => deckItem(i)}>
                        <Play size={14} />
                        Play & trim
                      </button>
                      {i.type === 'audio' && (
                        <>
                          <button
                            className="s-chip"
                            aria-pressed={soundtrack?.item === i}
                            onClick={() =>
                              s.update(
                                {
                                  score:
                                    soundtrack?.item === i
                                      ? undefined
                                      : { item: i.id, repeat: false, fade: 0.2 },
                                },
                                'Set storyboard soundtrack',
                              )
                            }
                          >
                            <Headphones size={14} />
                            {soundtrack?.item === i ? 'Remove soundtrack' : 'Use as soundtrack'}
                          </button>
                          {soundtrack?.item === i && (
                            <button className="s-chip" disabled={!frames.length} onClick={syncShots}>
                              <AudioLines size={14} />
                              Time shots to music
                            </button>
                          )}
                        </>
                      )}
                    </Group>
                  )}
                  {i.type === 'image' && (
                    <Group title="Reference" always>
                      <Num
                        label="Number of colors"
                        min={2}
                        max={12}
                        value={count}
                        set={(n) => number(Math.floor(n))}
                      />
                      <button className="s-chip" onClick={() => palette(i)}>
                        <Palette size={14} /> Extract palette
                      </button>
                      <Select
                        label="Image fit"
                        value={i.fit || 'stretch'}
                        values={['contain', 'cover', 'stretch'] as const}
                        set={(fit) => values.set({ fit })}
                      />
                    </Group>
                  )}
                  {i.from ? (
                    <Group title="Connector" always>
                      <Color
                        label="Line color"
                        value={i.color}
                        set={(color) => values.set({ color }, 'Line color', 'color')}
                      />
                      <Num
                        label="Thickness"
                        min={1}
                        max={140}
                        value={i.outline || 4}
                        set={(outline) => values.set({ outline }, 'Line width', 'outline')}
                      />
                      <button
                        className="s-chip"
                        aria-pressed={i.arrow}
                        onClick={() => values.set({ arrow: !i.arrow })}
                      >
                        Arrowhead
                      </button>
                      <button className="s-chip" onClick={() => values.set({ from: i.to, to: i.from })}>
                        Reverse direction
                      </button>
                    </Group>
                  ) : (
                    <>
                      {(i.type === 'shape' || i.type === 'path') && <ShapeTools {...values} />}
                      <Transform {...values} doc={d} align={w} initial={i.type === 'image'} />
                      <Appearance {...values} initial={false} />
                      {i.type === 'image' && <Grading w={w} {...values} />}
                    </>
                  )}
                </>
              )
            ) : (
              <>
                <Group title="Board" always>
                  <Color
                    label="Surface"
                    value={d.background === 'transparent' ? '#202226' : d.background}
                    set={(background) => s.update({ background }, 'Surface', 'background')}
                  />
                  <Help>
                    Double-click a blank spot for a note. Drop in or paste pictures, sounds, videos, links,
                    colors and fonts.
                  </Help>
                  <button className="s-chip" onClick={w.import}>
                    <ImagePlus size={15} /> Pin media
                  </button>
                  <button className="s-chip" onClick={() => addProject(true)}>
                    <MonitorPlay size={15} /> Add a Forma project
                  </button>
                  <button className="s-chip" onClick={() => w.show('shelf')}>
                    Open media shelf
                  </button>
                </Group>
                {soundtrack && (
                  <Group title="Soundtrack" always>
                    <button className="s-chip" onClick={() => deckItem(soundtrack.item)}>
                      <Headphones size={14} />
                      {soundtrack.item.name}
                    </button>
                    <button className="s-chip" disabled={!frames.length} onClick={syncShots}>
                      <AudioLines size={14} /> Time shots to music
                    </button>
                  </Group>
                )}
                <Group title="Plan a sequence" always>
                  <Help>
                    Frame parts of your board, present them in order or send them to a new video timeline.
                  </Help>
                  <button className="s-chip" onClick={() => starter(true)}>
                    <Clapperboard size={14} /> Start from template
                  </button>
                  <button className="s-chip" onClick={addFrame}>
                    <Frame size={14} /> Draw a frame
                  </button>
                </Group>
              </>
            )}
          </div>
          <Layers w={w} focus={focus} extra={arrange} add={addTools} />
        </div>
      </div>
    </div>
  )
}
