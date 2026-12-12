import type { PointerEvent } from 'react'
import { Trash2, Plus, Power, AudioLines, Shuffle, ArrowRight } from 'lucide-react'
import { Num, IconButton, trackPointer, cx } from '../suite/widgets'
import { clamp, uid } from '../model'
import { lfoAt } from './dsp'
import { Trace, seconds, Dial } from './controls'
import { type Patch, type LFO, type Route, inputs, outputs, lfoShapes, divisions } from './schema'
import { modulate } from './presets'

const targetName: Record<Route['target'], string> = {
  'Fine B': 'Fine B (±100 ct)',
  Pitch: 'Pitch (±12 st)',
  Cutoff: 'Cutoff (±7 oct)',
  Morph: 'Morph',
  Resonance: 'Resonance',
  Spread: 'Spread',
  Width: 'Width',
  Drive: 'Drive',
  Sub: 'Sub',
  Pan: 'Pan',
  FM: 'FM',
  Level: 'Level',
  Noise: 'Noise',
}
export function Modulator({ id, l, set }: { id: 1 | 2; l: LFO; set: (p: Partial<LFO>) => void }) {
  const title = 'LFO ' + id
  const line = Array.from({ length: 257 }, (_, i) => lfoAt(l, i / 128, 12, 109))
  function edit(e: PointerEvent) {
    const b = e.currentTarget.getBoundingClientRect()
    const steps = l.steps.slice()
    const move = (m: { clientX: number; clientY: number; shiftKey: boolean }) => {
      const index = clamp(Math.floor(((m.clientX - b.left) / b.width) * 16), 0, 15)
      steps[index] = m.shiftKey
        ? 0
        : Math.round(clamp(1 - (2 * (m.clientY - b.top)) / b.height, -1, 1) * 1000) / 1000
      set({ steps: steps.slice() })
    }
    move(e)
    trackPointer(e, move)
  }
  return (
    <section className={cx('or-unit', 'or-lfo', id === 2 && 'or-orange')}>
      <div className="or-row">
        <h3>{title}</h3>
        <select
          aria-label={title + ' shape'}
          value={l.shape}
          onChange={(e) => set({ shape: e.target.value as LFO['shape'] })}
        >
          {lfoShapes.map((shape) => (
            <option key={shape}>{shape}</option>
          ))}
        </select>
        <select
          aria-label={title + ' cycle'}
          value={l.cycle}
          onChange={(e) => set({ cycle: e.target.value as LFO['cycle'] })}
        >
          {Object.keys(divisions).map((rate) => (
            <option key={rate}>{rate}</option>
          ))}
        </select>
      </div>
      {l.shape === 'Steps' ? (
        <div className="or-steps or-trace" aria-label={title + ' steps'} onPointerDown={edit}>
          {l.steps.map((v, i) => (
            <div key={i}>
              <i style={{ height: Math.abs(v) * 50 + '%', top: v > 0 ? 50 - v * 50 + '%' : '50%' }} />
            </div>
          ))}
        </div>
      ) : (
        <Trace points={line} />
      )}
      <div className="or-dials">
        {l.cycle === 'Free' ? (
          <Dial
            name={title + ' rate'}
            min={0.01}
            max={40}
            step={0.01}
            value={l.hz}
            log
            reset={1}
            set={(hz) => set({ hz })}
            unit=" Hz"
            label="Rate"
          />
        ) : (
          <div className="or-lock">
            <AudioLines size={19} />
            <b>{l.cycle}</b>
            <small>SYNC</small>
          </div>
        )}
        <Dial
          name={title + ' phase'}
          label="Phase"
          value={l.phase}
          set={(phase) => set({ phase })}
          display={(n) => Math.round(n * 360) + '°'}
        />
        <Dial
          name={title + ' fade'}
          label="Fade"
          value={l.delay}
          min={0}
          max={6}
          set={(delay) => set({ delay })}
          display={seconds}
        />
        {l.shape === 'Steps' && (
          <IconButton
            icon={Shuffle}
            label={'Randomize ' + title + ' steps'}
            run={() => set({ steps: l.steps.map(() => Math.round((Math.random() * 2 - 1) * 100) / 100) })}
          />
        )}
      </div>
    </section>
  )
}
export function Matrix({ p, set }: { p: Patch; set: (patch: Partial<Patch>, k?: string) => void }) {
  function patch(m: Route, v: Partial<Route>) {
    set({ mods: p.mods.map((q) => (q === m ? { ...q, ...v } : q)) }, v.amount == null ? '' : 'route:' + m.id)
  }
  function add() {
    const rows = [...p.mods, { ...modulate(['LFO 1', 'Cutoff', 0.05])[0], id: uid() }]
    set({ mods: rows })
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.or-routes>div:last-child select')?.focus(),
    )
  }
  return (
    <div className="or-matrix">
      <div className="or-modulators">
        <Modulator l={p.lfo1} id={1} set={(q) => set({ lfo1: { ...p.lfo1, ...q } }, 'lfo1')} />
        <Modulator l={p.lfo2} id={2} set={(q) => set({ lfo2: { ...p.lfo2, ...q } }, 'lfo2')} />
      </div>
      <section className="or-unit or-rack">
        <div className="or-row">
          <h3>Modulation matrix</h3>
          <small>{p.mods.length} / 16</small>
          <button className="s-chip" onClick={add} disabled={p.mods.length >= 16}>
            <Plus size={13} />
            Add route
          </button>
        </div>
        <div className="or-routes">
          {p.mods.map((m, i) => {
            const n = i + 1
            return (
              <div className="or-mod" key={m.id} data-off={m.off}>
                <IconButton
                  label={'Enable route ' + n}
                  active={!m.off}
                  icon={Power}
                  size={13}
                  run={() => patch(m, { off: !m.off })}
                />
                <select
                  aria-label={'Source ' + n}
                  value={m.source}
                  onChange={(e) => patch(m, { source: e.target.value as Route['source'] })}
                >
                  {inputs.map((q) => (
                    <option key={q}>{q}</option>
                  ))}
                </select>
                <ArrowRight size={14} />
                <select
                  aria-label={'Target ' + n}
                  value={m.target}
                  onChange={(e) => patch(m, { target: e.target.value as Route['target'] })}
                >
                  {outputs.map((q) => (
                    <option key={q} value={q}>
                      {targetName[q]}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={'Depth slider ' + n}
                  type="range"
                  min={-1}
                  max={1}
                  step={0.001}
                  value={m.amount}
                  onDoubleClick={() => patch(m, { amount: 0 })}
                  onChange={(e) => patch(m, { amount: +e.currentTarget.value })}
                />
                <Num
                  value={m.amount * 100}
                  label={'Depth ' + n}
                  caption=""
                  min={-100}
                  max={100}
                  step={0.1}
                  unit="%"
                  set={(v) => patch(m, { amount: v / 100 })}
                />
                <IconButton
                  label={'Remove route ' + n}
                  icon={Trash2}
                  size={13}
                  run={() => set({ mods: p.mods.filter((q) => q !== m) })}
                />
              </div>
            )
          })}
        </div>
        <p>
          Route a source to a control. Negative depth reverses its effect. A synced rate follows the song
          tempo. Choose Steps above to draw your own pattern.
        </p>
      </section>
    </div>
  )
}
