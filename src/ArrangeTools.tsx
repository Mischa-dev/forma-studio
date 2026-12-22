import { meter } from './conductor'
import { useState, type PointerEvent } from 'react'
import {
  Piano,
  Copy,
  Trash2,
  Scissors,
  Magnet,
  ChevronDown,
  SquareDashed,
  Repeat2,
  SquarePlus,
  Layers,
  Plus,
  Minus,
  Combine,
  Check,
  Waypoints,
  SquareSplitHorizontal,
  VolumeX,
  Volume2,
  X,
  ChevronsLeftRight,
} from 'lucide-react'
import { Btn, Menu, type S } from './ui'
import { type Parameter, type Clip, type Track, clamp, uid } from './model'
import { type Region, bounds, regions, regionKey, lastBeat, placeRegions, available } from './regions'
import {
  lanes,
  points,
  laneName,
  curvePatch,
  pointLabel,
  initial,
  shapeCurve,
  orderedPoints,
} from './automation'
import { drag, beatAt } from './utils'
import { fineSnap } from './zoom'
import './arrange.css'

export function ArrangeMenu({ s }: S) {
  const { project: p } = s
  const length = meter(p).barsAt(p.loopEnd) - meter(p).barsAt(p.loopStart)
  return (
    <Menu
      cls={'arrange-menu' + (s.multi ? ' enabled' : '')}
      label="Arrange regions"
      button={
        <>
          <Layers size={15} />
          <span>Arrange</span>
          <ChevronDown size={12} />
        </>
      }
    >
      <button onClick={() => s.show('harmony')}>
        <Piano />
        Chord track
      </button>
      <button onClick={() => s.show('tempoMap')}>
        <Waypoints />
        Tempo map
      </button>
      <label>Select</label>
      <button
        onClick={() => {
          s.setTool('Select')
          s.selectMode(!s.multi)
        }}
      >
        <SquareDashed />
        Tap to select several {s.multi && <Check />}
      </button>
      <button onClick={() => s.selectRegions('all')}>
        All regions <kbd>{s.keyFor('all')}</kbd>
      </button>
      <button onClick={() => s.selectRegions('track')}>
        Track regions <kbd>{s.keyFor('lane')}</kbd>
      </button>
      <button onClick={() => s.selectRegions('loop')}>Touching loop</button>
      <hr />
      <label>Selection · {s.selected.length}</label>
      <button disabled={!s.selected.length} onClick={() => s.cycleSelection()}>
        <Repeat2 />
        Loop selection <kbd>{s.keyFor('cycle')}</kbd>
      </button>
      <button disabled={!s.selected.length} onClick={() => s.duplicate()}>
        <Copy />
        Duplicate <kbd>{s.keyFor('duplicate')}</kbd>
      </button>
      <button disabled={!s.selected.length} onClick={() => s.copySelection()}>
        Copy <kbd>{s.keyFor('copy')}</kbd>
      </button>
      <button onClick={() => s.paste()}>
        Paste at playhead <kbd>{s.keyFor('paste')}</kbd>
      </button>
      <button onClick={() => s.paste('overlap')}>Paste with audio overlap</button>
      <button disabled={!s.selected.length} onClick={() => s.split()}>
        <Scissors />
        Split <kbd>{s.keyFor('split')}</kbd>
      </button>
      <button disabled={!s.selected.length} onClick={s.muteRegions}>
        <VolumeX />
        {s.selected.every((x) => x.clip.muted) ? 'Unmute' : 'Mute'} regions
      </button>
      <button disabled={!s.selected.some((r) => !r.clip.audio)} onClick={() => s.quantizeRegions()}>
        Quantize MIDI <kbd>{s.keyFor('quantize')}</kbd>
      </button>
      <button disabled={!s.selected.length} onClick={() => s.remove()}>
        <Trash2 />
        Delete
      </button>
      <hr />
      <label>
        Across all tracks · {Math.round(length * 100) / 100} {length === 1 ? 'bar' : 'bars'}
      </label>
      <button onClick={() => s.section('duplicate')}>
        <Copy />
        Repeat loop section
      </button>
      <button onClick={() => s.section('insert')}>
        <SquarePlus />
        Insert silence
      </button>
      <button onClick={() => s.section('split')}>
        <SquareSplitHorizontal />
        Split at loop edges
      </button>
      <button onClick={() => s.section('lift')}>Clear inside loop</button>
      <button onClick={() => s.section('remove')}>
        <ChevronsLeftRight />
        Remove time in loop
      </button>
    </Menu>
  )
}
function Curves({ s }: S) {
  const { lane, project: p, track: t } = s
  const count = points(t, lane).length
  function draw(mode: 'rise' | 'fall' | 'pump' | 'swell' | 'reset') {
    try {
      s.modTrack(t, shapeCurve(t, lane, p.loopStart, p.loopEnd, mode, p.beats))
    } catch (e) {
      s.tell((e as Error).message)
    }
  }
  return (
    <>
      <div className="arrange-tag">
        <Waypoints size={15} />
        <select
          value={lane}
          aria-label="Automation parameter"
          onChange={(e) => s.setLane(e.target.value as Parameter)}
        >
          {lanes.map((key) => (
            <option value={key} key={key}>
              {laneName(key, t)}
              {points(t, key).length ? ' •' : ''}
            </option>
          ))}
        </select>
      </div>
      <span title={t.name}>
        {t.name.slice(0, 22)} · {count} {count === 1 ? 'point' : 'points'}
      </span>
      <Menu
        label="Automation shapes"
        button={
          <>
            Shape in loop <ChevronDown size={13} />
          </>
        }
      >
        <label>
          {laneName(lane, t)} · {t.name}
        </label>
        <button onClick={() => draw('rise')}>Rise</button>
        <button onClick={() => draw('fall')}>Fall</button>
        <button onClick={() => draw('swell')}>Swell</button>
        <button onClick={() => draw('pump')}>Pump every beat</button>
        <hr />
        <button onClick={() => draw('reset')}>Remove points in loop</button>
        <button disabled={!count} onClick={() => s.modTrack(t, curvePatch(t, lane, []))}>
          Clear this lane
        </button>
      </Menu>
      <Btn label="Write automation pass" icon={Waypoints} size={14} onClick={s.openRides}>
        Write pass
      </Btn>
      <span>Click to add · Drag points · Right-click to remove</span>
      <Btn icon={X} label="Close automation" onClick={() => s.setTool('Select')} />
    </>
  )
}
export function ArrangementContext({ s }: S) {
  const count = s.selected.length
  if (!s.multi && count < 2 && s.tool !== 'Automate') return null
  const muted = count > 0 && s.selected.every((r) => !!r.clip.muted)
  return (
    <div className="arrange-context">
      {s.tool === 'Automate' ? (
        <Curves s={s} />
      ) : (
        <>
          <div className="arrange-tag">
            <SquareDashed size={14} />
            {count} {count === 1 ? 'region' : 'regions'}
            <Btn
              label="Clear selection"
              icon={X}
              size={14}
              onClick={() => {
                s.selectMode(false)
                s.selectRegions('none')
              }}
            />
          </div>
          {!count ? (
            <span>Tap regions to select them or drag in an empty lane.</span>
          ) : (
            <>
              <Btn icon={Copy} size={14} onClick={() => s.duplicate()} label="Duplicate selected regions">
                Duplicate
              </Btn>
              <Btn icon={Repeat2} size={16} onClick={s.cycleSelection} label="Loop selection">
                Loop
              </Btn>
              <Btn
                icon={muted ? Volume2 : VolumeX}
                size={15}
                onClick={s.muteRegions}
                label="Toggle region mute"
              >
                {muted ? 'Unmute' : 'Mute'}
              </Btn>
              <span>Pitch</span>
              <Btn icon={Minus} size={13} onClick={() => s.transpose(-1)} label="Transpose down" />
              <Btn icon={Plus} size={13} onClick={() => s.transpose(1)} label="Transpose up" />
              {s.selected.some((r) => !r.clip.audio) && (
                <Btn icon={Magnet} size={13} onClick={() => s.quantizeRegions()} label="Quantize selection">
                  Quantize
                </Btn>
              )}
              {count > 1 && s.selected.every((r) => r.track.id === s.track.id && !r.clip.audio) && (
                <Btn icon={Combine} size={15} onClick={s.joinRegions} label="Join MIDI regions">
                  Join
                </Btn>
              )}
              <Btn icon={Scissors} size={14} onClick={() => s.split()} label="Split selection" />
              <Btn icon={Trash2} size={14} onClick={() => s.remove()} label="Delete selected regions" />
            </>
          )}
        </>
      )}
    </div>
  )
}

