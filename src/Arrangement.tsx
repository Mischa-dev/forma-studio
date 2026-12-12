import { useState, useRef, useEffect, useMemo, type PointerEvent } from 'react'
import {
  LayoutGrid,
  Rows3,
  Flag,
  AudioLines,
  Play,
  Square,
  MousePointer2,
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
  type LucideIcon,
} from 'lucide-react'
import { clamp, uid, endBeat, type Track, type Clip, type Note } from './model'
import { type S, Btn, Menu, instrumentIcon, css, Meter } from './ui'
import { type Tool, useBeat } from './studio'
import { ordered, scene } from './scenes'
import { dropSound } from './soundDrag'
import './scenes.css'
import { Undo } from './Header'
import { drag, beatAt, vol, sliceClip } from './utils'

const tools: [Tool, LucideIcon][] = [
  ['Select', MousePointer2],
  ['Draw', Pencil],
  ['Split', Scissors],
  ['Erase', Eraser],
  ['Automate', Waypoints],
]
function Toolbar({ s }: S) {
  return (
    <div className="toolbar">
      <div className="tracks-title">
        <strong>{s.grid ? 'Live grid' : 'Tracks'}</strong>
        <Btn
          cls="live-trigger"
          icon={s.grid ? Rows3 : LayoutGrid}
          size={15}
          active={s.grid}
          label={s.grid ? 'Show arrangement' : 'Live grid'}
          onClick={() => s.setGrid(!s.grid)}
        />
        <Btn
          label="Import audio, MIDI or project"
          onClick={() => s.fileInput.current?.click()}
          icon={ArrowUpFromLine}
          size={16}
        />
        <Btn label="Add track" onClick={() => s.show('add')} icon={Plus} cls="plus" size={18} />
      </div>
      {s.grid ? (
        <SceneControls s={s} />
      ) : (
        <div className="tools">
          <Undo s={s} />
          <i />
          <div className="edit-tools">
            {tools.map(([tool, icon]) => (
              <Btn
                key={tool}
                icon={icon}
                label={tool}
                size={16}
                active={s.tool === tool}
                onClick={() => s.setTool(s.tool === tool ? 'Select' : tool)}
              />
            ))}
          </div>
          <Btn label="Add marker (M)" icon={Flag} size={15} onClick={() => s.marker()} />
          <div className="grow" />
          <Menu
            cls="snap"
            label="Snap to grid"
            align="right"
            button={
              <>
                <Magnet size={15} />
                <span>{s.snap === 0.01 ? 'Off' : '1/' + 4 / s.snap}</span>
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
            <Btn
              label="Zoom out"
              icon={Minus}
              size={15}
              onClick={() => s.setZoom(Math.max(1, s.zoom / 1.5))}
            />
            <input
              type="range"
              aria-label="Timeline zoom"
              min={1}
              max={6}
              step={0.1}
              value={s.zoom}
              onChange={(e) => s.setZoom(Number(e.target.value))}
              onDoubleClick={() => s.setZoom(1)}
            />
            <Btn label="Zoom in" icon={Plus} size={15} onClick={() => s.setZoom(Math.min(6, s.zoom * 1.5))} />
          </div>
        </div>
      )}
    </div>
  )
}

function SceneControls({ s }: S) {
  const [bars, set] = useState(4)
  return (
    <div className="tools scene-tools">
      <Btn
        label="Clear cells"
        icon={Square}
        size={13}
        onClick={() => {
          s.stop(true)
          s.launch({}, true)
        }}
      >
        Clear
      </Btn>
      <span>Next bar · Local preview</span>
      <div className="grow" />
      <select aria-label="Scene length" value={bars} onChange={(e) => set(+e.target.value)}>
        {[1, 2, 4, 8, 16, 32].map((n) => (
          <option key={n} value={n}>
            {n} {n === 1 ? 'bar' : 'bars'}
          </option>
        ))}
      </select>
      <Btn icon={Plus} size={14} label="Append scene" onClick={() => s.capture(bars)}>
        Append scene
      </Btn>
    </div>
  )
}
function PlayingCell({ s, t, c }: { t: Track; c: Clip } & S) {
  const beat = useBeat(),
    cell = s.cells[t.id]
  const waiting = cell && cell.at > beat
  const will = cell?.clip === c.id
  const audible = (waiting ? cell.previous : cell?.clip) === c.id
  const progress =
    audible && s.playing
      ? ((beat - (waiting ? cell.priorAt || 0 : cell.at)) %
          (c.duration < 0.5 ? s.project.beats : c.duration)) /
        c.duration
      : 0
  const state = waiting && will ? 'pending' : audible ? 'live' : ''
  const Icon = will && s.playing ? Square : Play
  return (
    <button
      className={'perform-cell ' + state}
      title={c.name + ' · Click to launch or stop · Right-click to edit'}
      aria-label={'Launch ' + c.name}
      aria-pressed={will}
      onClick={() => {
        s.choose(t, c)
        const id = will && s.playing ? '' : c.id
        s.launch({ [t.id]: { clip: id, at: 0 } }, false)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        s.choose(t, c)
        s.openPanel(c.audio ? 'Audio' : 'Piano Roll')
      }}
    >
      <i style={{ width: Math.min(100, progress * 100) + '%' }} />
      <Icon size={12} fill="currentColor" />
      <b>{c.name}</b>
      {c.audio ? (
        <Waveform peaks={c.peaks || []} reverse={c.reverse} />
      ) : (
        <Pattern notes={c.notes} duration={c.duration} />
      )}
    </button>
  )
}
function LiveGrid({ s }: S) {
  const p = s.project
  const cols = Math.max(4, ...p.tracks.map((t) => t.clips.length))
  const solo = p.tracks.some((t) => t.solo)
  const indices = Array.from({ length: cols }, (_, i) => i)
  return (
    <div className="arrange-scroll">
      <div
        className="lines scenes"
        style={css({
          '--length': Math.max(6, p.tracks.length),
          '--cols': cols,
          minWidth: 'calc(var(--side) + ' + cols * 143 + 'px)',
        })}
      >
        <div className="ruler-row">
          <div className="ruler-label">LAUNCH SCENE</div>
          <div className="scene-row">
            {indices.map((i) => (
              <button
                key={i}
                disabled={p.tracks.every((t) => !t.clips[i])}
                onClick={() => s.launch(scene(p, i))}
              >
                <Play size={11} fill="currentColor" /> Scene {String(i + 1).padStart(2, '0')}
              </button>
            ))}
          </div>
        </div>
        {p.tracks.map((t, i) => (
          <div
            key={t.id}
            style={css({ '--color': t.color })}
            className={
              'track ' + (s.track === t ? 'current ' : '') + (t.mute || (solo && !t.solo) ? 'quiet' : '')
            }
          >
            <TrackHeader s={s} t={t} i={i} />
            <div className="scene-row">
              {ordered(t).map((c) => (
                <PlayingCell s={s} t={t} c={c} key={c.id} />
              ))}
              {t.clips.length < cols && (
                <button
                  className="scene-add"
                  title="Add a region to the arrangement"
                  onClick={() => {
                    s.choose(t)
                    s.addClip(
                      t,
                      Math.ceil(Math.max(0, ...t.clips.map((c) => c.start + c.duration)) / p.beats) * p.beats,
                    )
                  }}
                >
                  <Plus size={15} />
                </button>
              )}
            </div>
          </div>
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
            onClick={() => s.seek(m.beat)}
            onContextMenu={(e) => {
              e.preventDefault()
              s.marker(m.id)
            }}
            onDoubleClick={() => s.marker(m.id)}
            title={m.name + ' · Double-click to edit'}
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
export function Waveform({ peaks, reverse }: { peaks: number[]; reverse?: boolean }) {
  const d = useMemo(() => {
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
  }, [peaks, reverse])
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="waveform">
      <path d={d} stroke="currentColor" strokeWidth={1050 / Math.min(3000, peaks.length || 1)} />
    </svg>
  )
}
function Pattern({ notes, duration }: { notes: Note[]; duration: number }) {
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
    <div className="switches">
      <Btn label={'Mute ' + t.name} active={t.mute} onClick={() => s.modTrack(t, { mute: !t.mute })}>
        M
      </Btn>
      <Btn label={'Solo ' + t.name} active={t.solo} onClick={() => s.modTrack(t, { solo: !t.solo })}>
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
function TrackHeader({ s, t, i }: S & { t: Track; i: number }) {
  const Icon = instrumentIcon(t)
  return (
    <div
      className="track-head"
      id={'t-' + t.id}
      onClick={() => {
        if (t.id !== s.track.id) s.choose(t, t.clips[0])
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        s.choose(t)
        s.show('track')
      }}
    >
      <div className="track-no">{String(i + 1).padStart(2, '0')}</div>
      <Icon className="track-icon" size={20} />
      <div className="track-content">
        <div className="track-name">
          <strong
            onDoubleClick={() => {
              s.choose(t)
              s.show('track')
            }}
          >
            {t.name}
          </strong>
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
            <button disabled={i === 0} onClick={() => s.moveTrack(t, -1)}>
              <ArrowUp />
              Move up
            </button>
            <button disabled={i === s.project.tracks.length - 1} onClick={() => s.moveTrack(t, 1)}>
              <ArrowDown />
              Move down
            </button>
            <button disabled={!t.clips.length} onClick={() => s.bounce(t)}>
              <AudioLines /> Bounce to audio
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
            title={vol(t.volume)}
            onDoubleClick={() => s.modTrack(t, { volume: 0.76 })}
            onChange={(e) => s.modTrack(t, { volume: Number(e.target.value) }, t.id + 'volume')}
          />
        </div>
      </div>
      <Meter id={t.id} />
    </div>
  )
}
function Region({ s, t, c, total }: S & { t: Track; c: Clip; total: number }) {
  const selected = c.id === s.clip?.id && s.track.id === t.id
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return
    e.stopPropagation()
    const parent = e.currentTarget.parentElement!,
      width = parent.clientWidth
    if (s.tool === 'Erase') {
      s.remove(t, c)
      return
    }
    s.choose(t, c)
    if (s.tool === 'Split') {
      s.split(t, c, beatAt(e, parent, total, s.snap))
      return
    }
    if (s.tool === 'Draw') {
      s.openPanel(c.audio ? 'Audio' : 'Piano Roll')
      return
    }
    const trim = (e.target as HTMLElement).dataset.trim
    const id = uid(),
      snap = s.snap,
      copy = e.altKey
    let shift = 0
    drag(e, (x, y) => {
      if (Math.abs(x) + Math.abs(y) < 3 && !shift) return
      const d = Math.round((x * total) / width / snap) * snap
      if (trim) {
        const left = trim === 'left'
        const offset = left ? clamp(d, 0, c.duration - 0.0625) : 0
        const duration = left
          ? c.duration - offset
          : clamp(c.duration + d, 0.0625, c.audio ? c.duration : 32768 - c.start)
        const patch = c.audio
          ? sliceClip(c, offset, duration, s.project.bpm)
          : left
            ? sliceClip(c, offset, duration, s.project.bpm)
            : { ...c, duration }
        s.modClip(t, c, patch, id)
        return
      }
      shift = d
      const target =
        s.project.tracks[
          clamp(
            s.project.tracks.indexOf(t) + Math.round(y / parent.clientHeight),
            0,
            s.project.tracks.length - 1,
          )
        ]
      const dest = (target.instrument === 'audio') === !!c.audio ? target : t
      const newClip = { ...c, start: clamp(c.start + d, 0, 32768 - c.duration), id: copy ? id : c.id }
      const tracks = s.current.current.tracks.map((a) => {
        const clips = a.clips.filter((z) => z.id !== newClip.id)
        if (a.id === dest.id) return { ...a, clips: [...clips, newClip] }
        return clips.length === a.clips.length ? a : { ...a, clips }
      })
      s.patch({ tracks }, id)
      s.choose(dest, newClip)
    })
  }
  return (
    <div
      className={'region ' + (selected ? 'chosen ' : '') + (c.muted ? 'muted' : '')}
      style={{ left: (c.start / total) * 100 + '%', width: (c.duration / total) * 100 + '%' }}
      title={c.name + ' · Double-click to edit · Right-click for options'}
      onPointerDown={onDown}
      onContextMenu={(e) => {
        e.preventDefault()
        s.choose(t, c)
        s.show('clip')
      }}
      onDoubleClick={() => {
        s.choose(t, c)
        s.openPanel(c.audio ? 'Audio' : 'Piano Roll')
      }}
    >
      <div className="region-inner">
        <div className="region-name">
          {c.muted && <VolumeX size={11} />}
          {c.name}
        </div>
        {c.audio ? (
          <Waveform peaks={c.peaks || []} reverse={c.reverse} />
        ) : (
          <Pattern notes={c.notes} duration={c.duration} />
        )}
        <div className="trim" data-trim="left" />
        <div className="trim right" data-trim="right" />
      </div>
    </div>
  )
}

function Automation({ s, t, total }: S & { t: Track; total: number }) {
  const points = t.automation || []
  const coords = (beat: number, value: number) => (100 * beat) / total + ',' + (100 - 50 * value)
  function down(e: PointerEvent, index = -1) {
    e.stopPropagation()
    const r = e.currentTarget.closest('.automation')!.getBoundingClientRect()
    const id = uid()
    const update = (x: number, y: number) =>
      s.modTrack(
        t,
        {
          automation: [
            ...points.filter((_, i) => i !== index),
            {
              beat: clamp(Math.round((((x - r.x) / r.width) * total) / s.snap) * s.snap, 0, total),
              value: clamp(((r.bottom - y) * 2) / r.height, 0, 2),
            },
          ].sort((a, b) => a.beat - b.beat),
        },
        id,
      )
    update(e.clientX, e.clientY)
    drag(e, (_, __, ev) => update(ev.clientX, ev.clientY))
  }
  return (
    <div
      className="automation"
      onPointerDown={(e) => {
        if (!e.button) down(e)
      }}
      title="Volume automation · click to add · right-click point to remove"
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline
          vectorEffect="non-scaling-stroke"
          points={[
            coords(0, points[0]?.value ?? 1),
            ...points.map((p) => coords(p.beat, p.value)),
            coords(total, points.at(-1)?.value ?? 1),
          ].join(' ')}
        />
      </svg>
      {points.map((p, i) => (
        <b
          key={i}
          onPointerDown={(e) => {
            if (!e.button) down(e, i)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            s.modTrack(t, { automation: points.filter((_, j) => j !== i) })
          }}
          style={{ left: (p.beat / total) * 100 + '%', bottom: p.value * 50 + '%' }}
        />
      ))}
    </div>
  )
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
    <div
      ref={el}
      className={'playhead ' + (s.recording ? 'is-rec' : '')}
      style={{ left: Math.min(100, (pos / total) * 100) + '%' }}
    />
  )
}
export default function Arrangement({ s }: S) {
  const p = s.project,
    scroll = useRef<HTMLDivElement>(null)
  const bars = Math.max(
    16,
    Math.ceil(endBeat(p) / p.beats),
    ...(p.markers?.map((m) => Math.floor(m.beat / p.beats) + 1) || []),
  )
  const total = bars * p.beats
  const solo = p.tracks.some((t) => t.solo)
  function rulerDown(e: PointerEvent) {
    const el = e.currentTarget,
      snap = s.snap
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
  return (
    <section className="arrangement">
      <Toolbar s={s} />
      {s.grid ? (
        <LiveGrid s={s} />
      ) : (
        <div className="arrange-scroll" ref={scroll}>
          <div
            className={'lines tool-' + s.tool + (p.markers?.length ? ' marked' : '')}
            style={css({
              '--bars': bars,
              '--beats': p.beats,
              '--length': Math.max(p.tracks.length, 6),
              width: 'calc(var(--side) + (100% - var(--side)) * ' + s.zoom + ')',
            })}
          >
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
                onDoubleClick={() => s.marker()}
                onPointerDown={rulerDown}
                title="Click to seek · Shift-drag for loop range"
              >
                {Array.from({ length: Math.min(2048, bars) }, (_, i) => (
                  <div key={i}>
                    {bars / s.zoom <= 20 || i % Math.ceil(bars / s.zoom / 16) === 0 ? i + 1 : ''}
                  </div>
                ))}
                {s.loop && (
                  <span
                    className="loop-line"
                    style={{
                      left: (p.loopStart / total) * 100 + '%',
                      width: ((p.loopEnd - p.loopStart) / total) * 100 + '%',
                    }}
                  />
                )}
              </div>
            </div>
            {p.tracks.map((t, i) => (
              <div
                key={t.id}
                className={
                  'track ' + (s.track === t ? 'current ' : '') + (t.mute || (solo && !t.solo) ? 'quiet' : '')
                }
                style={css({ '--color': t.color })}
              >
                <TrackHeader s={s} t={t} i={i} />
                <div
                  className="lane"
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes('application/x-forma')) return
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
                    if (!e.dataTransfer.types.includes('application/x-forma')) return
                    e.preventDefault()
                    e.stopPropagation()
                    dropSound(s, t, beatAt(e, e.currentTarget, total, s.snap))
                  }}
                  onPointerDown={(e) => {
                    if (e.button) return
                    s.choose(t)
                    const beat = beatAt(e, e.currentTarget, total, s.snap)
                    if (s.tool === 'Draw') s.addClip(t, beat)
                    else s.seek(beat)
                  }}
                  onDoubleClick={(e) => {
                    if (e.target === e.currentTarget && s.tool === 'Select')
                      s.addClip(t, beatAt(e, e.currentTarget, total, s.snap))
                  }}
                >
                  {!t.clips.length && s.tool === 'Select' && (
                    <span className="empty-lane">
                      {t.instrument === 'audio'
                        ? 'Double-click to import audio'
                        : 'Double-click to add a MIDI clip'}
                    </span>
                  )}
                  {t.clips.map((c) => (
                    <Region key={c.id} s={s} t={t} c={c} total={total} />
                  ))}
                  {s.tool === 'Automate' && <Automation s={s} t={t} total={total} />}
                </div>
              </div>
            ))}
            {p.tracks.length < 6 && (
              <div className="filler">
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
