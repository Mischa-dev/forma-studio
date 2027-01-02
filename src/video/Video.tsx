import { demo } from '../demo/flag'
import { tone } from '../look/look'
import FilmMixer from './FilmMixer'
import { BeatPanel } from './BeatPanel'
import { editCommands, RangePanel, FreezePanel } from './EditPanel'
import { arrangeMusic } from './transfer'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { titleLooks } from './titles'
import {
  Blend,
  Camera,
  Spline,
  PanelRight,
  PanelLeft,
  ChevronDown,
  Type,
  FolderInput,
  Maximize2,
  Minimize2,
  Diamond,
  AudioLines,
  Plus,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Play,
  Pause,
  Repeat,
  Volume2,
  VolumeX,
  Scissors,
  Captions,
  MicVocal,
  Music,
  Scan,
  Settings2,
  Flag,
  LoaderCircle,
} from 'lucide-react'
import { type Item, accents, clamp, timecode } from '../suite/model'
import { type WorkProps, useTools } from '../suite/workbench'
import { useDoc } from '../suite/session'
import { anyFile } from '../fileKinds'
import { type Command, IconButton, Popup, cx, useHotkeys, trackPointer } from '../suite/widgets'
import { Stage, useViewport } from '../suite/Stage'
import { replaceItems } from '../suite/geometry'
import { Desk } from './Desk'
import { usePlayer } from './Player'
import { tween, modify, stack, unlocked } from './timeline'
import Timeline, { type DeskProps, mimeDrag, trackCommands } from './TimelineView'
import Details from './Inspector'
import MediaBin, { titleCommands, Voiceover } from './MediaBin'
import VideoOutput from './VideoOutput'
import { SlidersHorizontal, ScanLine, ScanSearch, MonitorPlay } from 'lucide-react'
import './video.css'
import './looks.css'

