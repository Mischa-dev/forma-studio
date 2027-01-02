import { themed } from './look/look'
import { active as selectedOrbit } from './orbit/schema'
import { singing } from './monk/schema'
import { demo } from './demo/flag'
import { hosted } from './plugins/schema'
import { usePlugin } from './plugins/hooks'
import { pluginStatus } from './plugins/status'
import { mouthTrace } from './monk/trace'
import { preview as wavePreview } from './orbit/tables'
import { useState, lazy, Suspense } from 'react'
import {
  Music2,
  Layers,
  UserRound,
  Drum,
  Grid2x2,
  Orbit,
  MicVocal,
  Plug,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Maximize2,
  Minimize2,
  Piano,
  SlidersVertical,
  SlidersHorizontal,
  KeyboardMusic,
  AudioWaveform,
  Activity,
  Minus,
  Plus,
  FlipHorizontal,
  Scissors,
  Copy,
  Settings2,
  LibraryBig,
  AudioLines,
  ChartNoAxesCombined,
} from 'lucide-react'
import { type S, Btn, Menu, css, instruments } from './ui'
import { type Panel, keyboardNotes, playsKit } from './studio'
import { drumKey } from './keymap'
import { clamp, noteName, type Track, type Instrument, type Wave } from './model'
import { drag, vol } from './utils'
import { Waveform } from './Arrangement'
import { makeTrack } from './music'
import { catalog } from './instruments'
import { studioPatch } from './studioPatches'

const Score = lazy(() => import('./notation/Score'))
const DrumMachine = lazy(() => import('./DrumMachine'))
const Console = lazy(() => import('./Console'))
const Equalizer = lazy(() => import('./EqualizerPanel'))
const PlayerPanel = lazy(() => import('./players/Panel'))
const Flex = lazy(() => import('./Flex'))
const MidiTools = lazy(() => import('./MidiTools'))
const Takes = lazy(() => import('./Takes'))
const FxRack = lazy(() => import('./FxRack'))
const PianoRoll = lazy(() => import('./PianoRoll'))
const TunePanel = lazy(() => import('./TunePanel'))
const Sampler = lazy(() => import('./Sampler'))

type Param =
  | 'cutoff'
  | 'resonance'
  | 'attack'
  | 'decay'
  | 'sustain'
  | 'release'
  | 'reverb'
  | 'delay'
  | 'drive'
  | 'detune'
  | 'pan'
  | 'volume'
  | 'eqLow'
  | 'eqMid'
  | 'eqHigh'
  | 'eqFreq'