export function Automation({ s, t, total }: S & { t: Track; total: number }) {
  const key = s.lane
  const pts = points(t, key),
    unit = key === 'volume' ? Math.max(2, ...pts.map((p) => p.value)) : 1
  const [hint, show] = useState<{ beat: number; value: number }>()
  const coords = (beat: number, v: number) => (100 * beat) / total + ',' + (100 - (100 * v) / unit)
  const baseline = initial(t, key)
  function down(e: PointerEvent, idx = -1) {
    e.stopPropagation()
    if (e.button) return
    if (t.id !== s.track.id) s.choose(t, t.clips[0])
    const r = e.currentTarget.closest('.automation')!.getBoundingClientRect()
    const id = uid()
    const rest = pts.filter((_, i) => i !== idx)
    const update = (x: number, y: number, free: boolean) => {
      const snap = fineSnap(free ? 0.001 : s.snap, total, r.width)
      const beat = clamp(Math.round(((x - r.x) * total) / r.width / snap) * snap, 0, Math.min(32768, total))
      let value = clamp(((r.bottom - y) * unit) / r.height, 0, unit)
      if (!free && Math.abs(value - baseline) < unit * 0.035) value = baseline
      const point = { beat, value }
      const next = orderedPoints([...rest, point])
      if (next.length > 16384) return
      show(point)
      s.modTrack(t, curvePatch(t, key, next), id)
    }
    if (idx === -1) update(e.clientX, e.clientY, e.altKey)
    else show(pts[idx])
    drag(
      e,
      (_, __, ev) => update(ev.clientX, ev.clientY, ev.altKey),
      () => show(undefined),
    )
  }
  return (
    <div
      className={'automation' + (pts.length ? ' drawn' : '')}
      onPointerDown={(e) => down(e)}
      title={
        laneName(key, t) + ' automation · Click to add · Alt for fine control · Right-click a point to remove'
      }
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline
          vectorEffect="non-scaling-stroke"
          points={[
            coords(0, pts[0]?.value ?? baseline),
            ...pts.map((p) => coords(p.beat, p.value)),
            coords(total, pts.at(-1)?.value ?? baseline),
          ].join(' ')}
        />
      </svg>
      {pts.map((p, i) => (
        <b
          key={i}
          onPointerDown={(e) => down(e, i)}
          title={pointLabel(key, p.value) + ' · ' + meter(s.project).position(p.beat)}
          onContextMenu={(e) => {
            e.preventDefault()
            s.modTrack(
              t,
              curvePatch(
                t,
                key,
                pts.filter((_, j) => i !== j),
              ),
            )
          }}
          style={{
            left: (100 * p.beat) / total + '%',
            bottom: (100 * p.value) / unit + '%',
          }}
        />
      ))}
      {hint && (
        <span
          className="automation-value"
          style={{
            left: 'clamp(5px, ' + (100 * hint.beat) / total + '%, calc(100% - 132px))',
          }}
        >
          {meter(s.project).position(hint.beat)} {pointLabel(key, hint.value)}
        </span>
      )}
    </div>
  )
}

