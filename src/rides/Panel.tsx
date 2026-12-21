import {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type PointerEvent,
} from 'react'
import {
  Plus,
  Redo2,
  Undo2,
  Repeat2,
  Play,
  Square,
  Check,
  KeyboardMusic,
  Waypoints,
  SlidersHorizontal,
  X,
  CornerDownRight,
  TriangleAlert,
  Timer,
  Headphones,
  Unplug,
  ChevronRight,
} from 'lucide-react'
import { type S, css } from '../ui'
import { type Track, type Parameter, type AutomationPoint as Point, clamp, endBeat } from '../model'
import { meter, timing } from '../conductor'
import { laneName, pointLabel, valueAt, initial } from '../automation'
import { pitchWheel } from '../controller'
import { Modal, IconButton, Help, Num, cx } from '../suite/widgets'
import {
  type Range,
  type Mode,
  type Channel,
  getTrack,
  laneId,
  maxLanes,
  maxGain,
  channelsFor,
  normalized,
  denormalized,
  mergePass,
} from './moves'
import { Session } from './Session'
import '../suite/workspace.css'
import './rides.css'

type Props = { desk: Session }
const modes: Mode[] = ['Read', 'Touch', 'Latch', 'Write']
const instructions: Record<Mode, string> = {
  Read: 'Listen without changing this lane.',
  Touch: 'Let go to glide back to the previous curve.',
  Latch: 'Hold the last level until you punch out or stop.',
  Write: 'Replace this lane from the start of the pass, even without touching it.',
}
function path(points: Point[], t: Track, c: Channel, range: Range) {
  const { start, end } = range
  const base = initial(t, c.key)
  const part = [
    { beat: start, value: valueAt(points, start, base) },
    ...points.filter((p) => p.beat > start && p.beat < end),
    { beat: end, value: valueAt(points, end, base) },
  ]
  const scale = maxGain(c.key)
  return part
    .map(
      (p, k) =>
        (k ? 'L' : 'M') +
        (((p.beat - start) / (end - start)) * 1000).toFixed(2) +
        ' ' +
        (47 - 44 * clamp(p.value / scale, 0, 1)).toFixed(2),
    )
    .join(' ')
}
function Plot({ desk, c, t }: { c: Channel; t: Track } & Props) {
  const { beat, range, absolute, run } = desk.snapshot()
  const [original, edited] = [desk.curve(c, true), desk.curve(c)]
  const before = useMemo(() => path(original, t, c, range), [original, t, c, range])
  const after = useMemo(() => path(edited, t, c, range), [edited, t, c, range])
  const pos = (beat - range.start) / (range.end - range.start)
  const here = normalized(c.key, desk.value(c))
  const gesture = desk.gesture(c)
  const trace = gesture?.points
  const drawing = trace
    ? trace
        .slice(-2000)
        .filter((p) => p.beat >= absolute - beat + range.start)
        .map((p) => ({ beat: p.beat - absolute + beat, value: p.value }))
    : undefined
  const preview = run === 'Original' ? before : after
  const guides = useMemo(() => {
    const grid = meter(desk.base)
    const start = grid.bar(range.start) + 1,
      end = grid.bar(range.end)
    const marks: number[] = []
    for (let j = start; j <= end; j += Math.max(1, Math.ceil((end - start) / 24)))
      marks.push((1000 * (grid.start(j) - range.start)) / (range.end - range.start))
    return marks
  }, [range])
  return (
    <div className="ar-graph">
      <svg
        viewBox="0 0 1000 50"
        preserveAspectRatio="none"
        role="img"
        aria-label={t.name + ' ' + laneName(c.key, t) + ' curve'}
      >
        {guides.map((x) => (
          <line x1={x} x2={x} y1="0" y2="50" key={x} />
        ))}
        <path d={preview + 'L1000 50 L0 50Z'} fill="var(--track)" opacity=".09" />
        {before !== after && <path d={run === 'Original' ? after : before} className="ar-before" />}
        <path d={preview} className="ar-after" />
        {drawing && drawing.length > 0 && (
          <path
            className="ar-drawing"
            d={
              drawing
                .map(
                  (p, j) =>
                    (j ? 'L' : 'M') +
                    ((p.beat - range.start) / (range.end - range.start)) * 1000 +
                    ' ' +
                    (47 - 44 * normalized(c.key, p.value)),
                )
                .join(' ') +
              'L' +
              pos * 1000 +
              ' ' +
              (47 - here * 44)
            }
          />
        )}
      </svg>
      <span className="ar-head" style={{ left: 100 * pos + '%' }}>
        <span style={{ top: 94 - 88 * here + '%' }} />
      </span>
    </div>
  )
}

