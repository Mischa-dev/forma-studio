import {
  useEffect,
  useState,
  useRef,
  useMemo,
  useLayoutEffect,
  useSyncExternalStore,
  memo,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { readable } from '../look/look'
import {
  Blend,
  AudioLines,
  Film,
  Type,
  Image,
  Music,
  Clapperboard,
  ChevronDown,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Minus,
  Scissors,
  MousePointer2,
  SplitSquareHorizontal,
  Magnet,
  Maximize,
  Flag,
  Copy,
  Layers,
  ArrowLeftRight,
  ChevronsLeftRight,
  GalleryHorizontalEnd,
  AlignStartVertical,
  AlignEndVertical,
  Volume2,
  VolumeX,
  Settings2,
  MoveHorizontal,
  Ellipsis,
} from 'lucide-react'
import { type Item, type Lane, getTime, nano, timecode, clamp, round } from '../suite/model'
import { type Desk } from './Desk'
import { usePlayer } from './Player'
import { cuts } from './joins'
import { transitionName } from './transitions'
import { roll, rollPair } from './edits'
import { speedLine } from './speed'
import {
  frame,
  sourceTime,
  sorted,
  end,
  trim,
  slip,
  available,
  snapTime,
  unlocked,
  hasAudio,
} from './timeline'
import { area, overlap, replaceItems, copyItems } from '../suite/geometry'
import { type Command, InlineName, IconButton, Popup, trackPointer, dragPointer, cx } from '../suite/widgets'
import { onFinger, usePinch } from '../touch'

export type DeskProps = { desk: Desk }
export const mimeDrag = 'application/x-forma-source'
const tools = [
  ['select', 'Select  V', MousePointer2],
  ['razor', 'Blade  B', Scissors],
  ['slip', 'Slip media  Y', ArrowLeftRight],
  ['roll', 'Rolling edit  R', MoveHorizontal],
] as const
function rulerStep(scale: number, fps: number) {
  return (
    [1 / fps, 2 / fps, 5 / fps, 10 / fps, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600].find(
      (n) => n * scale > 77,
    ) || 7200
  )
}
function Ruler({ desk, left, width, scale }: { left: number; width: number; scale: number } & DeskProps) {
  const { d, s, player: p } = desk
  useSyncExternalStore(p.subscribe, () => p.snapshot().from + '-' + p.snapshot().to)
  const [a, b] = p.range
  const tick = rulerStep(scale, d.fps)
  const start = Math.max(0, Math.floor(left / scale / tick) * tick)
  const count = Math.ceil(width / scale / tick) + 2
  const label = (v: number) => (tick < 1 ? timecode(v, d.fps) : timecode(v, d.fps, false))
  return (
    <div
      className="vt-ruler"
      title="Drag to scrub · Alt-drag to mark a range · Shift-click for a marker"
      style={{ '--ticks': (tick * scale) / 5 + 'px' } as CSSProperties}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const seek = (ev: MouseEvent) => p.seek((ev.clientX - r.left) / scale)
        if (e.altKey && p.duration) {
          p.pause()
          const at = (x: number) => clamp(frame((x - r.left) / scale, d.fps), 0, p.duration)
          const start = at(e.clientX)
          trackPointer(e, (ev) => {
            const finish = at(ev.clientX)
            if (Math.abs(finish - start) > 0.98 / d.fps)
              p.set({ from: Math.min(start, finish), to: Math.max(start, finish) })
          })
        } else if (e.shiftKey) desk.mark(Math.max(0, (e.clientX - r.left) / scale))
        else {
          seek(e.nativeEvent)
          trackPointer(e, seek)
        }
      }}
    >
      {(p.snapshot().from > 0 || p.snapshot().to > 0) && (
        <div className="vt-loop" style={{ left: a * scale, width: (b - a) * scale }} />
      )}
      {Array.from({ length: count }, (_, k) => {
        const time = start + k * tick
        return (
          <span key={k} style={{ left: time * scale }}>
            {label(time)}
          </span>
        )
      })}
      {d.markers.map((m) => (
        <button
          className="vt-mark"
          key={m.id}
          title={m.name + ' · Drag to move, double-click to edit'}
          aria-label={'Go to marker ' + m.name}
          style={{ left: m.at * scale, color: readable(m.color) }}
          onDoubleClick={() => desk.set({ panel: 'Sequence', showDetails: true, showBin: false })}
          onPointerDown={(e) => {
            e.stopPropagation()
            const group = nano()
            s.begin()
            p.seek(m.at)
            trackPointer(
              e,
              (_, x) => {
                if (Math.abs(x) > 2)
                  desk.changeMark(m, { at: frame(Math.max(0, m.at + x / scale), d.fps) }, group)
              },
              () => s.end(),
            )
          }}
        >
          <Flag size={12} fill="currentColor" />
          {scale > 70 && <small>{m.name}</small>}
        </button>
      ))}
      <Head desk={desk} scale={scale} header={0} />
    </div>
  )
}
function Head({ desk, scale, header }: { scale: number; header: number } & DeskProps) {
  const { t } = usePlayer(desk.player)
  return <div className="vt-head" style={{ transform: 'translateX(' + (header + t * scale) + 'px)' }} />
}

