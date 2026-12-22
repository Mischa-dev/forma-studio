import { errorText } from './explain'
import { loopCore } from './regionLoops'
import { timing, meter } from './conductor'
import { sourceMap } from './tempoEdits'
import { useState, useRef, useEffect, useMemo } from 'react'
import { ArrowDown, ArrowUp, Headphones, Minus, Play, Plus, Power, RotateCcw, Square, X } from 'lucide-react'
import { type S, Btn, css } from './ui'
import { useBeat } from './studio'
import { clamp, noteName, type Clip } from './model'
import { drag } from './utils'
import { repaired } from './repair/cache'
import { sourceBuffer, prepareClip } from './audioBuffers'
import { pitchAnalysis } from './tuneCache'
import {
  defaultTuning,
  inScale,
  pitchClasses,
  tuningPlan,
  type Tuning,
  type PitchRegion,
  type PitchAnalysis,
} from './tuning'
import { startMonitor, type LivePitch } from './monitor'
import './tune.css'

type Mode = 'Original' | 'Tuned'
type SetTune = (change: Partial<Tuning>, group?: string) => void
const mismatch = (e: unknown) => errorText(e, 'Pitch processing failed.')
const stamp = (midi: number) => (midi ? noteName(Math.round(midi)) : '–')

function HeadphoneMonitor({ settings, tell }: { settings: Tuning; tell: (message: string) => void }) {
  const [stage, setStage] = useState<'off' | 'consent' | 'waiting' | 'on'>('off')
  const [level, setLevel] = useState(0.16)
  const [meter, setMeter] = useState<LivePitch>()
  const controller = useRef<AbortController | null>(null)
  const update = useRef<Awaited<ReturnType<typeof startMonitor>> | null>(null)
  function stop() {
    controller.current?.abort()
    controller.current = null
    update.current = null
    setStage('off')
    setMeter(undefined)
  }
  useEffect(() => {
    function hidden() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', stop)
    return () => {
      controller.current?.abort()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', stop)
    }
  }, [])
  useEffect(() => update.current?.(settings, level), [settings, level, stage])
  async function begin() {
    const next = new AbortController()
    controller.current = next
    setStage('waiting')
    try {
      const push = await startMonitor(
        settings,
        level,
        setMeter,
        () => {
          stop()
          tell('Monitoring stopped. Check your microphone.')
        },
        next.signal,
      )
      if (next.signal.aborted) return
      update.current = push
      setStage('on')
    } catch (e) {
      if (!next.signal.aborted) {
        tell(mismatch(e))
        stop()
      }
    }
  }
  if (stage === 'off')
    return (
      <button className="tune-monitor" onClick={() => setStage('consent')}>
        <Headphones size={14} />
        Monitor mic
      </button>
    )
  if (stage === 'consent')
    return (
      <div className="tune-consent" role="dialog" aria-label="Headphone monitoring">
        <Headphones size={23} />
        <strong>Use headphones</strong>
        <p>
          Turn your volume down to prevent feedback. You’ll hear your mic with these pitch settings.
          Recordings stay dry.
        </p>
        <div>
          <button onClick={stop}>Cancel</button>
          <button className="tune-confirm" onClick={begin}>
            Headphones on · Start
          </button>
        </div>
      </div>
    )
  return (
    <div className="tune-live">
      <button aria-label="Stop mic monitor" title="Stop mic monitor" onClick={stop}>
        <Square size={10} fill="currentColor" />
        {stage === 'waiting' ? 'Connecting…' : stamp(meter?.pitch ?? 0) + ' → ' + stamp(meter?.target ?? 0)}
      </button>
      <input
        type="range"
        aria-label="Headphone level"
        title="Headphone level"
        min={0}
        max={0.5}
        step={0.01}
        value={level}
        onChange={(e) => setLevel(Number(e.target.value))}
      />
    </div>
  )
}

function ClipPlayhead({ clip }: { clip: Clip }) {
  const beat = useBeat()
  const fraction = (beat - clip.start) / clip.duration
  return fraction >= 0 && fraction <= 1 ? (
    <div className="tune-cursor" style={{ left: fraction * 100 + '%' }} />
  ) : null
}

