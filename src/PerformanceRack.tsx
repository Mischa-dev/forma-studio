import { errorText } from './explain'
import { useState, useEffect, useRef } from 'react'
import { Modal } from './suite/widgets'
import type { S } from './ui'
import { clamp, noteName, uid, type Track, type SampleSource } from './model'
import { padSource, padSample } from './kits'
import { audition } from './midiPreview'
import { download } from './utils'
import { exportMidi } from './media'
import { zoneSchema, midiFxSchema, validateProject, LOCAL_LIMIT } from './validate'
import { zoneFrom, zoneFor, processNote, neutral, printedPart, type Zone } from './performanceMap'
import './performanceRack.css'

const msg = (e: unknown) => errorText(e, 'Could not use this instrument.')
function Box({
  label,
  value,
  set,
  min,
  max,
  step = 1,
}: {
  label: string
  value: number
  set: (n: number) => void
  min: number
  max: number
  step?: number
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  )
}
export default function PerformanceRack({ s, close }: S & { close: () => void }) {
  const [base] = useState(s.track)
  const [fx, process] = useState(base.midiFx || neutral)
  const [zones, assign] = useState(base.zones || [])
  const [art, select] = useState(base.articulation || 'Normal')
  const [pick, choose] = useState(0)
  const [key, pitch] = useState(base.mapping?.root ?? 60)
  const [strike, touch] = useState(100)
  const [error, warn] = useState('')
  const [loading, wait] = useState(false)
  const stop = useRef<() => void>(() => {})
  useEffect(() => () => stop.current(), [])
  const zone = zones[pick]
  const p = s.current.current
  const samples = p.tracks.flatMap((t) => t.clips.filter((c) => c.audio))
  const active = s.track
  const stale = (['id', 'instrument', 'mapping', 'sampler', 'midiFx', 'articulation', 'zones'] as const).some(
    (k) => base[k] !== active[k],
  )
  const names = Array.from(new Set(['Normal', ...zones.map((z) => z.articulation.trim()).filter(Boolean)]))
  const articulation = names.includes(art) ? art : 'Normal'
  const changes = {
    midiFx: fx,
    zones: zones.length ? zones.map((z) => ({ ...z, articulation: z.articulation.trim() })) : undefined,
    articulation: zones.length ? articulation : undefined,
  }
  const next: Track = { ...active, ...changes }
  const input = { pitch: key, velocity: strike / 127 }
  const out = processNote(next, input)
  const hit = out && zoneFor(next, out.pitch, out.velocity)
  const valid = midiFxSchema.safeParse(fx).success && zones.every((z) => zoneSchema.safeParse(z).success)
  const can = valid && !loading && !stale
  const playable =
    can &&
    Number.isInteger(key) &&
    key >= 0 &&
    key <= 127 &&
    Number.isInteger(strike) &&
    strike > 0 &&
    strike <= 127
  function add(sample: SampleSource) {
    if (zones.length >= 32) throw Error('Use up to 32 zones.')
    if (zones.reduce((n, z) => n + z.sample.length, sample.length) > 120)
      throw Error('Trim the zone audio to two minutes in total.')
    const added = zoneFrom(sample, next)
    assign((current) => [...current, added])
    choose(zones.length)
    warn('')
  }
  function setZone(patch: Partial<Zone>) {
    assign(zones.map((z, i) => (i === pick ? { ...z, ...patch } : z)))
  }
  function move(i: number) {
    const list = zones.slice()
    list.splice(i, 0, ...list.splice(pick, 1))
    assign(list)
    choose(i)
  }
  function test() {
    try {
      stop.current()
      warn('')
      const notes = [{ ...input, id: uid(), start: 0, duration: 0.9 }]
      stop.current = audition(
        p,
        next,
        { id: uid(), name: 'Strike', start: 0, duration: 1.1, notes },
        notes,
        0,
        () => {},
        (e) => warn(e || ''),
      )
    } catch (e) {
      warn(msg(e))
    }
  }
  function apply() {
    try {
      const live = s.current.current
      if (!live.tracks.includes(active) || !can) throw Error('This track changed. Reopen the rack.')
      validateProject(
        { ...live, tracks: live.tracks.map((x) => (x === active ? next : x)) },
        s.room ? undefined : LOCAL_LIMIT,
      )
      if (!s.modTrack(active, changes)) throw Error('Finish the current edit, then try again.')
      close()
    } catch (e) {
      warn(msg(e))
    }
  }
  return (
    <Modal close={close} title="Performance rack" subtitle={base.name} cls="pm-modal" width={780}>
      <div className="pm-wrap">
        <div className="pm-row">
          <b className="grow">MIDI processors</b>
          <button aria-pressed={fx.enabled} onClick={() => process({ ...fx, enabled: !fx.enabled })}>
            {fx.enabled ? 'Bypass MIDI FX' : 'Enable MIDI FX'}
          </button>
          <button onClick={() => process(neutral)}>Reset MIDI FX</button>
        </div>
        <div className="pm-fields">
          {(
            [
              ['low', 'Low key', 0, 127],
              ['high', 'High key', 0, 127],
              ['transpose', 'Semitones', -36, 36],
              ['curve', 'Velocity curve', 0.25, 4, 0.05],
              ['floor', 'Min velocity', 1, 127],
              ['ceiling', 'Max velocity', 1, 127],
            ] as const
          ).map(([k, label, min, max, step]) => (
            <Box
              key={k}
              label={label}
              min={min}
              max={max}
              step={step}
              value={fx[k]}
              set={(n) => process({ ...fx, [k]: n, enabled: true })}
            />
          ))}
        </div>
        <small>
          Filter incoming keys, transpose, then shape velocity. Above 1 softens the touch. Notes outside the
          range stay editable but don’t play. Normal MIDI export keeps the recorded notes.
        </small>
        {base.sampler && (
          <>
            <div className="pm-row">
              <b className="grow">Sample zones · {zones.length}/32</b>
              <label>
                Playing
                <select
                  aria-label="Playing articulation"
                  value={articulation}
                  onChange={(e) => select(e.target.value)}
                >
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            <small>
              First match wins. Outside the ranges you hear {base.sampler.name}. Zones share the main sampler
              trim, reverse and playback mode. Limit: 30s per source, 120s total.
            </small>
            <div className="pm-row">
              <label className="pm-upload">
                {loading ? 'Reading…' : 'Add audio file'}
                <input
                  aria-label="Zone audio file"
                  type="file"
                  accept="audio/*"
                  disabled={loading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    wait(true)
                    try {
                      add(await padSample(file))
                    } catch (e) {
                      warn(msg(e))
                    } finally {
                      wait(false)
                    }
                  }}
                />
              </label>
              {samples.length > 0 && (
                <select
                  aria-label="Add project recording"
                  disabled={loading}
                  value=""
                  onChange={(e) => {
                    try {
                      add(padSource(samples[+e.target.value], p.bpm))
                    } catch (e) {
                      warn(msg(e))
                    }
                  }}
                >
                  <option disabled value="">
                    Add project recording…
                  </option>
                  {samples.map((c, i) => (
                    <option key={i} value={i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {zone && (
              <div className="pm-zones">
                <div className="pm-list">
                  {zones.map((z, i) => (
                    <button key={z.id} aria-pressed={i === pick} disabled={loading} onClick={() => choose(i)}>
                      {i + 1} · {z.sample.name}
                      <small>
                        {z.articulation || '?'} · {z.low}–{z.high} · vel {z.soft}–{z.hard}
                      </small>
                    </button>
                  ))}
                </div>
                <div className="pm-edit">
                  <div className="pm-row">
                    <label className="grow">
                      Articulation
                      <input
                        aria-label="Zone articulation"
                        value={zone.articulation}
                        maxLength={32}
                        onChange={(e) => setZone({ articulation: e.target.value })}
                      />
                    </label>
                    <button disabled={!pick || loading} onClick={() => move(pick - 1)}>
                      Earlier
                    </button>
                    <button disabled={pick === zones.length - 1 || loading} onClick={() => move(pick + 1)}>
                      Later
                    </button>
                    <button
                      disabled={loading}
                      onClick={() => {
                        assign(zones.filter((z) => z !== zone))
                        choose(Math.max(0, pick - 1))
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="pm-fields">
                    {(
                      [
                        ['root', 'Sample root', 0, 127],
                        ['low', 'From key', 0, 127],
                        ['high', 'To key', 0, 127],
                        ['soft', 'From velocity', 1, 127],
                        ['hard', 'To velocity', 1, 127],
                        ['level', 'Level', 0, 2, 0.01],
                      ] as const
                    ).map(([k, label, min, max, step]) => (
                      <Box
                        key={k}
                        label={label}
                        min={min}
                        max={max}
                        step={step}
                        value={zone[k]}
                        set={(n) => setZone({ [k]: n })}
                      />
                    ))}
                  </div>
                  {zone.sample.origin && <small>{zone.sample.origin}</small>}
                </div>
              </div>
            )}
          </>
        )}
        <div className="pm-note">
          <div className="pm-row">
            <Box label="Test key" value={key} min={0} max={127} set={pitch} />
            <Box label="Test velocity" value={strike} min={1} max={127} set={touch} />
            <div className="grow" aria-live="polite">
              {playable
                ? out
                  ? noteName(out.pitch) +
                    ' · ' +
                    clamp(Math.round(out.velocity * 127), 1, 127) +
                    ' → ' +
                    (hit?.sample.name || base.sampler?.name || base.name)
                  : 'Filtered out'
                : 'Check settings'}
            </div>
            <button disabled={!playable || !out} onClick={test}>
              Audition
            </button>
          </div>
          <small>
            Private preview. Applying updates the whole track and shares imported audio with project
            collaborators.
          </small>
        </div>
        {base.mapping?.mode === 'slice' && (
          <div role="status">
            Slice mode keeps its original key and velocity mapping. Switch to Classic, Loop, One shot or
            Grains to hear this rack.
          </div>
        )}
        {(!valid || error || stale) && (
          <div role="alert">
            {stale
              ? 'Track settings changed. Close and reopen to use the latest version.'
              : !valid
                ? 'Check the key and velocity ranges, articulation and parameter limits.'
                : error}
          </div>
        )}
        <div className="pm-row">
          <button
            disabled={!can}
            onClick={() => {
              try {
                download(
                  exportMidi(printedPart({ ...p, tracks: [next] }, next)),
                  active.name + ' - performance.mid',
                )
              } catch (e) {
                warn(msg(e))
              }
            }}
          >
            Export processed MIDI
          </button>
          <span className="grow" />
          <button onClick={close}>Cancel</button>
          <button className="s-action" disabled={!can} onClick={apply}>
            Apply to track
          </button>
        </div>
      </div>
    </Modal>
  )
}
