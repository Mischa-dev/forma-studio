import { useEffect, useState } from 'react'
import { Check, ChevronDown, Palette } from 'lucide-react'
import { fonts, names, errorText, type Identity } from './model'
import { roles, roleNames, swatches, chooseStyle, kits, restyle, type ApplyStyle } from './identity'
import { projects, type Available } from './links'
import { load } from './storage'
import type { WorkProps } from './workbench'
import { Color, Help, Select, Slider, Tabs } from './widgets'
import './styles.css'

const face = (name: string) => name.replace(' Variable', '')
export function StyleControls({
  value,
  set,
  options,
  current = '',
  compact = false,
}: {
  value: Identity
  set: (style: Identity) => void
  options: Available[]
  current?: string
  compact?: boolean
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const other = options.filter((o) => o.kind !== 'studio' && o.id !== current)
  const edit = (change: Partial<Identity>) =>
    set({ ...value, name: kits.some((k) => k.name === value.name) ? 'Custom' : value.name, ...change })
  const take = async (id: string) => {
    if (!id) return
    wait(true)
    warn('')
    try {
      const { doc } = await load(id)
      if (!doc) throw Error('Project unavailable.')
      set(chooseStyle(doc))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="style-selector" aria-label="Design style">
      <div className="s-strip">
        <Palette size={14} />
        <b className="grow" title={value.name}>
          {value.name}
        </b>
        {!!other.length && (
          <select
            aria-label="Style from project"
            disabled={busy}
            value=""
            onChange={(e) => void take(e.target.value)}
          >
            <option value="">{busy ? 'Loading…' : 'From project…'}</option>
            {other.map((r) => (
              <option key={r.id} value={r.id}>
                {names[r.kind]} · {r.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
      <div className={'style-presets' + (compact ? ' small' : '')}>
        {kits.map((kit) => (
          <button
            key={kit.name}
            aria-label={kit.name}
            aria-pressed={value.name === kit.name}
            type="button"
            disabled={busy}
            onClick={() => set(kit)}
            style={{ color: kit.ink, background: kit.paper }}
          >
            <strong style={{ fontFamily: kit.display, fontWeight: kit.weight }}>{kit.name}</strong>
            {value.name === kit.name && <Check size={12} />}
            <i>
              {swatches(kit)
                .slice(1)
                .map((c) => (
                  <i key={c} style={{ backgroundColor: c }} />
                ))}
            </i>
          </button>
        ))}
      </div>
      <details open={!compact || undefined}>
        <summary>
          <ChevronDown size={13} /> Customize colors and type
        </summary>
        <div className="style-custom">
          <label className="s-property">
            <span>Style name</span>
            <input
              aria-label="Style name"
              maxLength={70}
              value={value.name}
              onChange={(e) => set({ ...value, name: e.target.value })}
            />
          </label>
          <div>
            {roles.map((k) => (
              <Color key={k} label={roleNames[k]} value={value[k]} set={(c) => edit({ [k]: c })} />
            ))}
          </div>
          <Select
            label="Display type"
            values={fonts}
            format={face}
            value={value.display}
            set={(display) => edit({ display })}
          />
          <Slider
            label="Weight"
            value={value.weight}
            min={100}
            max={1000}
            step={10}
            reset={600}
            set={(weight) => edit({ weight })}
          />
          <Select
            label="Detail type"
            values={fonts}
            format={face}
            value={value.detail}
            set={(detail) => edit({ detail })}
          />
        </div>
      </details>
    </section>
  )
}
const details: Record<ApplyStyle, string> = {
  'Save only': 'Store these colors and fonts in this project for reuse in another workspace.',
  'Match colors':
    'Replace colors that match the current palette. Type and all other colors stay as they are.',
  Restyle: 'Apply the palette and type to text, shapes and graphics. Images keep their colors.',
}
export default function StylePanel({ w }: WorkProps) {
  const [options, list] = useState<Available[]>([])
  const [style, choose] = useState(() => chooseStyle(w.d))
  const [mode, change] = useState<ApplyStyle>('Match colors')
  const [only, scope] = useState(false)
  useEffect(() => {
    projects()
      .then(list)
      .catch(() => {})
  }, [])
  return (
    <>
      <div className="style-sample" style={{ color: style.ink, background: style.paper }}>
        <span style={{ fontFamily: style.detail, color: style.accent }}>
          {face(style.detail).toUpperCase()} / 01
        </span>
        <strong style={{ fontFamily: style.display, fontWeight: style.weight }}>{w.d.name}</strong>
        <div>
          {swatches(style).map((c, i) => (
            <i key={i} style={{ background: c }} />
          ))}
        </div>
      </div>
      <StyleControls value={style} set={choose} options={options} current={w.s.id} />
      <Tabs
        label="Apply style"
        value={mode}
        options={['Save only', 'Match colors', 'Restyle'] as const}
        set={change}
      />
      <Help>
        {details[mode]} {mode !== 'Save only' && 'Locked layers are skipped.'}
      </Help>
      {mode !== 'Save only' && !!w.movable.length && (
        <label className="s-strip">
          <input type="checkbox" checked={only} onChange={(e) => scope(e.target.checked)} /> Limit changes to
          the selection ({w.movable.length})
        </label>
      )}
      <div className="s-strip">
        <button type="button" className="s-secondary" onClick={w.close}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!style.name.trim()}
          className="s-action grow"
          onClick={() => {
            w.s.edit(
              restyle(
                w.d,
                { ...style, name: style.name.trim() },
                mode,
                only ? w.movable.map((i) => i.id) : undefined,
              ),
              'Apply style kit',
            )
            w.close()
          }}
        >
          {mode === 'Save only' ? 'Save style' : 'Apply style'}
        </button>
      </div>
    </>
  )
}