function TuneGraph({
  s,
  clip,
  analysis,
  settings,
  change,
  player,
  preview,
  cursor,
}: S & {
  clip: Clip
  analysis: PitchAnalysis
  settings: Tuning
  change: SetTune
  player: React.ReactNode
  preview: boolean
  cursor: React.RefObject<HTMLDivElement | null>
}) {
  const [zoom, setZoom] = useState(1)
  const [selected, select] = useState<number>()
  const [ghost, setGhost] = useState<number>()
  const [height, setHeight] = useState(142)
  const graph = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = graph.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { notes, adjusted } = useMemo(() => tuningPlan(analysis, settings), [settings, analysis])
  const offset = clip.offset ?? 0
  const original = sourceMap(clip, s.project.bpm),
    length = original.seconds(clip.duration)
  const visible = notes.filter((n) => n.start < offset + length && n.end > offset)
  const chosen = visible.find((n) => n.start === selected)
  const { pitch, hop } = analysis
  const first = Math.max(0, Math.floor(offset / hop))
  const last = Math.min(pitch.length, Math.ceil((offset + length) / hop))
  let low = Infinity,
    high = -Infinity
  for (let i = first; i < last; i++)
    if (pitch[i]) {
      low = Math.min(low, pitch[i], adjusted[i])
      high = Math.max(high, pitch[i], adjusted[i])
    }
  if (!visible.length)
    return (
      <div className="tune-blank">
        <strong>No steady vocal pitch detected</strong>
        <span>Try an isolated voice or a single-note instrument.</span>
        {player}
      </div>
    )
  low = Math.floor(low) - 1
  high = Math.ceil(high) + 1
  const pad = Math.max(0, Math.ceil((9 - (high - low + 1)) / 2))
  high += pad
  low -= pad
  const rows = high - low + 1
  const rowHeight = height / rows
  const grid = meter(s.project),
    bar = grid.bar(clip.start),
    bars = grid.barsAt(clip.start + clip.duration) - bar
  const barStep = Math.max(1, Math.ceil(bars / 64))
  const x = (time: number) => {
    const n = original.beat(time - offset) / clip.duration
    return clip.reverse ? 1 - n : n
  }
  const y = (v: number) => (high - v + 0.5) / rows
  const pct = (value: number) => value * 100 + '%'
  function path(data: Float32Array) {
    const parts = []
    let prior = 0
    for (let i = first; i < last; i++) {
      if (!data[i]) {
        prior = 0
        continue
      }
      const command = prior && Math.abs(prior - data[i]) < 2.5 ? 'L' : 'M'
      parts.push(command + (x((i + 0.5) * hop) * 10000).toFixed(1) + ' ' + (y(data[i]) * 1000).toFixed(1))
      prior = data[i]
    }
    return parts.join('')
  }
  function target(note: PitchRegion, pitch?: number) {
    const overrides = (settings.overrides ?? []).filter((n) => n.end <= note.start || n.start >= note.end)
    if (pitch !== undefined) overrides.push({ start: note.start, end: note.end, pitch })
    if (overrides.length > 4096) return s.tell('This recording has reached the manual note limit.')
    change({ overrides, enabled: true })
  }
  function shifted(note: PitchRegion, n: number) {
    const original = pitch[clamp(Math.floor((note.start + note.end) / 2 / hop), 0, pitch.length - 1)]
    return clamp(n, Math.ceil(original) - 11, Math.floor(original) + 11)
  }
  return (
    <div className="tune-stage">
      <div className="tune-strip">
        <strong title={clip.name}>{clip.name}</strong>
        <span>
          {visible.length} note{visible.length !== 1 ? 's' : ''}
        </span>
        {clip.pitch ? (
          <small title="Transpose is applied after correction">
            {clip.pitch > 0 ? '+' : ''}
            {clip.pitch} st after
          </small>
        ) : null}
        <div className="grow" />
        {player}
        <div className="tune-zoom">
          <Btn
            label="Zoom out pitch"
            icon={Minus}
            size={14}
            disabled={zoom === 1}
            onClick={() => setZoom(zoom / 2)}
          />
          <Btn
            label="Zoom in pitch"
            icon={Plus}
            size={14}
            disabled={zoom >= 32}
            onClick={() => setZoom(zoom * 2)}
          />
        </div>
      </div>
      <div className="tune-grid">
        <div className="tune-labels">
          {Array.from({ length: rows }, (_, i) => {
            const n = high - i
            return (
              <span key={i} style={{ top: pct(y(n)) }}>
                {n % Math.max(1, Math.ceil(10 / rowHeight)) === 0 ? noteName(n) : ''}
              </span>
            )
          })}
        </div>
        <div className="tune-scroll">
          <div
            className="tune-notes"
            ref={graph}
            style={{ width: pct(zoom) }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return
              select(undefined)
              const rect = e.currentTarget.getBoundingClientRect()
              s.seek(clip.start + ((e.clientX - rect.left) / rect.width) * clip.duration)
            }}
          >
            {Array.from({ length: rows }, (_, i) => (
              <div
                key={i}
                className={'tune-row ' + (inScale(high - i, settings) ? 'scale' : '')}
                style={{ top: pct(i / rows), height: pct(1 / rows) }}
              />
            ))}
            {Array.from({ length: Math.ceil(bars / barStep) }, (_, i) => (
              <div
                key={i}
                className="tune-bar"
                style={{ left: pct((grid.start(bar + i * barStep) - clip.start) / clip.duration) }}
              />
            ))}
            {visible.map((note) => {
              const active = selected === note.start
              const v = active && ghost !== undefined ? ghost : note.pitch
              const midpoint = clamp(Math.floor((note.start + note.end) / 2 / hop), 0, pitch.length - 1)
              const cents = Math.round(100 * (pitch[midpoint] - Math.round(pitch[midpoint])))
              const title =
                stamp(pitch[midpoint]) +
                ' ' +
                (cents > 0 ? '+' : '') +
                cents +
                ' ct · ' +
                Math.round(analysis.confidence[midpoint] * 100) +
                '% confidence · Drag to retune · Double-click to reset'
              return (
                <button
                  key={note.start}
                  title={title}
                  aria-label={'Target ' + noteName(note.pitch) + ' at ' + note.start.toFixed(2) + ' seconds'}
                  className={'tune-note' + (active ? ' chosen' : '') + (note.manual ? ' fixed' : '')}
                  style={{
                    left: pct(Math.min(x(note.start), x(note.end))),
                    width: pct(Math.abs(x(note.end) - x(note.start))),
                    top: pct(y(v)),
                    height: Math.max(7, Math.min(24, rowHeight * 0.95)),
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    select(note.start)
                    let next = note.pitch
                    drag(
                      e,
                      (_, dy) => {
                        next = shifted(note, note.pitch - Math.round(dy / Math.max(9, rowHeight)))
                        setGhost(next)
                      },
                      () => {
                        if (next !== note.pitch) target(note, next)
                        setGhost(undefined)
                      },
                    )
                  }}
                  onDoubleClick={() => target(note)}
                  onFocus={() => select(note.start)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      e.preventDefault()
                      e.stopPropagation()
                      if (note.manual) target(note)
                    }
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault()
                      target(note, shifted(note, note.pitch + (e.key === 'ArrowUp' ? 1 : -1)))
                    }
                  }}
                />
              )
            })}
            <svg viewBox="0 0 10000 1000" preserveAspectRatio="none">
              <path d={path(pitch)} stroke="var(--color)" strokeWidth="1.8" />
              <path d={path(adjusted)} stroke="var(--lime)" strokeWidth="1.6" />
            </svg>
            {preview ? (
              <div className="tune-cursor" ref={cursor} />
            ) : s.playing ? (
              <ClipPlayhead clip={clip} />
            ) : null}
          </div>
        </div>
      </div>
      <div className="tune-footer">
        <span className="tune-original">Original</span>
        <span className="tune-corrected">{clip.tuning?.enabled ? 'Tuned' : 'Preview'}</span>
        <div className="grow" />
        {chosen ? (
          <div className="tune-nudge">
            <small>{noteName(ghost ?? chosen.pitch)}</small>
            <Btn
              label="Lower note"
              icon={ArrowDown}
              size={13}
              onClick={() => target(chosen, shifted(chosen, chosen.pitch - 1))}
            />
            <Btn
              label="Raise note"
              icon={ArrowUp}
              size={13}
              onClick={() => target(chosen, shifted(chosen, chosen.pitch + 1))}
            />
            <Btn
              label="Reset note"
              icon={RotateCcw}
              size={12}
              disabled={!chosen.manual}
              onClick={() => target(chosen)}
            />
            <Btn label="Deselect note" icon={X} size={13} onClick={() => select(undefined)} />
          </div>
        ) : (
          <span>Drag a note to retune</span>
        )}
        {!!settings.overrides?.length && (
          <button className="tune-reset" onClick={() => change({ overrides: [] })}>
            Reset all
          </button>
        )}
      </div>
    </div>
  )
}

