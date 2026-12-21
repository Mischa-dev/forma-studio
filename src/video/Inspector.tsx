import { DockEdge } from '../suite/Dock'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import {
  Spline,
  Lock,
  LockOpen,
  PanelRightClose,
  Volume2,
  VolumeX,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Plus,
  Trash2,
  Play,
  Eye,
  EyeOff,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Unlink,
  SquareDashed,
  Maximize2,
  Scissors,
} from 'lucide-react'
import { type Item, type Keyframe, type Lane, motions, transitions, clamp, timecode } from '../suite/model'
import { ShotFields, ShotLog } from '../suite/ShotFields'
import { TypeTools, ShapeTools, Transform, Appearance, Grading, Compositing } from '../suite/Inspector'
import { IconButton, Group, Help, Tabs, Num, Color, Select, Slider, Reset, cx } from '../suite/widgets'
import { Scopes } from '../suite/ColorTools'
import { type DeskProps } from './TimelineView'
import { usePlayer } from './Player'
import {
  local,
  frame,
  canHear,
  hasAudio,
  trim,
  keyAt,
  setKey,
  byTrack,
  unlocked,
  changeSpeed,
} from './timeline'
const panels = ['Clip', 'Color', 'Motion', 'Sound', 'Sequence'] as const
const easeTypes = ['linear', 'smooth', 'in', 'out', 'hold'] as const
function Timing({ desk, i }: { i: Item } & DeskProps) {
  const { d } = desk
  const source = d.sources.find((x) => x.id === i.source)
  const max = source?.duration ? Math.max(0.001, (source.duration - i.offset) / i.speed) : 86400 - i.start
  const show = canHear(i)
  return (
    <Group title="Timing" always>
      <div className="s-grid2">
        <Num
          label="Start"
          compact
          value={i.start}
          min={0}
          step={0.01}
          unit="s"
          max={86400 - i.duration}
          set={(v) => desk.prop({ start: frame(v, d.fps) }, 'Clip start', 'start')}
        />
        <Num
          label="Duration"
          compact
          caption="Len"
          value={i.duration}
          unit="s"
          step={0.01}
          min={Math.min(max, 1 / d.fps)}
          max={max}
          set={(v) => {
            const next = trim(i, i.start, i.start + Math.max(1 / d.fps, frame(v, d.fps)), d.fps, source)
            desk.s.patch(i.id, { duration: next.duration, keys: next.keys }, 'Duration', i.id + 'duration')
          }}
        />
      </div>
      {i.type === 'text' && (
        <Select
          label="Title reveal"
          values={['None', 'Letters', 'Words'] as const}
          value={i.titleReveal || 'None'}
          set={(value) => desk.prop({ titleReveal: value === 'None' ? undefined : value }, 'Title reveal')}
        />
      )}
      {show && source && (
        <>
          <Num
            label="Source in"
            unit="s"
            value={i.offset}
            step={0.01}
            min={0}
            max={Math.max(0, source.duration - i.duration * i.speed)}
            set={(offset) => desk.prop({ offset }, 'Slip', 'offset')}
          />
          <Slider
            label="Playback speed"
            min={0.1}
            max={4}
            step={0.05}
            unit="×"
            reset={1}
            value={i.speed}
            set={(v) => desk.s.patch(i.id, changeSpeed(i, v), 'Speed', i.id + 'speed')}
          />
          {i.type === 'video' && (
            <>
              <button
                className="s-chip"
                aria-pressed={!!i.flow}
                onClick={() => desk.prop({ flow: !i.flow }, 'Optical flow')}
                disabled={!i.flow && (source.width || 0) * (source.height || 0) > 2500000}
              >
                Optical flow
              </button>
              <Help>
                Interpolate frame and movie exports for slow motion. The live monitor uses original frames.
                Max 2.5 MP per source frame. Check fast edges for distortion.
              </Help>
            </>
          )}
        </>
      )}
    </Group>
  )
}
function TransitionTools({ desk, i }: { i: Item } & DeskProps) {
  return (
    <Group
      title="Transitions"
      initial={false}
      trail={
        <Reset
          label="Reset transitions"
          run={() =>
            desk.prop(
              { transitionIn: 'none', transitionOut: 'none', fadeIn: 0, fadeOut: 0 },
              'Remove transitions',
            )
          }
        />
      }
    >
      {(['In', 'Out'] as const).map((side) => {
        const k = ('transition' + side) as 'transitionIn' | 'transitionOut',
          f = ('fade' + side) as 'fadeIn' | 'fadeOut'
        return (
          <div key={side} className="vi-transition">
            <Select
              label={side}
              value={i[k] || 'none'}
              values={transitions}
              set={(v) =>
                desk.prop(
                  { [k]: v, [f]: v === 'none' ? 0 : i[f] || Math.min(i.duration * 0.4, 0.5) },
                  'Transition',
                )
              }
            />
            {i[k] && i[k] !== 'none' && (
              <Num
                label={side + ' duration'}
                unit="s"
                step={0.05}
                min={0.01}
                max={i.duration}
                value={i[f] || 0}
                set={(n) => desk.prop({ [f]: n }, 'Transition time', f)}
              />
            )}
          </div>
        )
      })}
      <Help>For a dissolve, overlap two picture clips and fade in the upper clip.</Help>
    </Group>
  )
}
function KeyTools({ desk, i }: { i: Item } & DeskProps) {
  const { s, player: p, d } = desk
  const { auto } = desk.snapshot()
  const t = local(i, p.time)
  const keys = i.keys || [],
    sorted = keys.slice().sort((a, b) => a.at - b.at)
  const k = keyAt(i, p.time, d.fps)
  // The editing key can be near a snapped frame. Navigate from the actual
  // playhead so arrows still move in the right direction between frames.
  const previous = sorted.findLast((q) => q.at < t - 1e-7),
    next = sorted.find((q) => q.at > t + 1e-7)
  function setKeyAt(old: Keyframe, q: Partial<Keyframe>) {
    const changed = keys.map((a) => (a.id === old.id ? { ...a, ...q } : a)).sort((a, b) => a.at - b.at)
    s.patch(i.id, { keys: changed }, 'Edit keyframe')
  }
  function preset(name: string) {
    const scale = i.scale
    const values: Record<string, Keyframe['values'][]> = {
      'Push in': [{ scale }, { scale: Math.min(100, scale * 1.32) }],
      'Pull back': [{ scale: Math.min(100, scale * 1.32) }, { scale }],
      'Pan left': [
        { scale: Math.min(100, scale * 1.25), x: i.x + d.width * 0.11 },
        { scale: Math.min(100, scale * 1.25), x: i.x - d.width * 0.11 },
      ],
      Rotate: [{ rotation: i.rotation }, { rotation: i.rotation + 360 }],
      'Pop in': [
        { opacity: 0, scale: scale * 0.54 },
        { opacity: 1, scale: Math.min(100, scale * 1.08) },
        { opacity: 1, scale },
      ],
      'Drift up': [
        { y: i.y + d.height * 0.16, opacity: 0 },
        { y: i.y, opacity: 1 },
      ],
    }
    const entries = values[name]
    const affected = Object.keys(entries[0]) as (keyof Keyframe['values'])[]
    const keep = keys
      .map((k) => {
        const v = { ...k.values }
        for (const a of affected) delete v[a]
        return { ...k, values: v }
      })
      .filter((k) => Object.keys(k.values).length)
    let next = { ...i, keys: keep } as Item
    const length = name === 'Pop in' || name === 'Drift up' ? Math.min(1, i.duration) : i.duration
    entries.forEach((values, j) => {
      next = setKey(
        next,
        i.start + frame((j / (entries.length - 1)) * length, d.fps),
        d.fps,
        values,
        name === 'Rotate' ? 'linear' : 'smooth',
        'frame',
      )
    })
    s.patch(i.id, { keys: next.keys }, 'Animation · ' + name)
  }
  return (
    <>
      <Group
        title="Keyframes"
        always
        trail={
          <button className="s-chip" aria-pressed={auto} onClick={() => desk.set({ auto: !auto })}>
            Auto-key
          </button>
        }
      >
        <div className="s-strip">
          <IconButton
            icon={ChevronLeft}
            label="Previous keyframe"
            disabled={!previous}
            run={() => previous && p.seek(i.start + previous.at, true)}
          />
          <button
            className="s-chip grow"
            aria-pressed={!!k}
            onClick={() => (k ? desk.removeKey(k) : desk.addKey())}
          >
            <Diamond size={13} fill={k ? 'currentColor' : 'none'} />
            {k ? 'Remove key' : 'Add keyframe'}
          </button>
          <IconButton
            icon={ChevronRight}
            label="Next keyframe"
            disabled={!next}
            run={() => next && p.seek(i.start + next.at, true)}
          />
        </div>
        <div
          className="vi-keyline"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            p.seek(i.start + (i.duration * (e.clientX - r.left)) / r.width)
          }}
        >
          <i style={{ left: (100 * t) / i.duration + '%' }} />
          {sorted.map((v) => (
            <button
              key={v.id}
              title={timecode(v.at, d.fps)}
              aria-label={'Go to keyframe ' + timecode(v.at, d.fps)}
              className={cx(k?.id === v.id && 'on')}
              style={{ left: (v.at / i.duration) * 100 + '%' }}
              onClick={(e) => {
                e.stopPropagation()
                p.seek(i.start + v.at, true)
              }}
            >
              <Diamond size={11} fill="currentColor" />
            </button>
          ))}
        </div>
        <button className="s-chip" onClick={desk.curves}>
          <Spline size={14} />
          Open curve editor
        </button>
        {k ? (
          <>
            <Select
              label="Easing"
              value={k.curves && Object.keys(k.curves).length ? 'custom' : k.ease}
              values={
                k.curves && Object.keys(k.curves).length ? ([...easeTypes, 'custom'] as const) : easeTypes
              }
              set={(ease) => {
                if (ease !== 'custom') setKeyAt(k, { ease, curves: undefined })
              }}
            />
            <Num
              label="Key time"
              unit="s"
              step={0.01}
              min={0}
              max={i.duration}
              value={k.at}
              set={(at) => {
                setKeyAt(k, { at })
                p.seek(i.start + at, true)
              }}
            />
          </>
        ) : (
          <Help>
            Set a key, move the playhead, then change a value. Auto-key adds keys for new properties too.
          </Help>
        )}
        {keys.length > 0 && (
          <button className="s-chip" onClick={() => s.patch(i.id, { keys: [] }, 'Clear animation')}>
            Clear {keys.length} keys
          </button>
        )}
      </Group>
      {i.type !== 'audio' && (
        <Group title="Animation presets">
          <div className="s-grid2">
            {['Push in', 'Pull back', 'Pan left', 'Rotate', 'Pop in', 'Drift up'].map((name) => (
              <button key={name} className="s-chip" onClick={() => preset(name)}>
                {name}
              </button>
            ))}
          </div>
        </Group>
      )}
    </>
  )
}
function MotionGraphic({ desk, i }: { i: Item } & DeskProps) {
  return (
    <Group title="Motion graphic" always>
      <Select
        label="Generator"
        values={motions}
        value={i.motion || 'spectrum'}
        set={(motion) => desk.prop({ motion }, 'Generator')}
      />
      <Color label="Color" value={i.color} set={(color) => desk.prop({ color }, 'Color', 'color')} />
      <Slider
        label="Density"
        min={1}
        max={180}
        value={i.density || 52}
        reset={52}
        set={(density) => desk.prop({ density }, 'Density', 'density')}
      />
      <Slider
        label="Audio sensitivity"
        min={0}
        max={4}
        step={0.05}
        value={i.intensity ?? 1}
        reset={1}
        set={(intensity) => desk.prop({ intensity }, 'Intensity', 'intensity')}
      />
      <Slider
        label="Tempo multiplier"
        min={-4}
        max={4}
        step={0.05}
        value={i.rate ?? 1}
        reset={1}
        set={(rate) => desk.prop({ rate }, 'Rate', 'rate')}
      />
      <Num
        label="Line weight"
        min={0}
        max={200}
        value={i.outline || 0}
        set={(outline) => desk.prop({ outline }, 'Weight', 'outline')}
      />
    </Group>
  )
}
function SourceCrop({ desk, i }: { i: Item } & DeskProps) {
  const [x, y, w, h] = i.sourceRect || [0, 0, 1, 1]
  const sides = [x, 1 - x - w, y, 1 - y - h]
  return (
    <Group
      title="Source crop"
      initial={false}
      trail={
        <Reset
          label="Clear crop"
          run={() => desk.prop({ sourceRect: undefined, fit: 'stretch' }, 'Clear crop')}
        />
      }
    >
      <Select
        label="Fit"
        values={['stretch', 'cover', 'contain'] as const}
        value={i.fit || 'stretch'}
        set={(fit) => desk.prop({ fit }, 'Media fit')}
      />
      {['Left', 'Right', 'Top', 'Bottom'].map((label, k) => (
        <Slider
          key={label}
          label={label}
          unit="%"
          min={0}
          max={Math.max(0, Math.floor((1 - sides[k % 2 ? k - 1 : k + 1]) * 100) - 1)}
          value={sides[k] * 100}
          set={(n) => {
            const values = sides.slice()
            values[k] = n / 100
            const [l, r, t, b] = values
            desk.prop(
              { sourceRect: [l, t, clamp(1 - l - r, 0.001, 1), clamp(1 - t - b, 0.001, 1)] },
              'Source crop',
              label,
            )
          }}
        />
      ))}
    </Group>
  )
}
function Sound({ desk, i }: { i: Item } & DeskProps) {
  const live = desk.live!
  return (
    <Group
      title="Clip audio"
      always
      trail={
        <IconButton
          icon={i.muted ? VolumeX : Volume2}
          label="Mute clip audio"
          active={i.muted}
          run={() => desk.prop({ muted: !i.muted }, 'Mute clip')}
        />
      }
    >
      <Slider
        label="Clip gain"
        unit="%"
        value={live.volume * 100}
        min={0}
        max={400}
        reset={100}
        set={(n) => desk.prop({ volume: n / 100 }, 'Clip gain', 'volume')}
      />
      <Slider
        label="Pan"
        min={-100}
        max={100}
        value={(i.pan || 0) * 100}
        set={(n) => desk.prop({ pan: n / 100 }, 'Pan', 'pan')}
      />
      <div className="s-grid2">
        {(['audioIn', 'audioOut'] as const).map((k) => (
          <Num
            key={k}
            label={k === 'audioIn' ? 'Fade in' : 'Fade out'}
            compact
            unit="s"
            value={i[k] || 0}
            min={0}
            max={i.duration}
            step={0.02}
            set={(v) => desk.prop({ [k]: v }, 'Audio fade', k)}
          />
        ))}
      </div>
      <button className="s-chip" aria-label="Audio repair" onClick={desk.repair}>
        <AudioLines size={14} />
        Audio repair {i.repair?.length ? ' · ' + i.repair.length : ''}
      </button>
      <button className="s-chip" onClick={() => desk.w.show('silence')}>
        <Scissors size={14} /> Remove silence
      </button>
      {i.type === 'video' && (
        <button className="s-chip" onClick={desk.detach}>
          <Unlink size={14} /> Detach audio
        </button>
      )}
    </Group>
  )
}
function TrackTools({ desk, l }: { l: Lane } & DeskProps) {
  return (
    <Group
      title="Track"
      always
      trail={
        <div className="s-strip">
          <IconButton icon={ArrowUp} label="Track up" run={() => desk.orderTrack(-1, l)} size={14} />
          <IconButton icon={ArrowDown} label="Track down" run={() => desk.orderTrack(1, l)} size={14} />
        </div>
      }
    >
      <input
        value={l.name}
        aria-label="Track name"
        maxLength={120}
        onChange={(e) => desk.trackProp({ name: e.target.value }, l, 'name')}
      />
      <Color label="Track color" value={l.color} set={(color) => desk.trackProp({ color }, l, 'color')} />
      <div className="s-strip">
        <button
          className="s-chip grow"
          aria-pressed={l.mute}
          onClick={() => desk.trackProp({ mute: !l.mute }, l)}
        >
          Mute
        </button>
        <button
          className="s-chip grow"
          aria-pressed={l.solo}
          onClick={() => desk.trackProp({ solo: !l.solo }, l)}
        >
          Solo
        </button>
        <button
          className="s-chip grow"
          aria-pressed={l.locked}
          onClick={() => desk.trackProp({ locked: !l.locked }, l)}
        >
          Lock
        </button>
      </div>
      <Slider
        label="Track gain"
        min={0}
        max={400}
        unit="%"
        reset={100}
        value={l.volume * 100}
        set={(v) => desk.trackProp({ volume: v / 100 }, l, 'volume')}
      />
      <Slider
        label="Track pan"
        min={-100}
        max={100}
        value={l.pan * 100}
        set={(v) => desk.trackProp({ pan: v / 100 }, l, 'pan')}
      />
    </Group>
  )
}
function Master({ desk }: DeskProps) {
  const { s, d } = desk
  return (
    <Group title="Master" always>
      <Slider
        label="Output gain"
        unit="%"
        value={d.master * 100}
        reset={100}
        min={0}
        max={400}
        set={(v) => s.update({ master: v / 100 }, 'Master gain', 'master')}
      />
      <div className="vi-levels">
        {Array.from(desk.player.level, (v, k) => (
          <div key={k}>
            <span>{k ? 'R' : 'L'}</span>
            <div>
              <span
                style={{ width: clamp(100 + 20 * Math.log10(Math.max(v, 0.00001)) * 1.65, 0, 100) + '%' }}
              />
            </div>
          </div>
        ))}
      </div>
    </Group>
  )
}
function Sequence({ desk }: DeskProps) {
  const { d, s, player: p } = desk
  const [a, b] = p.range
  return (
    <>
      <Group
        title="Sequence"
        always
        trail={<IconButton icon={Maximize2} label="Sequence settings" run={() => desk.w.show('resize')} />}
      >
        <button className="s-chip" onClick={() => desk.w.show('resize')}>
          {d.width} × {d.height} · {d.fps} fps
        </button>
        <Color
          label="Background"
          value={d.background === 'transparent' ? '#000000' : d.background}
          set={(background) => s.update({ background }, 'Background', 'background')}
        />
        <Num
          label="Tempo"
          unit="BPM"
          min={20}
          max={400}
          value={d.bpm}
          set={(bpm) => s.update({ bpm }, 'Tempo', 'tempo')}
        />
      </Group>
      <Group title="Playback & export range" trail={<Reset label="Clear in and out" run={p.clear} />}>
        <div className="s-grid2">
          <Num
            label="In"
            min={0}
            max={Math.max(0, b - 1 / d.fps)}
            step={0.01}
            value={a}
            unit="s"
            set={(from) => p.set({ from })}
          />
          <Num
            label="Out"
            min={Math.min(p.duration, a + 1 / d.fps)}
            max={p.duration}
            step={0.01}
            value={b}
            unit="s"
            set={(to) => p.set({ to })}
          />
        </div>
        <div className="s-grid2">
          <button className="s-chip" onClick={p.markIn}>
            Set in · I
          </button>
          <button className="s-chip" onClick={p.markOut}>
            Set out · O
          </button>
        </div>
      </Group>
      <Group title="Markers" trail={<IconButton icon={Plus} label="Create marker" run={() => desk.mark()} />}>
        {d.markers.map((m) => (
          <div className="vi-marker" key={m.id}>
            <div className="s-strip">
              <Color
                compact
                label="Marker color"
                value={m.color}
                set={(color) => desk.changeMark(m, { color }, m.id + 'color')}
              />
              <input
                aria-label="Marker name"
                value={m.name}
                maxLength={160}
                onChange={(e) => desk.changeMark(m, { name: e.target.value }, m.id + 'name')}
              />
              <IconButton icon={Trash2} label={'Remove ' + m.name} size={13} run={() => desk.changeMark(m)} />
            </div>
            <button className="s-chip" onClick={() => p.seek(m.at)}>
              {timecode(m.at, d.fps)} · Go to
            </button>
          </div>
        ))}
        {!d.markers.length && <Help>Press M at the playhead or Shift-click the ruler.</Help>}
      </Group>
    </>
  )
}
export default function Details({ desk }: DeskProps) {
  const { s, d, player: p } = desk
  usePlayer(p)
  const state = useSyncExternalStore(desk.subscribe, desk.snapshot)
  const tab = state.panel,
    i = desk.i,
    live = desk.live
  const panel = useRef<HTMLDivElement>(null)
  const track = desk.track || (i ? byTrack(d, i) : undefined)
  const tabName = tab === 'Sequence' ? 'Seq' : tab
  const item = live && { i: live, set: desk.prop }
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
  }, [tab, i?.id])
  return (
    <div className="s-inspector vi">
      <DockEdge />
      <div className="s-section-tabs">
        <Tabs
          options={['Clip', 'Color', 'Motion', 'Sound', 'Seq']}
          label="Inspector view"
          value={tabName}
          set={(v) => desk.set({ panel: v === 'Seq' ? 'Sequence' : v })}
        />
        <IconButton
          label="Close inspector"
          icon={PanelRightClose}
          cls="vb-close"
          size={14}
          run={() => desk.set({ showDetails: false })}
        />
      </div>
      <div className="s-scroll" ref={panel}>
        {tab === 'Sequence' ? (
          <>
            <Sequence desk={desk} />
            {track && <TrackTools desk={desk} l={track} />}
            <Master desk={desk} />
          </>
        ) : (
          <>
            {tab === 'Color' && (
              <Scopes initial="Waveform" frame={() => ({ source: p.canvas, stamp: p.drawSerial })} />
            )}
            {i && item ? (
              <>
                <div className="vi-selected">
                  <button title="Go to start of clip" onClick={() => p.seek(i.start)}>
                    <Play size={12} />
                    {i.name}
                  </button>
                  <IconButton
                    label="Toggle clip visibility"
                    icon={i.hidden ? EyeOff : Eye}
                    run={() => s.patch(i.id, { hidden: !i.hidden }, 'Visibility')}
                    size={13}
                  />
                  <IconButton
                    label="Lock clip"
                    active={i.locked}
                    icon={i.locked ? Lock : LockOpen}
                    run={() => s.patch(i.id, { locked: !i.locked }, 'Clip lock')}
                    size={13}
                  />
                </div>
                {unlocked(d, i) && (i.type === 'video' || i.type === 'image') && tab !== 'Sound' && (
                  <div className="s-strip s-pad">
                    <button
                      className="s-chip grow"
                      aria-label="Masks & tracking"
                      onClick={() => desk.windows()}
                    >
                      <SquareDashed size={14} />
                      Masks & tracking{i.windows?.length ? ' · ' + i.windows.length : ''}
                    </button>
                  </div>
                )}
                {!unlocked(d, i) ? (
                  <div className="s-pad">
                    <Help>Unlock this clip and its track to edit it.</Help>
                  </div>
                ) : tab === 'Color' ? (
                  i.type !== 'audio' ? (
                    <Grading
                      {...item}
                      w={desk.w}
                      pick={i.type === 'video' || i.type === 'image' ? () => desk.windows(true) : undefined}
                    />
                  ) : (
                    <div className="s-pad">
                      <Help>Select a picture or title to adjust its color.</Help>
                    </div>
                  )
                ) : tab === 'Sound' ? (
                  hasAudio(d, i) ? (
                    <Sound desk={desk} i={i} />
                  ) : (
                    <div className="s-pad">
                      <Help>This clip has no audio.</Help>
                    </div>
                  )
                ) : tab === 'Motion' ? (
                  <>
                    <KeyTools desk={desk} i={i} />
                    {i.type === 'audio' ? (
                      <Sound desk={desk} i={i} />
                    ) : (
                      <>
                        <Transform
                          key={i.id}
                          {...item}
                          doc={d}
                          align={desk.w}
                          video
                          startScrub={desk.scrubTransform}
                        />
                        <Group title="Compositing">
                          <Compositing {...item} />
                        </Group>
                        <TransitionTools desk={desk} i={i} />
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {i.shot && (
                      <>
                        <Group title="Shot notes" initial={false}>
                          <ShotFields {...item} />
                        </Group>
                        <ShotLog {...item} />
                      </>
                    )}
                    {(i.type === 'caption' || i.type === 'text') && <TypeTools {...item} />}
                    {i.type === 'motion' && <MotionGraphic desk={desk} i={i} />}
                    {i.type === 'shape' && <ShapeTools {...item} />}
                    {i.type !== 'audio' && (
                      <>
                        <Transform
                          key={i.id}
                          {...item}
                          doc={d}
                          video
                          startScrub={desk.scrubTransform}
                          initial={i.type === 'video' || i.type === 'image'}
                        />
                        <TransitionTools desk={desk} i={i} />
                      </>
                    )}
                    <Timing desk={desk} i={i} />
                    {i.type !== 'audio' && <Appearance {...item} initial={false} />}
                    {(i.type === 'video' || i.type === 'image') && <SourceCrop desk={desk} i={i} />}
                    {hasAudio(d, i) && <Sound desk={desk} i={i} />}
                  </>
                )}
              </>
            ) : (
              tab !== 'Sound' && (
                <div className="s-pad">
                  <Help>
                    Select a clip to edit timing, color, animation and audio. Drag its edges to trim or press
                    S to split it at the playhead.
                  </Help>
                  <button className="s-chip" onClick={() => desk.set({ panel: 'Sequence' })}>
                    Sequence settings
                  </button>
                </div>
              )
            )}
            {tab === 'Sound' && (
              <>
                <div className="s-pad">
                  <button className="s-secondary" onClick={() => desk.set({ sheet: 'mixer' })}>
                    <SlidersHorizontal size={15} /> Open sound mixer
                  </button>
                </div>
                {track && <TrackTools desk={desk} l={track} />}
                <Master desk={desk} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
