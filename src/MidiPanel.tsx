import { useState, useEffect, useSyncExternalStore } from 'react'
import {
  AudioLines,
  KeyboardMusic,
  Unplug,
  SlidersHorizontal,
  Radio,
  Trash2,
  ArrowRight,
  RotateCcw,
} from 'lucide-react'
import { noteName } from './model'
import { type S } from './ui'
import { sceneList } from './scenes'
import {
  type Target,
  type Binding,
  targets,
  pitchWheel,
  trigger,
  globalControl,
  standard,
  automated,
} from './controller'
import { fxCatalog } from './fx'
import { Modal, Help, Select, IconButton } from './suite/widgets'
import './suite/workspace.css'
import './midi-panel.css'
const options = (Object.keys(targets) as Target[]).filter((k) => k !== 'bend')
export default function MidiPanel({ s }: S) {
  const { controller, project } = s
  const { rig, event, feedback, ports, listen } = useSyncExternalStore(
    controller.subscribe,
    controller.snapshot,
  )
  const [busy, wait] = useState(false)
  const [pick, set] = useState<Binding>(() => standard())
  const [error, warn] = useState('')
  const active = !!s.midi
  const t = pick.slot ? project.tracks[pick.slot - 1] : s.track
  const fx = t?.fx?.[pick.fx],
    spec = fx && fxCatalog[fx.type]
  const button = trigger(pick.target)
  const all = globalControl(pick.target)
  const display = (device: string) =>
    device ? ports.find((n) => n.id === device)?.name || 'Disconnected' : 'All inputs'
  const describe = (slot: number) =>
    slot ? slot + ' · ' + (project.tracks[slot - 1]?.name || 'Unused slot') : 'Selected track'
  const list = sceneList(project)
  const slotName = (b: Binding) =>
    b.target === 'scene'
      ? list[b.slot]?.name || 'Unused scene'
      : globalControl(b.target)
        ? 'Global'
        : describe(b.slot)
  const update = (v: Partial<Binding>) => {
    controller.learn()
    set({ ...pick, ...v })
  }
  function configure(fields: Partial<typeof rig>) {
    s.resetWheel()
    controller.configure(fields)
  }
  useEffect(() => () => controller.learn(), [])
  const note = event
    ? event.cc === pitchWheel
      ? 'Bend ' + ((event.raw - 8192) / 4096).toFixed(2) + ' st'
      : 'CC ' + event.cc + '  ·  ' + event.raw
    : ''
  const setUp = async () => {
    wait(true)
    warn('')
    try {
      warn((await s.toggleMidi()) || '')
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      cls="md-panel"
      width={680}
      title="MIDI devices"
      subtitle="Music  /  Studio"
      close={() => s.show('')}
    >
      <div className="md-device">
        <div className="md-led" data-live={!!s.midi?.length}>
          <KeyboardMusic size={24} />
        </div>
        <span>
          <b>
            {active
              ? s.midi?.length
                ? s.midi.join(' · ')
                : 'Listening for a keyboard…'
              : 'MIDI input is off'}
          </b>
          <small>
            {active ? 'Play notes on the selected instrument' : 'Connect a keyboard or a USB control surface'}
          </small>
        </span>
        <button className={active ? 's-secondary' : 's-action'} disabled={busy} onClick={setUp}>
          {active ? <Unplug size={15} /> : <Radio size={15} />}
          {busy ? 'Requesting access…' : active ? 'Disconnect MIDI' : 'Enable MIDI input'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!active ? (
        <Help>
          Web MIDI requires a compatible browser such as Chrome or Edge, on HTTPS or localhost. Allow access
          when prompted. Device preferences stay in this browser.
        </Help>
      ) : (
        <>
          <div className="md-sources">
            <Select
              label="Input"
              value={rig.device}
              values={Array.from(new Set(['', ...ports.map((i) => i.id), rig.device]))}
              format={display}
              set={(device) => configure({ device })}
            />
            <Select
              label="Channel"
              value={String(rig.channel)}
              values={Array.from({ length: 17 }, (_, i) => String(i))}
              format={(v) => (v === '0' ? 'Omni' : v)}
              set={(v) => configure({ channel: +v })}
            />
          </div>
          <div className="md-scope">
            <AudioLines size={15} />
            <b>{s.held.length ? s.held.map(noteName).join(' ') : '—'}</b>
            <span>{event ? 'CH ' + event.channel + '  /  ' + note : 'Move a controller'}</span>
          </div>
          <label className="md-on">
            <input
              type="checkbox"
              checked={rig.write}
              onChange={(e) => configure({ write: e.target.checked })}
            />{' '}
            Record mapped controls with MIDI takes
          </label>
          <Help>
            Pitch bend is recorded automatically at ±2 semitones. During a MIDI take, compatible controls
            write automation on the armed track. Volume writes expression relative to the fader.
          </Help>
        </>
      )}
      <div className="md-learn" data-armed={!!listen}>
        <div className="md-learn-head">
          <SlidersHorizontal size={15} />
          <b>MIDI Learn</b>
          <span>{rig.maps.length} / 96</span>
        </div>
        <div className="md-two">
          <Select
            label="Control"
            value={pick.target}
            values={options}
            format={(v) => targets[v]}
            set={(target) =>
              update({ target, fx: 0, param: 'mix', slot: globalControl(target) ? 0 : pick.slot })
            }
          />
          {pick.target === 'scene' ? (
            <Select
              label="Scene"
              value={String(pick.slot)}
              values={list.map((_, i) => String(i))}
              format={(n) => list[+n]?.name || 'Unused scene'}
              set={(n) => update({ slot: +n })}
            />
          ) : !all ? (
            <Select
              label="On"
              value={String(pick.slot)}
              values={Array.from({ length: project.tracks.length + 1 }, (_, i) => String(i))}
              format={(n) => describe(+n)}
              set={(v) => update({ slot: +v, fx: 0, param: 'mix' })}
            />
          ) : (
            <div className="md-global">Transport & master</div>
          )}
          {pick.target === 'insert' && (
            <>
              <Select
                label="Slot"
                value={String(pick.fx)}
                values={(t?.fx || []).map((_, k) => String(k))}
                format={(n) => +n + 1 + ' · ' + fxCatalog[t!.fx![+n].type].name}
                set={(n) => update({ fx: +n, param: 'mix' })}
              />
              <Select
                label="Parameter"
                value={pick.param}
                values={['mix', ...Object.keys(spec?.params || {})]}
                format={(k) =>
                  k === 'mix'
                    ? 'Mix'
                    : Object.entries(spec?.params || {}).find(([name]) => name === k)?.[1]?.name || k
                }
                set={(param) => update({ param })}
              />
            </>
          )}
          {!button && (
            <Select
              label="Mode"
              value={pick.mode}
              values={['Jump', 'Pickup', 'Relative'] as const}
              set={(mode) => update({ mode })}
            />
          )}
          <label className="md-on">
            <input
              type="checkbox"
              checked={pick.inverse}
              onChange={(e) => update({ inverse: e.target.checked })}
            />{' '}
            Invert control
          </label>
        </div>
        <div className="md-pair">
          <Help>
            {listen
              ? feedback
              : pick.target === 'insert' && !fx
                ? 'Add an insert on this track to map a parameter.'
                : pick.target === 'scene'
                  ? 'This CC button launches a column in Live grid.'
                  : button
                    ? 'Use a momentary MIDI CC button.'
                    : pick.mode === 'Pickup'
                      ? 'The control takes over when you pass the on-screen value.'
                      : pick.mode === 'Relative'
                        ? 'For endless encoders using two’s complement.'
                        : 'Pair the next CC message with this control. Sustain and panic stay reserved.'}
          </Help>
          <button
            className={listen ? 's-secondary' : 's-action'}
            disabled={!active || (pick.target === 'insert' && !fx)}
            onClick={() => {
              if (listen) {
                controller.learn()
                return
              }
              controller.learn({ ...pick, id: standard().id })
            }}
          >
            <Radio size={15} />
            {listen ? 'Cancel learn' : 'Learn CC'}
          </button>
        </div>
        {!listen && feedback && (
          <div className="md-feedback" role="status">
            {feedback}
          </div>
        )}
      </div>
      {rig.maps.length > 0 && (
        <>
          <div className="md-maps">
            {rig.maps.map((m) => (
              <div key={m.id} className="md-mapping">
                <span>
                  <b>
                    CC {m.cc} · Ch {m.channel}
                  </b>
                  <small>{display(m.device)}</small>
                </span>
                <ArrowRight size={14} />
                <span>
                  <b>
                    {targets[m.target]}
                    {m.target === 'insert' ? ' ' + (m.fx + 1) + ' · ' + m.param : ''}
                  </b>
                  <small>
                    {slotName(m)} · {trigger(m.target) ? 'Button' : m.mode}
                    {m.inverse ? ' · inverted' : ''}
                    {rig.write && automated(m.target) ? ' · write' : ''}
                  </small>
                </span>
                <IconButton
                  icon={RotateCcw}
                  label={'Relearn CC ' + m.cc}
                  disabled={!active}
                  run={() => {
                    set(m)
                    controller.learn(m)
                  }}
                />
                <IconButton
                  icon={Trash2}
                  label={'Remove CC ' + m.cc}
                  run={() => configure({ maps: rig.maps.filter((q) => q !== m) })}
                />
              </div>
            ))}
          </div>
          <Help>Mappings follow mixer positions. They stay on this device when a project is shared.</Help>
        </>
      )}
    </Modal>
  )
}
