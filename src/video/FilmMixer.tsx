import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AudioLines,
  Power,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Play,
  Pause,
  SkipBack,
  Repeat,
  LoaderCircle,
} from 'lucide-react'
import { type SoundShape, type Lane, type Doc, timecode, clamp, errorText } from '../suite/model'
import { Help, Slider, Select, Modal, IconButton, Tabs, cx } from '../suite/widgets'
import { type MasterReport, gainReport } from '../mastering'
import { Stereo } from '../suite/Stereo'
import { Fader, Pan } from '../suite/Fader'
import type { DeskProps } from './TimelineView'
import { usePlayer } from './Player'
import { gain, inDb, soundPresets } from './sound'
import { mix, audioInRange } from './mix'
import { hasAudio } from './timeline'
import './filmMixer.css'

const dbLabel = (n: number) => (n < 0.001 ? '−∞' : (n > 1 ? '+' : '') + inDb(n).toFixed(1))
const peakBar = (v: number) => clamp((inDb(v) + 54) / 60, 0, 1) * 100 + '%'
const tone = (n: number) => n.toFixed(1)
const trackList = (d: Doc) =>
  d.lanes.filter((l) => l.type === 'audio' || d.items.some((i) => i.lane === l.id && hasAudio(d, i)))
type Channel = DeskProps & { track?: Lane; active: boolean; choose: () => void }
function ChannelStrip({ desk, track: l, active, choose }: Channel) {
  const { player: p, d } = desk
  const track = l?.name || 'Master'
  const value = l?.volume ?? d.master
  const meter = l ? [p.rack?.peak(l.id) || 0] : [...p.level]
  const amount = Math.max(...meter)
  const reduction = p.running ? p.rack?.meter(l?.id) : undefined
  const loss = (reduction?.reduction || 0) + (reduction?.ducking || 0)
  const change = (v: number) =>
    l ? desk.trackProp({ volume: v }, l, 'volume') : desk.s.update({ master: v }, 'Output gain', 'master')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (active && l) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  return (
    <div
      ref={ref}
      className={cx('vmx-channel', !l && 'vmx-main', active && 'selected')}
      style={{ '--track': l?.color || '#d5d5dc', '--color': l?.color || '#d5d5dc' } as CSSProperties}
    >
      <button
        aria-pressed={active}
        title={track}
        aria-label={'Mix ' + track}
        className="vmx-title"
        onClick={choose}
      >
        <b>{track}</b>
      </button>
      <div className="vmx-pan">
        {l ? (
          <Pan label={track + ' pan'} value={l.pan} set={(pan) => desk.trackProp({ pan }, l, 'pan')} />
        ) : (
          <span>STEREO</span>
        )}
      </div>
      <output style={{ color: amount >= 1 ? '#ff9f93' : undefined }} aria-label={track + ' peak'}>
        {p.running ? dbLabel(amount) : '−∞'} dB
      </output>
      <div className="vmx-meter-bank">
        <Fader
          label={track + ' fader'}
          value={value}
          maxDb={12.04}
          display={dbLabel(value) + ' dB'}
          set={change}
        />
        <div className="vmx-scale">
          {[6, 0, -6, -12, -24, -36, -48].map((n) => (
            <span key={n} style={{ top: (100 * (6 - n)) / 60 + '%' }}>
              {n > 0 ? '+' : ''}
              {n}
            </span>
          ))}
        </div>
        {meter.map((v, j) => (
          <div key={j} className="vmx-meter">
            <i style={{ clipPath: 'inset(calc(100% - ' + (p.running ? peakBar(v) : '0%') + ') 0 0 0)' }} />
          </div>
        ))}
      </div>
      <button
        className="vmx-unity"
        title="Reset gain to 0 dB"
        aria-label={'Reset ' + track + ' fader'}
        onClick={() => change(1)}
      >
        {dbLabel(value)} dB
      </button>
      <div className="vmx-ms">
        {l ? (
          <>
            <button
              aria-label={'Mute ' + track}
              aria-pressed={l.mute}
              onClick={() => desk.trackProp({ mute: !l.mute }, l)}
            >
              M
            </button>
            <button
              aria-label={'Solo ' + track}
              aria-pressed={l.solo}
              onClick={() => desk.trackProp({ solo: !l.solo }, l)}
            >
              S
            </button>
          </>
        ) : (
          <IconButton icon={p.snapshot().monitor ? Volume2 : VolumeX} label="Monitor audio" run={p.monitor} />
        )}
      </div>
      <button
        className="vmx-select"
        aria-label={'Process ' + track}
        onClick={choose}
        data-on={l ? l.sound && !l.sound.bypass : d.ceiling != null}
      >
        {loss > 0.05
          ? '−' + tone(loss) + ' dB'
          : l
            ? l.sound && !l.sound.bypass
              ? 'FX on'
              : 'FX'
            : d.ceiling == null
              ? 'Output'
              : 'Limit'}
      </button>
    </div>
  )
}
function Controls({ desk, track: l }: { track: Lane } & DeskProps) {
  const f = l.sound || {}
  const [tab, show] = useState<'Tone' | 'Dynamics' | 'Ducking'>('Tone')
  const others = trackList(desk.d).filter((a) => a.id !== l.id)
  const patch = (part: SoundShape, key = '') =>
    desk.trackProp({ sound: { ...f, ...part } }, l, key ? 'fx-' + key : '')
  const slider = (
    title: string,
    key: Exclude<keyof SoundShape, 'bypass' | 'duckBy'>,
    min: number,
    max: number,
    initial: number,
    unit = '',
    step = 1,
    factor = 1,
  ) => (
    <Slider
      label={title}
      min={min}
      max={max}
      value={f[key] == null ? initial : f[key]! * factor}
      reset={initial}
      unit={unit}
      step={step}
      set={(n) => patch({ [key]: n / factor }, key)}
    />
  )
  return (
    <>
      <div className="vmx-head">
        <i style={{ background: l.color }} />
        <strong title={l.name}>{l.name}</strong>
        <IconButton
          label="Bypass track effects"
          icon={Power}
          active={!!l.sound && !f.bypass}
          disabled={!l.sound}
          run={() => patch({ bypass: !f.bypass })}
        />
        <IconButton
          label="Clear track effects"
          icon={RotateCcw}
          size={14}
          run={() => desk.trackProp({ sound: undefined }, l)}
        />
      </div>
      <Select
        label="Preset"
        value=""
        values={['', ...Object.keys(soundPresets)]}
        format={(x) => x || 'Choose a sound…'}
        set={(v) => {
          if (v)
            desk.trackProp(
              {
                sound: {
                  ...soundPresets[v],
                  duckBy: f.duckBy,
                  duck: f.duck,
                  onset: f.onset,
                  recovery: f.recovery,
                  trigger: f.trigger,
                },
              },
              l,
            )
        }}
      />
      <Tabs value={tab} options={['Tone', 'Dynamics', 'Ducking']} set={show} label="Audio processing" />
      {f.bypass && <Help>Processing bypassed. Use the power button to hear changes.</Help>}
      {tab === 'Tone' ? (
        <>
          {slider('High pass', 'highPass', 0, 400, 0, 'Hz', 5)}
          {slider('Low shelf', 'low', -18, 18, 0, 'dB', 0.5)}
          {slider('Presence', 'presence', -18, 18, 0, 'dB', 0.5)}
          {slider('Center', 'frequency', 160, 9500, 2600, 'Hz', 20)}
          {slider('Air', 'air', -18, 18, 0, 'dB', 0.5)}
          {slider('Width', 'width', 0, 200, 100, '%', 1, 100)}
          <Help>Low shelf at 180 Hz and air at 6.9 kHz. Set width to 0% to check mono compatibility.</Help>
        </>
      ) : tab === 'Dynamics' ? (
        <>
          {slider('Noise floor', 'expander', -78, 0, -78, 'dB')}
          {slider('De-esser', 'deEss', 0, 100, 0, '%', 1, 100)}
          {slider('Threshold', 'threshold', -60, 0, -18, 'dB')}
          {slider('Ratio', 'ratio', 1, 20, 1, ':1', 0.1)}
          <div className="s-grid2">
            {slider('Attack', 'attack', 1, 120, 12, 'ms')}
            {slider('Release', 'release', 20, 900, 180, 'ms', 5)}
          </div>
          {slider('Makeup', 'makeup', -18, 18, 0, 'dB', 0.5)}
          <Help>
            Raise the noise floor to soften quiet gaps. Set a ratio above 1 to compress loud passages.
          </Help>
        </>
      ) : (
        <>
          <Help>
            Lower this track when another track is audible. The detector listens before that track’s fader.
          </Help>
          <Select
            label="Listen to"
            value={others.some((a) => a.id === f.duckBy) ? f.duckBy! : ''}
            values={['', ...others.map((a) => a.id)]}
            format={(id) => (id ? others.find((a) => a.id === id)!.name : 'Off')}
            set={(duckBy) => patch({ duckBy: duckBy || undefined })}
          />
          {!others.length && <Help>Add another audio track to use as a key.</Help>}
          {slider('Reduction', 'duck', 0, 42, 12, 'dB', 0.5)}
          {slider('Trigger', 'trigger', -64, -6, -35, 'dB')}
          {slider('Fade down', 'onset', 2, 200, 25, 'ms')}
          {slider('Recovery', 'recovery', 25, 1800, 400, 'ms', 5)}
          <div className="vmx-gr">
            Reduction{' '}
            <strong>{tone(desk.player.running ? desk.player.rack?.meter(l.id)?.ducking || 0 : 0)} dB</strong>
          </div>
        </>
      )}
    </>
  )
}

