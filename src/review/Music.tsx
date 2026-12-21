import { unroll } from '../regionLoops'
import { useLayoutEffect, useRef, useState, useEffect, type PointerEvent } from 'react'
import { Minus, Plus, Maximize, Play, LoaderCircle, Repeat } from 'lucide-react'
import { type S } from '../ui'
import { type Anchor } from './model'
import { home } from '../home'
import { endBeat, clamp } from '../model'
import { meter, timing } from '../conductor'
import { loopProject } from '../range'
import { engine } from '../audio'
import { errorText, round } from '../suite/model'
import { trackPointer, IconButton, Modal, Help, Tabs } from '../suite/widgets'
import { locateMusic, musicSpot } from './location'
import Panel from './Panel'

function Passage({
  s,
  value,
  set,
  locked,
}: S & { value: Anchor; set: (a: Anchor) => void; locked: boolean }) {
  const p = s.project,
    grid = meter(p),
    tempo = timing(p)
  const { anchor: a, missing } = locateMusic(p, value)
  const at = a.at || 0,
    t = p.tracks.find((t) => t.id === a.track),
    c = t?.clips.find((c) => c.id === a.item)
  const [size, measure] = useState({ w: 620, h: 375 }),
    [zoom, scale] = useState(1)
  const [snap, choose] = useState<'Bar' | 'Beat' | 'Free'>('Beat')
  const [sound, listen] = useState(''),
    [busy, wait] = useState(false),
    [warning, warn] = useState('')
  const current = useRef<AbortController>(undefined)
  const ref = useRef<HTMLAudioElement>(null)
  const preview = useRef<HTMLDivElement>(null),
    target = useRef<HTMLCanvasElement>(null)
  const end = Math.max(endBeat(p), p.loopEnd),
    total = grid.ceil(end)
  const b = Math.min(total, a.until || grid.beatAt(grid.barsAt(at) + 2))
  const from = at >= total ? grid.start(Math.max(0, grid.bar(at) - 2)) : at
  const to = Math.min(b, tempo.advance(from, 24))
  const labels = size.w > 420 ? 105 : 68
  const step = clamp((size.h - 29) / p.tracks.length, 40, 76)
  const w = Math.max(60, (size.w - labels - 5) * zoom),
    h = step * p.tracks.length + 29
  useLayoutEffect(() => {
    const el = preview.current!
    const obs = new ResizeObserver(() => measure({ w: el.clientWidth, h: el.clientHeight }))
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  useLayoutEffect(() => {
    const host = preview.current!
    host.scrollLeft = (at / total) * w - (host.clientWidth - labels) / 2
    if (t) host.scrollTop = 30 + (p.tracks.indexOf(t) + 0.5) * step - host.clientHeight / 2
  }, [zoom, locked, value.item])
  useLayoutEffect(() => {
    const el = target.current!,
      width = Math.ceil(w + labels)
    const k = Math.min(2, devicePixelRatio || 1, 8192 / Math.max(width, h))
    el.width = Math.ceil(width * k)
    el.height = Math.ceil(h * k)
    const g = el.getContext('2d')!
    g.scale(k, k)
    g.fillStyle = '#141619'
    g.fillRect(0, 0, width, h)
    const x = (beat: number) => labels + (w * beat) / total
    const count = grid.bar(total)
    const every = Math.max(1, 2 ** Math.ceil(Math.log2((count * 32) / w)))
    for (let i = 0; i < count; i += every) {
      const px = x(grid.start(i))
      g.fillStyle = '#363940'
      g.fillRect(px, 0, 1, h)
      g.fillStyle = '#c4c9d2'
      g.font = '10px "IBM Plex Mono"'
      g.fillText(String(i + 1), px + 4, 19)
    }
    p.tracks.forEach((track, j) => {
      const y = 29 + j * step
      g.fillStyle = track === t ? '#353940' : '#1f2226'
      g.fillRect(0, y, labels - 1, step - 1)
      g.fillStyle = track.color
      g.fillRect(0, y, 2, step - 1)
      g.save()
      g.beginPath()
      g.rect(7, y, labels - 12, step - 1)
      g.clip()
      g.font = '540 11px "Inter Variable"'
      g.fillText(track.name, 8, y + step / 2 + 4)
      g.restore()
      g.fillStyle = '#2c3034'
      g.fillRect(labels, y, w, 1)
      for (const [clip, region] of track.clips.flatMap((r) => unroll(r, p.bpm).map((x) => [x, r]))) {
        const left = x(clip.start),
          width = Math.max(2, x(clip.start + clip.duration) - left - 1)
        const top = y + 3,
          height = step - 6
        g.save()
        g.beginPath()
        g.roundRect(left, top, width, height, Math.min(4, width / 2))
        g.clip()
        g.fillStyle = track.color
        g.globalAlpha = clip.muted || track.mute ? 0.32 : region === c ? 1 : 0.72
        g.fillRect(left, top, width, height)
        g.globalAlpha = 0.76
        g.fillStyle = '#191d21'
        const peaks = clip.peaks
        if (peaks?.length) {
          for (let j = 0; j < width; j += 1.5) {
            const index = Math.floor((j / width) * peaks.length)
            const a = Math.max(1, peaks[clip.reverse ? peaks.length - 1 - index : index] * (height - 8))
            g.fillRect(left + j, top + (height - a) / 2, 1.5, a)
          }
        } else if (clip.notes.length) {
          let low = 128,
            high = 0
          for (const n of clip.notes) {
            low = Math.min(low, n.pitch)
            high = Math.max(high, n.pitch)
          }
          for (const n of clip.notes)
            g.fillRect(
              x(clip.start + n.start),
              top + 3 + ((high - n.pitch + 1) * (height - 8)) / (high - low + 2),
              Math.max(1, (n.duration * w) / total - 1),
              2,
            )
        }
        g.restore()
      }
    })
    if (a.until) {
      g.fillStyle = '#c6fa7827'
      g.fillRect(x(at), 0, x(a.until) - x(at), h)
      g.fillStyle = '#ccfb7c'
      g.fillRect(x(a.until) - 1, 0, 1, h)
    }
    g.fillStyle = '#c9fa79'
    g.fillRect(x(at) - 1, 0, 2, h)
    if (t) {
      g.beginPath()
      g.arc(x(at), 29 + (p.tracks.indexOf(t) + 0.5) * step, 8, 0, 2 * Math.PI)
      g.fill()
      g.strokeStyle = '#101216'
      g.lineWidth = 2
      g.stroke()
    }
  }, [w, h, step, labels, at, value, p, size])
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (locked || e.button !== 0) return
    const box = e.currentTarget.getBoundingClientRect()
    const pos = (x: number) => {
      const b = clamp(((x - box.left - labels) / w) * total, 0, total)
      if (snap === 'Bar') return grid.start(Math.round(grid.barsAt(b)))
      if (snap === 'Free') return Math.round(b * 960) / 960
      const tick = grid.at(b).tick
      return Math.min(grid.ceil(b), grid.floor(b) + Math.round((b - grid.floor(b)) / tick) * tick)
    }
    const track = p.tracks[Math.floor((e.clientY - box.top - 29) / step)]
    const beat = pos(e.clientX)
    function write(b: number) {
      const start = Math.min(beat, b),
        end = Math.max(beat, b)
      const clip = track?.clips.find((c) => c.start <= start && c.start + c.duration > start)
      set(musicSpot(p, start, end > start + 0.01 ? end : undefined, track?.id, clip?.id))
    }
    write(beat)
    trackPointer(e, (m) => write(pos(m.clientX)))
  }
  useEffect(() => {
    const el = ref.current
    return () => {
      if (sound) {
        el?.pause()
        URL.revokeObjectURL(sound)
      }
    }
  }, [sound])
  useEffect(() => {
    listen('')
    wait(false)
    warn('')
    return () => current.current?.abort()
  }, [p, from, to])
  async function hear() {
    if (busy) {
      current.current?.abort()
      wait(false)
      return
    }
    const job = (current.current = new AbortController())
    wait(true)
    warn('')
    try {
      const preview = loopProject({ ...p, loopStart: from, loopEnd: to })
      const wav = await engine.render(preview, { fixed: true, signal: job.signal, bits: 16, rate: 44100 })
      job.signal.throwIfAborted()
      listen(URL.createObjectURL(wav))
    } catch (e) {
      if (!job.signal.aborted) warn(errorText(e))
    } finally {
      if (!job.signal.aborted) wait(false)
    }
  }
  return (
    <>
      <div className="rv-canvas-head">
        {!locked && (
          <>
            <Tabs label="Review snap" options={['Bar', 'Beat', 'Free']} value={snap} set={choose} />
            <button
              className="rv-short"
              title="Select loop"
              onClick={() => set(musicSpot(p, p.loopStart, p.loopEnd))}
            >
              <Repeat size={14} />
              Loop
            </button>
            {s.clip && (
              <button
                className="rv-short"
                title="Select current region"
                onClick={() =>
                  set(musicSpot(p, s.clip!.start, s.clip!.start + s.clip!.duration, s.track.id, s.clip!.id))
                }
              >
                Region
              </button>
            )}
          </>
        )}
        <div className="grow" />
        <IconButton label="Zoom out review" icon={Minus} disabled={zoom <= 1} run={() => scale(zoom / 2)} />
        <IconButton label="Fit review" icon={Maximize} size={14} run={() => scale(1)} />
        <IconButton label="Zoom in review" icon={Plus} disabled={zoom >= 8} run={() => scale(zoom * 2)} />
      </div>
      <div className="rv-screen rv-passage" ref={preview}>
        <canvas
          aria-label="Review arrangement"
          ref={target}
          style={{
            width: w + labels,
            height: h,
            cursor: locked ? 'default' : 'crosshair',
            touchAction: locked ? 'auto' : 'none',
          }}
          onPointerDown={start}
        />
      </div>
      <div className="rv-hear">
        {sound ? (
          <audio ref={ref} controls loop autoPlay aria-label="Passage preview" src={sound} />
        ) : (
          <button type="button" className="s-secondary" onClick={() => void hear()}>
            {busy ? (
              <>
                <LoaderCircle size={15} />
                Cancel preview
              </>
            ) : (
              <>
                <Play size={14} />
                Listen to passage
              </>
            )}
          </button>
        )}
        <span>{round(tempo.span(from, to), 2)} s</span>
      </div>
      {warning && <span role="alert">{warning}</span>}
      <div className="rv-help">
        {missing
          ? 'This region has changed. Showing its saved position.'
          : locked
            ? 'Go to edit to select this spot in the song.'
            : 'Click to pin a beat or drag a range. Preview plays up to 24 seconds.'}
      </div>
    </>
  )
}
export default function MusicReview({ s }: S) {
  const id = home.hosted ? s.room : !s.room ? s.deviceId : undefined
  const p = s.project
  const initial = musicSpot(p, s.beat(), undefined, s.track?.id, s.clip?.id)
  function jump(value: Anchor) {
    const q = locateMusic(s.current.current, value)
    const a = q.anchor,
      t = p.tracks.find((t) => t.id === a.track)
    s.show('')
    if (s.grid) s.setGrid(false)
    if (t) {
      s.choose(
        t,
        t.clips.find((c) => c.id === a.item),
      )
      s.scrollTrack(t.id)
    }
    if (q.missing) s.tell('The region is unavailable. Showing its saved position.')
    if (a.at !== undefined) {
      s.seek(a.at)
    }
  }
  return (
    <Modal
      title="Project notes"
      subtitle="FORMA / MUSIC"
      width={1040}
      cls="rv-modal"
      close={() => s.show('')}
    >
      {id ? (
        <Panel
          key={id}
          id={id}
          view={{
            initial,
            jump,
            location: (a) => locateMusic(p, a).anchor.label,
            stage: (value, set, locked) => <Passage s={s} value={value} set={set} locked={locked} />,
          }}
        />
      ) : (
        <Help>
          {home.hosted
            ? 'Save this song to your studio first.'
            : 'Project notes are available in saved device projects and signed-in sessions.'}
        </Help>
      )}
    </Modal>
  )
}
