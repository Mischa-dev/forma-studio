import { useEffect, useState, useRef } from 'react'
import {
  Play,
  Square,
  Repeat,
  Undo2,
  Redo2,
  LoaderCircle,
  Trash2,
  Power,
  ArrowDown,
  ArrowUp,
  SlidersHorizontal,
  Plus,
  Download,
  Sparkles,
  Check,
} from 'lucide-react'
import { clamp, errorText } from '../suite/model'
import { Modal, Help, Select, Tabs, IconButton, Slider, Num, cx } from '../suite/widgets'
import { download, safeFilename } from '../suite/media'
import { masterWav } from '../mastering'
import {
  type Repair,
  type Region,
  type Process,
  type Channel,
  channels,
  repairs,
  processes,
  keyOf,
  isBand,
} from './model'
import { controls, labels, processPreset, hz, short } from './tools'
import { Listen, type Compare } from './listen'
import Graph from './Graph'
import { repaired } from './cache'
import '../suite/workspace.css'
import './lab.css'

export type EditSource = {
  name: string
  start: number
  length: number
  steps?: Repair[]
  open: () => Promise<AudioBuffer>
}
export type Props = {
  source: EditSource
  apply: (list: Repair[]) => void
  close: () => void
  app: 'Music' | 'Video'
}
type EditorProps = Props & { raw: AudioBuffer }
const modes = ['Time', 'Box', 'Band'] as const
const listenTo = ['Original', 'Repaired', 'Difference'] as const
const channelLabel = (mode: Channel) =>
  ({ Stereo: 'Stereo', Left: 'Left', Right: 'Right', Mid: 'Mid · Center', Side: 'Side · Width' })[mode]
