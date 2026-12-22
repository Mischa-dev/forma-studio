import { useEffect, useRef, useState, useLayoutEffect, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Diamond,
  Trash2,
  Plus,
  Check,
  Eye,
  EyeOff,
  Undo2,
  Redo2,
  Pipette,
  Crosshair,
  Pause,
  Copy,
  ScanSearch,
} from 'lucide-react'
import {
  type Item,
  type MaskWindow,
  type WindowKey,
  type Grade,
  windowShapes,
  windowEffects,
  timecode,
  clamp,
  errorText,
  nano,
} from '../suite/model'
import { applyWindows, createWindow, windowKey, windowAt, defaultPath } from '../suite/windows'
import { draw, sample } from '../suite/media'
import { applyGrade, hasGrade } from '../suite/grade'
import { graphicsCard } from '../suite/gpu'
import { Modal, Help, IconButton, Select, Tabs, Slider, Num, Color, cx } from '../suite/widgets'
import { local, unlocked, frame } from './timeline'
import { MaskGuide } from './MaskGuide'
import { useObject } from './useObject'
import { ObjectGuide, ObjectPanel, lasting } from './ObjectPanel'
import { saveMattes, ownTrack } from './objectMasks'
import type { ObjectMatte } from '../suite/objectMatte'
import { objectStencil } from '../suite/objects'
import { stabilize, type Steady } from './stabilize'
import { copyMotion, followers } from './follow'
import { type Reader, openClip, runTrack } from './frames'
import type { Motion } from './tracker'
import type { Desk } from './Desk'
import '../suite/warp.css'
import './masks.css'