function TrackHeader({ desk, lane: l, index }: { lane: Lane; index: number } & DeskProps) {
  const { s, d } = desk,
    Icon = l.type === 'picture' ? Film : l.type === 'audio' ? AudioLines : Type
  const [renaming, rename] = useState(false)
  const icon = l.type === 'audio' ? (l.mute ? VolumeX : Volume2) : l.mute ? EyeOff : Eye
  return (
    <div
      className={cx('vt-track-info', desk.snapshot().target === l.id && 'target')}
      data-track={l.id}
      onClick={() => {
        desk.set({ target: l.id, panel: 'Sequence' })
        s.select([])
      }}
      style={{ '--track': l.color } as CSSProperties}
    >
      <Icon size={15} />
      {renaming ? (
        <InlineName
          label="Track name"
          value={l.name}
          maxLength={80}
          close={() => rename(false)}
          set={(name) => desk.trackProp({ name }, l)}
        />
      ) : (
        <button
          className="vt-track-name"
          title={l.name}
          aria-label={'Select track ' + l.name}
          onDoubleClick={() => rename(true)}
        >
          {l.name}
        </button>
      )}
      {!renaming && (
        <div className="s-strip" onClick={(e) => e.stopPropagation()}>
          <IconButton
            icon={icon}
            size={13}
            label={(l.mute ? 'Unmute ' : 'Mute ') + l.name}
            active={l.mute}
            run={() => desk.trackProp({ mute: !l.mute }, l)}
          />
          <IconButton
            label={'Solo ' + l.name}
            active={l.solo}
            run={() => desk.trackProp({ solo: !l.solo }, l)}
          >
            S
          </IconButton>
          <IconButton
            size={12}
            icon={l.locked ? Lock : LockOpen}
            active={l.locked}
            label={(l.locked ? 'Unlock ' : 'Lock ') + l.name}
            run={() => desk.trackProp({ locked: !l.locked }, l)}
          />
          <Popup
            label={'Options for ' + l.name}
            commands={[
              { name: 'Rename track', run: () => rename(true) },
              {
                name: 'Track settings',
                icon: Settings2,
                run: () => {
                  desk.set({ target: l.id, panel: 'Sequence', showDetails: true, showBin: false })
                  s.select([])
                },
              },
              { name: 'Move up', icon: ArrowUp, disabled: index === 0, run: () => desk.orderTrack(-1, l) },
              {
                name: 'Move down',
                icon: ArrowDown,
                disabled: index === d.lanes.length - 1,
                run: () => desk.orderTrack(1, l),
              },
              {
                name: 'Remove empty track',
                icon: Trash2,
                disabled: l.locked || d.items.some((i) => i.lane === l.id),
                run: () => desk.removeTrack(l),
              },
            ]}
          >
            <Ellipsis size={13} />
          </Popup>
        </div>
      )}
    </div>
  )
}
const Wave = memo(function Wave({
  peaks,
  srcDuration,
  i,
}: {
  peaks: number[]
  srcDuration: number
  i: Item
}) {
  const path = useMemo(() => {
    const rows = Math.min(1800, peaks.length)
    const at = (n: number) =>
      Math.min(
        1,
        (peaks[Math.floor((sourceTime(i, i.start + (i.duration * n) / rows) / srcDuration) * peaks.length)] || 0) *
          1.15,
      )
    return Array.from({ length: rows }, (_, j) => {
      const x = (j / rows) * 1000,
        h = Math.max(0.3, at(j) * 13)
      return 'M' + round(x, 2) + ' ' + round(15 - h, 1) + 'v' + round(h * 2, 1)
    }).join('')
  }, [peaks, srcDuration, i.duration, i.offset, i.speed, i.ramp])
  return (
    <svg className="vt-wave" viewBox="0 0 1000 30" preserveAspectRatio="none">
      <path d={path} fill="none" stroke="currentColor" strokeWidth={Math.max(0.7, 950 / peaks.length)} />
    </svg>
  )
})
const SpeedLine = memo(function SpeedLine({ i }: { i: Item }) {
  const path = useMemo(() => speedLine(i), [i.ramp, i.speed, i.offset, i.duration])
  return (
    <svg className="vt-speed" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={path} />
    </svg>
  )
})
function Clip({
  desk,
  i,
  scale,
  level,
  levels,
  scroll,
  laneIndex,
}: {
  i: Item
  scale: number
  level: number
  levels: number
  scroll: HTMLDivElement | null
  laneIndex: number
} & DeskProps) {
  const { d, s, player: p } = desk
  const src = d.sources.find((v) => v.id === i.source)
  const thumbs = p.thumbs.get(src?.id || '') || [],
    peaks = p.peaks.get(src?.id || '') || src?.peaks || []
  const selected = s.ids.includes(i.id)
  const width = i.duration * scale
  const locked = !unlocked(d, i)
  const { tool, snap, beat } = desk.snapshot()
  const icon =
    i.type === 'audio'
      ? AudioLines
      : i.type === 'text' || i.type === 'caption'
        ? Type
        : i.type === 'image'
          ? Image
          : i.type === 'video'
            ? Clapperboard
            : Layers
  const Icon = icon
  function down(e: ReactPointerEvent, part: 'body' | 'left' | 'right') {
    if (e.button !== 0) return
    e.stopPropagation()
    // A finger picks a clip first. Until then it scrolls the timeline.
    if (!selected && onFinger(e, (e) => press(e, part))) return
    press(e, part)
  }
  function press(e: ReactPointerEvent, part: 'body' | 'left' | 'right') {
    if (tool === 'razor' && !locked) {
      const r = e.currentTarget.closest('.vt-clip')!.getBoundingClientRect()
      desk.razor([i.id], i.start + (e.clientX - r.left) / scale)
      return
    }
    if (p.running) p.pause()
    if (tool === 'roll' && !locked) {
      const r = e.currentTarget.closest('.vt-clip')!.getBoundingClientRect()
      const left = part === 'left' || (part === 'body' && e.clientX < r.left + r.width / 2)
      const pair = rollPair(d, i, left)
      if (!pair) return s.tell('Roll at a shared edge between two unlocked clips.')
      const edge = end(pair[0]),
        ids = pair.map((q) => q.id)
      s.select(ids)
      s.begin()
      let changed = false
      trackPointer(
        e,
        (ev, x) => {
          const n = edge + x / scale
          const at = snap && !ev.altKey ? snapTime(d, n, scale, ids, p.time, beat).time : n
          const shifted = roll(d, pair, at)
          if (pair === shifted && !changed) return
          changed = true
          s.edit(replaceItems(d, shifted), 'Roll cut')
        },
        (_, canceled) => {
          if (canceled) s.abandon()
          s.end()
          if (!changed && !canceled) s.tell('Drag the cut where both clips have enough media.')
        },
      )
      return
    }
    const add = e.shiftKey || e.metaKey || e.ctrlKey
    if (!selected || add || part !== 'body') desk.select(i, add)
    if (!s.ids.includes(i.id) || locked) return
    s.begin()
    let base = s.doc
    let list = desk.selected
    const group = nano(),
      originalScroll = scroll?.scrollLeft || 0
    let cloned = false
    const moved = tool === 'slip' && part === 'body' && src?.duration
    trackPointer(
      e,
      (ev, x, y) => {
        const dx = (x + (scroll?.scrollLeft || 0) - originalScroll) / scale
        if (Math.abs(dx * scale) < 2 && Math.abs(y) < 3) return
        if (part === 'left' || part === 'right') {
          const a = part === 'left'
          const cursor = (a ? i.start : end(i)) + dx
          const t =
            snap && !ev.altKey
              ? snapTime(base, cursor, scale, [i.id], p.time, beat).time
              : Math.max(0, frame(cursor, d.fps))
          const min = Math.min(i.duration, 1 / d.fps)
          const next = trim(
            i,
            a ? Math.min(t, end(i) - min) : i.start,
            a ? end(i) : Math.max(i.start + min, t),
            d.fps,
            src,
          )
          s.edit(replaceItems(base, [next]), 'Trim clip', group)
          return
        }
        if (moved && src) {
          s.edit(replaceItems(base, [slip(i, src, frame(dx, d.fps))]), 'Slip media', group)
          return
        }
        if (e.altKey && !cloned) {
          list = copyItems(list, 0, 0)
          base = { ...base, items: [...base.items, ...list] }
          s.edit(base, 'Duplicate clips', group)
          s.select(list.map((i) => i.id))
          cloned = true
        }
        const raw = i.start + dx
        const pos =
          snap && !ev.altKey
            ? snapTime(base, raw, scale, s.ids, p.time, beat, i.duration).time
            : frame(raw, d.fps)
        const shift = Math.max(-Math.min(...list.map((a) => a.start)), pos - i.start)
        const over = document
          .elementFromPoint(ev.clientX, ev.clientY)
          ?.closest('[data-track]')
          ?.getAttribute('data-track')
        const lane = base.lanes.find((l) => l.id === over && !l.locked && available(i, l))
        const updated = list.map((a) => ({
          ...a,
          start: Math.max(0, a.start + shift),
          lane: lane && list.length === 1 ? lane.id : a.lane,
        }))
        s.edit(replaceItems(base, updated), cloned ? 'Duplicate clips' : 'Move clips', group)
        if (scroll) {
          const r = scroll.getBoundingClientRect()
          if (ev.clientX >= r.right - 20) scroll.scrollLeft += 10
          if (ev.clientX < r.left + 60) scroll.scrollLeft -= 10
        }
      },
      (_, canceled) => {
        if (canceled) s.abandon()
        s.end()
      },
    )
  }
  const blocks = Math.max(1, Math.min(32, Math.ceil(width / 75)))
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={'Clip ' + i.name + ' at ' + timecode(i.start, d.fps)}
      aria-pressed={selected}
      data-clip={i.id}
      className={cx(
        'vt-clip',
        selected && 'selected',
        i.hidden && 'faint',
        locked && 'locked',
        width < 65 && 'tiny',
      )}
      style={{
        left: i.start * scale,
        width: Math.max(3, width),
        top: 'calc(' + (level * 100) / levels + '% + 2px)',
        height: 'calc(' + 100 / levels + '% - 4px)',
      }}
      title={[...(i.sequence || []).map((n) => n.name), i.name, timecode(i.duration, d.fps)].join(' · ')}
      onPointerDown={(e) => down(e, 'body')}
      onClick={(e) => {
        if (e.detail === 0) desk.select(i)
      }}
      onDoubleClick={() => desk.focus(i)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.altKey || e.ctrlKey || e.metaKey) return
        e.preventDefault()
        desk.select(i)
      }}
    >
      {thumbs.length > 0 && src && (
        <div className="vt-film">
          {Array.from({ length: blocks }, (_, k) => (
            <img
              draggable={false}
              alt=""
              key={k}
              src={
                thumbs[
                  clamp(
                    Math.floor(
                      (sourceTime(i, i.start + ((k + 0.5) * i.duration) / blocks) / (src.duration || i.duration)) *
                        thumbs.length,
                    ),
                    0,
                    thumbs.length - 1,
                  )
                ]
              }
            />
          ))}
        </div>
      )}
      {!!peaks.length && src?.duration !== 0 && (
        <Wave peaks={peaks} srcDuration={src?.duration || i.duration} i={i} />
      )}
      <span className="vt-clip-label">
        <Icon size={11} />
        {i.muted && <VolumeX size={10} />}
        <span>
          {i.sequence?.length ? '↳ ' + i.sequence[0].name + ' / ' : ''}
          {i.name}
        </span>
        {i.ramp ? <small>Ramp</small> : i.speed !== 1 && <small>{round(i.speed, 2)}×</small>}
      </span>
      {i.ramp && <SpeedLine i={i} />}
      {!!(i.fadeIn || i.audioIn) && (
        <div className="vt-fade" style={{ width: Math.max(i.fadeIn || 0, i.audioIn || 0) * scale }} />
      )}
      {!!(i.fadeOut || i.audioOut) && (
        <div className="vt-fade out" style={{ width: Math.max(i.fadeOut || 0, i.audioOut || 0) * scale }} />
      )}
      {i.keys?.map((k) => (
        <span key={k.id} className="vt-key" style={{ left: k.at * scale }} />
      ))}
      {width >= 12 && !locked && (
        <>
          <div aria-label="Trim start" className="vt-trim vt-left" onPointerDown={(e) => down(e, 'left')} />
          <div aria-label="Trim end" className="vt-trim vt-right" onPointerDown={(e) => down(e, 'right')} />
        </>
      )}
    </div>
  )
}
function layerRows(items: Item[]) {
  const rows: number[] = [],
    placements: { i: Item; level: number }[] = []
  for (const i of sorted(items)) {
    let index = rows.findIndex((t) => t <= i.start + 0.00001)
    if (index === -1) index = rows.length
    rows[index] = end(i)
    placements.push({ i, level: index })
  }
  return { count: Math.max(1, rows.length), placements }
}
export function trackCommands(desk: Desk): Command[] {
  return [
    { name: 'Video track', icon: Film, run: () => desk.addTrack('picture') },
    { name: 'Audio track', icon: AudioLines, run: () => desk.addTrack('audio') },
    { name: 'Graphics track', icon: Type, run: () => desk.addTrack('title') },
  ]
}
import { PeerHeads } from '../suite/Presence'
export default function Timeline({ desk }: { desk: Desk }) {
  const { s, d, player: p } = desk
  const state = useSyncExternalStore(desk.subscribe, desk.snapshot)
  const ref = useRef<HTMLDivElement>(null)
  const [size, measure] = useState({ width: 880, height: 266 })
  const [left, scroll] = useState(0)
  // Fingers need wider buttons beside each track name.
  const [finger] = useState(() => matchMedia('(pointer: coarse)').matches)
  const header = size.width < 610 ? (finger ? 136 : 98) : size.width < 980 ? 158 : finger ? 252 : 193
  const duration = Math.max(getTime(d), ...d.markers.map((m) => m.at), 3)
  const availableW = Math.max(1, size.width - header)
  const scale = state.scale || Math.max(0.015, Math.min(165, (availableW - 35) / Math.max(6, duration)))
  const total = Math.max(availableW, Math.ceil((duration + Math.max(duration * 0.2, 3)) * scale))
  const baseHeight =
    clamp((size.height - 29) / Math.max(1, d.lanes.length), 42, 72) * (state.expanded ? 1.6 : 1)
  function setScale(factor: number) {
    const anchor = Math.min(availableW, Math.max(0, p.time * scale - left))
    const next = clamp(scale * factor, 0.015, Math.max(10, Math.min(1100, 1e7 / duration)))
    desk.set({ scale: next })
    requestAnimationFrame(() => {
      if (ref.current) ref.current.scrollLeft = Math.max(0, p.time * next - anchor)
    })
  }
  useLayoutEffect(() => {
    const r = ref.current!
    const ro = new ResizeObserver(() => measure({ width: r.clientWidth, height: r.clientHeight }))
    ro.observe(r)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const r = ref.current!
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        setScale(e.deltaY < 0 ? 1.18 : 0.86)
      }
    }
    r.addEventListener('wheel', wheel, { passive: false })
    return () => r.removeEventListener('wheel', wheel)
  }, [scale, left, availableW])
  usePinch(ref, (factor, x) => {
    const el = ref.current!
    const point = x - el.getBoundingClientRect().left - header
    // Fingers can move twice before the timeline is drawn again.
    const now = desk.snapshot().scale || scale
    const at = (el.scrollLeft + point) / now
    const next = clamp(now * factor, 0.015, Math.max(10, Math.min(1100, 1e7 / duration)))
    desk.set({ scale: next })
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, at * next - point)
    })
  })
  useEffect(
    () =>
      p.subscribe(() => {
        const el = ref.current
        if (!el || !state.follow || !p.running) return
        const x = p.time * scale
        if (x - el.scrollLeft > availableW - 10 || x < el.scrollLeft)
          el.scrollLeft = Math.max(0, x - availableW * 0.12)
      }),
    [scale, availableW, state.follow],
  )
  useEffect(() => {
    const tick = () => s.presence.frame(p.time)
    tick()
    return p.subscribe(tick)
  }, [s, p])
  const rows = useMemo(
    () => d.lanes.map((l) => layerRows(d.items.filter((i) => i.lane === l.id))),
    [d.lanes, d.items],
  )
  const joints = useMemo(
    () => d.lanes.map((l) => (l.type === 'audio' || l.locked ? [] : cuts(d, l.id))),
    [d.lanes, d.items, d.fps],
  )
  const grid = state.beat ? 60 / d.bpm : rulerStep(scale, d.fps)
  const { tool } = state
  const [drop, over] = useState<{ id: string; t: number }>()
  const [marquee, drawMarquee] = useState<ReturnType<typeof area>>()
  const cancelMarquee = useRef<() => void>(undefined)
  useEffect(() => () => cancelMarquee.current?.(), [])
  const locks = desk.selected.length === 0
  function background(e: ReactPointerEvent<HTMLDivElement>, laneId: string, held = false) {
    if (e.button) return
    const place = (e: ReactPointerEvent<HTMLDivElement>) => {
      s.select([])
      desk.set({ target: laneId })
      p.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / scale)
    }
    if (tool === 'select' && !held && onFinger(e, place, (e) => background(e, laneId, true))) return
    const track = e.currentTarget
    const seek = (ev: PointerEvent) => p.seek((ev.clientX - track.getBoundingClientRect().left) / scale)
    const target = () => {
      s.select([])
      desk.set({ target: laneId })
    }
    const viewport = ref.current
    const content = track.closest<HTMLDivElement>('.vt-rows')
    if (!viewport || !content || tool !== 'select') {
      if (onFinger(e, place)) return
      target()
      seek(e.nativeEvent)
      trackPointer(e, seek)
      return
    }
    if (!e.isPrimary) return
    cancelMarquee.current?.()
    const origin = content.getBoundingClientRect()
    const start = { x: e.clientX - origin.left, y: e.clientY - origin.top }
    const add = e.shiftKey || e.metaKey || e.ctrlKey
    const prior = add ? s.ids : []
    let cursor = e.nativeEvent
    let moved = false
    let raf = 0
    function box(ev: PointerEvent) {
      const r = viewport!.getBoundingClientRect()
      const c = content!.getBoundingClientRect()
      return area(start, {
        x: clamp(ev.clientX, r.left + header, r.left + viewport!.clientWidth) - c.left,
        y: clamp(ev.clientY, r.top + 29, r.top + viewport!.clientHeight) - c.top,
      })
    }
    function paint() {
      raf = 0
      const r = viewport!.getBoundingClientRect()
      const x = cursor.clientX,
        y = cursor.clientY
      const left = r.left + header,
        right = r.left + viewport!.clientWidth
      const top = r.top + 29,
        bottom = r.top + viewport!.clientHeight
      const before = { x: viewport!.scrollLeft, y: viewport!.scrollTop }
      if (x < left + 14) viewport!.scrollLeft -= 10
      else if (x > right - 14) viewport!.scrollLeft += 10
      if (y < top + 14) viewport!.scrollTop -= 8
      else if (y > bottom - 14) viewport!.scrollTop += 8
      drawMarquee(box(cursor))
      if (before.x !== viewport!.scrollLeft || before.y !== viewport!.scrollTop) {
        raf = requestAnimationFrame(paint)
      }
    }
    cancelMarquee.current = dragPointer(
      e,
      (ev, dx, dy) => {
        if (!moved && Math.hypot(dx, dy) < 5) return
        moved = true
        cursor = ev
        if (!raf) raf = requestAnimationFrame(paint)
      },
      (ev) => {
        cancelMarquee.current = undefined
        cancelAnimationFrame(raf)
        drawMarquee(undefined)
        if (!ev) return
        if (!moved) {
          target()
          seek(ev)
          return
        }
        const rect = box(ev)
        const c = content.getBoundingClientRect()
        const editable = new Set(s.doc.items.filter((i) => unlocked(s.doc, i)).map((i) => i.id))
        const hits: string[] = []
        for (const el of content.querySelectorAll<HTMLElement>('.vt-clip[data-clip]')) {
          const id = el.dataset.clip!
          if (!editable.has(id)) continue
          const r = el.getBoundingClientRect()
          if (
            overlap(rect, {
              x: r.left - c.left,
              y: r.top - c.top,
              w: r.width,
              h: r.height,
            })
          ) {
            hits.push(id)
          }
        }
        const existing = new Set(s.doc.items.map((i) => i.id))
        const ids = [...new Set([...prior.filter((id) => existing.has(id)), ...hits])]
        s.select(ids)
        const last = s.selected
        desk.set(
          last
            ? {
                target: last.lane || laneId,
                panel:
                  last.type === 'audio'
                    ? 'Sound'
                    : desk.snapshot().panel === 'Sequence'
                      ? 'Clip'
                      : desk.snapshot().panel,
              }
            : { target: laneId },
        )
      },
    )
  }
  return (
    <div
      className={'vt vt-' + tool}
      style={{ '--vt-header': header + 'px', '--vt-grid': grid * scale + 'px' } as CSSProperties}
    >
      <div className="vt-bar">
        <div className="vt-scroll-strip">
          <Popup label="Add track" commands={trackCommands(desk)}>
            <Plus size={16} />
            <span className="vt-long">Track</span>
            <ChevronDown size={13} />
          </Popup>
          <i />
          {tools.map(([id, name, Icon]) => (
            <IconButton
              key={id}
              icon={Icon}
              label={name}
              active={id === tool}
              run={() => desk.set({ tool: id })}
              size={15}
            />
          ))}
          <i />
          <IconButton
            icon={SplitSquareHorizontal}
            label="Split at playhead  S"
            run={() => desk.razor()}
            disabled={!desk.canCut}
          >
            Split
          </IconButton>
          <IconButton
            icon={AlignStartVertical}
            label="Trim start to playhead  Q"
            run={() => desk.trimHere('in')}
            disabled={locks}
          />
          <IconButton
            icon={AlignEndVertical}
            label="Trim end to playhead  W"
            run={() => desk.trimHere('out')}
            disabled={locks}
          />
          <IconButton icon={Copy} label="Duplicate clips" disabled={locks} run={desk.duplicate} size={15} />
          <IconButton
            icon={Trash2}
            label="Delete clips"
            disabled={locks}
            run={() => desk.delete()}
            size={15}
          />
          <IconButton
            icon={ChevronsLeftRight}
            label="Ripple delete"
            disabled={locks}
            run={() => desk.delete(true)}
          />
          <IconButton
            icon={AudioLines}
            label="Remove silence"
            disabled={!d.items.some((i) => hasAudio(d, i))}
            run={() => desk.w.show('silence')}
            size={15}
          >
            <span className="vt-long">Silence</span>
          </IconButton>
          <i />
          <IconButton icon={Flag} label="Add marker  M" run={() => desk.mark()} size={15} />
          <IconButton
            icon={Magnet}
            label="Snap to edits  N"
            active={state.snap}
            run={() => desk.set({ snap: !state.snap })}
          />
          <IconButton
            icon={Music}
            label="Beat grid"
            active={state.beat}
            run={() => desk.set({ beat: !state.beat })}
            size={15}
          >
            {state.beat && <span>{d.bpm}</span>}
          </IconButton>
          <IconButton
            icon={GalleryHorizontalEnd}
            label="Follow playhead"
            active={state.follow}
            run={() => desk.set({ follow: !state.follow })}
            size={15}
          />
          <IconButton
            icon={Layers}
            label="Large tracks"
            active={state.expanded}
            run={() => desk.set({ expanded: !state.expanded })}
            size={15}
          />
        </div>
        <div className="s-strip vt-zoom">
          <IconButton icon={Minus} label="Zoom timeline out" run={() => setScale(1 / 1.4)} size={14} />
          <input
            type="range"
            className="vt-long"
            min={Math.log(0.015)}
            max={Math.log(1100)}
            step=".01"
            value={Math.log(scale)}
            aria-label="Timeline zoom"
            onChange={(e) => setScale(Math.exp(+e.target.value) / scale)}
          />
          <IconButton icon={Plus} label="Zoom timeline in" run={() => setScale(1.4)} size={14} />
          <IconButton
            icon={Maximize}
            label="Fit timeline"
            run={() => {
              desk.set({ scale: 0 })
              if (ref.current) ref.current.scrollLeft = 0
            }}
            size={14}
          />
        </div>
      </div>
      <div className="vt-scroll" ref={ref} onScroll={(e) => scroll(e.currentTarget.scrollLeft)}>
        <div className="vt-rows" style={{ width: header + total }}>
          <div className="vt-top">
            <div className="vt-corner">
              <button
                title="Sequence settings"
                onClick={() => {
                  s.select([])
                  desk.set({ panel: 'Sequence', showDetails: true, showBin: false })
                }}
              >
                <Settings2 size={13} />
                <span>{d.fps} FPS</span>
                <span className="vt-long">{d.bpm} BPM</span>
              </button>
            </div>
            <Ruler desk={desk} scale={scale} left={left} width={availableW} />
          </div>
          {d.lanes.map((l, j) => {
            const row = rows[j]
            return (
              <div
                key={l.id}
                className={cx('vt-row', l.mute && 'quiet')}
                style={{ height: Math.max(baseHeight, row.count * 26), '--track': l.color } as CSSProperties}
              >
                <TrackHeader desk={desk} lane={l} index={j} />
                <div
                  data-track={l.id}
                  className="vt-track"
                  onPointerDown={(e) => background(e, l.id)}
                  onDragOver={(e) => {
                    if (l.locked) return
                    e.preventDefault()
                    e.stopPropagation()
                    over({
                      id: l.id,
                      t: frame(
                        Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / scale),
                        d.fps,
                      ),
                    })
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over(undefined)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    over(undefined)
                    if (l.locked) return
                    const time = frame(
                      Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / scale),
                      d.fps,
                    )
                    const id = e.dataTransfer.getData(mimeDrag),
                      src = d.sources.find((x) => x.id === id)
                    if (src) desk.place(src, time, l.id)
                    else if (e.dataTransfer.files.length) {
                      const files = [...e.dataTransfer.files]
                      void desk.w.bring(files, { x: time, y: 0 }, undefined, (ready, at) =>
                        desk.addSources(ready, at, undefined, false, l.id),
                      )
                    }
                  }}
                >
                  {row.placements.map(({ i, level }) => (
                    <Clip
                      key={i.id}
                      desk={desk}
                      i={i}
                      scale={scale}
                      level={level}
                      levels={row.count}
                      laneIndex={j}
                      scroll={ref.current}
                    />
                  ))}
                  {tool === 'select' &&
                    joints[j].map(([a, b]) =>
                      Math.min(a.duration, b.duration) * scale < 44 ? null : (
                        <button
                          key={a.id + b.id}
                          className={cx(
                            'vt-join',
                            b.transitionIn && b.transitionIn !== 'none' && !!b.fadeIn && 'on',
                          )}
                          style={{ left: ((b.start + Math.max(b.start, end(a))) / 2) * scale }}
                          title={transitionName(b.transitionIn) + ' · Choose a transition'}
                          aria-label={'Transition from ' + a.name + ' to ' + b.name}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => desk.transitions(b)}
                        >
                          <Blend size={10} />
                        </button>
                      ),
                    )}
                  {drop?.id === l.id && <div className="vt-drop" style={{ left: drop.t * scale }} />}
                </div>
              </div>
            )
          })}
          {marquee && (
            <div
              className="vt-marquee"
              aria-hidden="true"
              style={{
                left: marquee.x,
                top: marquee.y,
                width: marquee.w,
                height: marquee.h,
              }}
            />
          )}
          <PeerHeads s={s} scale={scale} header={header} />
          <Head desk={desk} scale={scale} header={header} />
          {!d.items.length && (
            <button className="vt-invite" style={{ left: header + availableW / 2 }} onClick={desk.w.import}>
              Drop media here or click to import
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