const SequencePanel = lazy(() => import('./SequencePanel'))
const MotionGraph = lazy(() => import('./animation/Editor'))
const ProxyPanel = lazy(() => import('./ProxyPanel'))
const VideoRepair = lazy(() => import('../repair/Bridge').then((m) => ({ default: m.VideoRepair })))
const CaptionsPanel = lazy(() => import('./Captions'))
const LyricFilm = lazy(() => import('../lyrics/LyricFilm'))
const RecordPanel = lazy(() => import('./RecordPanel'))
const WindowPanel = lazy(() => import('./WindowPanel'))
function Monitor({ desk }: DeskProps) {
  const { player: p, d, s } = desk,
    state = usePlayer(p)
  const { time: t } = desk,
    tool = desk.snapshot()
  const v = useViewport(d.width, d.height, 18)
  const video = useRef<HTMLDivElement>(null)
  const [large, size] = useState(false)
  const [full, screen] = useState(false)
  const span = p.duration
  const items = stack(d, Math.min(t, span - 0.00001)).map((i) => ({
    ...tween(p.transformItem(i), t),
    locked: !unlocked(d, i),
  }))
  const [a, b] = p.range
  useEffect(() => {
    v.show()
  }, [d.width, d.height])
  useEffect(() => {
    const change = () => {
      screen(!!document.fullscreenElement)
      v.show()
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await video.current?.requestFullscreen()
    } catch {
      s.tell('This browser didn’t allow full screen. Try clicking the button again.')
    }
  }
  const view = v.view
  const bar = (
    <div className="vm-transport">
      <div className="s-strip">
        <span className="vm-time">{timecode(t, d.fps)}</span>
        <span className="vm-span">{timecode(span, d.fps)}</span>
      </div>
      <div className="s-strip vm-buttons">
        <IconButton icon={SkipBack} label="Jump to previous edit" run={() => desk.prevEdit(-1)} size={14} />
        <IconButton icon={StepBack} label="Previous frame" run={() => p.step(-1)} size={15} />
        <IconButton
          icon={state.waiting ? LoaderCircle : state.running ? Pause : Play}
          label={state.running ? 'Pause  Space' : 'Play  Space'}
          disabled={!span}
          cls="vm-play"
          run={p.toggle}
          size={16}
        />
        <IconButton icon={StepForward} label="Next frame" run={() => p.step(1)} size={15} />
        <IconButton icon={SkipForward} label="Jump to next edit" run={() => desk.prevEdit(1)} size={14} />
      </div>
      <div className="s-strip vm-options">
        <IconButton label="Loop range" icon={Repeat} active={state.loop} run={p.loopRange} size={15} />
        <IconButton
          label="Mute monitor"
          icon={state.monitor ? Volume2 : VolumeX}
          active={!state.monitor}
          run={p.monitor}
          size={15}
        />
        <IconButton label="Full screen" icon={full ? Minimize2 : Maximize2} run={fullscreen} size={14} />
      </div>
    </div>
  )
  return (
    <div className="s-center vm" ref={video}>
      <Stage
        label="Video monitor"
        s={s}
        v={v}
        items={items}
        tool={state.running || full ? 'preview' : 'move'}
        accent={tone(accents.video)}
        noSpace
        noSelection={state.running || full}
        start={() => {
          if (state.running || full) {
            p.toggle()
            return true
          }
        }}
        dbl={(q, i) => {
          if (i) desk.focus(i)
          else void fullscreen()
        }}
        onDrop={(_, dt) => {
          const src = d.sources.find((q) => q.id === dt.getData(mimeDrag))
          if (src) desk.place(src, t)
          else if (dt.files.length) void desk.w.bring([...dt.files], { x: t, y: 0 })
        }}
        change={(changed, label, group) => {
          const next = changed.map((q) => {
            const old = d.items.find((v) => v.id === q.id)!
            const visible = items.find((x) => x.id === q.id)!
            const patch: Partial<Item> = {}
            for (const k of [
              'x',
              'y',
              'w',
              'h',
              'rotation',
              'scale',
              'size',
              'tracking',
              'outline',
              'radius',
              'shadow',
              'shadowX',
              'shadowY',
            ] as const) {
              if (visible[k] !== q[k] && q[k] !== undefined) (patch[k] as number) = q[k]!
            }
            return modify(old, patch, t, d.fps, tool.auto)
          })
          s.edit(replaceItems(d, next), label, group)
        }}
      >
        <canvas
          ref={p.attach}
          className="vm-frame"
          style={{ left: view.x, top: view.y, width: d.width * view.zoom, height: d.height * view.zoom }}
        />
      </Stage>
      {!span && (
        <div className="s-empty-stage">
          <button className="s-secondary" onClick={desk.w.import}>
            <FolderInput size={15} /> Import media
          </button>
          <button className="s-secondary" onClick={desk.record}>
            <Camera size={15} /> Record
          </button>
        </div>
      )}
      <div
        className="vm-scrub"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const seek = (x: number) => p.seek(((x - r.left) / r.width) * span)
          seek(e.clientX)
          trackPointer(e, (m) => seek(m.clientX))
        }}
      >
        <div style={{ width: (span ? (100 * t) / span : 0) + '%' }} />
        {span > 0 && (a > 0 || b < span) && (
          <span style={{ left: (a / span) * 100 + '%', width: (100 * (b - a)) / span + '%' }} />
        )}
      </div>
      {bar}
    </div>
  )
}

