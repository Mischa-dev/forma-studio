import { useEffect, useRef, useState, useMemo, useLayoutEffect } from 'react'
import { useScore } from './useScore'
import {
  Volume2,
  VolumeX,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Play,
  Pause,
  Table2,
  FileText,
  X,
  Focus,
  Maximize2,
  Minimize2,
  Repeat,
  Plus,
  StickyNote,
} from 'lucide-react'
import { story, camera, sequence, shotName, shotNo } from '../suite/shotPlan'
import { type WorkProps, type Workbench } from '../suite/workbench'
import { type Item, clamp, round, timecode, shotStatus, errorText } from '../suite/model'
import { Group, IconButton, Help, Select, Modal } from '../suite/widgets'
import { ShotFields, ShotLog } from '../suite/ShotFields'
import { bounds } from '../suite/geometry'
import { paintBoard, boardImage, storyView } from './operations'
import { makeRoughCut } from './roughCut'
import { downloadBook, downloadCsv } from './print'

type Controls = WorkProps & {
  focus: (f: Item) => void
  preview: (k: number) => void
  reorder: (f: Item, by: number) => void
}

export function Thumb({ w, f, stamp = 0 }: { w: Workbench; f: Item; stamp?: number }) {
  const ref = useRef<HTMLCanvasElement>(null),
    d = w.d
  const [seen, visible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([event]) => visible(event.isIntersecting), {
      rootMargin: '90px',
    })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    let active = true
    const draw = () => {
      const c = ref.current?.getContext('2d')
      if (!active || !c) return
      const b = bounds(f),
        z = Math.min(224 / b.w, 126 / b.h)
      c.save()
      c.fillStyle = '#101114'
      c.fillRect(0, 0, 224, 126)
      c.translate((224 - b.w * z) / 2, (126 - b.h * z) / 2)
      c.scale(z, z)
      c.translate(-b.x, -b.y)
      c.beginPath()
      c.rect(b.x, b.y, b.w, b.h)
      c.clip()
      c.fillStyle = d.background === 'transparent' ? '#151619' : d.background
      c.fillRect(b.x, b.y, b.w, b.h)
      paintBoard(c, storyView(d), w.paint, b, z, false)
      c.restore()
    }
    const raf = requestAnimationFrame(draw)
    return () => {
      active = false
      cancelAnimationFrame(raf)
    }
  }, [seen, f, d, stamp])
  return <canvas ref={ref} width={224} height={126} className="bd-thumb" aria-hidden="true" />
}

