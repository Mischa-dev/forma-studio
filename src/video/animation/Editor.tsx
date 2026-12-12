import { useEffect, useState, useRef, type CSSProperties } from 'react'
import {
  Copy,
  ClipboardPaste,
  SkipBack,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Pause,
  Play,
  StepBack,
  StepForward,
  Magnet,
  Unlink,
  Link,
  Undo2,
  Redo2,
  Scan,
  Trash2,
  Repeat,
  Plus,
  Minus,
  Ellipsis,
  Route,
  Spline,
} from 'lucide-react'
import { type Item, type Keyframe, type Channel, clamp, timecode, round, errorText } from '../../suite/model'
import { useDoc } from '../../suite/session'
import { type Command, Modal, IconButton, Tabs, Num, Popup, cx } from '../../suite/widgets'
import { type DeskProps } from '../TimelineView'
import { frame, unlocked, hasAudio } from '../timeline'
import { usePlayer } from '../Player'
import { track, bound, limits, previous, curveOf, atValue, controls } from './curves'
import {
  type Preset,
  channelNames,
  channels,
  colors,
  startOn,
  drop,
  shift,
  bend,
  unitCurve,
  scaleTo,
  copyLine,
  paste,
  setCurve,
  closest,
  factor,
  units,
  addKey,
  preset,
  shapeAll,
  span,
  automatic,
} from './keys'
import Graph from './CurveGraph'
import Preview from './Preview'
import { Presets } from './Presets'
import './editor.css'

export default function MotionGraph({ desk }: DeskProps) {
  const [id] = useState(() => desk.i?.id)
  const { doc } = useDoc(desk.s)
  const i = doc.items.find((x) => x.id === id)
  const close = () => desk.set({ sheet: undefined })
  if (!i || !unlocked(doc, i))
    return (
      <Modal title="Curve editor" close={close}>
        <p>This clip was removed or locked.</p>
      </Modal>
    )
  return <Edit desk={desk} i={i} close={close} />
}

