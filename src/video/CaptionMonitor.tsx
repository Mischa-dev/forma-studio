import { useEffect, useMemo, useRef } from 'react'
import { Pause, Play, StepBack, StepForward, Repeat, SkipBack, Plus, Minus, LoaderCircle } from 'lucide-react'
import { type Item, clamp, timecode } from '../suite/model'
import { draw } from '../suite/media'
import { IconButton, trackPointer } from '../suite/widgets'
import type { DeskProps } from './TimelineView'
import { usePlayer } from './Player'
import { end, sourceTime, audible, hasAudio, active } from './timeline'
export function Signal({ desk, from, to }: { from: number; to: number } & DeskProps) {
  const d = desk.d,
    p = desk.player
  const serial = p.snapshot().serial
  const waves = useMemo(() => {
    const playing = d.items.filter((i) => hasAudio(d, i) && audible(d, i) && i.start < to && end(i) > from)
    let s = ''
    for (let k = 0; k < 610; k++) {
      const t = from + (k * (to - from)) / 610
      let peak = 0
      for (const i of playing) {
        if (!i.source || !active(i, t)) continue
        const source = d.sources.find((src) => src.id === i.source)
        const data = p.peaks.get(i.source) || source?.peaks
        if (!source?.duration || !data?.length) continue
        const point = Math.floor((sourceTime(i, t) / source.duration) * data.length)
        peak = Math.max(peak, (data[point] || 0) * i.volume)
      }
      const h = Math.max(0.45, Math.min(19, Math.round(20 * peak)))
      s += 'M' + k + ' ' + (20 - h) + 'v' + 2 * h
    }
    return s
  }, [d.items, d.lanes, d.sources, p, serial, from, to])
  return (
    <svg viewBox="0 0 610 40" preserveAspectRatio="none" aria-hidden>
      <path d={waves} stroke="currentColor" strokeWidth=".84" fill="none" />
    </svg>
  )
}
type MonitorProps = DeskProps & {
  list: Item[]
  selected?: Item
  pick: (i: Item, go?: boolean) => void
  resize: (i: Item, a: number, b: number) => void
  zoom: number
  scale: (z: number) => void
}
export default function CaptionMonitor({ desk, list, selected, pick, resize, zoom, scale }: MonitorProps) {
  const { player: p, d } = desk
  const info = usePlayer(p)
  const ref = useRef<HTMLCanvasElement>(null)
  const t = info.t,
    len = p.duration,
    fps = d.fps
  const span = zoom ? Math.min(zoom, len) : len || 1
  const central =
    selected && !info.running && t >= selected.start && t <= end(selected)
      ? selected.start + selected.duration / 2
      : t
  const from = span < len ? clamp(central - span / 2, 0, len - span) : 0,
    to = from + span
  const pos = (n: number) => ((n - from) * 100) / span + '%'
  useEffect(() => {
    let id = 0,
      serial = -1
    const mirror = () => {
      id = requestAnimationFrame(mirror)
      if (serial === p.drawSerial) return
      const src = p.canvas,
        out = ref.current
      if (!src?.width || !out) return
      serial = p.drawSerial
      if (out.width !== src.width) out.width = src.width
      if (out.height !== src.height) out.height = src.height
      draw(out).drawImage(src, 0, 0)
    }
    mirror()
    return () => cancelAnimationFrame(id)
  }, [p])
  const choices = list.filter((q) => q.start < to && end(q) > from)
  return (
    <div className="sub-monitor">
      <div className="sub-view">
        <canvas aria-label="Caption monitor" ref={ref} style={{ aspectRatio: d.width + '/' + d.height }} />
      </div>
      <div className="sub-controls">
        <span>{timecode(t, fps)}</span>
        <div className="s-strip">
          <IconButton label="Back to in point" size={14} icon={SkipBack} run={() => p.rewind()} />
          <IconButton label="Previous frame" icon={StepBack} run={() => p.step(-1)} />
          <IconButton
            label={info.running ? 'Pause captions' : 'Play captions'}
            cls="vm-play"
            icon={info.waiting ? LoaderCircle : info.running ? Pause : Play}
            disabled={!p.duration}
            run={p.toggle}
          />
          <IconButton label="Next frame" icon={StepForward} run={() => p.step(1)} />
          <IconButton label="Loop captions" icon={Repeat} active={info.loop} run={p.loopRange} />
        </div>
        <span>{timecode(len, fps)}</span>
      </div>
      <div
        className="sub-wave"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const seek = (x: number) => p.seek(from + clamp((x - r.left) / r.width, 0, 1) * span)
          p.pause()
          seek(e.clientX)
          trackPointer(e, (m) => seek(m.clientX))
        }}
      >
        <Signal desk={desk} from={from} to={to} />
        {choices.map((row) => {
          const checked = row.id === selected?.id
          return (
            <button
              type="button"
              key={row.id}
              title={row.text}
              aria-label={'Seek to ' + row.text}
              aria-pressed={checked}
              style={{ left: pos(row.start), width: (row.duration * 100) / span + '%' }}
              onPointerDown={(e) => {
                e.stopPropagation()
                p.pause()
                pick(row)
                if (!checked || row.locked) return
                const width = e.currentTarget.parentElement!.getBoundingClientRect().width
                const edge = (e.target as HTMLElement).dataset.edge
                const a = row.start,
                  b = end(row)
                trackPointer(e, (_, dx) => {
                  const shift = Math.round((dx / width) * span * fps) / fps
                  if (edge === 'in') resize(row, clamp(a + shift, 0, b - 1 / fps), b)
                  else if (edge === 'out') resize(row, a, clamp(b + shift, a + 1 / fps, 86400))
                  else resize(row, Math.max(0, a + shift), Math.max(0, a + shift) + row.duration)
                })
              }}
            >
              <i data-edge="in" />
              <span>{row.text}</span>
              <i data-edge="out" />
            </button>
          )
        })}
        <div style={{ left: pos(t) }} className="sub-current" />
      </div>
      <div className="sub-scale">
        <span>{timecode(from, fps, false)}</span>
        <div className="s-strip">
          <IconButton
            label="Zoom out on captions"
            icon={Minus}
            size={13}
            run={() => scale(Math.min(len, span * 2))}
            disabled={span >= len}
          />
          <button type="button" onClick={() => scale(0)}>
            {span >= len ? 'Fit' : span.toFixed(1) + ' s'}
          </button>
          <IconButton
            label="Zoom in on captions"
            size={13}
            icon={Plus}
            run={() => scale(Math.max(1, span / 2))}
            disabled={span <= 1}
          />
        </div>
        <span>{timecode(to, fps, false)}</span>
      </div>
    </div>
  )
}