type Loudness = { report: MasterReport; doc: Doc; from: number; to: number; target: number }
const targets = ['-14', '-16', '-18', '-20', '-23', '-24'] as const
function MasterControls({
  desk,
  delivery,
  measured,
}: { delivery?: Loudness; measured: (x: Loudness) => void } & DeskProps) {
  const { d, s, player: p } = desk
  const [a, b] = p.range
  const [target, aim] = useState<string>(String(delivery?.target || -16))
  const [busy, wait] = useState(false),
    [error, warn] = useState('')
  const work = useRef<AbortController | null>(null)
  useEffect(() => () => work.current?.abort(), [])
  async function measure() {
    if (work.current) return
    const controller = (work.current = new AbortController())
    wait(true)
    warn('')
    try {
      if (!audioInRange(d, a, b).length) throw Error('Add or unmute audio in this range first.')
      if (!d.master) throw Error('Raise the master fader before measuring.')
      const audio = await mix(desk.w.media, d, a, b - a, controller.signal)
      const report = await gainReport(audio, Number(target) as -14 | -16 | -18 | -20 | -23 | -24)
      controller.signal.throwIfAborted()
      if (!Number.isFinite(report.inputLufs)) throw Error('This range is silent.')
      measured({ doc: d, report, from: a, to: b, target: +target })
    } catch (e) {
      warn(controller.signal.aborted ? 'Cancelled.' : errorText(e))
    } finally {
      wait(false)
      work.current = null
    }
  }
  const valid =
    delivery && delivery.doc === d && delivery.from === a && delivery.to === b && delivery.target === +target
  const report = delivery?.report
  const change = report ? Math.min(report.gainDb, inDb(4 / Math.max(0.000001, d.master))) : 0
  return (
    <>
      <div className="vmx-head">
        <strong>Stereo output</strong>
        <button
          className="s-chip"
          onClick={() => s.update({ ceiling: d.ceiling == null ? -1.5 : undefined }, 'Toggle peak limiter')}
          aria-pressed={d.ceiling != null}
        >
          Peak limiter
        </button>
      </div>
      {d.ceiling != null && (
        <>
          <Slider
            label="Ceiling"
            min={-18}
            max={0}
            step={0.1}
            reset={-1.5}
            unit="dB"
            value={d.ceiling}
            set={(ceiling) => s.update({ ceiling }, 'Peak ceiling', 'ceiling')}
          />
          <Help>Linked stereo sample limiter. Check true peak after processing.</Help>
        </>
      )}
      <div className="vmx-head">
        <strong>Delivery check</strong>
        <span>{timecode(b - a, d.fps, false)}</span>
      </div>
      <Select label="Target" values={targets} value={target} format={(x) => x + ' LUFS'} set={aim} />
      <div className="vmx-stats">
        <span>
          Integrated<b>{report ? tone(report.inputLufs) : '—'}</b>LUFS
        </span>
        <span>
          True peak
          <b className={report && report.inputPeakDb > -1 ? 'hot' : ''}>
            {report ? tone(report.inputPeakDb) : '—'}
          </b>
          dBTP
        </span>
      </div>
      {error && <Help>{error}</Help>}
      {report && !valid && <Help>The mix or range changed. Measure again for a current reading.</Help>}
      <button className="s-secondary" onClick={() => (busy ? work.current?.abort() : void measure())}>
        {busy ? <LoaderCircle size={15} /> : <AudioLines size={15} />}
        {busy ? 'Cancel analysis' : 'Measure range'}
      </button>
      {valid && (
        <>
          <button
            className="s-action"
            disabled={Math.abs(change) < 0.01}
            onClick={() => s.update({ master: Math.min(4, d.master * gain(change)) }, 'Match loudness')}
          >
            Apply {change > 0 ? '+' : ''}
            {tone(change)} dB
          </button>
          <Help>
            {report!.limited || change < report!.gainDb ? 'Gain is capped by headroom or fader limits. ' : ''}
            Recheck true peak and integrated loudness after adjusting gain.
          </Help>
        </>
      )}
      {!report && (
        <Help>
          Measures between in and out points, or the whole movie. Suggested gain leaves 1 dB of true peak
          headroom.
        </Help>
      )}
    </>
  )
}