function TuneEditor({ s }: S) {
  const clip = s.clip?.audio ? loopCore(s.clip) : undefined
  const [pending, setPending] = useState(() => defaultTuning(s.project.key))
  const active = clip?.tuning
  const settings = useMemo(() => ({ ...(active ?? pending), enabled: true }), [active, pending])
  const [analysis, setAnalysis] = useState<PitchAnalysis>()
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>()
  const context = useRef<AudioContext | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const change: SetTune = (patch, group) => {
    const next = { ...settings, ...patch }
    if (clip) s.modClip(s.track, clip, { tuning: next }, group && clip.id + group)
    else setPending(next)
  }
  function stop() {
    const ctx = context.current
    context.current = null
    if (ctx) void ctx.close()
    setMode(undefined)
  }
  useEffect(() => {
    const audio = clip?.audio
    if (!audio) return
    let canceled = false
    setAnalysis(undefined)
    setError('')
    sourceBuffer(new OfflineAudioContext(1, 1, 44100), audio)
      .then((raw) => repaired(raw, clip.repair))
      .then(pitchAnalysis)
      .then((value) => {
        if (!canceled) setAnalysis(value)
      })
      .catch((e) => {
        if (!canceled) setError(mismatch(e))
      })
    return () => {
      canceled = true
    }
  }, [clip?.audio, clip?.repair])
  useEffect(
    () => () => {
      void context.current?.close()
      context.current = null
    },
    [],
  )
  useEffect(() => {
    if (s.playing || s.recording) stop()
  }, [s.playing, s.recording])
  useEffect(() => {
    stop()
  }, [
    clip?.audio,
    clip?.repair,
    clip?.duration,
    clip?.pitch,
    clip?.reverse,
    clip?.offset,
    clip?.start,
    s.project.bpm,
    s.project.tempos,
    settings,
  ])
  async function listen(next: Mode) {
    stop()
    if (!clip || mode === next || s.recording) return
    if (s.playing) s.stop()
    const ctx = new AudioContext()
    context.current = ctx
    setMode(next)
    try {
      await ctx.resume()
      const prepared = await prepareClip(
        ctx,
        { ...clip, tuning: next === 'Tuned' ? settings : undefined },
        s.project,
      )
      const { buffer, rate, stretch } = prepared
      if (context.current !== ctx) return
      const voice = ctx.createBufferSource(),
        gain = ctx.createGain()
      voice.buffer = buffer
      voice.playbackRate.value = rate
      const map = timing(s.project),
        origin = clip.start,
        size = clip.duration,
        length = map.span(origin, origin + size)
      let start = 'region' in prepared ? 0 : (clip.offset ?? 0) * stretch
      if (clip.reverse && !('region' in prepared))
        start = Math.max(0, buffer.duration - start - length * rate)
      const duration = Math.min(length, (buffer.duration - start) / rate)
      if (duration <= 0) throw new Error('No audio in this selection.')
      const at = ctx.currentTime
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.66, at + Math.min(0.004, duration / 2))
      gain.gain.setValueAtTime(0.66, at + Math.max(duration / 2, duration - 0.01))
      gain.gain.linearRampToValueAtTime(0, at + duration)
      voice.connect(gain).connect(ctx.destination)
      voice.onended = () => {
        if (context.current === ctx) stop()
      }
      voice.start(at, start)
      voice.stop(at + duration)
      function tick() {
        if (context.current !== ctx) return
        if (cursor.current)
          cursor.current.style.left =
            clamp((100 * (map.advance(origin, ctx.currentTime - at) - origin)) / size, 0, 100) + '%'
        requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      if (context.current === ctx) {
        stop()
        s.tell(mismatch(e))
      }
    }
  }
  const player = (
    <div className="tune-players">
      {(['Original', 'Tuned'] as const).map((item) => (
        <Btn
          key={item}
          label={'Preview ' + item.toLowerCase()}
          icon={mode === item ? Square : Play}
          size={11}
          disabled={s.recording}
          active={mode === item}
          onClick={() => listen(item)}
        >
          {item}
        </Btn>
      ))}
    </div>
  )
  const on = clip ? !!active?.enabled : pending.enabled
  return (
    <div className="tune-panel">
      <section className="tune-settings">
        <button
          className="tune-power"
          aria-label="Pitch correction"
          aria-pressed={on}
          onClick={() => change({ enabled: !on })}
        >
          <Power size={15} />
          <strong>Pitch correction</strong>
          <small>{on ? 'ON' : 'OFF'}</small>
        </button>
        <div className="tune-presets">
          {['Natural', 'Hard tune'].map((label, i) => {
            const { strength, speed } = defaultTuning(s.project.key, !!i)
            return (
              <button
                key={label}
                aria-pressed={on && settings.speed === speed && settings.strength === strength}
                onClick={() => change({ strength, speed })}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className="tune-key">
          <select
            aria-label="Correction root"
            value={settings.root}
            disabled={settings.scale === 'chromatic'}
            onChange={(e) => change({ root: Number(e.target.value) })}
          >
            {pitchClasses.map((p, i) => (
              <option key={p} value={i}>
                {p}
              </option>
            ))}
          </select>
          <select
            aria-label="Correction scale"
            value={settings.scale}
            onChange={(e) => change({ scale: e.target.value as Tuning['scale'] })}
          >
            <option value="major">Major</option>
            <option value="minor">Minor</option>
            <option value="chromatic">Chromatic</option>
          </select>
        </div>
        {(['strength', 'speed'] as const).map((field, i) => {
          const value = Math.round(settings[field] * (i ? 1 : 100)),
            max = i ? 250 : 100
          return (
            <label
              key={field}
              title={i ? 'Lower times pull each note into tune faster' : 'Amount of correction'}
            >
              {i ? 'Retune' : 'Strength'}
              <input
                type="range"
                aria-label={i ? 'Retune time' : 'Correction strength'}
                min={0}
                max={max}
                value={value}
                style={css({ '--value': (value / max) * 100 + '%' })}
                onChange={(e) => change({ [field]: Number(e.target.value) / (i ? 1 : 100) }, field)}
              />
              <small>
                {value}
                {i ? ' ms' : '%'}
              </small>
            </label>
          )
        })}
        <HeadphoneMonitor settings={{ ...settings, enabled: on }} tell={s.tell} />
      </section>
      {!clip ? (
        <div className="tune-blank">
          <strong>Choose a solo vocal clip</strong>
          <span>Record a melody or import a single-note instrument.</span>
          <div>
            <button onClick={() => s.pickFile()}>Import audio</button>
            <button onClick={() => s.record(true)} disabled={s.recording}>
              Record microphone
            </button>
          </div>
        </div>
      ) : !analysis ? (
        <div className="tune-blank">{error || 'Detecting notes…'}</div>
      ) : (
        <TuneGraph
          s={s}
          clip={clip}
          analysis={analysis}
          settings={settings}
          change={change}
          player={player}
          preview={!!mode}
          cursor={cursor}
        />
      )}
    </div>
  )
}

export default function TunePanel({ s }: S) {
  return <TuneEditor key={s.track.id + '-' + s.clip?.id} s={s} />
}
