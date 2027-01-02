import { useState } from 'react'
import {
  Camera,
  Scan,
  Brush,
  Blend,
  Contrast,
  Trash2,
  Eye,
  EyeOff,
  Save,
  CircleDashed,
  RotateCcw,
} from 'lucide-react'
import { nano } from '../../suite/model'
import { Slider, IconButton, Tabs, Help, Reset } from '../../suite/widgets'
import { type Settings, type Key, type Pin, type Tone, neutral, profiles, settingsSchema } from './profile'

export const modes = ['Light', 'Color', 'Detail', 'Masks'] as const
export type Panel = (typeof modes)[number]
export type Modify = (next: Partial<Settings>, key?: string) => void
const light: Key[] = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']
const color: Key[] = ['warmth', 'tint', 'vibrance', 'saturation']
const detail: Key[] = ['denoise', 'clarity', 'sharpen', 'dehaze']
const local = ['exposure', 'contrast', 'warmth', 'tint', 'saturation'] as const
const labels: Record<Key, string> = {
  exposure: 'Exposure',
  contrast: 'Contrast',
  highlights: 'Highlights',
  shadows: 'Shadows',
  whites: 'Whites',
  blacks: 'Blacks',
  warmth: 'Temperature',
  tint: 'Tint',
  vibrance: 'Vibrance',
  saturation: 'Saturation',
  denoise: 'Noise reduction',
  clarity: 'Clarity',
  sharpen: 'Sharpen',
  dehaze: 'Dehaze',
}
function range(k: Key) {
  return k === 'exposure'
    ? { min: -5, max: 5, step: 0.05, unit: 'EV' }
    : { min: k === 'denoise' || k === 'sharpen' ? 0 : -100, max: 100 }
}

