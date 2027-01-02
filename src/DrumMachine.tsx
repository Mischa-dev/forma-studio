import { Fragment, useEffect, useRef, useState, type DragEvent } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  FolderOpen,
  Dices,
  FlipHorizontal,
  RotateCcw,
  AudioWaveform,
  Drum,
  FileAudio,
  Library,
  Grid2x2,
  SlidersHorizontal,
  Play,
  Keyboard,
} from 'lucide-react'
import { type S, css, Btn, Menu } from './ui'
import { clamp, noteName, type DrumPad, type Track, type SampleSource } from './model'
import { validateProject, LOCAL_LIMIT } from './validate'
import { drums, kitRow } from './rhythm'
import { drumKey, drumLayouts, drumLayoutNames } from './keymap'
import {
  primary,
  secondary,
  categories,
  kitGroups,
  kitProject,
  importedKit,
  padSample,
  buildKit,
  droppedSample,
} from './kits'
import { readPad, patchPad, defaultPad } from './drumVoice'
import { getSounds, type Sound } from './soundSources'
import { draggedEntry, setDrag } from './soundDrag'
import { download, drag } from './utils'
import './pads.css'

function ink(pitch: number) {
  const k = categories[pitch]
  return k === 'Kick'
    ? '#ff926d'
    : k === 'Snare' || k === 'Clap'
      ? '#bb9bfb'
      : k === 'Hi-hat'
        ? '#69dcb9'
        : k === 'Cymbal'
          ? '#f2c575'
          : k === 'Tom'
            ? '#69c6ee'
            : '#f193bc'
}

function Signal({ sample }: { sample: SampleSource }) {
  const values = sample.peaks
  const count = Math.min(384, values.length)
  const d = Array.from({ length: count }, (_, i) => {
    let top = 0
    for (
      let j = Math.floor((i * values.length) / count);
      j < ((i + 1) * values.length) / count && j < values.length;
      j++
    )
      top = Math.max(top, values[j])
    return 'M' + (i + 0.5) + ' ' + (1 - top).toFixed(3) + 'v' + (2 * top).toFixed(3)
  }).join('')
  return (
    <svg viewBox={'0 0 ' + count + ' 2'} preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.05} />
    </svg>
  )
}

type Modify = (fields: Partial<DrumPad>, field?: string) => void
function Zone({ pad, update }: { pad: DrumPad; update: Modify }) {
  const sample = pad.sample
  if (!sample)
    return (
      <div className="dm-empty">
        <AudioWaveform size={23} />
        <span>
          <b>Drum synth</b>
          <small>Drop a sample here or on any pad</small>
        </span>
      </div>
    )
  const minWidth = Math.min(0.02, 0.004 / sample.length)
  function cut(key: 'from' | 'to', value: number) {
    const v =
      key === 'from'
        ? clamp(value, 0, Math.max(0, pad.to - minWidth))
        : clamp(value, Math.min(1, pad.from + minWidth), 1)
    update({ [key]: v }, key)
  }
  return (
    <div className="dm-wave">
      <Signal sample={sample} />
      <i style={{ width: 100 * pad.from + '%' }} />
      <i style={{ right: 0, width: 100 * (1 - pad.to) + '%' }} />
      {(['from', 'to'] as const).map((key) => (
        <button
          key={key}
          aria-label={key === 'from' ? 'Sample start' : 'Sample end'}
          role="slider"
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={pad[key]}
          aria-valuetext={Math.round(pad[key] * sample.length * 1000) + ' ms'}
          className={'dm-edge dm-' + key}
          style={{ left: 100 * pad[key] + '%' }}
          onDoubleClick={() => update({ [key]: key === 'from' ? 0 : 1 })}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
            e.preventDefault()
            cut(
              key,
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? 1
                  : pad[key] + (e.shiftKey ? 0.01 : 0.001) * (e.key === 'ArrowLeft' ? -1 : 1),
            )
          }}
          onPointerDown={(e) => {
            const width = e.currentTarget.parentElement!.clientWidth
            drag(e, (x) => cut(key, pad[key] + x / width))
          }}
        >
          <b />
        </button>
      ))}
      <small>{Math.round(((pad.to - pad.from) * sample.length * 1000) / 2 ** (pad.tune / 12))} ms</small>
    </div>
  )
}
function Fader({
  label,
  field,
  pad,
  update,
  min = 0,
  max = 1,
  unit,
  step = 0.01,
}: {
  label: string
  pad: DrumPad
  field: 'level' | 'pan' | 'tune' | 'decay'
  min?: number
  max?: number
  unit: string
  step?: number
  update: Modify
}) {
  const v = pad[field]
  const shown =
    field === 'decay' && v === 1
      ? 'Full'
      : field === 'pan'
        ? (v < 0 ? 'L ' : v > 0 ? 'R ' : '') + Math.round(Math.abs(v) * 100)
        : field === 'tune'
          ? (v > 0 ? '+' : '') + v + unit
          : Math.round(v * 100) + unit
  return (
    <label className="dm-param" title={label + ' · Double-click to reset'}>
      {label}
      <input
        type="range"
        aria-label={'Pad ' + label.toLowerCase()}
        min={min}
        max={max}
        step={step}
        value={v}
        style={css({ '--value': (100 * (v - min)) / (max - min) + '%' })}
        onDoubleClick={() => update({ [field]: defaultPad(+pad.id)[field] })}
        onChange={(e) => update({ [field]: +e.target.value }, field)}
      />
      <output>{shown}</output>
    </label>
  )
}