/** Compact overlapping regions into sub-lanes. The tracks themselves stay on the grid. */
const placed = new WeakMap<Clip[], Map<Clip, { row: number; rows: number }>>()
export function placements(clips: Clip[]) {
  const saved = placed.get(clips)
  if (saved) return saved
  const levels = new Map<Clip, { row: number; rows: number }>()
  placed.set(clips, levels)
  let group: Clip[] = [],
    end = -1,
    stops: number[] = []
  function finish() {
    for (const c of group) levels.get(c)!.rows = stops.length
    stops = []
    group = []
  }
  for (const c of clips.slice().sort((a, b) => a.start - b.start || a.duration - b.duration)) {
    if (c.start >= end - 1e-6) finish()
    let row = stops.findIndex((t) => c.start >= t - 1e-6)
    if (row < 0) row = stops.length
    stops[row] = lastBeat(c)
    levels.set(c, { row, rows: 1 })
    group.push(c)
    end = Math.max(end, lastBeat(c))
  }
  finish()
  return levels
}

/** The lanes on screen. Tracks in a closed folder have none. */
const laneElements = (box: HTMLElement) =>
  new Map(Array.from(box.querySelectorAll<HTMLElement>('[data-lane]'), (el) => [el.dataset.lane!, el]))

export function marquee(e: PointerEvent<HTMLDivElement>, s: S['s'], t: Track, total: number) {
  const parent = e.currentTarget,
    box = parent.closest<HTMLElement>('.lines')!
  const first = parent.getBoundingClientRect(),
    r = box.getBoundingClientRect()
  const y0 = e.clientY - r.top,
    x0 = e.clientX - r.left
  const extend = e.shiftKey || e.ctrlKey || e.metaKey || s.multi
  const start = beatAt(e, parent, total, s.snap)
  const lanes = laneElements(box)
  const retained = new Set(extend ? s.selected.map(regionKey) : [])
  let frame: HTMLDivElement | undefined
  let rows: Region[] = []
  const song = s.project
  const all = regions(song)
  // Regions far from the visible part have no element, so test the song itself.
  const inside = (lane: Element, track: Track, a: number, b: number, c: number, d: number) => {
    const r = lane.getBoundingClientRect()
    if (r.bottom < c || r.top > d) return []
    const levels = placements(track.clips)
    return track.clips.filter((clip) => {
      const { row, rows } = levels.get(clip)!
      const left = r.left + (clip.start * r.width) / total,
        right = r.left + (lastBeat(clip) * r.width) / total
      const top = r.top + (row * r.height) / rows,
        bottom = r.top + ((row + 1) * r.height) / rows
      return Math.max(right, left + 4) >= a && left <= b && bottom - 3 >= c && top + 3 <= d
    })
  }
  drag(
    e,
    (dx, dy, ev) => {
      if (!frame && Math.abs(dx) + Math.abs(dy) < 5) return
      if (!frame) {
        frame = document.createElement('div')
        frame.className = 'arrange-box'
        box.append(frame)
      }
      const rect = box.getBoundingClientRect()
      const x1 = ev.clientX - rect.x,
        y1 = ev.clientY - rect.y
      Object.assign(frame.style, {
        left: Math.min(x0, x1) + 'px',
        top: Math.min(y0, y1) + 'px',
        width: Math.abs(x1 - x0) + 'px',
        height: Math.abs(y1 - y0) + 'px',
      })
      const selected = new Set(retained)
      const a = Math.min(x1, x0),
        b = Math.max(x1, x0),
        c = Math.min(y0, y1),
        d = Math.max(y0, y1)
      const hits = new Set(
        song.tracks.flatMap((track) =>
          lanes.has(track.id)
            ? inside(lanes.get(track.id)!, track, a + rect.x, b + rect.x, c + rect.y, d + rect.y).map(
                (clip) => regionKey({ track, clip }),
              )
            : [],
        ),
      )
      for (const key of hits) selected.add(key)
      for (const el of box.querySelectorAll<HTMLElement>('[data-region]'))
        el.classList.toggle('highlight', hits.has(el.dataset.region!))
      rows = all.filter((row) => selected.has(regionKey(row)))
    },
    () => {
      if (!frame) {
        if (!extend) s.choose(t)
        s.seek(start)
      } else {
        frame.remove()
        for (const el of box.querySelectorAll('.region.highlight')) el.classList.remove('highlight')
        s.markRegions(rows)
      }
    },
  )
}