export function Adjust({ mode, s, set }: { mode: Exclude<Panel, 'Masks'>; s: Settings; set: Modify }) {
  const keys = mode === 'Light' ? light : mode === 'Color' ? color : detail
  const changed = keys.filter((k) => s[k] !== neutral[k])
  const mono = mode === 'Color' && s.mono
  function reset() {
    const patch: Partial<Tone> = mono ? { mono: false } : {}
    for (const key of changed) patch[key] = neutral[key]
    set(patch)
  }
  return (
    <div className="pd-sliders">
      <div className="s-strip">
        {mode === 'Color' ? (
          <button className="s-chip grow" aria-pressed={s.mono} onClick={() => set({ mono: !s.mono })}>
            <Contrast size={14} />
            Black & white
          </button>
        ) : (
          <span className="grow pd-count">
            {changed.length} of {keys.length} adjusted
          </span>
        )}
        <IconButton
          label={'Reset ' + mode.toLowerCase()}
          icon={RotateCcw}
          disabled={!changed.length && !mono}
          run={reset}
          size={13}
        >
          Reset {mode.toLowerCase()}
        </IconButton>
      </div>
      {keys.map((k) => (
        <div key={k} className={'pd-' + k} data-adjusted={s[k] !== neutral[k]}>
          <Slider {...range(k)} label={labels[k]} value={s[k]} set={(v) => set({ [k]: v }, k)} />
        </div>
      ))}
      {mode === 'Detail' && (
        <Help>
          Noise reduction smooths similar pixels. Clarity shapes local contrast and Sharpen brings back fine
          edges. Final detail is calculated at full resolution.
        </Help>
      )}
    </div>
  )
}
type MasksProps = {
  s: Settings
  pin?: Pin
  pick: (id: string) => void
  set: Modify
  patch: (p: Partial<Pin>, key?: string) => void
  overlay: boolean
  tint: () => void
  brush: number
  size: (n: number) => void
  erase: boolean
  tool: (on: boolean) => void
}
export function Masks({ s, pin, pick, set, patch, overlay, tint, brush, size, erase, tool }: MasksProps) {
  const pins = s.pins
  function add(shape: Pin['shape']) {
    const name = shape + ' ' + (pins.length + 1)
    const p: Pin = {
      id: nano(),
      shape,
      name,
      a: shape === 'Linear' ? [0.5, 0.22] : [0.5, 0.5],
      b: shape === 'Linear' ? [0.5, 0.77] : [0.775, 0.5],
      ratio: 0.72,
      feather: shape === 'Linear' ? 1 : 0.56,
      brush: [],
      off: false,
      invert: false,
      exposure: 0,
      contrast: 0,
      warmth: 0,
      tint: 0,
      saturation: 0,
    }
    set({ pins: [...pins, p] })
    pick(p.id)
    tool(false)
  }
  return (
    <div className="pd-masks">
      <div className="s-strip">
        {(['Linear', 'Radial', 'Brush'] as const).map((shape, j) => {
          const Icon = [Blend, CircleDashed, Brush][j]
          return (
            <button
              className="s-chip grow"
              key={shape}
              aria-label={'Add ' + shape.toLowerCase() + ' mask'}
              onClick={() => add(shape)}
              disabled={pins.length >= 12}
            >
              <Icon size={14} />
              {shape}
            </button>
          )
        })}
      </div>
      {!pin ? (
        <div className="pd-empty">
          <Scan size={27} />
          <strong>Adjust part of the photo</strong>
          <Help>Choose a gradient or a brush, then drag over the image. Add up to twelve masks.</Help>
        </div>
      ) : (
        <>
          <div className="s-strip">
            <select aria-label="Active mask" value={pin.id} onChange={(e) => pick(e.target.value)}>
              {pins.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name + (p.off ? ' · Off' : '')}
                </option>
              ))}
            </select>
            <IconButton
              label={pin.off ? 'Enable mask' : 'Disable mask'}
              icon={pin.off ? EyeOff : Eye}
              run={() => patch({ off: !pin.off })}
            />
            <IconButton
              label="Delete mask"
              icon={Trash2}
              run={() => {
                set({ pins: pins.filter((p) => p !== pin) })
                pick('')
              }}
            />
          </div>
          <div className="s-strip">
            <button className="s-chip grow" aria-pressed={overlay} onClick={tint}>
              <Scan size={13} />
              Show mask
            </button>
            <button
              className="s-chip grow"
              aria-pressed={pin.invert}
              onClick={() => patch({ invert: !pin.invert })}
            >
              Invert
            </button>
          </div>
          {pin.shape === 'Brush' ? (
            <>
              <div className="s-strip">
                <Tabs
                  label="Brush mode"
                  value={erase ? 'Erase' : 'Paint'}
                  options={['Paint', 'Erase']}
                  set={(s) => tool(s === 'Erase')}
                />
                <button className="s-chip" disabled={!pin.brush.length} onClick={() => patch({ brush: [] })}>
                  Clear strokes
                </button>
              </div>
              <Slider
                value={brush * 100}
                min={0.2}
                max={28}
                reset={4}
                step={0.2}
                unit="%"
                label="Brush radius"
                set={(n) => size(n / 100)}
              />
            </>
          ) : (
            <>
              <Help>
                {pin.shape === 'Linear' ? 'Drag from full effect to zero.' : 'Drag from the center outwards.'}{' '}
                Drag the dots or focus one and press the arrow keys. Hold Shift for larger steps.
              </Help>
              {pin.shape === 'Radial' && (
                <Slider
                  label="Oval ratio"
                  value={pin.ratio * 100}
                  step={1}
                  min={10}
                  max={350}
                  reset={72}
                  unit="%"
                  set={(n) => patch({ ratio: n / 100 }, 'ratio')}
                />
              )}
            </>
          )}
          <Slider
            value={pin.feather * 100}
            reset={pin.shape === 'Linear' ? 100 : 56}
            label="Feather"
            unit="%"
            set={(v) => patch({ feather: v / 100 }, 'feather')}
          />
          <div className="pd-subhead">
            Local light & color
            <Reset
              label="Reset local adjustments"
              run={() => patch({ exposure: 0, warmth: 0, tint: 0, saturation: 0, contrast: 0 })}
            />
          </div>
          {local.map((k) => (
            <div key={k} className={'pd-' + k} data-adjusted={pin[k] !== neutral[k]}>
              <Slider
                {...range(k)}
                label={'Local ' + labels[k].toLowerCase()}
                caption={labels[k]}
                value={pin[k]}
                set={(v) => patch({ [k]: v }, k)}
              />
            </div>
          ))}
        </>
      )}
    </div>
  )
}
type Looks = Record<string, Partial<Tone>>
function getLooks(key: string): Looks {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '{}')
    return Object.fromEntries(
      Object.entries(raw).map(([k, value]) => {
        const tone = settingsSchema.omit({ pins: true }).parse(value)
        return [k, tone]
      }),
    )
  } catch {
    return {}
  }
}
export function Profiles({
  settings,
  set,
  storage,
  warn,
}: {
  settings: Settings
  set: Modify
  storage: string
  warn: (s: string) => void
}) {
  const [custom, update] = useState<Looks>(() => getLooks(storage))
  const [adding, save] = useState(false),
    [name, type] = useState('')
  const options = { ...profiles, ...custom }
  const { pins, ...current } = settings
  const from = (k: string) => ({ ...neutral, ...options[k], pins: [] })
  const match =
    Object.keys(options).find((k) => {
      const opt = from(k)
      return Object.entries(current).every(([key, value]) => opt[key as keyof Tone] === value)
    }) || ''
  function commit(looks: Looks) {
    try {
      localStorage.setItem(storage, JSON.stringify(looks))
      update(looks)
      save(false)
      type('')
    } catch {
      warn('Browser storage is full. Free space before saving another profile.')
    }
  }
  const clean = name.trim()
  return (
    <div className="pd-looks">
      <div className="s-strip">
        <Camera size={15} />
        <select
          aria-label="Develop profile"
          value={match}
          onChange={(e) => set({ ...from(e.target.value), pins: settings.pins })}
        >
          <option value="" disabled>
            Custom settings
          </option>
          <optgroup label="Profiles">
            {Object.keys(profiles).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </optgroup>
          {!!Object.keys(custom).length && (
            <optgroup label="On this device">
              {Object.keys(custom).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </optgroup>
          )}
        </select>
        {match && custom[match] && (
          <IconButton
            label={'Remove profile ' + match}
            icon={Trash2}
            run={() => {
              const next = { ...custom }
              delete next[match]
              commit(next)
            }}
          />
        )}
        <IconButton label="Save develop profile" icon={Save} active={adding} run={() => save(!adding)} />
      </div>
      {adding && (
        <div className="pd-save">
          <div className="s-strip">
            <input
              aria-label="Profile name"
              value={name}
              maxLength={36}
              placeholder="Profile name"
              onChange={(e) => type(e.target.value)}
            />
            <button
              className="s-chip"
              disabled={!clean || clean in options || Object.keys(custom).length >= 64}
              onClick={() => commit({ ...custom, [clean]: current })}
            >
              Save
            </button>
          </div>
          <Help>
            {clean in options
              ? 'Choose a different name.'
              : Object.keys(custom).length >= 64
                ? 'Remove a profile before adding one.'
                : 'Saves global adjustments on this device. Masks stay with the picture.'}
          </Help>
        </div>
      )}
    </div>
  )
}