function Screen({ desk }: DeskProps) {
  const p = desk.player,
    ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const frame = p.canvas,
      canvas = ref.current
    if (!frame || !canvas) return
    const ratio = Math.min(canvas.width / frame.width, canvas.height / frame.height)
    const w = ratio * frame.width,
      h = ratio * frame.height
    const ctx = canvas.getContext('2d')
    ctx?.clearRect(0, 0, canvas.width, canvas.height)
    ctx?.drawImage(frame, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  }, [p.drawSerial])
  return <canvas width={374} height={210} ref={ref} aria-label="Mixer picture" />
}
export default function FilmMixer({ desk }: DeskProps) {
  const { d, player: p } = desk
  const state = usePlayer(p)
  const lanes = trackList(d)
  const [id, choose] = useState(
    lanes.find((l) => l.id === desk.track?.id)?.id ||
      lanes.find((l) => d.items.some((i) => i.lane === l.id))?.id ||
      lanes[0]?.id ||
      '',
  )
  const [check, measure] = useState<Loudness>()
  const track = lanes.find((l) => l.id === id)
  const close = () => desk.set({ sheet: undefined })
  return (
    <Modal cls="vmx" title="Sound mixer" subtitle="FORMA  /  VIDEO" width={924} close={close}>
      <div className="vmx-body">
        <div className="vmx-mix">
          <div className="vmx-transport">
            <Screen desk={desk} />
            <div>
              <strong>{timecode(p.time, d.fps)}</strong>
              <div className="s-strip">
                <IconButton icon={SkipBack} label="Rewind mix" run={p.rewind} />
                <IconButton
                  icon={state.running ? Pause : Play}
                  label={state.running ? 'Pause mix' : 'Play mix'}
                  active={state.running}
                  run={p.toggle}
                />
                <IconButton icon={Repeat} label="Loop mix" active={state.loop} run={p.loopRange} />
              </div>
            </div>
            <div className="grow" />
            <button className="s-chip" onClick={() => choose('')}>
              <SlidersHorizontal size={14} />
              Loudness
            </button>
          </div>
          <input
            type="range"
            className="vmx-seek"
            aria-label="Mixer timeline"
            min={0}
            max={p.duration || 1}
            step={1 / d.fps}
            value={p.time}
            onChange={(e) => p.seek(+e.target.value)}
          />
          <div className="vmx-bank" data-tracks={lanes.length}>
            <div className="vmx-tracks">
              {lanes.map((l) => (
                <ChannelStrip
                  key={l.id}
                  desk={desk}
                  track={l}
                  active={l === track}
                  choose={() => choose(l.id)}
                />
              ))}
              {!lanes.length && <Help>Add a soundtrack or record a voiceover to start mixing.</Help>}
            </div>
            {lanes.length < 4 && <Stereo engine={p} clean={d.ceiling == null} label="Limiter · dB" />}
            <ChannelStrip desk={desk} active={!track} choose={() => choose('')} />
          </div>
        </div>
        <div className="vmx-details">
          {track ? (
            <Controls key={track.id} desk={desk} track={track} />
          ) : (
            <MasterControls desk={desk} delivery={check} measured={measure} />
          )}
        </div>
      </div>
    </Modal>
  )
}