export function moveSelection(
  e: PointerEvent<HTMLDivElement>,
  s: S['s'],
  t: Track,
  c: Clip,
  total: number,
  selected: boolean,
) {
  const lane = e.currentTarget.parentElement!,
    width = lane.clientWidth,
    height = lane.parentElement!.getBoundingClientRect().height
  const box = lane.closest<HTMLElement>('.lines')!,
    scroller = box.parentElement!
  const song = s.project
  const ids = selected ? s.selected : [{ track: t, clip: c }]
  const picked = new Set(ids.map(regionKey))
  const range = bounds(ids),
    copy = e.altKey
  const x0 = scroller.scrollLeft,
    y0 = scroller.scrollTop
  let beat = 0,
    lanes = 0,
    moved = false
  const elements = Array.from(box.querySelectorAll<HTMLElement>('[data-region]')).filter((el) =>
    picked.has(el.dataset.region!),
  )
  const previews: HTMLElement[] = []
  const rows = laneElements(box)
  // Folder headers are rows without clips of their own.
  const shown = Array.from(
    box.querySelectorAll<HTMLElement>(':scope > .track'),
    (el) => el.querySelector<HTMLElement>('[data-lane]')?.dataset.lane,
  )
  const order = new Map(song.tracks.map((x, i) => [x.id, i]))
  drag(
    e,
    (x, y, ev) => {
      if (!moved && Math.abs(x) + Math.abs(y) < 4) return
      if (!moved) {
        for (const el of elements) {
          const clone = el.cloneNode(true) as HTMLElement
          clone.classList.add('arrange-ghost')
          clone.removeAttribute('data-region')
          el.parentElement!.append(clone)
          previews.push(clone)
          if (!copy) el.classList.add('moving')
        }
        moved = true
      }
      const rect = scroller.getBoundingClientRect(),
        snap = fineSnap(ev.shiftKey ? 0.01 : s.snap, total, width)
      if (ev.clientX > rect.right - 20) scroller.scrollLeft += 14
      if (ev.clientX < rect.left + 30) scroller.scrollLeft -= 14
      if (ev.clientY > rect.bottom - 12) scroller.scrollTop += 12
      if (ev.clientY < rect.top + 20) scroller.scrollTop -= 12
      const dx = x + scroller.scrollLeft - x0,
        dy = y + scroller.scrollTop - y0
      beat = clamp(Math.round((dx * total) / width / snap) * snap, -range.start, 32768 - range.end)
      const under = Math.round(dy / height) && shown[shown.indexOf(t.id) + Math.round(dy / height)]
      const next = under ? order.get(under)! - order.get(t.id)! : 0
      const landing = (id: string) => song.tracks[order.get(id)! + lanes]?.id
      lanes = next
      if (
        !ids.every((row) => {
          const to = landing(row.track.id)
          return !!to && rows.has(to) && available(row.clip, song.tracks[order.get(to)!])
        })
      )
        lanes = 0
      for (const el of previews) {
        const from = el.closest<HTMLElement>('[data-lane]')!,
          to = rows.get(landing(from.dataset.lane!)!) ?? from
        const down = to.getBoundingClientRect().top - from.getBoundingClientRect().top
        el.style.transform = 'translate(' + (beat * width) / total + 'px,' + down + 'px)'
      }
    },
    (canceled) => {
      for (const el of previews) el.remove()
      for (const el of elements) el.classList.remove('moving')
      if (canceled) return
      if (!moved) {
        if (selected && !s.multi) s.choose(t, c)
        return
      }
      if (!beat && !lanes) return
      try {
        const p = s.current.current
        const latest = p === song ? ids : regions(p).filter((r) => picked.has(regionKey(r)))
        if (latest.length !== ids.length)
          return s.tell('The selection changed remotely. Try moving it again.')
        s.applyRegions(placeRegions(p, latest, beat, lanes, copy))
      } catch (e) {
        s.tell((e as Error).message)
      }
    },
  )
}