import { matchesPad } from './percussion'
export default function DrumMachine({ s }: S) {
  const { track: t } = s
  const [row, setRow] = useState(36)
  const [second, setSecond] = useState(false)
  const [hover, highlight] = useState(0)
  const [working, wait] = useState('')
  const [bank, sounds] = useState<Sound[]>([])
  const [vel, setVel] = useState(105)
  const file = useRef<HTMLInputElement>(null)
  const kitFile = useRef<HTMLInputElement>(null)
  const serial = useRef(0)
  const pad = readPad(t, row)
  useEffect(() => {
    const ref = serial
    void getSounds()
      .then((list) => sounds(list.filter((q) => q.kind === 'sample')))
      .catch(() => {})
    return () => {
      ref.current++
    }
  }, [])
  const active = second ? secondary : primary
  function update(fields: Partial<DrumPad>, field?: string) {
    const track = s.current.current.tracks.find((a) => a.id === t.id)
    if (track)
      s.modTrack(track, patchPad(track, row, fields), field ? t.id + ':pad:' + row + ':' + field : undefined)
  }
  function select(n: number) {
    setRow(n)
    setSecond(secondary.includes(n))
  }
  function hear(n: number, v = vel / 127) {
    s.note(n, v)
    s.note(n, 0)
  }
  async function load(
    label: string,
    run: () => Promise<Pick<Track, 'pads' | 'kitName'> | SampleSource>,
    target?: number,
  ) {
    const turn = ++serial.current
    wait(label)
    try {
      const next = await run()
      if (turn !== serial.current) return
      const project = s.current.current
      const track = project.tracks.find((p) => p.id === t.id)
      if (!track || track.instrument !== 'drums') return
      if (target ? readPad(track, target).sample !== readPad(t, target).sample : track.pads !== t.pads)
        throw Error('These pads changed while loading. Please retry.')
      const patch: Partial<Track> =
        'audio' in next
          ? patchPad(track, target!, { sample: next, from: 0, to: 1, reverse: false, mute: false })
          : next
      const tracks = project.tracks.map((p) => (p === track ? { ...p, ...patch } : p))
      validateProject({ ...project, tracks }, s.room ? undefined : LOCAL_LIMIT, project)
      s.modTrack(track, patch)
      if (target) select(target)
      else s.tell((patch.kitName || 'Synth kit') + ' loaded.')
    } catch (e) {
      if (turn === serial.current) s.tell((e as Error).message)
    } finally {
      if (turn === serial.current) wait('')
    }
  }
  function assign(target: number, get: () => Promise<SampleSource>) {
    void load(drums[target], get, target)
  }
  function drop(e: DragEvent, target: number) {
    e.preventDefault()
    e.stopPropagation()
    highlight(0)
    const entry = draggedEntry(),
      audio = e.dataTransfer.files[0]
    if (entry) {
      setDrag()
      assign(target, () => droppedSample(entry))
    } else if (audio) assign(target, () => padSample(audio))
  }
  function over(e: DragEvent, target: number) {
    if (!draggedEntry() && !e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    highlight(target)
  }
  const pool = bank.filter((s) => s.category === categories[row] && matchesPad(row, s.name))
  function cycle(direction: number) {
    if (!pool.length) return
    const index = pool.findIndex((s) => s.name === pad.sample?.name)
    const next =
      direction === 0
        ? Math.floor(Math.random() * pool.length)
        : index < 0
          ? 0
          : (index + direction + pool.length) % pool.length
    assign(row, () => padSample(pool[next]))
  }
  const loaded = t.pads?.filter((p) => p.sample).length || 0
  const name = t.kitName || (!loaded ? 'Synth kit' : 'Custom kit')
  return (
    <div className="dm-root" style={css({ '--pad': ink(row) })}>
      <div className="dm-unit">
        <div className="dm-head">
          <Menu
            cls="dm-bank"
            label="Load drum kit"
            button={
              <>
                <Drum size={15} />
                <span>{working ? 'Loading ' + working + '…' : name}</span>
                <ChevronDown size={13} />
              </>
            }
          >
            {kitGroups.map((g) => (
              <Fragment key={g.title}>
                <small className="dm-group">{g.title}</small>
                {g.kits.map((p) => (
                  <button
                    key={p}
                    className={name === p ? 'picked' : ''}
                    onClick={() => void load(p, () => buildKit(p))}
                  >
                    {p}
                  </button>
                ))}
              </Fragment>
            ))}
            <hr />
            <button onClick={() => kitFile.current?.click()}>
              <FolderOpen />
              Load from project
            </button>
            <button
              onClick={() => {
                try {
                  download(kitProject(t), name + ' kit.forma')
                } catch (e) {
                  s.tell((e as Error).message)
                }
              }}
            >
              <Download />
              Save kit only
            </button>
          </Menu>
          <input
            ref={kitFile}
            type="file"
            hidden
            accept=".forma,.json"
            aria-label="Load kit file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void load('kit', () => importedKit(f))
            }}
          />
          <label title="Tap velocity">
            Vel
            <input
              type="range"
              min={1}
              max={127}
              value={vel}
              style={css({ '--value': (vel * 100) / 127 + '%' })}
              onChange={(e) => setVel(+e.target.value)}
              aria-label="Pad velocity"
            />
            {vel}
          </label>
          <Btn
            cls="dm-compact"
            label="Edit selected pad"
            icon={SlidersHorizontal}
            size={13}
            onClick={() => {
              const el = document.querySelector<HTMLElement>('.dm-root')
              if (el) el.scrollTop = el.scrollHeight
            }}
          />
          <Menu cls="dm-keys" label="Drum pad keys" align="right" button={<Keyboard size={14} />}>
            <small className="dm-group">Play pads with</small>
            {drumLayouts.map((k) => (
              <button
                key={k}
                className={s.prefs.typing && s.prefs.drumKeys === k ? 'picked' : ''}
                onClick={() => s.updatePrefs({ ...s.prefs, typing: true, drumKeys: k })}
              >
                {drumLayoutNames[k]}
              </button>
            ))}
            <button
              className={s.prefs.typing ? '' : 'picked'}
              onClick={() => s.updatePrefs({ ...s.prefs, typing: false })}
            >
              Off · keys run commands
            </button>
          </Menu>
          <div className="dm-page">
            {['A', 'B'].map((x, i) => (
              <button
                key={x}
                aria-label={'Pad bank ' + x}
                aria-pressed={!!i === second}
                onClick={() => select(i ? secondary[0] : 36)}
              >
                {x}
              </button>
            ))}
          </div>
        </div>
        <div className="dm-grid" data-fewer={second}>
          {active.map((n) => {
            const voice = readPad(t, n)
            const key = s.prefs.typing ? drumKey(s.prefs.drumKeys, n) : undefined
            const silent = voice.mute || (!voice.solo && t.pads?.some((a) => a.solo))
            const held = s.held.some((p) => kitRow(p) === n)
            return (
              <button
                className="dm-pad"
                key={n}
                style={css({ '--ink': ink(n) })}
                data-drop={hover === n}
                data-silent={silent}
                data-held={held}
                aria-pressed={row === n}
                title={
                  (voice.sample?.name || drums[n]) + ' · ' + noteName(n) + ' · Shift-click to select silently'
                }
                aria-label={'Play pad ' + drums[n]}
                onPointerDown={(e) => {
                  if (e.button) return
                  select(n)
                  if (e.shiftKey) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  s.note(
                    n,
                    e.pointerType === 'pen' && e.pressure > 0 ? clamp(e.pressure, 0.08, 1) : vel / 127,
                  )
                }}
                onLostPointerCapture={() => s.note(n, 0)}
                onPointerCancel={() => s.note(n, 0)}
                onClick={(e) => {
                  if (!e.detail) {
                    select(n)
                    hear(n)
                  }
                }}
                onDragOver={(e) => over(e, n)}
                onDragLeave={() => highlight(0)}
                onDrop={(e) => drop(e, n)}
              >
                <span>
                  <i />
                  {voice.sample &&
                  (!matchesPad(n, voice.sample.name) ||
                    ['Found objects', 'Neon glitch', 'World Percussion'].includes(name))
                    ? voice.sample.name.split(' · ').at(-1)
                    : drums[n]}
                  {voice.solo && <b>S</b>}
                  {voice.mute && <b>M</b>}
                </span>
                <small>
                  {key && <kbd>{key}</kbd>}
                  <span>{voice.sample?.name.split(' · ').at(-1) || noteName(n)}</span>
                </small>
              </button>
            )
          })}
        </div>
      </div>
      <div
        className="dm-editor"
        data-drop={hover === row}
        onDragOver={(e) => over(e, row)}
        onDragLeave={() => highlight(0)}
        onDrop={(e) => drop(e, row)}
      >
        <div className="dm-actions">
          <Btn
            cls="dm-compact"
            label="Back to drum pads"
            icon={Grid2x2}
            size={13}
            onClick={() => {
              const el = document.querySelector<HTMLElement>('.dm-root')
              if (el) el.scrollTop = 0
            }}
          />
          <button className="dm-preview" aria-label="Audition selected pad" onClick={() => hear(row)}>
            <Play size={12} fill="currentColor" />
            {drums[row]}
          </button>
          <small>{noteName(row)}</small>
          <button
            className="dm-m"
            aria-label="Mute pad"
            aria-pressed={pad.mute}
            onClick={() => update({ mute: !pad.mute })}
          >
            M
          </button>
          <button
            className="dm-s"
            aria-label="Solo pad"
            aria-pressed={pad.solo}
            onClick={() => update({ solo: !pad.solo })}
          >
            S
          </button>
          <div className="dm-grow" />
          <label title="Playing another pad in the same choke group cuts this one off">
            Choke{' '}
            <select
              aria-label="Pad choke group"
              value={pad.choke}
              onChange={(e) => update({ choke: +e.target.value })}
            >
              {Array.from({ length: 9 }, (_, i) => (
                <option key={i} value={i}>
                  {i || 'Off'}
                </option>
              ))}
            </select>
          </label>
          <Btn
            icon={RotateCcw}
            label="Reset pad to synth"
            size={13}
            onClick={() => update({ ...defaultPad(row), sample: undefined })}
          />
        </div>
        <div className="dm-source">
          <Menu
            cls="dm-sample"
            label="Choose pad sample"
            button={
              <>
                <FileAudio size={14} />
                <span>{pad.sample?.name || 'Choose ' + categories[row].toLowerCase()}</span>
                <ChevronDown size={13} />
              </>
            }
          >
            <button onClick={() => file.current?.click()}>
              <Upload />
              Upload audio
            </button>
            <button onClick={() => s.openSounds('Samples', categories[row])}>
              <Library />
              Open Sounds
            </button>
            {pool.length > 0 && <hr />}
            {pool.map((q) => (
              <button
                key={q.id}
                onClick={() => assign(row, () => padSample(q))}
                className={pad.sample?.name === q.name ? 'picked' : ''}
              >
                {q.name}
              </button>
            ))}
          </Menu>
          <Btn
            icon={ChevronLeft}
            size={13}
            label="Previous pad sample"
            disabled={!pool.length}
            onClick={() => cycle(-1)}
          />
          <Btn
            icon={ChevronRight}
            size={13}
            label="Next pad sample"
            disabled={!pool.length}
            onClick={() => cycle(1)}
          />
          <Btn
            icon={Dices}
            size={14}
            label="Random pad sample"
            disabled={pool.length < 2}
            onClick={() => cycle(0)}
          />
          <Btn size={14} label="Load audio on pad" icon={Upload} onClick={() => file.current?.click()} />
          <input
            type="file"
            hidden
            accept="audio/*"
            ref={file}
            aria-label="Pad audio file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) assign(row, () => padSample(f))
            }}
          />
          <Btn
            icon={FlipHorizontal}
            size={14}
            label="Reverse pad"
            active={pad.reverse}
            disabled={!pad.sample}
            onClick={() => update({ reverse: !pad.reverse })}
          />
        </div>
        <Zone pad={pad} update={update} />
        <div className="dm-controls">
          <Fader field="level" pad={pad} update={update} label="Level" max={2} unit="%" />
          <Fader
            field="tune"
            pad={pad}
            update={update}
            label="Tune"
            min={-24}
            max={24}
            step={0.1}
            unit=" st"
          />
          <Fader field="pan" pad={pad} update={update} label="Pan" min={-1} unit="" />
          <Fader field="decay" pad={pad} update={update} label="Decay" min={0} unit="%" />
        </div>
        <div className="dm-foot">
          <span title={pad.sample?.origin}>
            {pad.sample?.origin?.split(' · ').slice(0, 3).join(' · ') ||
              'Tap a pad to play  ·  Shift-click to select'}
          </span>
          <button
            onClick={() => {
              // A new track has nothing to edit yet, so make room for a beat first.
              if (s.track.clips.length) s.openPanel('Piano Roll')
              else s.addClip(s.track, 0)
            }}
          >
            <Grid2x2 size={13} />
            Edit beat
          </button>
        </div>
      </div>
    </div>
  )
}
