import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  X,
  ChevronLeft,
  ChevronRight,
  Play,
  Square,
  Undo2,
  Redo2,
  Save,
  Shuffle,
  Orbit as Mark,
} from 'lucide-react'
import { type S } from '../ui'
import { clamp } from '../model'
import { IconButton, Num } from '../suite/widgets'
import {
  active,
  preset,
  presetSchema,
  presetPatch,
  type Preset,
  type Patch,
  type Wave,
  filters,
  shapes,
} from './schema'
import { factory, init } from './presets'
import { Dial, Oscillator, EnvelopePanel, hz, seconds } from './controls'
import { Keybed, MacroPad } from './Performance'
import { Waveform } from './Waveform'
import { Library, localPatches } from './Library'
import { Matrix } from './Modulation'
import '../suite/workspace.css'
import './orbit.css'

const pages = ['Synth', 'Modulation', 'Wavetable', 'Presets'] as const
type Tab = (typeof pages)[number]
type Scene = S & { p: Patch; set: (q: Partial<Patch>, key?: string) => void; draw: (k: 'A' | 'B') => void }

function Synthesis({ s, p, set, draw }: Scene) {
  const t = s.track
  return (
    <div className="or-synthesis">
      <Oscillator id="A" w={p.a} set={(v) => set({ a: { ...p.a, ...v } }, 'waveA')} edit={() => draw('A')} />
      <Oscillator id="B" w={p.b} set={(v) => set({ b: { ...p.b, ...v } }, 'waveB')} edit={() => draw('B')} />
      <section className="or-unit or-engine">
        <div className="or-row">
          <h3>Oscillator mix</h3>
          <small>A + B</small>
        </div>
        <div className="or-dials">
          <Dial name="Morph" value={p.morph} set={(morph) => set({ morph })} />
          <Dial name="FM depth" label="FM" value={p.fm} set={(fm) => set({ fm })} />
          <Dial
            name="FM ratio"
            label="Ratio"
            min={0.125}
            max={16}
            step={0.125}
            reset={2}
            value={p.ratio}
            set={(ratio) => set({ ratio })}
            display={(v) => +v.toFixed(3) + '×'}
          />
          <Dial name="Sub" value={p.sub} set={(sub) => set({ sub })} />
          <Dial name="Noise" value={p.noise} set={(noise) => set({ noise })} />
          <Dial name="Pre-drive" label="Drive" value={p.drive} set={(drive) => set({ drive })} />
        </div>
      </section>
      <section className="or-unit or-filter">
        <div className="or-row">
          <h3>Filter</h3>
          <select
            aria-label="Synth filter"
            value={p.filter}
            onChange={(e) => set({ filter: e.target.value as Patch['filter'] })}
          >
            {filters.map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </div>
        <div className="or-dials">
          <Dial
            name="Synth cutoff"
            label="Cutoff"
            min={20}
            max={20000}
            step={1}
            log
            display={hz}
            reset={15000}
            value={p.hz}
            set={(hz) => set({ hz })}
          />
          <Dial
            name="Synth resonance"
            label="Reso"
            value={p.resonance}
            reset={0.14}
            set={(resonance) => set({ resonance })}
          />
          <Dial name="Filter envelope" label="Env" min={-1} value={p.depth} set={(depth) => set({ depth })} />
          <Dial name="Key tracking" label="Key" value={p.key} set={(key) => set({ key })} />
        </div>
        <div className="or-row">
          <h3>Unison</h3>
          <Num
            label="Unison voices"
            caption="Voices"
            min={1}
            max={7}
            value={p.unison}
            set={(v) => set({ unison: Math.round(v) })}
          />
        </div>
        <div className="or-dials">
          <Dial name="Spread" value={p.spread} reset={0.18} set={(spread) => set({ spread })} />
          <Dial name="Width" value={p.width} reset={0.75} set={(width) => set({ width })} />
          <Dial name="Random phase" label="Random" value={p.random} set={(random) => set({ random })} />
        </div>
      </section>
      <EnvelopePanel
        filter={false}
        v={t}
        set={(value) => s.modTrack(t, value, 'orbitAmp' + Object.keys(value)[0])}
      />
      <EnvelopePanel filter v={p.env} set={(value) => set({ env: { ...p.env, ...value } }, 'envelope')} />
    </div>
  )
}

function variation(p: Patch): Patch {
  const drift = (v: number, amount = 0.18) => clamp(v + (Math.random() - 0.5) * amount * 2, 0, 1)
  const wave = (w: Wave) => ({
    ...w,
    shape: Math.random() < 0.44 ? shapes[Math.floor(Math.random() * (shapes.length - 1))] : w.shape,
    fine: Math.round(clamp(w.fine + (Math.random() - 0.5) * 24, -100, 100)),
  })
  return {
    ...p,
    a: wave(p.a),
    b: wave(p.b),
    morph: drift(p.morph, 0.4),
    spread: drift(p.spread),
    fm: drift(p.fm, 0.12),
    depth: clamp(p.depth + Math.random() * 0.32 - 0.16, -1, 1),
    hz: Math.round(clamp(p.hz * 2 ** (Math.random() * 2 - 1), 80, 18500)),
    resonance: Math.min(0.8, drift(p.resonance)),
    width: drift(p.width),
  }
}
function OrbitPanel({ s }: S) {
  const t = s.track,
    p = t.orbit!,
    current = preset(t)
  const [mine, bank] = useState(localPatches)
  const [tab, page] = useState<Tab>('Synth')
  const [saving, save] = useState(false)
  const [id, choose] = useState<'A' | 'B'>('A')
  const key = id === 'A' ? 'a' : 'b',
    other = id === 'A' ? 'b' : 'a'
  const [status, say] = useState('')
  const [compare, alternate] = useState(false)
  const snapshot = useRef(current)
  const timeout = useRef(0)
  // A peer's patch can be applied before React commits the next render. Read
  // the live track at the instant of the gesture so other knobs keep their edits.
  const latest = () => s.current.current.tracks.find((row) => row.id === t.id)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const reload = () => bank(localPatches())
    window.addEventListener('storage', reload)
    return () => {
      window.removeEventListener('storage', reload)
      clearTimeout(timeout.current)
    }
  }, [])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [tab])
  function notify(text: string) {
    clearTimeout(timeout.current)
    say(text)
    timeout.current = window.setTimeout(() => say(''), 3800)
  }
  function load(q: Preset) {
    const n = latest()
    if (!n || !active(n)) return
    s.modTrack(n, {
      ...presetPatch(q),
      ...(n.orbit && n.name === n.orbit.name ? { name: q.orbit.name } : {}),
    })
    save(false)
  }
  function set(v: Partial<Patch>, group = Object.keys(v)[0]) {
    const n = latest()
    if (!n?.orbit || !active(n)) return
    s.modTrack(n, { orbit: { ...n.orbit, ...v } }, group ? 'orbit:' + group : undefined)
  }
  function draw(w: 'A' | 'B') {
    choose(w)
    page('Wavetable')
  }
  function swap() {
    load(snapshot.current)
    snapshot.current = current
    alternate(!compare)
  }
  function copy() {
    set({ [other]: p[key] }, '')
    notify('Copied wave ' + id + ' to ' + other.toUpperCase())
  }
  const all = [...mine, ...factory.map((q) => q.preset), init]
  const selected = all.findIndex((q) => p.name === q.orbit.name)
  const modified =
    selected === -1 ||
    JSON.stringify(presetSchema.parse(all[selected])) !== JSON.stringify(presetSchema.parse(current))
  const next = (by: number) => load(all[(all.length + Math.max(-1, selected) + by) % all.length])
  const groups = [...new Set(factory.map((q) => q.category))]
  return (
    <>
      <div className="or-header">
        <div className="or-brand">
          <svg viewBox="0 0 42 42" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.9}>
            {[0, 36, 72, 108, 144].map((angle) => (
              <ellipse
                key={angle}
                cx="21"
                cy="21"
                rx="11"
                ry="19"
                transform={'rotate(' + angle + ' 21 21)'}
              />
            ))}
          </svg>
          <h2>Orbit</h2>
          <small>
            WAVETABLE
            <br />
            SYNTH
          </small>
        </div>
        <div className="or-choose">
          <IconButton icon={ChevronLeft} label="Previous Orbit patch" run={() => next(-1)} />
          <select value={selected} onChange={(e) => load(all[+e.target.value])} aria-label="Orbit patch">
            {selected < 0 && <option value={-1}>{p.name} · Song</option>}
            {mine.length > 0 && (
              <optgroup label="Saved on this device">
                {mine.map((q, k) => (
                  <option key={k} value={k}>
                    {q.orbit.name}
                  </option>
                ))}
              </optgroup>
            )}
            {groups.map((g) => (
              <optgroup label={g} key={g}>
                {factory.map(
                  (q, k) =>
                    q.category === g && (
                      <option key={k} value={k + mine.length}>
                        {q.preset.orbit.name}
                      </option>
                    ),
                )}
              </optgroup>
            ))}
            <option value={all.length - 1}>Init</option>
          </select>
          {modified && <i title="Custom settings" aria-label="Custom settings" />}
          <IconButton icon={ChevronRight} label="Next Orbit patch" run={() => next(1)} />
        </div>
        <IconButton
          icon={Save}
          label="Save Orbit patch"
          run={() => {
            save(true)
            page('Presets')
          }}
        />
        <IconButton
          icon={Shuffle}
          label="Make a variation"
          run={() => {
            set(variation(p), '')
            notify('Made a variation · Undo to return')
          }}
        />
        <span className="grow" />
        <IconButton icon={Undo2} label="Undo" run={() => s.undo()} disabled={!s.history.past.length} />
        <IconButton icon={Redo2} label="Redo" run={() => s.undo(true)} disabled={!s.history.next.length} />
        <button
          className="s-chip or-compare"
          title="Swap with the previous sound"
          aria-label="Compare A and B"
          onClick={swap}
        >
          <b data-active={!compare}>A</b>/<b data-active={compare}>B</b>
        </button>
        <IconButton
          icon={s.playing ? Square : Play}
          label={s.playing ? 'Stop song' : 'Play song'}
          active={s.playing}
          run={() => s.togglePlay()}
          cls="or-transport"
        />
        <IconButton icon={X} label="Close" run={() => s.show('')} />
      </div>
      <div className="or-nav">
        <div className="or-row">
          {pages.map((q) => (
            <button
              key={q}
              aria-pressed={q === tab}
              onClick={() => {
                save(false)
                page(q)
              }}
            >
              {q}
            </button>
          ))}
        </div>
        <span className="grow" />
        <small title={t.name}>{t.name}</small>
        <span className="or-light" data-live={s.held.length > 0} />
        <small>MIDI</small>
      </div>
      {status && (
        <span className="or-feedback" role="status">
          {status}
        </span>
      )}
      <div className="or-body" ref={body}>
        <div className="or-panel">
          {tab === 'Synth' ? (
            <Synthesis s={s} p={p} set={set} draw={draw} />
          ) : tab === 'Wavetable' ? (
            <Waveform
              name={p.name}
              w={p[key]}
              set={(v) => set({ [key]: { ...p[key], ...v } }, 'wave' + id)}
              id={id}
              choose={choose}
              copy={copy}
            />
          ) : tab === 'Modulation' ? (
            <Matrix p={p} set={set} />
          ) : (
            <Library
              current={current}
              save={saving}
              mine={mine}
              edit={() => page('Synth')}
              refresh={() => bank(localPatches())}
              load={(q) => {
                load(q)
                notify(q.orbit.name)
              }}
            />
          )}
        </div>
        <div className="or-aside">
          <MacroPad s={s} set={set} notify={notify} />
          <section className="or-unit or-voice">
            <div className="or-row">
              <h3>Voicing</h3>
              <Num
                label="Polyphony"
                caption={p.poly === 1 ? 'Mono' : 'Poly'}
                min={1}
                max={24}
                value={p.poly}
                set={(v) => set({ poly: Math.round(v) })}
              />
            </div>
            <div className="or-dials">
              <Dial
                name="Glide"
                max={2}
                value={p.glide}
                display={seconds}
                set={(glide) => set({ glide, ...(glide > 0 ? { poly: 1 } : {}) })}
              />
              <Dial
                name="Sensitivity"
                label="Velocity"
                value={p.velocity}
                reset={0.8}
                set={(velocity) => set({ velocity })}
              />
              <Dial
                name="Synth level"
                label="Level"
                value={p.level}
                reset={0.74}
                set={(level) => set({ level })}
              />
            </div>
          </section>
        </div>
      </div>
      <Keybed s={s} />
    </>
  )
}
export default function Orbit({ s }: S) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="s-modal orbit"
      ref={dialog}
      aria-label="Orbit"
      onCancel={(e) => {
        e.preventDefault()
        s.show('')
      }}
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === 'z' &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault()
          s.undo(e.shiftKey)
        }
      }}
    >
      {active(s.track) ? (
        <OrbitPanel s={s} />
      ) : (
        <div className="s-modal-body">
          <h2>Orbit</h2>
          <p>The current track is using a different instrument.</p>
          <button className="s-action" onClick={() => s.orbit()}>
            Use Orbit
          </button>
          <button className="s-secondary" onClick={() => s.show('')}>
            Close
          </button>
        </div>
      )}
    </dialog>
  )
}