const param: Record<Param, [string, number, number, string]> = {
  eqLow: ['Low', -12, 12, 'eq'],
  eqMid: ['Mid', -12, 12, 'eq'],
  eqHigh: ['High', -12, 12, 'eq'],
  eqFreq: ['Mid freq', 200, 6000, 'Hz'],
  cutoff: ['Cutoff', 80, 20000, 'Hz'],
  resonance: ['Reso', 0, 1, '%'],
  attack: ['Attack', 0, 2, 's'],
  decay: ['Decay', 0, 2, 's'],
  sustain: ['Sustain', 0, 1, '%'],
  release: ['Release', 0, 4, 's'],
  drive: ['Drive', 0, 1, '%'],
  delay: ['Delay', 0, 1, '%'],
  reverb: ['Reverb', 0, 1, '%'],
  detune: ['Detune', -50, 50, 'ct'],
  pan: ['Pan', -1, 1, ''],
  volume: ['Level', 0, 1, 'dB'],
}
function precision(v: number, unit: string) {
  if (unit === 'eq') return (v > 0 ? '+' : '') + v.toFixed(1) + ' dB'
  if (unit === 's') return v >= 1 ? v.toFixed(2) + ' s' : Math.round(v * 1000) + ' ms'
  if (unit === 'Hz') return v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz'
  if (unit === '%') return Math.round(v * 100) + '%'
  if (unit === 'dB') return vol(v)
  if (!unit) return Math.abs(v) < 0.01 ? 'C' : (v < 0 ? 'L' : 'R') + Math.abs(Math.round(v * 100))
  return Math.round(v) + ' ' + unit
}
function Dial({ s, field, t = s.track }: { field: Param; t?: Track } & S) {
  const [label, min, max, unit] = param[field]
  const log = unit === 'Hz'
  const value = t[field] ?? (field === 'eqFreq' ? 1000 : 0)
  const norm = clamp(log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min), 0, 1)
  const [moving, set] = useState(false)
  const reset = () =>
    s.modTrack(t, { [field]: makeTrack(t.instrument)[field] ?? (field === 'eqFreq' ? 1000 : 0) })
  const change = (a: number) => {
    a = clamp(a, 0, 1)
    s.modTrack(t, { [field]: log ? min * (max / min) ** a : min + (max - min) * a }, t.id + field)
  }
  const v = precision(value, unit)
  return (
    <div
      className={'dial ' + (moving ? 'dragging' : '')}
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={v}
      title={label + ' · ' + v + ' · Drag up/down or double-click to reset'}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button) return
        if (e.altKey) return reset()
        set(true)
        drag(
          e,
          (x, y) => change(norm + (0.5 * x - y) / (e.shiftKey ? 650 : 125)),
          () => set(false),
        )
      }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (e.key.startsWith('Arrow')) {
          e.preventDefault()
          change(norm + (['ArrowUp', 'ArrowRight'].includes(e.key) ? 0.01 : -0.01))
        }
      }}
    >
      <div className="knob">
        <svg viewBox="0 0 50 50">
          <circle cx="25" cy="25" r="23" pathLength="360" strokeDasharray="276 360" />
          <circle cx="25" cy="25" r="23" pathLength="360" strokeDasharray={norm * 276 + ' 360'} />
        </svg>
        <div>
          <b style={{ transform: 'rotate(' + (norm * 276 - 138) + 'deg)' }} />
        </div>
      </div>
      <span>{label}</span>
      <small>{v}</small>
    </div>
  )
}
function Bank({ s, title, fields }: { title: string; fields: Param[] } & S) {
  return (
    <div className="bank" style={{ flex: fields.length }}>
      <label>{title}</label>
      <div>
        {fields.map((f) => (
          <Dial key={f} s={s} field={f} />
        ))}
      </div>
    </div>
  )
}
const PerformanceRack = lazy(() => import('./PerformanceRack'))
function Oscillator({ s }: S) {
  const [rack, setRack] = useState(false)
  const t = s.track
  const orbit = selectedOrbit(t)
  const monk = singing(t)
  const plugin = hosted(t)
  const { status } = usePlugin(t)
  const open = () => (plugin ? s.plugin() : monk ? s.monk() : s.orbit())
  const trace = monk
    ? mouthTrace(t.macroX ?? 0, monk.size)
    : orbit
      ? wavePreview(orbit.a, orbit.b, orbit.morph, 128)
      : undefined
  const wave = t.wave
  const waves: Wave[] = ['sine', 'triangle', 'sawtooth', 'square']
  const patch = t.program !== undefined ? catalog[t.program] : null
  const browsePatch = (direction: number) => {
    if (!patch) return
    const program = (patch.program + direction + catalog.length) % catalog.length
    const next = catalog[program]
    s.modTrack(t, {
      program,
      instrument: next.instrument,
      ...(t.name === patch.name ? { name: next.name } : {}),
    })
  }
  const synth = !patch && !plugin && !t.sampler && ['bass', 'pad', 'lead', 'pluck'].includes(t.instrument)
  const samples = Array.from({ length: 280 }, (_, i) => {
    const x = i / 279,
      f = x * 2.35 - 0.16,
      y = f - Math.floor(f)
    const value = trace
      ? trace[i % 128]
      : !synth
        ? Math.sin(f * 6.28) * Math.cos(x * 9) * 0.9
        : wave === 'sine'
          ? Math.sin(f * Math.PI * 2)
          : wave === 'square'
            ? y > 0.5
              ? -1
              : 1
            : wave === 'triangle'
              ? Math.asin(Math.sin(f * Math.PI * 2)) / 1.57
              : 1 - 2 * y
    return i + ',' + (26 - value * 18).toFixed(2)
  })
  return (
    <div className="oscillator">
      {rack && (
        <Suspense>
          <PerformanceRack s={s} close={() => setRack(false)} />
        </Suspense>
      )}
      <div className="osc-name">
        <Menu
          label="Choose instrument"
          button={
            <>
              <span>
                {plugin?.name ||
                  monk?.name ||
                  orbit?.name ||
                  patch?.name ||
                  t.sampler?.name ||
                  instruments[t.instrument][0]}
              </span>
              <ChevronDown size={13} />
            </>
          }
        >
          <button onClick={() => setRack(true)}>
            <SlidersHorizontal />
            Performance rack · MIDI FX
          </button>
          <button onClick={() => s.openSounds('Instruments')}>
            <LibraryBig />
            Browse all instruments
          </button>
          <button onClick={() => s.orbit()}>
            <Orbit />
            {orbit ? 'Open Orbit' : t.instrument === 'drums' ? 'Add Orbit track' : 'Switch to Orbit'}
          </button>
          <button onClick={() => s.monk()}>
            <MicVocal />
            {monk
              ? 'Open MonkSynth'
              : t.instrument === 'drums'
                ? 'Add MonkSynth track'
                : 'Switch to MonkSynth'}
          </button>
          {!demo && (
            <button onClick={() => s.plugin()}>
              <Plug />
              {plugin ? 'Change plugin' : 'Plugin on this computer'}
            </button>
          )}
          {Object.entries(instruments)
            .slice(0, -1)
            .map(([value, [label, Icon]]) => (
              <button
                key={value}
                onClick={() => {
                  const { id, name, color, clips, volume, mute, solo, pan } = t
                  s.modTrack(t, {
                    ...makeTrack(value as Instrument),
                    orbit: undefined,
                    monk: undefined,
                    plugin: undefined,
                    macroX: undefined,
                    macroY: undefined,
                    program: undefined,
                    sampler: undefined,
                    zones: undefined,
                    articulation: undefined,
                    pads: undefined,
                    kitName: undefined,
                    mapping: undefined,
                    id,
                    name,
                    color,
                    clips,
                    volume,
                    mute,
                    solo,
                    pan,
                  })
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
        </Menu>
      </div>
      <div className="osc-display" onDoubleClick={open}>
        <svg viewBox="0 0 279 52" preserveAspectRatio="none">
          <line x1={0} x2={279} y1={26} y2={26} stroke={themed('#c0fa6944')} strokeDasharray="3 4" />
          <polyline
            points={samples.join(' ')}
            fill="none"
            vectorEffect="non-scaling-stroke"
            stroke="var(--lime)"
            strokeWidth={1.6}
          />
        </svg>
        {synth && !orbit && !monk && (
          <button
            className="osc-try"
            title="Switch instrument to Orbit wavetable synth"
            aria-label="Switch to Orbit"
            onClick={() => s.orbit()}
          >
            <Orbit size={12} /> Orbit
          </button>
        )}
      </div>
      {plugin ? (
        <div className="wave-select">
          <button
            className="osc-edit"
            title={pluginStatus(status)}
            onClick={() => (status === 'away' || status === 'missing' ? s.plugin() : void s.showPlugin(t))}
          >
            <Plug size={13} />
            {status === 'away' || status === 'missing'
              ? 'Silent here'
              : status === 'opening'
                ? 'Opening…'
                : 'Plugin'}{' '}
            <span>
              {status === 'away' ? 'Connect ↗' : status === 'missing' ? 'See why ↗' : 'Open window ↗'}
            </span>
          </button>
        </div>
      ) : monk ? (
        <div className="wave-select">
          <button className="osc-edit" onClick={open} aria-label="Open MonkSynth">
            <MicVocal size={13} />
            MonkSynth <span>Open synth ↗</span>
          </button>
        </div>
      ) : orbit ? (
        <div className="wave-select">
          <button className="osc-edit" onClick={() => s.orbit()} aria-label="Open Orbit">
            <Orbit size={13} />
            Orbit <span>Open synth ↗</span>
          </button>
        </div>
      ) : patch ? (
        <div className="wave-select">
          <Btn icon={ChevronLeft} size={13} label="Previous instrument" onClick={() => browsePatch(-1)} />
          <button onClick={() => s.openSounds('Instruments')}>
            {studioPatch(patch.program) ? 'Studio Instruments' : 'FluidR3 · ' + (patch.program + 1)}
          </button>
          <Btn icon={ChevronRight} size={13} label="Next instrument" onClick={() => browsePatch(1)} />
        </div>
      ) : t.sampler ? (
        <div className="wave-select">
          <button onClick={() => s.openPanel('Sampler')}>Open sampler</button>
        </div>
      ) : synth ? (
        <div className="wave-select">
          <Btn
            label="Previous waveform"
            icon={ChevronLeft}
            size={13}
            onClick={() => s.modTrack(t, { wave: waves[(waves.indexOf(wave) + 3) % 4] })}
          />
          <Menu label="Waveform" button={wave}>
            {waves.map((w) => (
              <button key={w} onClick={() => s.modTrack(t, { wave: w })}>
                {w}
              </button>
            ))}
          </Menu>
          <Btn
            label="Next waveform"
            icon={ChevronRight}
            size={13}
            onClick={() => s.modTrack(t, { wave: waves[(waves.indexOf(wave) + 1) % 4] })}
          />
        </div>
      ) : (
        <div className="wave-select">{t.instrument === 'drums' ? 'Drum synthesis' : 'Harmonic synth'}</div>
      )}
    </div>
  )
}

function Keyboard({ s }: S) {
  const kit = playsKit(s.track)
  const start = kit ? 36 : (s.octave + 1) * 12
  const first = clamp(start - 12, 0, 84)
  const white = [0, 2, 4, 5, 7, 9, 11]
  const notes = Array.from({ length: Math.min(48, 128 - first) }, (_, i) => first + i)
  return (
    <div className="keyboard">
      <div className="octave">
        <label>OCTAVE</label>
        <div>
          <Btn
            label="Octave down (Z)"
            icon={Minus}
            size={13}
            disabled={kit || s.octave <= 1}
            onClick={() => s.setOct(s.octave - 1)}
          />
          {s.octave}
          <Btn
            label="Octave up (X)"
            icon={Plus}
            size={13}
            disabled={kit || s.octave >= 6}
            onClick={() => s.setOct(s.octave + 1)}
          />
        </div>
      </div>
      <div className="keys">
        {notes.map((p) => {
          const sharp = !white.includes(p % 12)
          const index = notes.filter((n) => n < p && white.includes(n % 12)).length
          const k = kit ? drumKey(s.prefs.drumKeys, p) : keyboardNotes[p - start]
          return (
            <button
              className={(sharp ? 'black ' : 'white ') + (s.held.includes(p) ? 'pressed' : '')}
              key={p}
              style={css({ '--key': index, left: ((index - (sharp ? 0.31 : 0)) * 100) / 28 + '%' })}
              title={noteName(p) + (k ? ' · ' + k.toUpperCase() : '')}
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                s.note(p, 0.82)
              }}
              onLostPointerCapture={() => s.note(p, 0)}
              onPointerCancel={() => s.note(p, 0)}
            >
              {k ? <span>{k.toUpperCase()}</span> : p % 12 === 0 ? <small>{noteName(p)}</small> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
function Synth({ s }: S) {
  return (
    <div className="instrument">
      <div className="rack">
        <Oscillator s={s} />
        <Bank s={s} title="Filter" fields={['cutoff', 'resonance']} />
        {/* A plugin shapes its own notes, in its own window. */}
        {!hosted(s.track) && (
          <Bank s={s} title="Envelope" fields={['attack', 'decay', 'sustain', 'release']} />
        )}
        <Bank s={s} title="Effects" fields={['drive', 'delay', 'reverb']} />
      </div>
      <Keyboard s={s} />
    </div>
  )
}
function Effects({ s }: S) {
  const [channel, setChannel] = useState(false)
  if (!channel) return <FxRack s={s} onChannel={() => setChannel(true)} />
  const t = s.track
  return (
    <div className="effects">
      <div className="rack">
        <Bank s={s} title={t.name + ' · Output'} fields={['volume', 'pan']} />
        <Bank s={s} title="Low-pass filter" fields={['cutoff', 'resonance']} />
        <Bank s={s} title="3-band EQ" fields={['eqLow', 'eqMid', 'eqFreq', 'eqHigh']} />
        <Bank s={s} title="Effects" fields={['drive', 'delay', 'reverb']} />
        {t.instrument !== 'audio' && <Bank s={s} title="Tuning" fields={['detune']} />}
      </div>
      <div className="presets">
        <button onClick={() => setChannel(false)} style={{ color: 'var(--lime)' }}>
          <ChevronLeft size={13} />
          Inserts
        </button>
        <button onClick={() => s.modTrack(t, { eqLow: 0, eqMid: 0, eqHigh: 0, eqFreq: 1000 })}>
          Reset EQ
        </button>
        <label>FX presets</label>
        {Object.entries({
          Dry: [0, 0, 0],
          'Big room': [0.46, 0.09, 0.04],
          'Vapor trail': [0.58, 0.38, 0.08],
          'Tape crunch': [0.1, 0.07, 0.6],
          Overdrive: [0.04, 0.02, 0.92],
        }).map(([name, [reverb, delay, drive]]) => (
          <button key={name} onClick={() => s.modTrack(t, { reverb, delay, drive })}>
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

function AudioEditor({ s }: S) {
  const c = s.clip,
    t = s.track
  if (!c?.audio)
    return (
      <div className="empty">
        Choose a region to edit
        <button onClick={() => s.pickFile()}>Import audio</button>
        <button onClick={() => s.record(true)}>Record microphone</button>
      </div>
    )
  return (
    <div className="audio-editor">
      <div className="audio-region">
        <button onClick={() => s.show('clip')}>
          {c.name}
          <Settings2 size={14} />
        </button>
        <Waveform peaks={c.peaks || []} reverse={c.reverse} />
        <div className="audio-ops">
          <Btn
            label="Audio repair"
            icon={AudioWaveform}
            active={!!c.repair?.length}
            onClick={() => {
              s.stop()
              s.show('repair')
            }}
          >
            Repair{c.repair?.length ? ' · ' + c.repair.length : ''}
          </Btn>
          <Btn
            label="Split into parts"
            icon={Layers}
            disabled={!!s.recording}
            onClick={() => s.show('split')}
          >
            Parts
          </Btn>
          <Btn label="Find chords" icon={Music2} disabled={!!s.recording} onClick={() => s.show('chords')}>
            Chords
          </Btn>
          <Btn label="Turn into notes" icon={MicVocal} disabled={!!s.recording} onClick={() => s.show('voiceNotes')}>
            Notes
          </Btn>
          <Btn label="Play as instrument" icon={Piano} onClick={() => s.sampleClip()}>
            Sampler
          </Btn>
          <Btn label="Hits to MIDI" icon={Drum} disabled={s.recording} onClick={() => s.show('drumHits')}>
            Hits to MIDI
          </Btn>
          <Btn
            label="Reverse audio"
            active={!!c.reverse}
            icon={FlipHorizontal}
            onClick={() => s.modClip(t, c, { reverse: !c.reverse })}
          >
            Reverse
          </Btn>
          <Btn label="Split audio" icon={Scissors} onClick={() => s.split()}>
            Split
          </Btn>
          <Btn label="Duplicate audio" icon={Copy} onClick={() => s.duplicate()}>
            Duplicate
          </Btn>
        </div>
      </div>
      <div className="audio-controls">
        {(['pitch', 'gain', 'fadeIn', 'fadeOut'] as const).map((field, i) => {
          const v = c[field] ?? (field === 'gain' ? 1 : 0)
          return (
            <label key={field}>
              {['Transpose', 'Gain', 'Fade in', 'Fade out'][i]}
              <input
                type="range"
                value={v}
                min={i === 0 ? -12 : 0}
                max={i === 0 ? 12 : i === 1 ? 2 : c.duration}
                step={i === 0 ? 1 : 0.01}
                onChange={(e) => s.modClip(t, c, { [field]: Number(e.target.value) }, field + c.id)}
              />
              <small>{i === 0 ? v + ' st' : i === 1 ? vol(v) : v.toFixed(2) + ' beats'}</small>
            </label>
          )
        })}
      </div>
    </div>
  )
}
/** Editors that wait in the More menu, with what each is for. */
const moreEditors: Partial<Record<Panel, string>> = {
  Score: 'Sheet music',
  'MIDI FX': 'Arpeggios, chords and more',
  Flex: 'Fix timing',
  EQ: 'Shape the tone',
}
export default function Dock({ s }: S) {
  const height = () => document.querySelector('.dock')?.clientHeight || 200
  const audio = s.track.instrument === 'audio' || s.clip?.audio
  const tabs: [Panel, typeof Piano][] = audio
    ? [
        ['Audio', AudioWaveform],
        ['Pitch', AudioLines],
        ['Flex', SlidersHorizontal],
        ['Takes', Copy],
        ['Mixer', SlidersVertical],
        ['EQ', ChartNoAxesCombined],
        ['Effects', Activity],
      ]
    : [
        ...(s.clip?.player ? [['Player', UserRound] as [Panel, typeof Piano]] : []),
        ...(s.track.instrument === 'drums' ? [['Pads', Grid2x2] as [Panel, typeof Piano]] : []),
        ...(s.track.sampler ? [['Sampler', Piano] as [Panel, typeof Piano]] : []),
        ['Instrument', SlidersHorizontal],
        ['Piano Roll', Piano],
        ['Score', Music2],
        ['MIDI FX', AudioLines],
        ['Mixer', SlidersVertical],
        ['EQ', ChartNoAxesCombined],
        ['Effects', Activity],
      ]
  const extra = tabs.filter(([name]) => name in moreEditors)
  const panel: Panel = tabs.some(([k]) => k === s.panel) ? s.panel : tabs[0][0]
  const size = s.height
  return (
    <div
      className={'dock ' + (s.folded ? 'folded' : '')}
      style={css({ '--color': s.track.color, ...(size ? { height: size + 'px' } : {}) })}
    >
      <div
        className="resizer"
        role="separator"
        tabIndex={0}
        aria-label="Editor height"
        aria-orientation="horizontal"
        aria-valuemin={205}
        aria-valuemax={Math.round(window.innerHeight * 0.68)}
        aria-valuenow={Math.round(size || 300)}
        onKeyDown={(e) => {
          const step = (e.shiftKey ? 60 : 20) * (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0)
          if (!step || e.altKey || e.ctrlKey || e.metaKey) return
          e.preventDefault()
          s.setHeight(clamp(height() + step, 205, window.innerHeight * 0.68))
        }}
        onPointerDown={(e) => {
          const h = height()
          drag(e, (_, dy) => s.setHeight(clamp(h - dy, 205, window.innerHeight * 0.68)))
        }}
        onDoubleClick={() => s.setHeight(0)}
      />
      <div className="tabs">
        <select
          className="compact-panel"
          aria-label="Editor panel"
          value={s.folded ? '' : panel}
          onChange={(e) => s.openPanel(e.target.value as Panel)}
        >
          <option disabled value="">
            Open editor…
          </option>
          {tabs.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {tabs.map(([name, Icon]) =>
          // An editor from the menu gets a tab while it is open.
          name in moreEditors && panel !== name ? null : (
            <Btn
              key={name}
              icon={Icon}
              label={name}
              active={!s.folded && panel === name}
              onClick={() => s.openPanel(name)}
              size={16}
            >
              {name}
            </Btn>
          ),
        )}
        <Menu
          cls="btn more-editors"
          label="More editors"
          button={
            <>
              More
              <ChevronDown size={13} />
            </>
          }
        >
          {extra.map(([name, Icon]) => (
            <button
              key={name}
              aria-label={name}
              className={panel === name ? 'picked' : ''}
              onClick={() => s.openPanel(name)}
            >
              <Icon />
              {name}
              <small>{moreEditors[name]}</small>
            </button>
          ))}
        </Menu>
        <div className="grow" />
        <Btn
          icon={KeyboardMusic}
          cls="midi"
          label="Connect MIDI"
          size={16}
          onClick={() => s.show('midi')}
          active={!!s.midi?.length}
        >
          MIDI
        </Btn>
        <i />
        <Btn
          label="Expand editor"
          cls="expand"
          icon={s.height > window.innerHeight * 0.45 ? Minimize2 : Maximize2}
          size={15}
          onClick={() => {
            s.setFolded(false)
            s.setHeight(s.height > window.innerHeight * 0.45 ? 0 : window.innerHeight * 0.59)
          }}
        />
        <Btn
          label={s.folded ? 'Open editor' : 'Collapse editor'}
          icon={s.folded ? ChevronUp : ChevronDown}
          onClick={() => s.setFolded(!s.folded)}
        />
      </div>
      <Suspense fallback={<div className="empty">Opening editor…</div>}>
        {!s.folded &&
          (panel === 'Player' ? (
            <PlayerPanel key={s.track.id + s.clip?.id} s={s} />
          ) : panel === 'Score' ? (
            <Score s={s} />
          ) : panel === 'Pads' ? (
            <DrumMachine key={s.track.id} s={s} />
          ) : panel === 'Flex' ? (
            <Flex s={s} />
          ) : panel === 'MIDI FX' ? (
            <MidiTools s={s} />
          ) : panel === 'Takes' ? (
            <Takes s={s} />
          ) : panel === 'Pitch' ? (
            <TunePanel s={s} />
          ) : panel === 'Sampler' ? (
            <>
              <Sampler s={s} />
              <Keyboard s={s} />
            </>
          ) : panel === 'Instrument' ? (
            <Synth s={s} />
          ) : panel === 'Piano Roll' ? (
            <PianoRoll s={s} />
          ) : panel === 'Mixer' ? (
            <Console s={s} />
          ) : panel === 'EQ' ? (
            <Equalizer s={s} />
          ) : panel === 'Effects' ? (
            <Effects s={s} />
          ) : (
            <AudioEditor s={s} />
          ))}
      </Suspense>
    </div>
  )
}