function Edit({ desk, i, close }: DeskProps & { i: Item; close: () => void }) {
  const { player: p, s, d } = desk
  const { undo, redo, error, status } = useDoc(s)
  const { t, running, loop, waiting } = usePlayer(p)
  const list = channels(i).filter((ch) => ch !== 'volume' || hasAudio(d, i))
  const [axis, setAxis] = useState<Channel>(() => startOn(i))
  const ch = list.includes(axis) ? axis : list[0] || 'volume'
  const [shadow, stage] = useState<Item>()
  const [snap, magnet] = useState(true),
    [join, link] = useState(false),
    [onPath, path] = useState(false)
  const [mode, switchMode] = useState<'Value' | 'Speed'>('Value')
  const [all, every] = useState(false)
  const [notice, tell] = useState(''),
    [problem, warn] = useState('')
  const [window, startAt] = useState({ zoom: 1, offset: 0 })
  const messageTimer = useRef(0)
  const live = useRef(true)
  const fps = d.fps,
    duration = i.duration
  const maxZoom = Math.max(1, Math.min(4096, (duration * fps) / 5))
  const zoom = Math.min(maxZoom, window.zoom),
    width = duration / zoom
  const offset = clamp(window.offset, 0, Math.max(0, duration - width))
  const at = clamp(t - i.start >= duration - 0.00002 ? duration : t - i.start, 0, duration)
  const data = shadow || i,
    line = track(data, ch)
  const near = closest(line, at)
  const here = near && Math.abs(near.at - at) < (snap ? 0.48 / fps : 1e-6) ? near : undefined
  const j = previous(line, at)
  const focus = here || line[Math.max(0, j)]
  const idx = focus ? line.indexOf(focus) : 0
  const k = Math.max(0, Math.min(idx, line.length - 2)),
    a = line[k],
    b = line[k + 1]
  const before = line.findLast((q) => q.at < at - 1e-6),
    after = line.find((q) => q.at > at + 1e-6)
  const scale = factor(ch),
    unit = units[ch],
    name = channelNames[ch]
  const n = atValue(data, ch, at)
  const curve = a && b ? curveOf(a, ch) : undefined
  const ctrl = a && b ? controls(ch, a, b) : undefined
  const [lo, hi] = limits[ch]
  const range = focus ? span(data, ch, focus.id, fps) : [0, duration]
  const canPath = !['audio', 'adjust'].includes(i.type)
  const hereFrame = round(at * fps, 2)
  useEffect(() => {
    live.current = true
    const old = p.snapshot()
    p.set({ from: i.start, to: i.start + i.duration, loop: true })
    if (old.t < i.start || old.t >= i.start + i.duration) p.seek(i.start, true)
    return () => {
      live.current = false
      p.pause()
      p.previewKeys()
      p.set({ from: old.from, to: old.to, loop: old.loop })
      clearTimeout(messageTimer.current)
    }
  }, [i.id, i.duration, i.start, p])
  useEffect(() => {
    if (running && zoom > 1 && !shadow && (at < offset || at > offset + width)) {
      startAt({ zoom, offset: clamp(at - width * 0.1, 0, duration - width) })
    }
  }, [running, at, offset, width, duration, zoom, shadow])
  function message(text: string) {
    tell(text)
    clearTimeout(messageTimer.current)
    messageTimer.current = globalThis.window.setTimeout(() => tell(''), 2500)
  }
  function seek(t: number) {
    if (running || waiting) p.pause()
    const next = clamp(t, 0, duration)
    // Show the last frame of the chosen clip when its end key is selected.
    p.seek(i.start + Math.min(next, Math.max(0, duration - 0.00001)), true)
  }
  function choose(key: Keyframe) {
    seek(key.at)
    if (key.at < offset || key.at > offset + width)
      startAt({ zoom, offset: clamp(key.at - width * 0.5, 0, duration - width) })
  }
  function adjust(multiplier: number) {
    const z = clamp(zoom * multiplier, 1, maxZoom)
    startAt({ zoom: z, offset: clamp(at - (duration / z) * 0.5, 0, duration - duration / z) })
  }
  function changeAxis(ch: Channel) {
    setAxis(ch)
    warn('')
    const first = track(i, ch)[0]
    if (first && (first.at > at || at >= duration)) choose(first)
  }
  function draft(keys?: Keyframe[]) {
    if (!live.current) return
    const next = keys ? { ...i, keys } : undefined
    stage(next)
    p.previewKeys(next)
  }
  function commit(keys: Keyframe[], label: string, group = '') {
    if (!live.current) return
    const current = desk.d.items.find((q) => q.id === i.id)
    if (!current || !unlocked(desk.d, current)) return
    if (current.keys !== i.keys && JSON.stringify(current.keys) !== JSON.stringify(i.keys)) {
      warn('A collaborator changed the animation. Check the updated graph and try again.')
      return
    }
    if (keys.length > 4096) {
      warn('Split this clip to add more than 4,096 keys.')
      return
    }
    if (JSON.stringify(i.keys || []) === JSON.stringify(keys)) return
    if (p.running || p.snapshot().waiting) p.pause()
    warn('')
    s.patch(i.id, { keys }, label, group ? i.id + ch + group : '')
  }
  function add(at: number, v?: number, group = '') {
    if ((i.keys?.length || 0) >= 4096 && !i.keys?.some((q) => Math.abs(q.at - at) < 1e-7)) {
      warn('Split this clip to add more than 4,096 keys.')
      return
    }
    try {
      const time = clamp(at, 0, duration)
      commit(addKey(i, ch, time, v), 'Set ' + name + ' key', group)
      seek(time)
    } catch (ex) {
      warn(errorText(ex))
    }
  }
  function toggle() {
    if (here) commit(drop(i, ch, here.id), 'Remove ' + name + ' key')
    else add(at)
  }
  function apply(name: Preset) {
    if (!a || !b) return
    const next = all ? shapeAll(i, ch, name) : setCurve(i, ch, a.id, preset(ch, a, b, name))
    commit(next, 'Apply ' + name.toLowerCase() + ' easing')
  }
  function editHandle(side: 'a' | 'b', dx: number, dy: number, group: string) {
    if (!a || !b) return
    const time = a.at + (b.at - a.at) * dx
    commit(
      bend(i, ch, a.id, side, time, (side === 'a' ? a : b).values[ch]! + dy, join),
      'Bend ' + name,
      group,
    )
  }
  function move(at: number, v: number, group: string) {
    if (!focus) return
    const time = clamp(at, range[0], range[1])
    commit(shift(i, ch, focus.id, time, bound(ch, v), fps), 'Move ' + name + ' key', group)
    seek(time)
  }
  function copy() {
    desk.animation = copyLine(i, ch)
    message(name + ' animation copied')
  }
  function pasteTrack() {
    const ref = desk.animation
    if (!ref || !list.includes(ref.ch)) return
    try {
      commit(paste(i, ref), 'Paste ' + channelNames[ref.ch] + ' animation')
      changeAxis(ref.ch)
      message('Retimed to this clip')
    } catch (e) {
      warn(errorText(e))
    }
  }
  function pasteEase() {
    if (!desk.easing || !a || !b) return
    commit(setCurve(i, ch, a.id, scaleTo(ch, a, b, desk.easing)), 'Paste timing curve')
  }
  const menu: Command[] = [
    { name: 'Copy ' + name + ' animation', icon: Copy, run: copy, disabled: !line.length },
    {
      name: desk.animation ? 'Paste ' + channelNames[desk.animation.ch] + ' animation' : 'Paste animation',
      icon: ClipboardPaste,
      run: pasteTrack,
      disabled: !desk.animation || !list.includes(desk.animation.ch),
    },
    {
      name: 'Copy easing',
      icon: Copy,
      run: () => {
        desk.easing = unitCurve(ch, a, b)
        message('Easing copied')
      },
      disabled: !b,
    },
    { name: 'Paste easing', icon: ClipboardPaste, run: pasteEase, disabled: !desk.easing || !b },
    {
      name: 'Smooth continuous motion',
      icon: Spline,
      run: () => commit(automatic(i, ch), 'Smooth ' + name),
      disabled: line.length < 2,
    },
    {
      name: 'Clear ' + name + ' keys',
      icon: Trash2,
      run: () => commit(drop(i, ch), 'Clear ' + name + ' animation'),
      disabled: line.length === 0,
    },
  ]
  const actions = useRef<(e: KeyboardEvent) => void>(() => {})
  actions.current = (e) => {
    if (
      e.defaultPrevented ||
      shadow ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      document.querySelector('.s-menu')
    )
      return
    const mod = e.metaKey || e.ctrlKey
    switch (e.key.toLowerCase()) {
      case ' ':
        p.toggle()
        break
      case 'arrowleft':
        seek(frame(at - (e.shiftKey ? 10 : 1) / fps, fps))
        break
      case 'arrowright':
        seek(frame(at + (e.shiftKey ? 10 : 1) / fps, fps))
        break
      case 'home':
        seek(0)
        break
      case 'end':
        seek(duration)
        break
      case 'k':
        if (mod || e.altKey) return
        toggle()
        break
      case 'delete':
      case 'backspace':
        if (here) toggle()
        break
      case 'z':
        if (!mod) return
        e.shiftKey ? s.redo() : s.undo()
        break
      case 'c':
        if (!mod || !line.length) return
        copy()
        break
      case 'v':
        if (!mod) return
        pasteTrack()
        break
      default:
        return
    }
    e.preventDefault()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => actions.current(e)
    globalThis.window.addEventListener('keydown', key)
    return () => globalThis.window.removeEventListener('keydown', key)
  }, [])
  return (
    <Modal title="Curve editor" subtitle={'VIDEO   /   ' + i.name} width={1170} close={close} cls="mg-editor">
      <div className="mg-main" style={{ '--channel': colors[ch] } as CSSProperties}>
        <div className="mg-toolbar">
          <div className="mg-axes" role="group" aria-label="Animation channel">
            {list.map((axis) => (
              <button
                key={axis}
                className="mg-axis"
                onClick={() => changeAxis(axis)}
                aria-pressed={ch === axis}
                style={{ '--axis': colors[axis] } as CSSProperties}
              >
                <span />
                {channelNames[axis]}
                {track(i, axis).length > 0 && <b aria-hidden>{track(i, axis).length}</b>}
              </button>
            ))}
          </div>
          <div className="mg-history">
            <IconButton icon={Undo2} label="Undo animation edit" run={s.undo} disabled={!undo} />
            <IconButton icon={Redo2} label="Redo animation edit" run={s.redo} disabled={!redo} />
            <Popup label="Curve actions" align="right" commands={menu}>
              <Ellipsis size={17} />
            </Popup>
          </div>
        </div>
        <div className="mg-stage">
          <div className="mg-screen">
            <Preview
              i={i}
              desk={desk}
              data={data}
              at={at}
              draft={draft}
              commit={commit}
              path={canPath && onPath && !running}
            />
            <div className="mg-transport">
              <IconButton icon={SkipBack} label="Go to clip start" run={() => seek(0)} />
              <IconButton
                icon={StepBack}
                label="Step back a frame"
                run={() => seek(frame(at - 1 / fps, fps))}
              />
              <IconButton
                icon={running || waiting ? Pause : Play}
                label={running || waiting ? 'Pause clip' : 'Play clip'}
                run={p.toggle}
                active={running}
              />
              <IconButton
                icon={StepForward}
                label="Step forward a frame"
                run={() => seek(frame(at + 1 / fps, fps))}
              />
              <IconButton icon={Repeat} label="Loop clip" active={loop} run={p.loopRange} />
              {canPath && (
                <IconButton
                  icon={Route}
                  active={onPath}
                  label="Edit position on preview"
                  run={() => path(!onPath)}
                />
              )}
              <span>{timecode(at, fps)}</span>
            </div>
          </div>
          <div className="mg-display">
            <div className="mg-tools">
              <Tabs label="Graph type" value={mode} options={['Value', 'Speed']} set={switchMode} />
              <div className="grow" />
              <IconButton icon={Magnet} label="Snap to frame" active={snap} run={() => magnet(!snap)} />
              <IconButton
                icon={join ? Link : Unlink}
                label="Link tangents"
                active={join}
                run={() => link(!join)}
              />
              <IconButton icon={Minus} label="Zoom graph out" disabled={zoom <= 1} run={() => adjust(0.5)} />
              <IconButton
                icon={Plus}
                label="Zoom graph in"
                disabled={zoom >= maxZoom}
                run={() => adjust(2)}
              />
              <IconButton icon={Scan} label="Fit graph" run={() => startAt({ zoom: 1, offset: 0 })} />
            </div>
            <Graph
              i={i}
              data={data}
              fps={fps}
              at={at}
              ch={ch}
              mode={mode}
              start={offset}
              span={width}
              markers={d.markers}
              focus={focus?.id}
              snap={snap}
              join={join}
              seek={seek}
              choose={choose}
              draft={draft}
              commit={commit}
              add={add}
            />
            {zoom > 1 && (
              <input
                type="range"
                className="mg-nav"
                aria-label="Scroll curve"
                min={0}
                max={duration - width}
                step={0.000001}
                value={offset}
                onChange={(e) => startAt({ zoom, offset: +e.target.value })}
              />
            )}
            <div className="mg-keybar">
              <IconButton
                label="Previous channel key"
                icon={ChevronLeft}
                disabled={!before}
                run={() => before && choose(before)}
              />
              <button
                className={cx('s-chip', !!here && 'mg-here')}
                aria-label={here ? 'Remove channel key' : 'Add channel key'}
                onClick={toggle}
              >
                <Diamond size={13} fill={here ? 'currentColor' : 'none'} />
                {here ? 'Remove key' : 'Add key'}
              </button>
              <IconButton
                label="Next channel key"
                icon={ChevronRight}
                disabled={!after}
                run={() => after && choose(after)}
              />
              <span className="grow" />
              <output>
                {round(n * scale, 2)}
                {unit}
                {mode === 'Speed' ? ' · Value' : ''}
              </output>
              <span className="mg-unit">{mode === 'Speed' ? unit + '/s' : hereFrame + 'f'}</span>
            </div>
          </div>
        </div>

        <div className="mg-keys">
          <div>
            <div className="mg-label">
              {name}
              <small>{focus ? 'Key ' + (idx + 1) + ' / ' + line.length : 'Set a key'}</small>
            </div>
            <div className="mg-inputs">
              {focus ? (
                <>
                  <Num
                    compact
                    label="Channel key frame"
                    caption="Frame"
                    value={round(focus.at * fps, 3)}
                    min={range[0] * fps}
                    max={range[1] * fps}
                    step={1}
                    set={(v) => move((snap ? Math.round(v) : v) / fps, focus.values[ch]!, 'time')}
                  />
                  <Num
                    compact
                    label="Channel key value"
                    caption="Value"
                    value={round(focus.values[ch]! * scale, 3)}
                    min={lo * scale}
                    max={hi * scale}
                    step={unit === '%' ? 0.1 : 1}
                    unit={unit}
                    set={(v) => move(focus.at, v / scale, 'value')}
                  />
                </>
              ) : (
                <Num
                  compact
                  label="Channel key value"
                  caption="Value"
                  value={round(n * scale, 3)}
                  min={lo * scale}
                  max={hi * scale}
                  step={unit === '%' ? 0.1 : 1}
                  unit={unit}
                  set={(v) => add(at, v / scale, 'value')}
                />
              )}
            </div>
          </div>
          {ctrl && curve && a && b ? (
            (['a', 'b'] as const).map((side) => {
              const left = side === 'a',
                delta = ctrl[side][1],
                x = ctrl[side][0]
              const base = (left ? a : b).values[ch]!
              return (
                <div key={side}>
                  <div className="mg-label">
                    {left ? 'Outgoing' : 'Incoming'}
                    <small>{round((left ? a : b).at * fps, 2)}f</small>
                  </div>
                  <div className="mg-inputs">
                    <Num
                      compact
                      label={(left ? 'Outgoing' : 'Incoming') + ' influence'}
                      caption="Time"
                      unit="%"
                      min={0}
                      max={round(100 * (left ? ctrl.b[0] : 1 - ctrl.a[0]), 2)}
                      value={round((left ? x : 1 - x) * 100, 2)}
                      step={0.5}
                      set={(n) => editHandle(side, left ? n / 100 : 1 - n / 100, delta, 'time-' + side)}
                    />
                    <Num
                      compact
                      label={(left ? 'Outgoing' : 'Incoming') + ' offset'}
                      caption="Δ"
                      unit={unit}
                      min={(lo - base) * scale}
                      max={(hi - base) * scale}
                      value={round(delta * scale, 2)}
                      step={unit === '%' ? 0.1 : 1}
                      set={(n) => editHandle(side, x, n / scale, 'offset-' + side)}
                    />
                  </div>
                </div>
              )
            })
          ) : (
            <div className="mg-build">
              <button
                className="s-secondary"
                onClick={() => {
                  let node = i
                  try {
                    if (!line.some((k) => k.at < 1e-6)) node = { ...node, keys: addKey(node, ch, 0) }
                    if (!line.some((k) => k.at >= duration - 1e-6))
                      node = { ...node, keys: addKey(node, ch, duration) }
                    commit(node.keys || [], 'Set endpoint keys')
                    seek(duration)
                  } catch (e) {
                    warn(errorText(e))
                  }
                }}
              >
                <Diamond size={14} />
                Key both ends
              </button>
              <span>Set two values to animate this channel.</span>
            </div>
          )}
        </div>
        <div className="mg-label mg-mode">
          <span>
            Timing <small>{curve?.mode === 'bezier' ? 'Custom Bézier' : curve?.mode || 'No segment'}</small>
          </span>
          <span className="grow" />
          <label>
            <input
              type="checkbox"
              checked={all}
              aria-label="Apply easing to all segments"
              onChange={(e) => every(e.target.checked)}
            />
            All segments
          </label>
          <button
            className="s-chip"
            disabled={line.length < 2}
            onClick={() => commit(automatic(i, ch), 'Smooth ' + name)}
          >
            <Spline size={14} />
            Smooth path
          </button>
        </div>
        <Presets a={a} b={b} ch={ch} set={apply} all={all} />
        <div className="mg-bottom">
          <span role={problem || error ? 'alert' : 'status'}>
            {problem ||
              error ||
              notice ||
              (mode === 'Speed'
                ? 'Speed is shown in ' + unit + ' per second. Choose Value to edit handles.'
                : onPath
                  ? 'Drag the center dot in the preview to key both position axes.'
                  : 'Double-click to add. Drag a diamond or a handle. Shift locks an axis or joins handles.')}
          </span>
          <small>{status}</small>
          <button className="s-action" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  )
}
