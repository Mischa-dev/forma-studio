import { errorText } from './explain'
import { readable } from './look/look'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  AudioLines,
  ChevronDown,
  Combine,
  LoaderCircle,
  Mic,
  PanelLeftClose,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Square,
  Undo2,
  Upload,
  VolumeX,
  X,
} from 'lucide-react'
import { Btn, css, Menu, type S } from './ui'
import { Waveform } from './Arrangement'
import { engine } from './audio'
import { clamp, type Track } from './model'
import { drag } from './utils'
import {
  commitComp,
  compSections,
  compTrack,
  positionTakes,
  projectTakes,
  type Lane,
  type Swipe,
  type Take,
} from './takeComp'
import './takes.css'

const colors = ['#67d2ee', '#b09aff', '#ff976e', '#66dbad', '#f390c4', '#f4cb68', '#9dc2ff', '#d39b74']
const color = (i: number) => colors[i % colors.length]
const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1))
const percent = (x: number) => x * 100 + '%'
const range = (start: number, end: number, from: number, duration: number) => ({
  left: percent((start - from) / duration),
  width: percent((end - start) / duration),
})

// Render an isolated, temporary preview. No solo, mute or transport changes
// are sent to the project, history or anyone else in a shared room.
function usePreview(s: S['s']) {
  const current = useRef<{ audio?: HTMLAudioElement; url?: string }>({})
  const [active, setActive] = useState('')
  const [pending, setPending] = useState(false)
  const playhead = useRef<HTMLDivElement>(null)
  function release() {
    const op = current.current
    current.current = {}
    if (op.audio) {
      op.audio.pause()
      op.audio.removeAttribute('src')
    }
    if (op.url) URL.revokeObjectURL(op.url)
    if (playhead.current) playhead.current.hidden = true
  }
  function stop() {
    release()
    setActive('')
    setPending(false)
  }
  useEffect(() => () => release(), [])
  useEffect(() => {
    stop()
  }, [s.playing, s.recording, s.project])
  async function listen(id: string, track: Track, from: number, end: number, position: number) {
    const same = active === id
    stop()
    if (same || s.recording || s.playing) return
    const op = current.current
    setActive(id)
    setPending(true)
    try {
      const offset = position - from
      const shifted = {
        ...track,
        mute: false,
        solo: false,
        clips: track.clips.map((c) => ({ ...c, start: c.start - position, muted: false })),
        automation: track.automation?.map((p) => ({ ...p, beat: p.beat - position })),
      }
      const wav = await engine.render({ ...s.project, tracks: [shifted], fx: undefined, master: 1 })
      if (op !== current.current) return
      op.url = URL.createObjectURL(wav)
      const audio = (op.audio = new Audio(op.url))
      audio.onended = () => {
        if (op === current.current) stop()
      }
      await audio.play()
      if (op !== current.current) return
      setPending(false)
      function tick() {
        if (op !== current.current || !playhead.current) return
        const progress = (offset + (audio.currentTime * s.project.bpm) / 60) / (end - from)
        playhead.current.hidden = progress >= 1
        playhead.current.style.left = percent(Math.min(1, progress))
        if (!audio.ended) requestAnimationFrame(tick)
      }
      tick()
    } catch (error) {
      if (op === current.current) {
        stop()
        s.tell(errorText(error, 'Could not preview this take.'))
      }
    }
  }
  return { active, pending, playhead, listen, stop }
}

function AudioButtons({ s }: S) {
  return (
    <>
      <button onClick={() => s.pickFile()} disabled={s.recording}>
        <Upload size={14} /> Import audio
      </button>
      <button onClick={() => s.record(true)} disabled={s.recording}>
        <Mic size={14} /> Record a take
      </button>
    </>
  )
}