export function ExportShots({ w }: WorkProps) {
  return (
    <div className="bd-formats">
      <button
        className="s-chip"
        title="Four frames per A4 page with timing and a summary"
        onClick={() => void w.s.task('Creating storyboard…', () => downloadBook(w))}
      >
        <FileText size={15} />
        Storyboard PDF
      </button>
      <button
        className="s-chip"
        title="Complete shot notes, timing and status"
        onClick={() => downloadCsv(w)}
      >
        <Table2 size={15} />
        Shot list CSV
      </button>
    </div>
  )
}
export function FrameList({
  w,
  focus,
  reorder,
  stamp,
  open,
  addFrame,
  starter,
  preview,
}: Controls & { stamp: number; open: () => void; addFrame: () => void; starter: () => void }) {
  const { d } = w
  const frames = story(d)
  const shots = sequence(frames, d.fps)
  const span = shots.at(-1)?.end || 0
  const drag = useRef<number>(-1)
  return (
    <Group
      title="Storyboard"
      always
      trail={<IconButton icon={Plus} size={15} label="Draw a frame" run={addFrame} />}
    >
      {frames.length ? (
        <>
          <div className="bd-overview">
            <b>
              {frames.length} {frames.length === 1 ? 'shot' : 'shots'} · {timecode(span, d.fps)}
            </b>
            <IconButton icon={Play} label="Preview timing" run={() => preview(0)} size={14} />
          </div>
          <div className="bd-rows">
            {shots.map(({ frame: f, index: k, duration }) => (
              <div
                key={f.id}
                className="bd-shot"
                data-current={w.record === f}
                draggable
                onDragStart={(e) => {
                  drag.current = k
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', f.name)
                }}
                onDragOver={(e) => {
                  if (drag.current >= 0) e.preventDefault()
                }}
                onDragEnd={() => (drag.current = -1)}
                onDrop={(e) => {
                  if (drag.current < 0) return
                  e.preventDefault()
                  e.stopPropagation()
                  reorder(frames[drag.current], k - drag.current)
                  drag.current = -1
                }}
              >
                <button aria-pressed={w.record === f} onClick={() => focus(f)}>
                  <Thumb w={w} f={f} stamp={stamp} />
                  <span>
                    <strong>
                      {k + 1}. {shotName(f, k)}
                    </strong>
                    <small>
                      {round(duration, 2)}s · {f.shot?.status || 'Planned'}
                    </small>
                  </span>
                </button>
                <IconButton
                  size={13}
                  icon={ArrowUp}
                  disabled={!k}
                  label={'Move ' + f.name + ' earlier'}
                  run={() => reorder(f, -1)}
                />
                <IconButton
                  size={13}
                  icon={ArrowDown}
                  disabled={k === frames.length - 1}
                  label={'Move ' + f.name + ' later'}
                  run={() => reorder(f, 1)}
                />
              </div>
            ))}
          </div>
          <div className="bd-formats">
            <button className="s-secondary" onClick={open}>
              <Table2 size={13} />
              Shot list
            </button>
            <button
              className="s-action"
              title="Open these shots in Video, timed and in order"
              onClick={() => void makeRoughCut(w)}
            >
              <Clapperboard size={14} /> Make rough cut
            </button>
          </div>
          <div className="bd-formats">
            <button className="s-chip" onClick={() => w.show('send')}>
              Rough cut options…
            </button>
          </div>
        </>
      ) : (
        <Help>
          Frame your artwork or sketch a sequence. Adjust each shot’s length before you cut it in Video.
        </Help>
      )}
      <div className="bd-formats">
        <button className="s-chip" onClick={addFrame}>
          <Plus size={14} /> Draw frame
        </button>
        <button className="s-chip" onClick={starter}>
          <Film size={14} /> Templates
        </button>
      </div>
    </Group>
  )
}

