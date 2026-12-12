import { useEffect, useState } from 'react'
import { Check, ChevronDown, Palette } from 'lucide-react'
import { fonts, names, errorText, getTime, type Identity } from './model'
import { roles, roleNames, swatches, chooseStyle, kits, restyle, type ApplyStyle } from './identity'
import { projects, type Available } from './links'
import { load } from './storage'
import type { WorkProps, Workbench } from './workbench'
import { canvas, draw } from './media'
import { inkRatio, sampledColors } from './palette'
import { Color, Help, Select, Slider, Tabs } from './widgets'
import './styles.css'

const face = (name: string) => name.replace(' Variable', '')
// Sample a bounded copy of the composition. In Video, decode the frame
// at the playhead, not a stale monitor canvas rendered during a seek.
async function capture(w: Workbench) {
  const d = w.d
  if (d.kind === 'video' && getTime(d) <= 0) throw Error('Add a clip to sample a frame.')
  const at = w.tools?.time?.() ?? 0
  const image =
    d.kind === 'video'
      ? await (
          await import('../video/encode')
        ).still(w.media, d, at, Math.min(1, 160 / Math.max(d.width, d.height)))
      : await w.tools?.cover?.()
  if (!image) throw Error('Open a composition before sampling.')
  const scale = Math.min(1, 160 / Math.max(image.width, image.height))
  const target = canvas(image.width * scale, image.height * scale),
    ctx = draw(target)
  ctx.drawImage(image, 0, 0, target.width, target.height)
  return sampledColors(ctx.getImageData(0, 0, target.width, target.height).data)
}

export function StyleControls({
  value,
  set,
  options,
  current = '',
  compact = false,
  sample,
  pending,
}: {
  value: Identity
  set: (style: Identity) => void
  options: Available[]
  current?: string
  compact?: boolean
  sample?: Workbench
  pending?: (loading: boolean) => void
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const other = options.filter((o) => o.kind !== 'studio' && o.id !== current)
  const edit = (change: Partial<Identity>) =>
    set({ ...value, name: kits.some((k) => k.name === value.name) ? 'Custom' : value.name, ...change })
  const take = async (id?: string) => {
    if (busy || (!id && !sample)) return
    wait(true)
    pending?.(true)
    warn('')
    try {
      if (id) {
        const { doc } = await load(id)
        if (!doc) throw Error('Project unavailable.')
        set(chooseStyle(doc))
      } else if (sample) edit(await capture(sample))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
      pending?.(false)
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
      {sample && (
        <div className="style-capture">
          <button type="button" className="s-secondary" onClick={() => void take()} disabled={busy}>
            <Palette size={14} />
            {sample.d.kind === 'video'
              ? 'Sample frame'
              : sample.d.kind === 'photo'
                ? 'Sample artwork'
                : 'Sample board'}
          </button>
          <span role="status">
            {busy
              ? 'Reading colors…'
              : 'Ink on paper · ' +
                (Math.floor(inkRatio(value.ink, value.paper) * 100) / 100).toFixed(2) +
                ':1'}
          </span>
        </div>
      )}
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
      <details inert={busy} open={!compact || undefined}>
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
  const [busy, pending] = useState(false)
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
      <StyleControls
        value={style}
        set={choose}
        options={options}
        current={w.s.id}
        sample={w}
        pending={pending}
      />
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
          disabled={busy || !style.name.trim()}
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