function Header({ desk }: DeskProps) {
  const { player: p } = desk
  const proxies = useSyncExternalStore(p.proxies.subscribe, p.proxies.snapshot)
  const { quality } = usePlayer(p),
    state = useSyncExternalStore(desk.subscribe, desk.snapshot)
  return (
    <div className="s-context">
      <div className="s-context-scroll">
        <IconButton
          icon={PanelLeft}
          label="Toggle media bin"
          active={state.showBin}
          run={() => desk.set({ showBin: !state.showBin, showDetails: false })}
          cls="vb-close"
        />
        <IconButton icon={FolderInput} label="Import media" run={desk.w.import}>
          Import
        </IconButton>
        <Popup label="Timeline edits" commands={editCommands(desk)}>
          <Scissors size={15} />
          <span>Edits</span>
          <ChevronDown size={12} />
        </Popup>
        <Popup label="Add graphic" commands={titleCommands(desk)}>
          <Type size={15} />
          <span>Graphics</span>
          <ChevronDown size={12} />
        </Popup>
        <IconButton icon={Blend} label="Transitions  Shift T" run={() => desk.transitions()}>
          <span className="vt-long">Transitions</span>
        </IconButton>
        <IconButton icon={Captions} label="Lyrics & captions" run={desk.captions}>
          <span className="vt-long">Lyrics & captions</span>
        </IconButton>
        {!demo && (
          <IconButton icon={MicVocal} label="Lyric film" run={desk.lyricFilm}>
            <span className="vt-long">Lyric film</span>
          </IconButton>
        )}
        <IconButton icon={Plus} label="Add caption" run={() => desk.newGraphic('caption')}>
          <span>Caption</span>
        </IconButton>
        <IconButton icon={Camera} label="Record screen or camera" run={desk.record}>
          Record
        </IconButton>
        <Voiceover desk={desk} />
        <IconButton icon={SlidersHorizontal} label="Sound mixer" run={() => desk.set({ sheet: 'mixer' })}>
          Mixer
        </IconButton>
        <IconButton
          label="Cut to beat"
          icon={Music}
          run={() => {
            p.pause()
            desk.set({ sheet: 'beat' })
          }}
        >
          Cut to beat
        </IconButton>
        <i />
        <IconButton icon={Spline} label="Curve editor" run={desk.curves} disabled={!desk.i}>
          <span className="vt-long">Curves</span>
        </IconButton>
        <IconButton icon={Diamond} label="Set keyframe  K" disabled={!desk.i} run={() => desk.addKey()}>
          <span className="vt-long">Key</span>
        </IconButton>
      </div>
      <div className="s-strip">
        {(proxies.busy || proxies.count > 0) && (
          <IconButton
            label="Manage playback proxies"
            icon={MonitorPlay}
            active={proxies.enabled && quality < 16384}
            run={() => desk.set({ sheet: 'proxies' })}
          >
            {proxies.busy ? (
              Math.round(proxies.progress * 100) + '%'
            ) : (
              <span className="vt-long">{proxies.enabled && quality < 16384 ? 'Proxy' : 'Original'}</span>
            )}
          </IconButton>
        )}
        <Popup
          label="Preview quality"
          resumePlaybackKeys
          align="right"
          commands={[
            {
              name: 'Playback proxies',
              icon: MonitorPlay,
              keys: 'Shift P',
              run: () => desk.set({ sheet: 'proxies' }),
            },
            ...[480, 720, 960, 1280, 1920, 16384].map((n) => ({
              name: n === 16384 ? 'Full resolution' : n + ' px preview',
              run: () => p.quality(n),
              active: n === quality,
            })),
          ]}
        >
          <span className="vt-long">Preview</span>
          {quality === 16384 ? 'Full' : quality + 'px'}
          <ChevronDown size={13} />
        </Popup>
        <IconButton
          icon={PanelRight}
          label="Toggle inspector"
          active={state.showDetails}
          run={() => desk.set({ showDetails: !state.showDetails, showBin: false })}
          cls="vb-close"
        />
      </div>
    </div>
  )
}