export function ShotList({ w, focus, reorder, close, preview }: Controls & { close: () => void }) {
  const { d, s } = w,
    frames = story(d)
  const [active, show] = useState(w.record?.type === 'frame' ? w.record.id : frames[0]?.id)
  const [status, filter] = useState<(typeof shotStatus)[number] | 'All shots'>('All shots')
  const [query, find] = useState('')
  const shots = sequence(frames, d.fps)
  const shown = shots.filter(
    ({ frame: f }) =>
      (status === 'All shots' || status === (f.shot?.status || 'Planned')) &&
      [f.name, ...Object.values(f.shot || {})].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const current = shown.find((row) => row.frame.id === active) || shown[0]
  const selection = current?.frame
  const field = selection && {
    i: selection,
    set: (patch: Partial<Item>, label = 'Shot', key?: string) =>
      s.patch(selection.id, patch, label, key ? selection.id + key : ''),
  }
  const filmed = frames.filter((f) => f.shot?.status === 'Filmed' || f.shot?.status === 'Approved').length
  function go(k: number) {
    show(frames[k].id)
  }
  return (
    <Modal title="Shot list" subtitle={d.name} width={1010} close={close} cls="bd-log">
      <div className="bd-log-bar">
        <span>
          <b>
            {filmed} / {frames.length}
          </b>{' '}
          filmed
        </span>
        <b>{timecode(shots.at(-1)?.end || 0, d.fps)}</b>
        <Select
          label="Storyboard frame rate"
          hide
          values={Array.from(new Set(['24', '25', '30', '48', '50', '60', String(d.fps)]))}
          value={String(d.fps)}
          format={(v) => v + ' fps'}
          set={(fps) => s.update({ fps: +fps }, 'Storyboard frame rate')}
        />
        <ExportShots w={w} />
      </div>
      <div className="bd-log-grid">
        <div className="bd-log-left">
          <div className="bd-filter">
            <input
              type="search"
              aria-label="Search shots"
              placeholder="Find a shot, place or person…"
              value={query}
              onChange={(e) => find(e.target.value)}
            />
            <Select
              label="Filter status"
              hide
              value={status}
              values={['All shots', ...shotStatus] as const}
              set={filter}
            />
          </div>
          <div className="bd-log-rows">
            {shown.length ? (
              shown.map(({ frame: f, index: k, start, duration }) => (
                <div className="bd-shot bd-wide" key={f.id} data-current={current === shots[k]}>
                  <button aria-pressed={selection === f} onClick={() => go(k)}>
                    <Thumb w={w} f={f} />
                    <span>
                      <strong>
                        {shotNo(k)} &nbsp; {shotName(f, k)}
                      </strong>
                      <small>
                        {timecode(start, d.fps)} &nbsp; {round(duration, 2)}s
                      </small>
                      <small>
                        {[f.shot?.framing, f.shot?.movement, f.shot?.location].filter(Boolean).join(' · ') ||
                          'Static'}
                      </small>
                    </span>
                    <em className="bd-badge" data-status={f.shot?.status}>
                      {f.shot?.status || 'Planned'}
                    </em>
                  </button>
                  <IconButton
                    size={14}
                    icon={ArrowUp}
                    disabled={!k}
                    label={'Move ' + f.name + ' earlier'}
                    run={() => reorder(f, -1)}
                  />
                  <IconButton
                    size={14}
                    icon={ArrowDown}
                    disabled={k === frames.length - 1}
                    label={'Move ' + f.name + ' later'}
                    run={() => reorder(f, 1)}
                  />
                </div>
              ))
            ) : (
              <Help>No shots match these filters.</Help>
            )}
          </div>
        </div>
        <div className="bd-log-detail">
          {selection && field && (
            <>
              <div className="bd-actions">
                <button
                  className="s-chip"
                  onClick={() => {
                    close()
                    preview(current.index)
                  }}
                >
                  <Play size={14} /> Play from here
                </button>
                <button
                  className="s-chip"
                  onClick={() => {
                    close()
                    focus(selection)
                  }}
                >
                  <Focus size={14} /> Show on board
                </button>
              </div>
              {selection.locked ? (
                <Help>Unlock this frame to edit its notes.</Help>
              ) : (
                <>
                  <Group title={'Shot ' + shotNo(current.index)} always>
                    <input
                      aria-label="Shot title"
                      value={selection.name}
                      maxLength={160}
                      onChange={(e) => field.set({ name: e.target.value }, 'Title', 'name')}
                    />
                    <ShotFields {...field} board />
                  </Group>
                  <ShotLog {...field} />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function PreviewStill({ w, f, progress }: { w: Workbench; f: Item; progress: number }) {
  const view = useRef<HTMLCanvasElement>(null),
    d = w.d
  const b = bounds(f)
  const scale = Math.min(1920 / b.w, 1200 / b.h)
  const pose = camera(
    f.shot?.movement,
    { width: 1, height: 1 },
    { x: 0, y: 0 },
    progress * progress * (3 - 2 * progress),
  )
  const [fault, error] = useState('')
  useLayoutEffect(() => {
    let live = true
    const c = view.current!
    c.width = 1
    c.height = 1
    error('')
    boardImage(w, storyView(d), b, scale)
      .then((img) => {
        if (!live) return
        c.width = img.width
        c.height = img.height
        c.getContext('2d')!.drawImage(img, 0, 0)
      })
      .catch((e) => {
        if (live) error(errorText(e))
      })
    return () => {
      live = false
    }
  }, [f, d])
  return (
    <div className="bd-display">
      <div style={{ aspectRatio: b.w / b.h + '', width: 'min(100cqw, ' + (100 * b.w) / b.h + 'cqh)' }}>
        <canvas
          aria-label={'Preview ' + f.name}
          ref={view}
          style={{
            transform: 'translate(' + pose.x * 100 + '%, ' + pose.y * 100 + '%) scale(' + pose.scale + ')',
          }}
        />
        {fault && <p>{fault}</p>}
        {f.shot?.dialogue && <strong>{f.shot.dialogue}</strong>}
      </div>
    </div>
  )
}
export function Screening({ w, start, close }: { w: Workbench; start: number; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null),
    { d } = w
  const shots = useMemo(() => sequence(story(d), d.fps), [d])
  const total = shots.at(-1)?.end || 0
  const [t, time] = useState(shots[start]?.start || 0)
  const [playing, play] = useState(true),
    [repeat, loop] = useState(false)
  const audio = useScore(w, playing, t, total)
  const [notes, show] = useState(false)
  const [big, large] = useState(false)
  const row = shots.findLast((s) => s.start <= t) || shots[0]
  const n = row?.index || 0
  function jump(k: number) {
    time(shots[clamp(k, 0, shots.length - 1)]?.start || 0)
  }
  function toggle() {
    if (!playing && t >= total) time(0)
    play(!playing)
  }
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    const on = () => large(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => {
      document.removeEventListener('fullscreenchange', on)
      el.close()
    }
  }, [])
  useEffect(() => {
    if (!row) {
      close()
      return
    }
    ref.current
      ?.querySelector<HTMLButtonElement>('[aria-current="step"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [n, !!row])
  const value = useRef(t)
  value.current = t
  useEffect(() => {
    if (!playing || !total) return
    let id = 0,
      previous = performance.now(),
      was = value.current
    const run = (now: number) => {
      const elapsed = Math.max(0, now - previous) / 1000
      if (was !== value.current) was = value.current
      previous = now
      was += elapsed
      if (was >= total) {
        if (repeat) was %= total
        else {
          time(total)
          play(false)
          return
        }
      }
      time((value.current = was))
      id = requestAnimationFrame(run)
    }
    id = requestAnimationFrame(run)
    return () => cancelAnimationFrame(id)
  }, [playing, total, repeat])
  return (
    <dialog
      ref={ref}
      className="bd-screening"
      aria-label="Storyboard player"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === ' ') {
          e.preventDefault()
          toggle()
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          jump(n + (e.key === 'ArrowLeft' ? -1 : 1))
        }
        if (e.key === 'Home') {
          e.preventDefault()
          jump(0)
        }
        if (e.key === 'End') {
          e.preventDefault()
          time(total)
          play(false)
        }
      }}
    >
      {row && (
        <>
          <header>
            <span>
              {shotNo(n)} / {shots.length}
            </span>
            <strong>{shotName(row.frame, n)}</strong>
            <div className="s-strip">
              {audio.available && (
                <IconButton
                  label={audio.muted ? 'Unmute soundtrack' : 'Mute soundtrack'}
                  active={!audio.muted}
                  icon={audio.muted ? VolumeX : Volume2}
                  run={audio.toggle}
                />
              )}
              <IconButton
                icon={StickyNote}
                label="Shot information"
                active={notes}
                run={() => show(!notes)}
              />
              {document.fullscreenEnabled && (
                <IconButton
                  icon={big ? Minimize2 : Maximize2}
                  label={big ? 'Exit full screen' : 'Full screen'}
                  run={() => {
                    void (big ? document.exitFullscreen() : ref.current!.requestFullscreen()).catch(() => {})
                  }}
                />
              )}
              <IconButton icon={X} label="Stop presenting" run={close} />
            </div>
          </header>
          <div className="bd-watch">
            {audio.error && <small className="bd-audio-error">{audio.error}</small>}
            <PreviewStill w={w} f={row.frame} progress={clamp((t - row.start) / row.duration, 0, 1)} />
            {notes && (
              <aside>
                <b>{shotName(row.frame, n)}</b>
                <small>
                  {[row.frame.shot?.framing, row.frame.shot?.movement || 'Static', row.frame.shot?.lens]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <p>{row.frame.shot?.direction || 'Add shot notes in Frames.'}</p>
              </aside>
            )}
          </div>
          <div className="bd-transport">
            <IconButton label="Previous frame" icon={ChevronLeft} disabled={!n} run={() => jump(n - 1)} />
            <IconButton
              label={playing ? 'Pause storyboard' : 'Resume storyboard'}
              icon={playing ? Pause : Play}
              run={toggle}
              size={19}
            />
            <IconButton
              label="Next frame"
              icon={ChevronRight}
              disabled={n >= shots.length - 1}
              run={() => jump(n + 1)}
            />
            <b>{timecode(t, d.fps)}</b>
            <input
              aria-label="Storyboard playhead"
              type="range"
              min={0}
              max={total}
              step={1 / d.fps}
              value={t}
              onChange={(e) => time(+e.target.value)}
            />
            <small>{timecode(total, d.fps)}</small>
            <IconButton icon={Repeat} label="Repeat storyboard" active={repeat} run={() => loop(!repeat)} />
          </div>
          <div className="bd-filmstrip">
            {shots.map(({ frame, index, duration }) => (
              <button
                key={frame.id}
                aria-current={n === index ? 'step' : undefined}
                aria-label={'Jump to shot ' + (index + 1)}
                onClick={() => jump(index)}
              >
                <Thumb w={w} f={frame} />
                <span>
                  {shotNo(index)} <small>{round(duration, 2)}s</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </dialog>
  )
}