type Sheet = 'Object' | 'Effect' | 'Shape' | 'Track' | 'Keyer'
type Draft = { masks: MaskWindow[]; grade?: Grade; id?: string }
type View = 'Result' | 'Matte' | 'Original'
type Progress = { step: number; total: number; certainty?: number }
type Start = 'masks' | 'keyer' | 'object'
function MaskEditor({ desk, i, close, start }: { desk: Desk; i: Item; close: () => void; start: Start }) {
  const keying = start === 'keyer'
  const { d, s } = desk
  const fps = d.fps
  const source = d.sources.find((q) => q.id === i.source)
  const count = Math.max(1, Math.ceil(i.duration * fps - 1e-6))
  const [index, go] = useState(() => clamp(Math.round(local(i, desk.time) * fps), 0, count - 1))
  const at = frame(index / fps, fps)
  const [draft, edit] = useState<Draft>(() => {
    let masks = i.windows?.length ? i.windows : keying ? [] : [createWindow(at)]
    if (start === 'object' && masks.at(-1)?.shape !== 'Object')
      masks = [...(i.windows || []).slice(0, 11), objectMask(at, i.windows?.length || 0)]
    return { masks, id: masks.at(-1)?.id, grade: i.grade }
  })
  const current = useRef(draft)
  const history = useRef<{ past: Draft[]; next: Draft[]; group?: string; t: number }>({
    past: [],
    next: [],
    t: 0,
  })
  const [sheet, panel] = useState<Sheet>(keying ? 'Keyer' : start === 'object' ? 'Object' : 'Effect')
  const [view, show] = useState<View>('Result'),
    [paths, outline] = useState(true)
  const [steady, correct] = useState<'' | Steady>(''),
    [strength, amount] = useState(100),
    [margin, zoom] = useState(5)
  const [target, attach] = useState(''),
    [center, pin] = useState(false)
  const targets = followers(d, i)
  const [motion, model] = useState<Motion>('Position'),
    [frames, steps] = useState(Math.min(120, count - 1))
  const [progress, meter] = useState<Progress>(),
    [message, tell] = useState('')
  const [picture, setPicture] = useState<HTMLCanvasElement>(),
    [reader, opened] = useState<Reader>()
  const [loading, wait] = useState(false),
    [hover, pick] = useState<string>()
  const controller = useRef<AbortController>(null)
  const stage = useRef<HTMLDivElement>(null),
    preview = useRef<HTMLCanvasElement>(null)
  const [size, resize] = useState({ width: 430, height: 300 })
  const width = Math.max(1, Math.min(size.width - 22, ((size.height - 22) * i.w) / i.h)),
    height = (width * i.h) / i.w
  const selected = draft.masks.find((m) => m.id === draft.id)
  const active = selected && windowAt(selected, at)
  const before = selected?.keys.filter((k) => k.at < at - 0.49 / fps).sort((a, b) => b.at - a.at)[0]
  const after = selected?.keys.filter((k) => k.at > at + 0.49 / fps).sort((a, b) => a.at - b.at)[0]
  const here = selected?.keys.find((k) => Math.abs(k.at - at) < 0.49 / fps)
  const grade = draft.grade || {}
  const stale =
    !source ||
    !d.items.some((q) => q.id === i.id && unlocked(d, q) && JSON.stringify(q) === JSON.stringify(i))
  const isKeyer = sheet === 'Keyer'
  const isObject = selected?.shape === 'Object'
  // Outlines made here stay here until they are applied. Undo goes back to the earlier ones.
  const [made] = useState(() => new Map<string, ObjectMatte>()),
    [, loaded] = useState(0),
    [behind, layer] = useState(false)
  const lookup = { get: (id: string) => made.get(id) || desk.w.media.mattes.get(id) }
  const matte = selected?.matte ? lookup.get(selected.matte) : undefined
  const tool = useObject({
    reader,
    i,
    mask: selected,
    at,
    size: { width: source?.width || 1, height: source?.height || 1 },
    mattes: made,
    matte,
    change: (p) => change(p),
    live(p, at, img) {
      setPicture(img)
      go(clamp(Math.round(at * fps), 0, count - 1))
      const last = current.current
      edit({ ...last, masks: last.masks.map((m) => (m.id === last.id ? { ...m, ...p } : m)) })
    },
    done(p, at) {
      if (p) change(p)
      else edit(current.current)
      go(clamp(Math.round(at * fps), 0, count - 1))
    },
    tell,
  })
  const running = !!progress || !!tool.following
  const lock = stale || running
  function write(next: Draft) {
    current.current = next
    edit(next)
  }
  function save(next: Draft, group?: string) {
    const h = history.current,
      t = performance.now()
    if (!group || h.group !== group || t - h.t > 700) {
      h.past.push(current.current)
      if (h.past.length > 50) h.past.shift()
    }
    h.t = t
    h.group = group
    h.next = []
    write(next)
    tell('')
  }
  function undo(forward = false) {
    if (running || tool.busy) return
    const { past, next } = history.current
    const value = (forward ? next : past).pop()
    if (!value) return
    ;(forward ? past : next).push(current.current)
    history.current.group = undefined
    write(value)
    tell('')
  }
  function choose(next: Sheet) {
    panel(next)
    if (next === 'Keyer') show('Original')
    else if (isKeyer) show('Result')
  }
  function change(p: Partial<MaskWindow>, group?: string) {
    const last = current.current
    save({ ...last, masks: last.masks.map((m) => (m.id === last.id ? { ...m, ...p } : m)) }, group)
  }
  function key(p: Partial<WindowKey>, group = '', points?: [number, number][]) {
    if (!selected || !active || lock) return
    try {
      const next = Object.keys(p).length ? windowKey(selected, { ...active, ...p }, fps) : selected
      change(points ? { ...next, points } : next, group)
    } catch (e) {
      tell(errorText(e))
    }
  }
  function add(duplicate = false, object = false) {
    const index = draft.masks.length
    if (index >= 12) return
    const mask =
      duplicate && selected
        ? {
            ...selected,
            id: nano(),
            name: 'Mask ' + (index + 1),
            keys: selected.keys.map((q) => ({ ...q, x: Math.min(q.x + 0.05, 1) })),
          }
        : object
          ? objectMask(at, index)
          : createWindow(at, index)
    attach('')
    correct('')
    save({ ...draft, masks: [...draft.masks, mask], id: mask.id })
    choose(mask.shape === 'Object' && !mask.matte ? 'Object' : 'Effect')
    outline(true)
  }
  function drop() {
    const masks = draft.masks.filter((m) => m !== selected)
    save({ ...draft, masks, id: masks.at(-1)?.id })
    attach('')
    correct('')
    if (!masks.length) panel('Effect')
  }
  function color(p: Grade) {
    save({ ...draft, grade: { ...grade, ...p } }, 'key-' + Object.keys(p)[0])
    if (view === 'Original') show('Result')
  }
  function shape(shape: MaskWindow['shape']) {
    change({ shape })
    if (shape === 'Object') choose('Object')
    else if (sheet === 'Object') choose('Shape')
  }
  function commit() {
    if (lock || tool.busy) return
    const masks = draft.masks.filter((m) => m.shape !== 'Object' || m.matte)
    const single = masks.find((m) => m.matte && !m.disabled && lookup.get(m.matte)?.times.length === 1)
    if (single && i.type === 'video' && count > 4) {
      write({ ...draft, id: single.id })
      choose('Object')
      tell('This object is only outlined on one frame. Choose “Follow through clip” first.')
      return
    }
    const masked = { ...i, windows: masks.length ? masks : undefined, grade: draft.grade }
    try {
      if (steady && !selected) throw Error('Choose a tracked region first.')
      const replacement = steady && selected ? stabilize(masked, selected, steady, strength, margin) : masked
      const other = !steady && target && selected ? copyMotion(d, i, selected, target, center) : undefined
      const items = d.items.map((q) => (q.id === i.id ? replacement : other && other.id === q.id ? other : q))
      const doc = saveMattes({ ...d, items }, made, desk.w.media)
      s.edit(
        behind && isObject && selected.matte ? ownTrack(doc, i.id, selected.id) : doc,
        steady ? 'Stabilize clip' : other ? 'Apply masks and copy motion' : 'Masks and keying',
      )
    } catch (e) {
      tell(errorText(e))
      return
    }
    desk.player.seek(i.start + at, true)
    close()
  }
  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => resize({ width: el.clientWidth, height: el.clientHeight })
    const obs = new ResizeObserver(measure)
    obs.observe(el)
    measure()
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    const wanted = new Set(i.windows?.map((m) => m.matte))
    for (const src of d.sources)
      if (wanted.has(src.id))
        desk.w.media
          .load(src)
          .then(() => loaded((n) => n + 1))
          .catch((e) => tell(errorText(e)))
  }, [])
  useEffect(() => {
    if (!source) return
    let live = true,
      rd: Reader | undefined
    openClip(source, i, desk.w.media)
      .then((r) => {
        if (!live) {
          r.close()
          return
        }
        rd = r
        opened(r)
      })
      .catch((e) => live && tell(errorText(e)))
    return () => {
      live = false
      controller.current?.abort()
      controller.current = null
      rd?.close()
    }
  }, [i, source])
  useEffect(() => {
    if (!reader || running) return
    let live = true
    wait(true)
    const debounce = setTimeout(() => {
      reader
        .frame(at)
        .then((c) => {
          if (live) setPicture(c)
        })
        .catch((e) => live && tell(errorText(e)))
        .finally(() => {
          if (live) wait(false)
        })
    }, 20)
    return () => {
      live = false
      clearTimeout(debounce)
    }
  }, [at, reader, running])
  useLayoutEffect(() => {
    if (!picture || !preview.current) return
    const el = preview.current
    const raf = requestAnimationFrame(() => {
      if (el.width !== picture.width) el.width = picture.width
      if (el.height !== picture.height) el.height = picture.height
      const g = draw(el, !graphicsCard())
      g.clearRect(0, 0, el.width, el.height)
      g.drawImage(picture, 0, 0)
      if (view === 'Original') return
      if (hasGrade(draft.grade)) applyGrade(el, draft.grade!, el.width / i.w)
      if (view === 'Matte' && isKeyer) {
        g.globalCompositeOperation = 'source-in'
        g.fillStyle = 'white'
        g.fillRect(0, 0, el.width, el.height)
        g.globalCompositeOperation = 'destination-over'
        g.fillStyle = 'black'
        g.fillRect(0, 0, el.width, el.height)
        g.globalCompositeOperation = 'source-over'
      } else if (sheet !== 'Object' || view === 'Matte')
        // While an object is being chosen the picture itself stays clear.
        applyWindows(el, draft.masks, at, view === 'Matte' ? draft.id : undefined, (mask, w, h) =>
          objectStencil({ mattes: lookup }, { ...i, warp: undefined }, mask, i.start + at, w, h),
        )
    })
    return () => cancelAnimationFrame(raf)
  }, [draft, at, view, picture, sheet, matte])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || lock) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        undo(e.shiftKey)
        e.preventDefault()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        go((n) => clamp(n + (e.shiftKey ? 10 : 1) * (e.key === 'ArrowRight' ? 1 : -1), 0, count - 1))
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  function sampled(e: ReactPointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return picture
      ? sample(
          picture,
          ((e.clientX - r.left) * picture.width) / r.width,
          ((e.clientY - r.top) * picture.height) / r.height,
        )
      : '#00ff00'
  }
  function pointer(e: ReactPointerEvent) {
    if (lock || !picture || loading) return
    if (isKeyer) {
      color({ key: sampled(e), tolerance: grade.tolerance || 12 })
      return
    }
    if (!selected || isObject || !paths || view === 'Original') return
    const r = e.currentTarget.getBoundingClientRect()
    key({ x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) })
  }
  async function track(dir: number) {
    if (!reader || !selected || !active || lock || i.type !== 'video') return
    const total = Math.min(600, Math.round(frames), dir === 1 ? count - 1 - index : index)
    if (total < 1) return
    if (total + selected.keys.length > 4095) {
      tell('Reduce the range or clear some motion keys.')
      return
    }
    const times = Array.from({ length: total + 1 }, (_, n) => frame((index + n * dir) / fps, fps))
    const run = new AbortController()
    controller.current = run
    const signal = run.signal
    meter({ step: 0, total })
    tell('')
    show('Result')
    let next = windowKey(selected, active, fps)
    let done = 0
    try {
      const ok = await runTrack(reader, selected, active, motion, times, signal, (match, img, n) => {
        next = windowKey(next, match.key, fps)
        done = n
        if (n % 2 === 0 || n === total) {
          setPicture(img)
          go(index + n * dir)
          edit({ ...draft, masks: draft.masks.map((m) => (m.id === next.id ? next : m)) })
          meter({ step: n, total, certainty: match.confidence })
        }
      })
      if (controller.current !== run) return
      if (done) {
        change(next)
        go(index + done * dir)
      }
      if (!ok && !signal.aborted) tell('Lost the pattern. Move the mask to a clear detail and continue.')
      else
        tell(
          (signal.aborted ? 'Stopped at ' : 'Tracked ') + done + ' frames · Review the path before applying.',
        )
    } catch (e) {
      if (controller.current !== run) return
      write(draft)
      go(index)
      tell(errorText(e))
    } finally {
      if (controller.current === run) {
        controller.current = null
        meter(undefined)
      }
    }
  }

  return (
    <>
      <div className="wr-bar wm-actions">
        <div className="s-strip">
          <IconButton
            icon={Undo2}
            label="Undo mask edit"
            disabled={lock || !history.current.past.length}
            run={() => undo()}
          />
          <IconButton
            icon={Redo2}
            label="Redo mask edit"
            disabled={lock || !history.current.next.length}
            run={() => undo(true)}
          />
          <IconButton
            icon={Crosshair}
            label="Show mask path"
            active={paths && !isKeyer}
            disabled={isKeyer}
            run={() => outline(!paths)}
          />
        </div>
        <div className="grow" />
        <Tabs label="Mask preview" value={view} set={show} options={['Result', 'Matte', 'Original']} />
      </div>
      <div className="wr-wrap wm-main">
        <div className="wm-preview">
          <div className="wr-stage" ref={stage}>
            <div
              className={cx('wr-work', 'checker', 'wm-preview-area', isKeyer && 'key')}
              style={{ width, height }}
              onPointerDown={pointer}
              onPointerMove={(e) => {
                if (isKeyer) pick(sampled(e))
              }}
              onPointerLeave={() => pick(undefined)}
            >
              <canvas ref={preview} aria-label="Effect preview" />
              {selected && isObject && sheet === 'Object' && (
                <ObjectGuide
                  tool={tool}
                  mask={selected}
                  matte={paths ? matte : undefined}
                  i={i}
                  at={at}
                  footage={reader ? (i.type === 'video' ? reader.footage(at) : (selected.still ?? 0)) : -1}
                  width={width}
                  height={height}
                />
              )}
              {selected && active && paths && !isObject && !isKeyer && view !== 'Original' && (
                <MaskGuide mask={selected} k={active} width={width} height={height} change={key} />
              )}
            </div>
            {isKeyer && hover ? (
              <span>
                <i style={{ background: hover }} />
                {hover.toUpperCase()}
              </span>
            ) : progress ? (
              <span role="status">
                Tracking {progress.step} / {progress.total}
                {progress.certainty ? ' · ' + Math.round(100 * progress.certainty) + '% match' : ''}
              </span>
            ) : tool.following ? (
              <span role="status">
                Following {tool.following.step} / {tool.following.total}
                {tool.following.left !== undefined && ' · ' + lasting(tool.following.left) + ' left'}
              </span>
            ) : tool.busy ? (
              <span role="status">Finding the outline…</span>
            ) : (
              loading && <span>Seeking…</span>
            )}
          </div>
          <div className="wm-keys">
            <input
              type="range"
              min={0}
              max={count - 1}
              step={1}
              aria-label="Mask frame"
              disabled={running}
              value={index}
              onChange={(e) => go(+e.target.value)}
            />
            {selected &&
              !isKeyer &&
              !isObject &&
              selected.keys.map((q, n) => (
                <i
                  key={n}
                  style={{ left: clamp(((q.at * fps) / Math.max(1, count - 1)) * 100, 0, 100) + '%' }}
                  data-active={q === here}
                />
              ))}
          </div>
          <div className="wr-bar wm-controls">
            <IconButton
              icon={ChevronLeft}
              label="Step mask back"
              disabled={running || !index}
              run={() => go(index - 1)}
            />
            <small>{timecode(i.start + at, fps)}</small>
            <IconButton
              icon={ChevronRight}
              label="Step mask forward"
              disabled={running || index >= count - 1}
              run={() => go(index + 1)}
            />
            <div className="grow" />
            {selected && active && !isKeyer && !isObject && (
              <>
                <IconButton
                  icon={ChevronLeft}
                  label="Previous mask key"
                  disabled={lock || !before}
                  run={() => before && go(clamp(Math.round(before.at * fps), 0, count - 1))}
                />
                <button
                  className="s-chip"
                  aria-label={here ? 'Delete mask key' : 'Add mask key'}
                  aria-pressed={!!here}
                  disabled={lock || (!!here && selected.keys.length === 1)}
                  onClick={() =>
                    here ? change({ keys: selected.keys.filter((q) => q !== here) }) : key(active)
                  }
                >
                  <Diamond size={13} fill={here ? 'currentColor' : 'none'} />
                  {selected.keys.length} <span className="s-optional">keys</span>
                </button>
                <IconButton
                  icon={ChevronRight}
                  label="Next mask key"
                  disabled={lock || !after}
                  run={() => after && go(clamp(Math.round(after.at * fps), 0, count - 1))}
                />
              </>
            )}
          </div>
        </div>
        <fieldset className="wr-controls wm-panel" disabled={lock}>
          <Tabs
            label="Mask tools"
            options={[
              ...(isObject ? (['Object', 'Effect'] as const) : (['Effect', 'Shape'] as const)),
              'Track',
              'Keyer',
            ]}
            value={sheet}
            set={choose}
          />
          {isKeyer ? (
            <>
              <Help>
                Click the source color to remove it. Switch to Matte to check transparent areas in black.
              </Help>
              <div className="s-strip">
                <Color label="Sampled color" value={grade.key || '#00ff00'} set={(key) => color({ key })} />
                <IconButton icon={Pipette} label="Show unkeyed source" run={() => show('Original')} />
              </div>
              <Slider
                label="Tolerance"
                value={grade.tolerance || 0}
                set={(tolerance) => color({ tolerance })}
              />
              <Slider
                label="Softness"
                value={grade.softness ?? 20}
                reset={20}
                set={(softness) => color({ softness })}
              />
              <Slider
                label="Spill removal"
                value={grade.spill ?? 40}
                reset={40}
                set={(spill) => color({ spill })}
              />
              <button className="s-chip" onClick={() => color({ tolerance: 0 })}>
                Disable key
              </button>
            </>
          ) : (
            <>
              <div className="wm-switch">
                <select
                  aria-label="Active mask"
                  disabled={!selected}
                  value={draft.id || ''}
                  onChange={(e) => {
                    attach('')
                    correct('')
                    write({ ...draft, id: e.target.value })
                  }}
                >
                  {draft.masks.map((mask, j) => (
                    <option key={mask.id} value={mask.id}>
                      {j + 1} · {mask.effect}
                    </option>
                  ))}
                  {!selected && <option value="">No masks</option>}
                </select>
                <IconButton
                  icon={Plus}
                  label="Add effect mask"
                  disabled={draft.masks.length >= 12}
                  run={() => add()}
                />
                <IconButton
                  icon={Copy}
                  label="Duplicate mask"
                  disabled={!selected || draft.masks.length >= 12}
                  run={() => add(true)}
                />
                <IconButton
                  icon={selected?.disabled ? EyeOff : Eye}
                  label="Toggle effect mask"
                  disabled={!selected}
                  run={() => change({ disabled: !selected?.disabled })}
                />
                <IconButton icon={Trash2} label="Delete effect mask" disabled={!selected} run={drop} />
              </div>
              {draft.masks.length < 12 && !isObject && (
                <button className="s-chip" onClick={() => add(false, true)}>
                  <ScanSearch size={14} /> Mask an object
                </button>
              )}
              {selected && active ? (
                sheet === 'Object' ? (
                  <ObjectPanel
                    key={selected.id}
                    tool={tool}
                    mask={selected}
                    matte={matte}
                    video={i.type === 'video'}
                    ready={!!reader && !loading}
                    behind={behind}
                    setBehind={layer}
                    change={change}
                  />
                ) : sheet === 'Effect' ? (
                  <>
                    <Select
                      label="Effect"
                      values={windowEffects}
                      value={selected.effect}
                      set={(effect) => change({ effect })}
                    />
                    <Select label="Mask shape" values={windowShapes} value={selected.shape} set={shape} />
                    {selected.effect === 'Color' && (
                      <Color
                        label="Fill"
                        value={selected.color || '#20242e'}
                        set={(color) => change({ color }, 'color')}
                      />
                    )}
                    {selected.effect !== 'Track only' && (
                      <>
                        <Slider
                          label="Amount"
                          unit="%"
                          value={100 * selected.strength}
                          reset={62}
                          set={(n) => change({ strength: n / 100 }, 'amount')}
                        />
                        <Slider
                          label="Feather"
                          unit="%"
                          value={100 * selected.feather}
                          reset={9}
                          set={(n) => change({ feather: n / 100 }, 'feather')}
                        />
                        <button
                          aria-pressed={!!selected.invert}
                          className="s-chip"
                          onClick={() => change({ invert: !selected.invert })}
                        >
                          Invert mask
                        </button>
                      </>
                    )}
                    {!isObject && (
                      <Help>
                        Drag the center or corner handles. Move to another frame and reposition to animate the
                        mask.
                      </Help>
                    )}
                  </>
                ) : sheet === 'Shape' ? (
                  <>
                    <Select label="Mask shape" values={windowShapes} value={selected.shape} set={shape} />
                    <div className="s-grid2">
                      {(['x', 'y', 'w', 'h'] as const).map((field, j) => (
                        <Num
                          key={field}
                          compact
                          label={'Mask ' + ['X', 'Y', 'width', 'height'][j]}
                          caption={field.toUpperCase()}
                          unit="%"
                          min={j < 2 ? -100 : 1.2}
                          max={200}
                          step={0.1}
                          value={active[field] * 100}
                          set={(n) => key({ [field]: n / 100 }, 'key-' + field)}
                        />
                      ))}
                    </div>
                    <Slider
                      label="Mask angle"
                      min={-360}
                      max={360}
                      value={active.angle}
                      unit="°"
                      set={(angle) => key({ angle }, 'angle')}
                    />
                    <button
                      className="s-chip"
                      onClick={() => key({ x: 0.5, y: 0.5, angle: 0, w: 0.32, h: 0.49 })}
                    >
                      Reset position
                    </button>
                    {selected.shape === 'Polygon' ? (
                      <>
                        <button className="s-chip" onClick={() => change({ points: defaultPath })}>
                          Reset polygon
                        </button>
                        <Help>
                          Click a midpoint to add a vertex. Double-click a vertex to remove it. The contour is
                          shared across frames.
                        </Help>
                      </>
                    ) : (
                      <Help>
                        Changing position, angle or size adds a key at this frame. Shift-drag a handle for
                        proportional scaling or snapped rotation.
                      </Help>
                    )}
                  </>
                ) : (
                  <>
                    {isObject ? (
                      <Help>This mask follows its object. Use its path below for other things.</Help>
                    ) : i.type === 'video' ? (
                      <>
                        <Select
                          label="Follow"
                          value={motion}
                          values={['Position', 'Scale', 'Rotation']}
                          format={(q) =>
                            q === 'Position' ? q : q === 'Scale' ? 'Position + scale' : 'All transforms'
                          }
                          set={model}
                        />
                        <Slider
                          label="Frames"
                          value={frames}
                          min={1}
                          max={Math.max(1, Math.min(600, count - 1))}
                          reset={Math.min(120, count - 1)}
                          set={steps}
                        />
                        <div className="s-grid2">
                          <button
                            className="s-chip"
                            disabled={!index || loading || !picture}
                            onClick={() => void track(-1)}
                          >
                            <ArrowLeft size={13} />
                            Track back
                          </button>
                          <button
                            className="s-chip"
                            disabled={index >= count - 1 || loading || !picture}
                            onClick={() => void track(1)}
                          >
                            Track forward
                            <ArrowRight size={13} />
                          </button>
                        </div>
                        <Help>
                          Choose a textured area. Tracking replaces the keys it crosses. Review every frame
                          before export.
                        </Help>
                      </>
                    ) : (
                      <Help>Animate a still with the position and size controls in Shape.</Help>
                    )}
                    {i.type === 'video' && (
                      <>
                        <label className="s-property">
                          <span>Stabilize</span>
                          <select
                            aria-label="Stabilize"
                            value={steady}
                            onChange={(e) => {
                              attach('')
                              correct(e.target.value as '' | Steady)
                            }}
                          >
                            <option value="">Off</option>
                            <option value="Smooth" disabled={selected.keys.length < 2}>
                              Smooth camera
                            </option>
                            <option value="Pin" disabled={selected.keys.length < 2}>
                              Pin to first frame
                            </option>
                          </select>
                        </label>
                        {steady && (
                          <>
                            <Slider
                              label="Correction"
                              value={strength}
                              min={1}
                              max={100}
                              unit="%"
                              set={amount}
                            />
                            <Slider label="Extra zoom" value={margin} min={0} max={40} unit="%" set={zoom} />
                            <Help>
                              Apply writes editable position keys from this path. Choose Track only to avoid a
                              visible mask. Check the edges in the timeline and Undo to revise.
                            </Help>
                          </>
                        )}
                      </>
                    )}
                    {!steady && !!targets.length && (
                      <>
                        <label className="s-property">
                          <span>Copy path to</span>
                          <select
                            aria-label="Copy path to"
                            value={target}
                            onChange={(e) => attach(e.target.value)}
                          >
                            <option value="">No other layer</option>
                            {targets.map((q) => (
                              <option key={q.id} value={q.id}>
                                {q.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {target && (
                          <>
                            <label className="wm-pin">
                              <input
                                type="checkbox"
                                checked={center}
                                onChange={(e) => pin(e.currentTarget.checked)}
                              />
                              Center graphic on mask
                            </label>
                            <Help>
                              Replaces position keys where the clips overlap. Other properties stay editable.
                            </Help>
                          </>
                        )}
                      </>
                    )}
                    {!isObject && (
                      <button
                        className="s-chip"
                        disabled={selected.keys.length < 2}
                        onClick={() => change({ keys: [active] })}
                      >
                        Hold this position
                      </button>
                    )}
                  </>
                )
              ) : (
                <button className="s-chip" onClick={() => add()}>
                  <Plus size={15} /> Add mask
                </button>
              )}
            </>
          )}
          <div className="grow" />
          {(progress || tool.following) && (
            <progress max={(progress || tool.following)!.total} value={(progress || tool.following)!.step} />
          )}
          {stale ? (
            <Help>The clip changed. Reopen this panel to edit the latest version.</Help>
          ) : (
            message && (
              <p className="wm-notice" role="status">
                {message}
              </p>
            )
          )}
        </fieldset>
      </div>
      <div className="wr-bar">
        <strong>
          {i.name}
          {target && selected ? ' → ' + (targets.find((q) => q.id === target)?.name || 'Missing layer') : ''}
        </strong>
        <button className="s-chip" onClick={close}>
          Cancel
        </button>
        {running ? (
          <button
            className="s-action"
            onClick={() => (tool.following ? tool.stop() : controller.current?.abort())}
          >
            <Pause size={14} />
            Stop
          </button>
        ) : (
          <button className="s-action" onClick={commit} disabled={lock || !picture}>
            <Check size={14} />
            Apply effects
          </button>
        )}
      </div>
    </>
  )
}
function objectMask(at: number, index: number): MaskWindow {
  return { ...createWindow(at, index), shape: 'Object', feather: 0.02 }
}
export default function WindowPanel({ desk }: { desk: Desk }) {
  const [start] = useState(() => desk.snapshot().sheet as Start)
  const [i] = useState(() => desk.i)
  const close = () => desk.set({ sheet: undefined })
  return (
    <Modal title="Masks & tracking" subtitle="FORMA  /  VIDEO" close={close} width={1030}>
      {i && i.source && (i.type === 'image' || i.type === 'video') ? (
        <MaskEditor i={i} desk={desk} close={close} start={start} />
      ) : (
        <Help>Select an image or video clip first.</Help>
      )}
    </Modal>
  )
}