export default function Video({ w }: WorkProps) {
  const [desk] = useState(() => new Desk(w))
  const { s, player: p } = desk
  const { doc: d, selection } = useDoc(s)
  const state = useSyncExternalStore(desk.subscribe, desk.snapshot)
  const [timeline, height] = useState<number>()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => p.init(), [p])
  useEffect(() => desk.footage.init(), [desk])
  useEffect(() => {
    let k = p.snapshot().serial
    return p.subscribe(() => {
      if (p.snapshot().serial !== k) {
        k = p.snapshot().serial
        desk.set({})
      }
    })
  }, [p])
  const commands: Command[] = [
    {
      name: 'Playback proxies',
      icon: MonitorPlay,
      keys: 'Shift P',
      hint: 'Build smaller video files for faster editing',
      run: () => desk.set({ sheet: 'proxies' }),
    },
    {
      name: 'Lyrics & captions',
      icon: Captions,
      keys: 'Shift C',
      hint: 'Tap words, time subtitles or import lyrics',
      run: desk.captions,
    },
    ...(demo
      ? []
      : [
          {
            name: 'Lyric film',
            icon: MicVocal,
            hint: 'Time a song’s words to the singing and set them in motion',
            run: desk.lyricFilm,
          },
        ]),
    {
      name: 'Record screen or camera',
      icon: Camera,
      hint: 'Put a new recording straight on the timeline',
      run: desk.record,
    },
    { name: 'Masks & tracking', keys: 'Shift M', icon: ScanLine, run: () => desk.windows() },
    { name: 'Mask an object', icon: ScanSearch, run: () => desk.windows('object') },
    { name: 'Sample chroma key', icon: Scan, run: () => desk.windows('keyer') },
    {
      name: 'Audio repair',
      icon: AudioLines,
      hint: 'Select and clean up a sound in the spectrum',
      run: desk.repair,
    },
    {
      name: 'Sound mixer',
      icon: SlidersHorizontal,
      keys: 'Shift X',
      run: () => desk.set({ sheet: 'mixer' }),
    },
    { name: 'Play / pause', icon: Play, keys: 'Space', run: p.toggle },
    { name: 'Rewind to in', icon: SkipBack, keys: 'Home', run: p.rewind },
    { name: 'Previous frame', icon: StepBack, keys: '←', run: () => p.step(-1) },
    { name: 'Next frame', icon: StepForward, keys: '→', run: () => p.step(1) },
    ...editCommands(desk),
    {
      name: 'Transitions',
      icon: Blend,
      keys: 'Shift T',
      hint: 'Choose how one clip leads into the next',
      run: () => desk.transitions(),
    },
    { name: 'Loop', keys: 'L', run: p.loopRange },
    { name: 'Add marker', icon: Flag, keys: 'M', run: () => desk.mark() },
    {
      name: 'Curve editor',
      icon: Spline,
      keys: 'Shift G',
      hint: 'Edit motion and audio keyframes',
      run: desk.curves,
      disabled: !desk.i,
    },
    { name: 'Add keyframe', icon: Diamond, keys: 'K', run: () => desk.addKey(), disabled: !desk.i },
    { name: 'Select tool', keys: 'V', run: () => desk.set({ tool: 'select' }) },
    { name: 'Blade tool', keys: 'B', run: () => desk.set({ tool: 'razor' }) },
    { name: 'Slip tool', keys: 'Y', run: () => desk.set({ tool: 'slip' }) },
    { name: 'Toggle snapping', keys: 'N', run: () => desk.set({ snap: !desk.snapshot().snap }) },
    { name: 'Split at playhead', keys: 'S', icon: Scissors, run: () => desk.razor() },
    { name: 'Trim start to playhead', keys: 'Q', run: () => desk.trimHere('in') },
    { name: 'Trim end to playhead', keys: 'W', run: () => desk.trimHere('out') },
    { name: 'Duplicate selection', keys: '⌘ D', run: desk.duplicate },
    { name: 'Ripple delete', keys: '⇧ ⌫', run: () => desk.delete(true) },
    { name: 'Rolling edit', keys: 'R', run: () => desk.set({ tool: 'roll' }) },
    {
      name: 'Sequence settings',
      icon: Settings2,
      run: () => desk.set({ panel: 'Sequence', showDetails: true, showBin: false }),
    },
  ]
  useTools(w, {
    cover: async () => p.canvas || undefined,
    time: () => p.time,
    afterPlan: ({ time }) => p.seek(time, true),
    locate: ({ time }) => {
      if (time != null) {
        p.pause()
        p.seek(time, true)
      }
    },
    accept: anyFile,
    commands: [
      ...commands.map((c) => ({ ...c, group: 'Editing' })),
      ...titleCommands(desk).map((c) => ({ ...c, group: 'Graphics' })),
      ...Object.keys(titleLooks).map((name) => ({
        name: 'Title · ' + name,
        icon: Type,
        run: () => desk.addTitle(name),
        group: 'Animated titles',
      })),
      ...trackCommands(desk).map((c) => ({ ...c, group: 'Tracks' })),
    ],
    bring: async (files, at, seconds) => desk.addSources(files, at, seconds),
    transferred: (data) => {
      const doc = arrangeMusic(s.doc, data)
      if (doc !== s.doc) {
        s.edit(doc, 'Arrange soundtrack')
        desk.select(undefined)
      }
    },
    export: () => <VideoOutput desk={desk} />,
    send: () => <VideoOutput desk={desk} send />,
    beforeLeave: p.pause,
    playing: () => p.running,
  })
  useHotkeys((key, e) => {
    const one = commands.find((c) => c.keys?.toLowerCase() === key && key.length === 1)
    if (one && !one.disabled) {
      one.run()
      return true
    }
    switch (key) {
      case ' ':
        p.toggle()
        break
      case 'home':
        p.rewind()
        break
      case 'end':
        p.seek(p.duration, true)
        break
      case 'alt+x':
        p.clear()
        break
      case 'shift+p':
        desk.set({ sheet: 'proxies' })
        break
      case 'shift+c':
        desk.captions()
        break
      case 'shift+g':
        desk.curves()
        break
      case 'shift+m':
        desk.windows()
        break
      case 'shift+t':
        desk.transitions()
        break
      case 'shift+x':
        desk.set({ sheet: 'mixer' })
        break
      case 'shift+s':
        desk.razor([])
        break
      case 'shift+r':
        if (p.duration) {
          p.pause()
          desk.set({ sheet: 'range' })
        }
        break
      case 'arrowleft':
      case 'shift+arrowleft':
        p.step(e.shiftKey ? -10 : -1)
        break
      case 'arrowright':
      case 'shift+arrowright':
        p.step(e.shiftKey ? 10 : 1)
        break
      case 'alt+arrowleft':
        desk.nudge(-1)
        break
      case 'alt+arrowright':
        desk.nudge(1)
        break
      case 'arrowup':
        desk.prevEdit(-1)
        break
      case 'arrowdown':
        desk.prevEdit(1)
        break
      case 'mod+a':
        w.all()
        break
      case 'mod+d':
        desk.duplicate()
        break
      case 'mod+c':
        desk.copy()
        break
      case 'mod+x':
        desk.copy()
        desk.delete()
        break
      case 'mod+v':
        return desk.paste()
      case 'backspace':
      case 'delete':
      case 'shift+backspace':
      case 'shift+delete':
        desk.delete(e.shiftKey)
        break
      case 'escape':
        desk.set({ tool: 'select', showBin: false, showDetails: false })
        w.escape()
        break
      case 'mod+0':
        desk.set({ scale: 0 })
        break
      default:
        return false
    }
    return true
  })
  return (
    <div
      ref={root}
      className={cx(
        's-editor movie-editor',
        state.showDetails && 'inspector-open',
        state.showBin && 'bin-open',
      )}
    >
      <Header desk={desk} />
      {state.sheet === 'curves' && (
        <Suspense fallback={null}>
          <MotionGraph desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'proxies' && (
        <Suspense fallback={null}>
          <ProxyPanel desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'repair' && (
        <Suspense fallback={null}>
          <VideoRepair desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'captions' && (
        <Suspense fallback={null}>
          <CaptionsPanel desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'lyric film' && (
        <Suspense fallback={null}>
          <LyricFilm desk={desk} />
        </Suspense>
      )}
      {(state.sheet === 'Transcript cut' ||
        state.sheet === 'Multicam' ||
        state.sheet === 'Nested sequences') && (
        <Suspense fallback={null}>
          <SequencePanel key={state.sheet} desk={desk} mode={state.sheet} />
        </Suspense>
      )}
      {state.sheet === 'range' && <RangePanel desk={desk} />}
      {state.sheet === 'freeze' && <FreezePanel desk={desk} />}
      {(state.sheet === 'masks' || state.sheet === 'keyer' || state.sheet === 'object') && (
        <Suspense fallback={null}>
          <WindowPanel desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'record' && (
        <Suspense fallback={null}>
          <RecordPanel desk={desk} />
        </Suspense>
      )}
      {state.sheet === 'mixer' && <FilmMixer desk={desk} />}
      {state.sheet === 'beat' && <BeatPanel desk={desk} />}
      <div className="s-main">
        <MediaBin desk={desk} />
        <Monitor desk={desk} />
        {(state.showBin || state.showDetails) && (
          <button
            className="s-dismiss"
            aria-label="Dismiss drawer"
            onClick={() => desk.set({ showDetails: false, showBin: false })}
          />
        )}
        <Details desk={desk} />
      </div>
      <div
        className="vt-grab"
        role="separator"
        tabIndex={0}
        aria-label="Timeline height"
        aria-orientation="horizontal"
        aria-valuemin={100}
        aria-valuenow={Math.round(timeline || 266)}
        onKeyDown={(e) => {
          const step = (e.shiftKey ? 60 : 20) * (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0)
          if (!step || e.altKey || e.ctrlKey || e.metaKey) return
          e.preventDefault()
          const now = e.currentTarget.nextElementSibling!.getBoundingClientRect().height
          const room = root.current!.getBoundingClientRect().height
          height(clamp(now + step, 100, Math.max(125, room - 220)))
        }}
        title="Drag to resize timeline. Double-click to reset."
        onDoubleClick={() => height(undefined)}
        onPointerDown={(e) => {
          const el = e.currentTarget.nextElementSibling!,
            size = el.getBoundingClientRect().height
          const parent = root.current!.getBoundingClientRect()
          trackPointer(e, (_, x, y) => height(clamp(size - y, 100, Math.max(125, parent.height - 220))))
        }}
      >
        <span />
      </div>
      <div className="vt-size" style={{ height: timeline }}>
        <Timeline desk={desk} />
      </div>
    </div>
  )
}