function sourceGroup(take: Take) {
  return take.track.name
    .replace(/(?: (?:take|copy)(?: \d+)?)+$/gi, '')
    .trim()
    .toLowerCase()
}
function TakeSession({ s, takes, base }: { takes: Take[]; base: Take } & S) {
  const [ids, select] = useState(() =>
    takes
      .filter(
        (t) => t.key !== base.key && t.clip.start === base.clip.start && sourceGroup(t) === sourceGroup(base),
      )
      .slice(0, 7)
      .map((t) => t.key),
  )
  const [align, setAlign] = useState(true)
  const [mute, setMute] = useState(true)
  const [snap, setSnap] = useState(0.25)
  const [past, setPast] = useState<Swipe[]>([])
  const [future, setFuture] = useState<Swipe[]>([])
  const [dragging, paint] = useState<Swipe>()
  const preview = usePreview(s)
  const lanes = useMemo(() => {
    const sources = new Map(takes.map((take) => [take.key, take]))
    return positionTakes([base, ...ids.flatMap((id) => sources.get(id) ?? [])], align)
  }, [takes, base, ids, align])
  const sections = useMemo(
    () => compSections(lanes, dragging ? [...past, dragging] : past),
    [lanes, past, dragging],
  )
  const available = takes
    .filter((t) => t.key !== base.key && !ids.includes(t.key))
    .sort((a, b) => Math.abs(a.clip.start - base.clip.start) - Math.abs(b.clip.start - base.clip.start))
  const from = Math.min(...lanes.map((l) => l.start))
  const end = Math.max(...lanes.map((l) => l.end))
  const span = end - from
  const { beats } = s.project
  const step = beats * Math.max(1, Math.ceil(span / beats / 12))
  const lines = Array.from(
    { length: Math.ceil(span / step) },
    (_, i) => Math.ceil(from / step) * step + i * step,
  ).filter((n) => n < end)
  const selected = sections.some((section) => section.lane.key !== base.key)
  const first = sections[0].start
  const laneView = useRef<HTMLDivElement>(null)
  function add(key: string) {
    preview.stop()
    select([...ids, key])
    requestAnimationFrame(() =>
      laneView.current?.scrollTo({ top: laneView.current.scrollHeight, behavior: 'smooth' }),
    )
  }
  function drop(key: string) {
    preview.stop()
    select(ids.filter((x) => x !== key))
    setPast(past.filter((swipe) => swipe.key !== key))
    setFuture([])
  }
  function apply(swipe: Swipe) {
    preview.stop()
    if (past.length >= 2048) return s.tell('You have reached 2,048 swipes. Create a comp before continuing.')
    setPast([...past, swipe])
    setFuture([])
  }
  function swipe(e: PointerEvent<HTMLButtonElement>, lane: Lane) {
    if (e.button !== 0) return
    preview.stop()
    const bounds = e.currentTarget.getBoundingClientRect()
    const time = (clientX: number) => {
      const raw = ((clientX - bounds.x) * lane.clip.duration) / bounds.width
      const rounded = snap ? Math.round(raw / snap) * snap : raw
      return clamp(
        raw > lane.clip.duration - snap * 0.5 ? lane.clip.duration : rounded,
        0,
        lane.clip.duration,
      )
    }
    let pending: Swipe | undefined
    drag(
      e,
      (_, __, event) => {
        if (Math.abs(event.clientX - e.clientX) < 3) return
        pending = { key: lane.key, from: time(e.clientX), to: time(event.clientX) }
        paint(pending)
      },
      () => {
        paint(undefined)
        if (pending && pending.from === pending.to) return
        apply(pending || { key: lane.key, from: 0, to: lane.clip.duration })
      },
    )
  }
  function create() {
    preview.stop()
    if (s.project !== s.current.current)
      return s.tell('The arrangement changed. Review your swipes and try again.')
    try {
      const { project, track } = commitComp(s.project, lanes, sections, mute)
      if (!s.edit(project)) return
      s.choose(track, track.clips[0])
      s.scrollTrack(track.id)
      s.openPanel('Audio')
      s.tell(mute ? 'Comp created. Source takes muted.' : 'Comp created. Source takes kept audible.')
    } catch (error) {
      s.tell(errorText(error, 'Could not create comp.'))
    }
  }
  function audition(lane?: Lane) {
    try {
      const track = lane ? { ...lane.track, clips: [lane.clip] } : compTrack(s.project, lanes, sections)
      const position = lane?.start ?? first
      if (lane) track.clips = [{ ...lane.clip, start: lane.start }]
      void preview.listen(lane?.key || 'comp', track, from, end, position)
    } catch (error) {
      s.tell(errorText(error, 'Could not preview comp.'))
    }
  }
  const previewIcon = (id: string) =>
    preview.active === id ? (preview.pending ? LoaderCircle : Square) : Play
  const busy = s.playing || s.recording
  const chooser = (wide = false) => (
    <Menu
      label={wide ? 'Choose another performance' : 'Add take'}
      cls={wide ? 'takes-invite' : 'takes-add'}
      button={
        <>
          <Plus size={14} />
          {wide ? 'Choose another performance' : 'Add take'}
          <ChevronDown size={12} />
        </>
      }
    >
      <div className="takes-picker">
        <AudioButtons s={s} />
        {available.length > 0 && <label>Audio in this project</label>}
        {available.map((t) => (
          <button key={t.key} onClick={() => add(t.key)} title={t.track.name + ' · ' + t.clip.name}>
            <b style={{ background: t.track.color }} />
            <span>
              {t.clip.name}
              <small>{t.track.name}</small>
            </span>
            <kbd>Bar {+(t.clip.start / beats + 1).toFixed(2)}</kbd>
          </button>
        ))}
      </div>
    </Menu>
  )
  return (
    <div className="takes-panel">
      <div className="takes-tools">
        {chooser()}
        <Btn
          label="Align starts"
          icon={PanelLeftClose}
          active={align}
          size={14}
          onClick={() => {
            preview.stop()
            setAlign(!align)
          }}
        >
          <span>Align starts</span>
        </Btn>
        <label className="takes-snap">
          <span>Snap</span>
          <select value={snap} aria-label="Take snap" onChange={(e) => setSnap(+e.target.value)}>
            <option value={0}>Free</option>
            <option value={0.125}>1/32</option>
            <option value={0.25}>1/16</option>
            <option value={0.5}>1/8</option>
            <option value={1}>Beat</option>
            <option value={beats}>Bar</option>
          </select>
        </label>
        <i />
        <Btn
          label="Undo swipe"
          icon={Undo2}
          size={15}
          disabled={!past.length}
          onClick={() => {
            preview.stop()
            setFuture([...future, past[past.length - 1]])
            setPast(past.slice(0, -1))
          }}
        />
        <Btn
          label="Redo swipe"
          icon={Redo2}
          size={15}
          disabled={!future.length}
          onClick={() => {
            preview.stop()
            setPast([...past, future[future.length - 1]])
            setFuture(future.slice(0, -1))
          }}
        />
        <Btn
          label="Reset swipes"
          icon={RotateCcw}
          size={14}
          disabled={!past.length}
          onClick={() => {
            preview.stop()
            setPast([])
            setFuture([])
          }}
        />
        <div className="grow" />
        <label className="takes-mute" title="Mute source takes when creating the comp">
          <input
            type="checkbox"
            checked={mute}
            aria-label="Mute source takes"
            onChange={(e) => setMute(e.target.checked)}
          />
          <VolumeX size={14} />
          <span>Mute sources</span>
        </label>
        <Btn
          label={preview.active === 'comp' ? 'Stop preview' : 'Preview comp'}
          icon={previewIcon('comp')}
          active={preview.active === 'comp'}
          size={14}
          disabled={busy}
          onClick={() => audition()}
        >
          <span>Preview</span>
        </Btn>
        <button
          className="takes-create"
          onClick={create}
          disabled={!selected || s.recording || !!dragging}
          title={
            selected ? 'Create an editable audio track' : 'Choose another take and swipe across its waveform'
          }
        >
          <Combine size={14} />
          Create comp
        </button>
      </div>
      <div className="takes-result takes-row">
        <div className="takes-caption">
          <AudioLines size={18} />
          <div>
            <strong>Comp</strong>
            <small>
              {sections.length} {sections.length === 1 ? 'section' : 'sections'}
            </small>
          </div>
        </div>
        <div className="takes-line">
          {lines.map((n) => (
            <small key={n} style={{ left: percent((n - from) / span) }}>
              {n / beats + 1}
            </small>
          ))}
          {sections.map(({ lane, start, end }) => {
            const i = lanes.indexOf(lane)
            return (
              <div
                key={start}
                style={{ ...range(start, end, from, span), color: readable(color(i)) }}
                className="takes-piece"
                title={lane.clip.name}
              >
                <div style={range(lane.start, lane.end, start, end - start)}>
                  <Waveform peaks={lane.clip.peaks || []} reverse={lane.clip.reverse} />
                </div>
                <b>{letter(i)}</b>
              </div>
            )
          })}
          <div hidden className="takes-playhead" ref={preview.playhead} />
        </div>
      </div>
      <div className="takes-scroll" ref={laneView}>
        {lanes.map((lane, i) => (
          <div className="takes-row" key={lane.key} style={css({ '--take': color(i) })}>
            <div className="takes-caption">
              <button
                className="takes-letter"
                onClick={() => apply({ key: lane.key, from: 0, to: lane.clip.duration })}
                title={'Use all of ' + lane.clip.name}
                aria-label={'Use all of take ' + letter(i)}
              >
                {letter(i)}
              </button>
              <div title={lane.track.name + ' · ' + lane.clip.name}>
                <strong>{lane.clip.name}</strong>
                <small>{lane.track.name}</small>
              </div>
              <Btn
                label={'Listen to take ' + letter(i)}
                icon={previewIcon(lane.key)}
                active={preview.active === lane.key}
                size={13}
                disabled={busy}
                onClick={() => audition(lane)}
              />
              {i > 0 && (
                <Btn label={'Remove take ' + letter(i)} icon={X} size={14} onClick={() => drop(lane.key)} />
              )}
            </div>
            <div className="takes-line">
              {lines.map((n) => (
                <i key={n} style={{ left: percent((n - from) / span) }} />
              ))}
              <button
                className="takes-source"
                style={range(lane.start, lane.end, from, span)}
                onPointerDown={(event) => swipe(event, lane)}
                title="Drag across a phrase to use it, or click to use the full take"
                aria-label={'Swipe take ' + letter(i) + ' · ' + lane.clip.name}
                onClick={(e) => {
                  if (e.detail === 0) apply({ key: lane.key, from: 0, to: lane.clip.duration })
                }}
              >
                <Waveform peaks={lane.clip.peaks || []} reverse={lane.clip.reverse} />
                {sections
                  .filter((section) => section.lane.key === lane.key)
                  .map((section) => (
                    <div
                      key={section.start}
                      style={range(section.start, section.end, lane.start, lane.clip.duration)}
                    >
                      <div style={range(lane.start, lane.end, section.start, section.end - section.start)}>
                        <Waveform peaks={lane.clip.peaks || []} reverse={lane.clip.reverse} />
                      </div>
                    </div>
                  ))}
              </button>
            </div>
          </div>
        ))}
        {lanes.length === 1 && (
          <div className="takes-more">
            {chooser(true)}
            <span>Drag across a waveform to keep a phrase. Click to use the entire take.</span>
          </div>
        )}
      </div>
      {lanes.length > 1 && (
        <div className="takes-hint">
          {dragging
            ? 'Selected ' + Math.abs(dragging.to - dragging.from).toFixed(2) + ' beats'
            : 'Drag to keep a phrase. Click to use a full take.'}{' '}
          <span>
            {busy ? 'Stop the transport to preview.' : 'Swipe the first take to restore any section.'}
          </span>
        </div>
      )}
    </div>
  )
}

export default function Takes({ s }: S) {
  const takes = useMemo(() => projectTakes(s.project), [s.project])
  const base =
    takes.find((t) => t.track.id === s.track.id && t.clip.id === s.clip?.id) ||
    takes.find((t) => t.track.id === s.track.id)
  if (!base)
    return (
      <div className="takes-empty">
        <AudioLines size={24} />
        <div>
          <strong>Build a take from your best phrases</strong>
          <p>Record or import a performance here, then add another take to compare sections.</p>
        </div>
        <AudioButtons s={s} />
      </div>
    )
  return <TakeSession s={s} base={base} takes={takes} key={base.key} />
}