function Editor({ source, raw, apply, close }: EditorProps) {
  const start = source.start,
    finish = Math.min(raw.duration, start + source.length)
  const top = raw.sampleRate / 2
  const all: Region = { from: start, to: finish, low: 0, high: top }
  const [steps, update] = useState<Repair[]>(source.steps || [])
  const [select, aim] = useState<Region>(all)
  const [mode, tool] = useState<(typeof modes)[number]>('Box')
  const [channel, monitor] = useState<Channel>('Stereo')
  const [kind, choose] = useState<Process>('Gain')
  const [profile, sample] = useState<[number, number]>()
  const [id, edit] = useState('')
  const selected = steps.find((s) => s.id === id)
  const current = steps.findIndex((s) => s.id === id)
  const [audio, load] = useState(() => ({ key: '', buffer: raw }))
  const [position, setProgress] = useState(0)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [view, compare] = useState<Compare>('Repaired')
  const [span, time] = useState<'Region' | 'Selection'>('Selection')
  const [loop, repeat] = useState(true)
  const [playing, run] = useState(false)
  const [size, resolution] = useState('4096')
  const [contrast, range] = useState(90)
  const [settings, display] = useState(false)
  const [player] = useState(() => new Listen())
  const [past, back] = useState<Repair[][]>([]),
    [future, next] = useState<Repair[][]>([])
  const memory = useRef({ time: 0, key: '' })
  const key = keyOf(steps)
  const active = key === audio.key
  const wet = active ? audio.buffer : raw
  const changed = JSON.stringify(steps) !== JSON.stringify(source.steps || [])
  function stop() {
    player.stop()
    run(false)
  }
  useEffect(() => () => player.stop(), [player])
  useEffect(() => {
    stop()
    if (active) return
    const ctrl = new AbortController()
    warn('')
    setProgress(0)
    const id = setTimeout(() => {
      void repaired(raw, steps, { signal: ctrl.signal, onProgress: setProgress })
        .then((buffer) => {
          if (!ctrl.signal.aborted) load({ buffer, key })
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) warn(errorText(e))
        })
    }, 125)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [key])
  function commit(rows: Repair[], group = '') {
    const now = performance.now()
    if (!group || group !== memory.current.key || now - memory.current.time > 700)
      back((p) => [...p.slice(-48), steps])
    memory.current = { key: group, time: now }
    next([])
    update(rows)
  }
  function focus(i?: Repair) {
    if (!i) {
      edit('')
      return
    }
    edit(i.id)
    choose(i.kind)
    monitor(i.channel)
    sample(i.profile)
    aim({
      from: clamp(i.from, start, finish - 0.001),
      to: clamp(i.to, start + 0.001, finish),
      low: Math.min(i.low, top - 1),
      high: Math.min(i.high, top),
    })
    tool(isBand(i.kind) ? 'Box' : 'Time')
  }
  function undo() {
    if (!past.length) return
    const prev = past.at(-1)!
    next([steps, ...future])
    back(past.slice(0, -1))
    update(prev)
    focus(prev.find((s) => s.id === id))
    memory.current.key = ''
  }
  function redo() {
    if (!future.length) return
    const row = future[0]
    back([...past, steps])
    next(future.slice(1))
    update(row)
    focus(row.find((s) => s.id === id))
    memory.current.key = ''
  }
  function patch(r: Repair, props: Partial<Repair>, group = '') {
    commit(
      steps.map((i) => (i.id === r.id ? { ...i, ...props } : i)),
      group && r.id + '-' + group,
    )
  }
  function change(selection: Region) {
    if (playing) stop()
    aim(selection)
    if (selected) patch(selected, selection, 'span')
  }
  function chooseKind(k: Process) {
    edit('')
    choose(k)
    const { low, high } = processPreset(k, select, channel, top, profile)
    aim({ ...select, low, high })
    if (!isBand(k)) tool('Time')
    else if (mode === 'Time') tool('Box')
  }
  function add(p: Process = kind) {
    if (steps.length >= 32) return warn('A clip can hold up to 32 repairs.')
    const entry = processPreset(p, select, channel, top, profile)
    if (p === 'De-ess' && kind === p) {
      entry.low = select.low
      entry.high = select.high
    }
    commit([...steps, entry])
    focus(entry)
  }
  function shift(k: number, by: number) {
    const copy = steps.slice()
    copy.splice(k + by, 0, copy.splice(k, 1)[0])
    commit(copy)
  }
  function learn() {
    const print: [number, number] = [select.from, select.to]
    sample(print)
    aim(all)
    choose('Denoise')
    if (selected?.kind === 'Denoise') patch(selected, { profile: print, ...all })
    else edit('')
  }
  const where = span === 'Selection' ? select : all
  async function toggle() {
    if (playing) {
      stop()
      return
    }
    if (!active && view !== 'Original') return
    try {
      warn('')
      run(true)
      await player.start(raw, wet, where.from, where.to, loop, view, () => run(false))
    } catch (e) {
      stop()
      warn(errorText(e))
    }
  }
  function listen(mode: Compare) {
    compare(mode)
    player.compare(mode)
  }
  function save() {
    try {
      stop()
      apply(repairs.parse(steps))
      close()
    } catch (e) {
      warn(errorText(e))
    }
  }
  async function wav() {
    stop()
    wait(true)
    try {
      const a = Math.round(where.from * raw.sampleRate),
        b = Math.round(where.to * raw.sampleRate)
      if (b <= a) throw Error('Select at least one sample to export.')
      const content = {
        length: b - a,
        numberOfChannels: wet.numberOfChannels,
        sampleRate: wet.sampleRate,
        getChannelData: (ch: number) => wet.getChannelData(ch).subarray(a, b),
      }
      const file = await masterWav(content, { bits: 24 })
      download(file, safeFilename(source.name) + ' · Repaired.wav')
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (e.key === ' ') {
        e.preventDefault()
        void toggle()
      }
      if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const config = controls[kind]
  const canBand = isBand(kind)
  const difference = view === 'Difference'
  const region = short(select.to - select.from)
  const info = (r: Region) => short(r.from) + ' – ' + short(r.to)
  return (
    <div className="rp-layout">
      <div className="rp-main">
        <div className="rp-tools s-strip">
          <strong title={source.name}>{source.name}</strong>
          <IconButton label="Undo repair" icon={Undo2} disabled={!past.length} run={undo} />
          <IconButton label="Redo repair" icon={Redo2} disabled={!future.length} run={redo} />
          <div className="grow" />
          {canBand && <Tabs label="Selection mode" options={modes} value={mode} set={tool} />}
          <IconButton
            label="Spectrogram settings"
            icon={SlidersHorizontal}
            active={settings}
            run={() => display(!settings)}
          />
        </div>
        {settings && (
          <div className="rp-settings">
            <Select
              label="FFT size"
              values={['1024', '2048', '4096', '8192']}
              value={size}
              set={resolution}
            />
            <Slider label="Range" min={36} max={108} unit="dB" value={contrast} set={range} reset={90} />
          </div>
        )}
        <Graph
          buffer={view === 'Original' ? raw : wet}
          channel={channel}
          range={all}
          selection={select}
          change={change}
          mode={mode}
          band={canBand}
          size={Number(size)}
          contrast={contrast}
          playing={playing ? player : undefined}
          warn={warn}
          profile={kind === 'Denoise' ? profile : undefined}
        />
        <div className="rp-coordinates">
          <Num
            label="From"
            value={select.from}
            min={start}
            max={select.to - 0.001}
            step={0.001}
            unit="s"
            set={(from) => change({ ...select, from })}
          />
          <Num
            label="To"
            value={select.to}
            min={select.from + 0.001}
            max={finish}
            step={0.001}
            unit="s"
            set={(to) => change({ ...select, to })}
          />
          {canBand && (
            <>
              <Num
                label="Low"
                value={select.low}
                step={10}
                min={0}
                max={select.high - 1}
                unit="Hz"
                set={(low) => change({ ...select, low })}
              />
              <Num
                label="High"
                value={select.high}
                step={10}
                min={select.low + 1}
                max={top}
                unit="Hz"
                set={(high) => change({ ...select, high })}
              />
            </>
          )}
          <button className="s-chip" type="button" onClick={() => change(all)}>
            Select all
          </button>
        </div>
        <div className="rp-transport">
          <div className="s-strip">
            <IconButton
              label={playing ? 'Stop repair preview' : 'Play repair preview'}
              icon={playing ? Square : Play}
              cls="rp-play"
              disabled={(!active && view !== 'Original') || busy}
              run={() => void toggle()}
            />
            <IconButton
              label="Loop preview"
              icon={Repeat}
              active={loop}
              run={() => {
                stop()
                repeat(!loop)
              }}
            />
            <Select
              label="Listen to"
              hide
              values={['Selection', 'Region']}
              value={span}
              set={(v) => {
                stop()
                time(v)
              }}
            />
          </div>
          <Tabs value={view} set={listen} label="Compare audio" options={listenTo} />
        </div>
        <div className="rp-hint">
          <span>
            {difference
              ? 'Hear only the removed signal. The graph shows the repaired audio.'
              : 'Drag to select · Alt-drag to move · Shift-drag to pan'}
          </span>
          <span>
            {raw.sampleRate / 1000} kHz · {raw.numberOfChannels === 1 ? 'Mono' : 'Stereo'} · {region}
          </span>
        </div>
      </div>
      <div className="rp-side">
        <div className="rp-options">
          <div className="rp-new">
            <Select
              label="Repair tool"
              value={kind}
              values={processes}
              format={(k) => labels[k]}
              hide
              set={chooseKind}
            />
            <button type="button" className="s-action" disabled={steps.length >= 32} onClick={() => add()}>
              <Plus size={15} />
              Add repair
            </button>
          </div>
          <Help>{config.note}</Help>
          {raw.numberOfChannels > 1 && (
            <Select
              label="Process"
              value={channel}
              values={channels}
              format={channelLabel}
              set={(channel) => {
                monitor(channel)
                if (selected) patch(selected, { channel })
              }}
            />
          )}
          {kind === 'Denoise' && (
            <div className="rp-profile">
              <div className="s-strip">
                <span className="grow">Noise print</span>
                <small>
                  {profile ? info({ from: profile[0], to: profile[1], low: 0, high: top }) : 'Auto'}
                </small>
              </div>
              <div className="s-strip">
                <button
                  className="s-chip grow"
                  type="button"
                  disabled={select.to - select.from < 0.035}
                  onClick={learn}
                >
                  Learn selection
                </button>
                {profile && (
                  <button
                    type="button"
                    className="s-chip"
                    onClick={() => {
                      sample(undefined)
                      if (selected) patch(selected, { profile: undefined })
                    }}
                  >
                    Auto
                  </button>
                )}
              </div>
            </div>
          )}
          {selected ? (
            <div className="rp-values">
              <div className="s-strip">
                <b className="grow">Editing repair {current + 1}</b>
                <button
                  className="s-chip"
                  onClick={() => {
                    focus()
                    aim(all)
                  }}
                >
                  Finish edit
                </button>
              </div>
              {(['amount', 'sensitivity'] as const).map((k) => {
                const v = config[k]
                if (!v) return null
                const [label, min, max, reset, unit] = v
                return (
                  <Slider
                    key={k}
                    label={label}
                    value={selected[k]}
                    min={min}
                    max={max}
                    step={unit === '×' ? 0.1 : unit === 'dB' ? 0.5 : 1}
                    unit={unit}
                    set={(n) => patch(selected, { [k]: n }, k)}
                    reset={reset}
                  />
                )
              })}
              <Slider
                label="Edge fade"
                min={0}
                max={200}
                unit="ms"
                value={selected.edge}
                set={(n) => patch(selected, { edge: n }, 'edge')}
                reset={8}
              />
            </div>
          ) : (
            <div className="rp-suggestions">
              <button type="button" onClick={() => add('Denoise')}>
                <Sparkles size={13} />
                Noise reduction
              </button>
              <button type="button" onClick={() => add('De-click')}>
                De-click
              </button>
              <button type="button" onClick={() => add('De-hum')}>
                De-hum
              </button>
              <button type="button" onClick={() => add('Normalize')}>
                Normalize
              </button>
            </div>
          )}
          <div className="rp-inserts">
            <div className="s-strip">
              <b className="grow">Repair stack</b>
              <small>{steps.length} / 32</small>
            </div>
            {!steps.length && (
              <Help>Select a time or frequency range, then add a repair. Adjustments stay editable.</Help>
            )}
            {steps.map((r, k) => (
              <div
                title={
                  labels[r.kind] +
                  ' · ' +
                  info(r) +
                  ' · ' +
                  hz(r.low) +
                  '–' +
                  hz(r.high) +
                  ' Hz · ' +
                  channelLabel(r.channel)
                }
                className={cx('rp-entry', r.id === id && 'active', r.disabled && 'off')}
                key={r.id}
              >
                <IconButton
                  icon={Power}
                  size={14}
                  label={(r.disabled ? 'Enable' : 'Bypass') + ' repair ' + (k + 1)}
                  run={() => patch(r, { disabled: !r.disabled })}
                />
                <button
                  className="grow"
                  type="button"
                  aria-label={'Edit ' + labels[r.kind] + ' ' + (k + 1)}
                  onClick={() => focus(r)}
                >
                  <strong>{labels[r.kind]}</strong>
                  <small>
                    {short(r.from)} – {short(r.to)}
                    {r.low || r.high < top ? ' · ' + hz(r.low) + '–' + hz(r.high) + ' Hz' : ''}
                  </small>
                </button>
                <IconButton
                  icon={ArrowUp}
                  size={13}
                  label={'Earlier repair ' + (k + 1)}
                  disabled={!k}
                  run={() => shift(k, -1)}
                />
                <IconButton
                  icon={ArrowDown}
                  size={13}
                  label={'Later repair ' + (k + 1)}
                  disabled={k === steps.length - 1}
                  run={() => shift(k, 1)}
                />
                <IconButton
                  icon={Trash2}
                  size={13}
                  label={'Remove repair ' + (k + 1)}
                  run={() => {
                    if (r.id === id) focus()
                    commit(steps.filter((v) => v !== r))
                  }}
                />
              </div>
            ))}
          </div>
        </div>
        {error && (
          <span className="rp-alert" role="alert">
            {error}
          </span>
        )}
        <div className="rp-bottom">
          <div className="s-strip">
            <span className="grow">
              {busy
                ? 'Exporting…'
                : active
                  ? 'Source time · Before track effects'
                  : error
                    ? 'Check repair settings'
                    : 'Processing · ' + Math.round(position * 100) + '%'}
            </span>
            <button
              className="s-chip"
              type="button"
              disabled={busy || !active}
              onClick={() => void wav()}
              title="Export 24-bit audio from the repaired selection"
            >
              <Download size={13} /> WAV
            </button>
          </div>
          <div className="s-strip">
            <button className="s-secondary" type="button" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="s-action grow"
              onClick={save}
              disabled={!changed || busy || !active}
            >
              {active ? <Check size={15} /> : <LoaderCircle size={15} />}Apply to clip
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
export default function Lab(props: Props) {
  const [source] = useState(props.source)
  const [data, set] = useState<AudioBuffer>()
  const [error, warn] = useState('')
  useEffect(() => {
    let canceled = false
    source
      .open()
      .then((buffer) => {
        if (buffer.duration > 600 || buffer.numberOfChannels > 2)
          throw Error('Choose a mono or stereo source of up to 10 minutes.')
        if (buffer.duration - source.start < 0.002 || source.length < 0.002)
          throw Error('The selected region contains no audio.')
        if (!canceled) set(buffer)
      })
      .catch((e) => {
        if (!canceled) warn(errorText(e))
      })
    return () => {
      canceled = true
    }
  }, [source])
  return (
    <Modal
      cls="rp-modal"
      title="Audio repair"
      subtitle={'FORMA  /  ' + props.app.toUpperCase()}
      width={1140}
      close={props.close}
    >
      {data ? (
        <Editor {...props} source={source} raw={data} />
      ) : (
        <div className="rp-load">
          {error ? (
            <div role="alert">{error}</div>
          ) : (
            <span>
              <LoaderCircle size={16} /> Loading source…
            </span>
          )}
        </div>
      )}
    </Modal>
  )
}