function Lane({ desk, c, n }: { c: Channel; n: number } & Props) {
  const { lanes, loading, run, learn } = desk.snapshot(),
    paused = run === 'Stopped'
  const t = getTrack(desk.base, c.track),
    id = laneId(c)
  const value = desk.value(c),
    display = pointLabel(c.key, value)
  const action = !!desk.gesture(c),
    locked = desk.isWritten(c) || loading || !paused
  const enabled = desk.recording && c.mode !== 'Read'
  const binding = desk.binding(c),
    learning = learn === id
  const base = initial(t, c.key),
    pos = normalized(c.key, value),
    zero = normalized(c.key, base)
  const used = (k: Parameter) => lanes.some((q) => q !== c && q.track === t.id && q.key === k)
  const name = t.name + ' ' + laneName(c.key, t)
  const label = 'Ride ' + name
  function start(e: PointerEvent<HTMLInputElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const rect = e.currentTarget.getBoundingClientRect()
    const next = clamp((e.clientX - rect.left - 8) / (rect.width - 16), 0, 1)
    desk.set(c, denormalized(c.key, next))
  }
  return (
    <div
      className={cx('ar-lane', action && 'ar-writing', desk.isWritten(c) && 'ar-written')}
      style={css({ '--track': t.color })}
    >
      <div className="ar-target">
        <span className="ar-channel">{String(n + 1).padStart(2, '0')}</span>
        <div>
          <select
            aria-label={'Track for lane ' + (n + 1)}
            value={t.id}
            disabled={locked}
            onChange={(e) => desk.add(getTrack(desk.base, e.target.value), c.key, c)}
          >
            {desk.base.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select
            aria-label={'Parameter for lane ' + (n + 1)}
            value={c.key}
            disabled={locked}
            onChange={(e) => desk.add(t, e.target.value as Parameter, c)}
          >
            {channelsFor(t).map((k) => (
              <option key={k} value={k} disabled={used(k)}>
                {laneName(k, t)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="ar-mode">
        <select
          value={c.mode}
          aria-label={'Mode for lane ' + (n + 1)}
          title={instructions[c.mode]}
          disabled={loading || !paused}
          onChange={(e) => desk.mode(e.target.value as Mode, c)}
          data-mode={c.mode}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        {action ? (
          <button className="ar-exit" onClick={() => desk.punch(c)}>
            Punch out
          </button>
        ) : (
          <span className="ar-led">{desk.curve(c).length ? desk.curve(c).length + ' pts' : 'Static'}</span>
        )}
      </div>
      <Plot desk={desk} c={c} t={t} />
      <div className="ar-move">
        <span className="ar-meter">
          <span style={{ transform: 'scaleY(' + Math.min(1, desk.level(t.id) * 2.5) + ')' }} />
        </span>
        <div className="ar-slide">
          <span className="ar-rail">
            <span
              style={{ left: 100 * Math.min(pos, zero) + '%', width: 100 * Math.abs(pos - zero) + '%' }}
            />
            <b style={{ left: 100 * zero + '%' }} />
          </span>
          <strong className="ar-cap" style={{ left: 100 * pos + '%' }} />
          <input
            aria-label={label}
            aria-valuetext={display}
            type="range"
            min={0}
            max={1}
            step=".001"
            value={pos}
            disabled={!enabled}
            title={enabled ? label : 'Start recording to move faders'}
            onPointerDown={start}
            onPointerUp={() => desk.end(c)}
            onPointerCancel={() => desk.end(c)}
            onLostPointerCapture={() => desk.end(c)}
            onDoubleClick={() => desk.set(c, base, true)}
            onChange={(e) =>
              desk.set(
                c,
                +e.target.value * maxGain(c.key),
                e.nativeEvent instanceof KeyboardEvent ||
                  (document.activeElement === e.currentTarget && !e.currentTarget.matches(':active')),
              )
            }
            onKeyUp={() => desk.end(c)}
            onBlur={() => desk.end(c)}
          />
        </div>
        <output aria-label={name + ' reading'}>{display}</output>
      </div>
      <div className="ar-row-tools">
        <button
          aria-label={'Learn MIDI for ' + name}
          className={cx('ar-cc', learning && 'listening')}
          title="Learn a MIDI controller"
          aria-pressed={!!binding || learning}
          onClick={() => desk.learn(c)}
        >
          {learning ? (
            'Move…'
          ) : binding ? (
            binding.cc === pitchWheel ? (
              'Bend'
            ) : (
              'CC ' + binding.cc
            )
          ) : (
            <>
              <KeyboardMusic size={13} />
              Learn
            </>
          )}
        </button>
        {binding ? (
          <IconButton size={14} icon={Unplug} label={'Unlink MIDI for ' + name} run={() => desk.unlearn(c)} />
        ) : (
          <IconButton
            size={14}
            icon={X}
            label={'Remove lane ' + (n + 1)}
            disabled={locked || lanes.length < 2}
            run={() => desk.remove(c)}
          />
        )}
      </div>
    </div>
  )
}
function Setup({ desk, s }: Props & S) {
  const { range, run, loading, returnMs, count, click, loop } = desk.snapshot()
  const grid = meter(desk.base)
  const [expanded, toggle] = useState(false)
  function set(v: Range) {
    const start = clamp(v.start, 0, 32767.95),
      end = clamp(v.end, start + 0.05, 32768)
    desk.configure({ range: { start, end } })
  }
  const duration = timing(desk.base).span(range.start, range.end)
  const all = { start: 0, end: Math.min(32768, endBeat(desk.base)) }
  const busy = run !== 'Stopped' || loading
  return (
    <>
      <button
        className="ar-compact"
        aria-label="Pass settings"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        <SlidersHorizontal size={14} /> Range{' '}
        <span>
          {grid.position(range.start)} → {grid.position(range.end)}
        </span>
        <span>{loop ? 'Loop' : 'Once'}</span>
        <ChevronRight size={14} />
      </button>
      <div className={cx('ar-setup', expanded && 'show')}>
        <div className="ar-pair">
          <button
            className="s-chip"
            disabled={busy}
            onClick={() => set({ start: desk.base.loopStart, end: desk.base.loopEnd })}
          >
            Loop range
          </button>
          <button className="s-chip" disabled={busy} onClick={() => set(all)}>
            Song
          </button>
          <button
            className="s-chip"
            disabled={busy || s.beat() >= all.end}
            onClick={() => set({ ...all, start: s.beat() })}
          >
            From cursor
          </button>
        </div>
        <div className="ar-pair ar-range">
          {busy ? (
            <span>
              {grid.position(range.start)} → {grid.position(range.end)}
            </span>
          ) : (
            <>
              <Num
                label="Start bar"
                unit=""
                step={0.25}
                value={1 + grid.barsAt(range.start)}
                min={1}
                max={1 + grid.barsAt(range.end - 0.05)}
                set={(n) => set({ ...range, start: grid.beatAt(n - 1) })}
              />
              <Num
                label="End bar"
                step={0.25}
                value={1 + grid.barsAt(range.end)}
                min={1 + grid.barsAt(range.start + 0.05)}
                max={1 + grid.barsAt(32768)}
                set={(n) => set({ ...range, end: grid.beatAt(n - 1) })}
              />
            </>
          )}
          <small>{duration.toFixed(1)} s</small>
        </div>
        <div className="ar-pair">
          <IconButton
            label="Repeat range"
            icon={Repeat2}
            active={loop}
            disabled={busy}
            run={() => desk.configure({ loop: !loop })}
          />
          <IconButton
            label="Click track"
            icon={Timer}
            active={click}
            disabled={busy}
            run={() => desk.configure({ click: !click })}
          />
          <IconButton
            label="One-bar count-in"
            active={count}
            disabled={busy}
            run={() => desk.configure({ count: !count })}
          >
            1234
          </IconButton>
          <label>
            Return
            <select
              aria-label="Touch return time"
              value={returnMs}
              disabled={busy}
              onChange={(e) => desk.configure({ returnMs: +e.target.value })}
            >
              {[0, 60, 180, 350, 750, 1500].map((ms) => (
                <option key={ms} value={ms}>
                  {ms === 0 ? 'Fast' : ms + ' ms'}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </>
  )
}

export default function Panel({ s }: S) {
  const [desk] = useState(() => new Session(s.project, s.track, s.lane, s.metro))
  const status = useSyncExternalStore(desk.subscribe, desk.snapshot)
  const { lanes, run, loading, beat, elapsed, cycle, writing, takes, edits, future } = status
  const [confirm, ask] = useState<'' | 'discard' | 'conflict'>('')
  const [overlap, conflicts] = useState<string[]>([])
  const list = useRef<HTMLDivElement>(null)
  const busy = desk.running || loading
  const changed = s.project !== desk.base
  useLayoutEffect(() => {
    s.controller.intercept = desk.input
    return () => {
      if (s.controller.intercept === desk.input) s.controller.intercept = undefined
      desk.dispose()
    }
  }, [desk])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
        confirm
      )
        return
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && k === 'z') desk.history(e.shiftKey)
      else if (e.ctrlKey || e.metaKey || e.altKey) return
      else if (k === ' ') {
        if (!e.repeat) {
          if (busy) desk.stop()
          else void desk.start('Preview')
        }
      } else if (k === 'r') {
        if (!e.repeat) {
          if (busy) desk.stop()
          else void desk.start('Record')
        }
      } else if (k === 'p' && desk.recording) desk.punch()
      else return
      e.preventDefault()
    }
    function visibility() {
      if (document.hidden && desk.recording) desk.stop()
    }
    window.addEventListener('keydown', keys)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('keydown', keys)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [busy, confirm])
  function close() {
    if (confirm) {
      ask('')
      return
    }
    if (busy) desk.stop()
    if (desk.dirty) {
      ask('discard')
      return
    }
    s.show('')
  }
  function keep(force = false) {
    desk.stop()
    try {
      const next = mergePass(desk.base, s.current.current, desk.takes, force)
      if (next.conflicts.length) {
        conflicts(next.conflicts)
        ask('conflict')
        return
      }
      if (!next.changes) return
      const first = desk.takes[0].segments[0]
      const track = getTrack(next.project, first.track)
      s.edit(next.project)
      s.choose(track, track.clips.find((c) => c.id === s.clip?.id) || track.clips[0])
      s.setLane(first.key)
      s.setTool('Automate')
      s.scrollTrack(track.id)
      s.tell('Wrote ' + next.changes + ' automation ' + (next.changes === 1 ? 'lane.' : 'lanes.'))
      s.show('')
    } catch (e) {
      ask('')
      desk.tell((e as Error).message)
    }
  }
  function add() {
    const available =
      desk.base.tracks.find((t) => !lanes.some((c) => c.track === t.id)) ||
      desk.base.tracks.find((t) =>
        channelsFor(t).some((k) => !lanes.some((c) => c.track === t.id && c.key === k)),
      )
    if (!available) {
      desk.tell('All available controls have a lane.')
      return
    }
    desk.add(available)
    requestAnimationFrame(() => {
      list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
    })
  }
  const phase = loading ? 'Loading' : run === 'Record' && elapsed < 0 ? 'Count-in' : run
  return (
    <Modal title="Write automation" subtitle="FORMA / MUSIC" width={1190} cls="ar-sheet" close={close}>
      <Setup desk={desk} s={s} />
      <div className="ar-transport">
        <div className="ar-clock" data-run={run}>
          <span>{phase}</span>
          <strong>
            {elapsed < 0 ? '−' + Math.abs(elapsed).toFixed(2) + ' s' : meter(desk.base).position(beat)}
          </strong>
          <div>
            <span style={{ transform: 'scaleX(' + Math.min(1, status.master * 2.3) + ')' }} />
          </div>
          <small>Cycle {cycle}</small>
        </div>
        <div className="ar-pair">
          <button
            className="ar-record"
            aria-pressed={desk.recording}
            onClick={() => void desk.start('Record')}
            disabled={busy || !lanes.some((c) => c.mode !== 'Read')}
            title="Record automation · R"
          >
            <span />
            Record pass
          </button>
          <button
            className="s-secondary"
            onClick={() => void desk.start('Original')}
            disabled={busy || !takes}
            title="Hear the unedited mix"
          >
            <Headphones size={14} />
            Original
          </button>
          <button
            className="s-secondary"
            onClick={() => void desk.start('Preview')}
            disabled={busy}
            title="Hear all recorded passes · Space"
          >
            <Play size={12} fill="currentColor" />
            Preview
          </button>
          <button
            className="s-secondary ar-stop"
            onClick={desk.stop}
            disabled={!busy}
            aria-label="Stop pass"
            title="Stop · Space"
          >
            <Square size={13} fill="currentColor" />
          </button>
          <button
            className="s-secondary"
            onClick={() => desk.punch()}
            disabled={!writing}
            title="Release all controls · P"
          >
            <CornerDownRight size={13} />
            Punch out
          </button>
        </div>
        <div className="ar-pair ar-undo">
          <IconButton icon={Undo2} label="Undo pass" disabled={!takes || busy} run={() => desk.history()} />
          <IconButton
            icon={Redo2}
            label="Redo pass"
            disabled={!future || busy}
            run={() => desk.history(true)}
          />
        </div>
      </div>
      <div className="ar-list" ref={list}>
        {lanes.map((c, n) => (
          <Lane desk={desk} c={c} n={n} key={laneId(c)} />
        ))}
      </div>
      <div className="ar-deck">
        <button className="s-chip" disabled={busy || lanes.length >= maxLanes} onClick={add}>
          <Plus size={14} />
          Add lane
        </button>
        <label>
          All lanes
          <select
            aria-label="Set all write modes"
            value={lanes.every((c) => c.mode === lanes[0].mode) ? lanes[0].mode : ''}
            onChange={(e) => desk.mode(e.target.value as Mode)}
            disabled={busy}
          >
            <option value="" disabled>
              Mixed
            </option>
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <div className="grow" />
        <button
          className="s-chip"
          disabled={!!s.midi}
          onClick={() =>
            void s.toggleMidi().then((error) => {
              if (error) desk.tell(error)
            })
          }
        >
          <KeyboardMusic size={15} />
          {s.midi ? s.midi.length + ' MIDI inputs' : 'Enable MIDI'}
        </button>
        <span>
          {lanes.length} / {maxLanes}
        </span>
      </div>
      <div className="ar-hint">
        <Waypoints size={18} />
        <div>
          {status.status || (
            <>
              <b>Touch</b> returns when you let go. <b>Latch</b> holds until Punch out. <b>Write</b> replaces
              the whole pass. <b>Read</b> listens.
            </>
          )}
          <Help>
            {changed
              ? 'The project changed. You are hearing the mix from when you opened this window. Your moves will be checked against the latest version.'
              : desk.recording
                ? 'Move the faders or your MIDI controls. Press P to punch out or Space to stop.'
                : s.midi
                  ? 'Use Learn to assign a knob for this window. Existing mappings also work.'
                  : 'Pick a track and a control, then start Record pass. Your changes stay private until you choose Keep automation.'}
          </Help>
        </div>
      </div>
      <div className="ar-footer">
        <div>
          <b>
            {takes} {takes === 1 ? 'pass' : 'passes'}
          </b>
          <span>
            {' '}
            · {edits} {edits === 1 ? 'lane' : 'lanes'} changed
          </span>
        </div>
        <button className="s-secondary" onClick={close}>
          Cancel
        </button>
        <button className="s-action" disabled={!takes || busy} onClick={() => keep()}>
          <Check size={16} />
          Keep automation
        </button>
      </div>
      {confirm && (
        <div
          className="ar-confirm"
          role="alertdialog"
          aria-label={confirm === 'discard' ? 'Discard passes' : 'Overlapping automation'}
        >
          <div>
            <TriangleAlert size={25} />
            <strong>
              {confirm === 'discard' ? 'Discard these automation passes?' : 'Another edit overlaps this pass'}
            </strong>
            <Help>
              {confirm === 'discard'
                ? 'The project will keep its previous automation. Your recorded moves will be lost.'
                : 'Changed controls or timing · ' +
                  overlap.join(', ') +
                  '. You can replace the overlapping parts with your performance. Unrelated edits will be preserved.'}
            </Help>
            <div className="ar-pair">
              <button className="s-secondary" onClick={() => ask('')}>
                Go back
              </button>
              {confirm === 'discard' ? (
                <button className="s-action" onClick={() => s.show('')}>
                  Discard passes
                </button>
              ) : (
                <button className="s-action" onClick={() => keep(true)}>
                  Use my moves
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
