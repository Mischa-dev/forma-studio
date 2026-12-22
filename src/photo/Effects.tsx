import { useState } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, Minus, Plus } from 'lucide-react'
import { type Effects, type EffectName, type Item, blends, effectNames } from '../suite/model'
import { effect, effectLabels, newEffect } from '../suite/effectModel'
import { type Update } from '../suite/Inspector'
import { Color, Group, Help, IconButton, Num, Reset, Select, Slider } from '../suite/widgets'
import './effects.css'

const blendName = (v: string) =>
  v === 'source-over' ? 'Normal' : v.replace(/-/g, ' ').replace(/^\w/, (x) => x.toUpperCase())
type Value<K extends EffectName> = NonNullable<Effects[K]>
type Fields<K extends EffectName> = { v: Value<K>; put: (patch: Partial<Value<K>>, key?: string) => void }

export function LayerEffects({ i, set }: { i: Item; set: Update }) {
  const [open, show] = useState<EffectName | undefined>(() =>
    effectNames.find((key) => effect(i.effects, key)),
  )
  const e = i.effects,
    used = effectNames.some((key) => e?.[key])
  const change = <K extends EffectName>(key: K, value: Value<K>, label: string, group = '') =>
    set({ effects: { ...e, hidden: undefined, [key]: value } }, label, group && key + '-' + group)
  const toggle = (key: EffectName) => {
    const old = e?.[key],
      on = !!old && !old.off
    change(
      key,
      old ? { ...old, off: on || undefined } : newEffect(key, i),
      (on ? 'Turn off ' : 'Add ') + effectLabels[key].toLowerCase(),
    )
    show(on ? undefined : key)
  }
  const fields = <K extends EffectName>(key: K): Fields<K> => ({
    v: e![key] as Value<K>,
    put: (patch, group) =>
      change(key, { ...(e![key] as Value<K>), ...patch }, effectLabels[key], group ?? Object.keys(patch)[0]),
  })
  return (
    <Group
      title="Layer effects"
      trail={
        used && (
          <div className="s-strip">
            <IconButton
              label={e?.hidden ? 'Show effects' : 'Hide effects'}
              icon={e?.hidden ? EyeOff : Eye}
              size={14}
              run={() =>
                set({ effects: { ...e, hidden: !e?.hidden || undefined } }, e?.hidden ? 'Show effects' : 'Hide effects')
              }
            />
            <Reset label="Remove all effects" run={() => set({ effects: undefined }, 'Remove effects')} />
          </div>
        )
      }
    >
      <div className="fx-list">
        {effectNames.map((key) => {
          const value = e?.[key],
            on = !!value && !value.off
          const expanded = on && open === key,
            name = effectLabels[key]
          return (
            <div key={key} className="fx-effect" data-on={on}>
              <div className="fx-head">
                <label>
                  <input type="checkbox" checked={on} onChange={() => toggle(key)} />
                  {name}
                </label>
                {on && (
                  <button
                    type="button"
                    className="s-btn"
                    aria-label={(expanded ? 'Close ' : 'Edit ') + name.toLowerCase()}
                    aria-expanded={expanded}
                    onClick={() => show(expanded ? undefined : key)}
                  >
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                )}
              </div>
              {expanded && (
                <div className="fx-body">
                  {key === 'outline' && <Outline {...fields('outline')} />}
                  {key === 'glow' && <Glow {...fields('glow')} />}
                  {key === 'innerGlow' && <InnerGlow {...fields('innerGlow')} />}
                  {key === 'innerShadow' && <InnerShadow {...fields('innerShadow')} />}
                  {key === 'bevel' && <Bevel {...fields('bevel')} />}
                  {key === 'gradient' && <Gradient {...fields('gradient')} />}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <Slider
        label="Fill"
        unit="%"
        reset={100}
        value={(e?.fill ?? 1) * 100}
        set={(n) => set({ effects: { ...e, fill: n === 100 ? undefined : n / 100 } }, 'Fill', 'fill')}
      />
      <Help>Lower Fill to fade the layer and keep its effects. The drop shadow is under Appearance.</Help>
    </Group>
  )
}
const Opacity = ({ value, set, label = 'Effect opacity' }: { value: number; set: (n: number) => void; label?: string }) => (
  <Slider label={label} unit="%" value={value * 100} set={(n) => set(n / 100)} />
)
function Size({ value, set, label = 'Size', max = 100 }: { value: number; set: (n: number) => void; label?: string; max?: number }) {
  return <Slider label={label} unit="px" value={value} max={Math.max(max, Math.ceil(value))} set={set} />
}
function Outline({ v, put }: Fields<'outline'>) {
  return (
    <>
      <Color label="Outline color" value={v.color} set={(color) => put({ color })} />
      <Size value={v.size} set={(size) => put({ size })} label="Outline size" />
      <Select
        label="Position"
        value={v.position}
        values={['Outside', 'Center', 'Inside'] as const}
        set={(position) => put({ position }, '')}
      />
      <Opacity value={v.opacity} set={(opacity) => put({ opacity })} />
    </>
  )
}
function Glow({ v, put }: Fields<'glow'>) {
  return (
    <>
      <Color label="Glow color" value={v.color} set={(color) => put({ color })} />
      <Size value={v.size} set={(size) => put({ size })} label="Glow size" max={250} />
      <Slider
        label="Spread"
        unit="%"
        value={v.spread * 100}
        set={(n) => put({ spread: n / 100 })}
      />
      <Opacity value={v.opacity} set={(opacity) => put({ opacity })} />
    </>
  )
}
function InnerGlow({ v, put }: Fields<'innerGlow'>) {
  return (
    <>
      <Color label="Inner glow color" value={v.color} set={(color) => put({ color })} />
      <Size value={v.size} set={(size) => put({ size })} label="Inner glow size" max={250} />
      <Opacity value={v.opacity} set={(opacity) => put({ opacity })} />
    </>
  )
}
function InnerShadow({ v, put }: Fields<'innerShadow'>) {
  return (
    <>
      <Color label="Inner shadow color" value={v.color} set={(color) => put({ color })} />
      <Size value={v.size} set={(size) => put({ size })} label="Softness" />
      <div className="s-grid2">
        <Num label="Inner shadow X" caption="X" compact value={v.x} min={-10000} max={10000} set={(x) => put({ x })} />
        <Num label="Inner shadow Y" caption="Y" compact value={v.y} min={-10000} max={10000} set={(y) => put({ y })} />
      </div>
      <Opacity value={v.opacity} set={(opacity) => put({ opacity })} />
    </>
  )
}
function Bevel({ v, put }: Fields<'bevel'>) {
  return (
    <>
      <Size value={v.size} set={(size) => put({ size })} label="Bevel size" />
      <Size value={v.soften} set={(soften) => put({ soften })} label="Soften" max={50} />
      <Slider label="Depth" unit="%" min={1} max={400} value={v.depth * 100} set={(n) => put({ depth: n / 100 })} />
      <Slider label="Light angle" unit="°" min={-180} max={180} value={v.angle} set={(angle) => put({ angle })} />
      <Slider label="Light height" unit="°" max={90} value={v.altitude} set={(altitude) => put({ altitude })} />
      <Select
        label="Shape"
        value={v.sunken ? 'Pressed in' : 'Raised'}
        values={['Raised', 'Pressed in'] as const}
        set={(s) => put({ sunken: s === 'Pressed in' || undefined }, '')}
      />
      <Color label="Highlight" value={v.light} set={(light) => put({ light })} />
      <Opacity label="Highlight opacity" value={v.lightOpacity} set={(lightOpacity) => put({ lightOpacity })} />
      <Color label="Shade" value={v.shade} set={(shade) => put({ shade })} />
      <Opacity label="Shade opacity" value={v.shadeOpacity} set={(shadeOpacity) => put({ shadeOpacity })} />
    </>
  )
}
function Gradient({ v, put }: Fields<'gradient'>) {
  const stops = v.stops
  return (
    <>
      <Select
        label="Style"
        value={v.kind}
        values={['Linear', 'Radial'] as const}
        set={(kind) => put({ kind }, '')}
      />
      {stops.map((stop, n) => {
        const edit = (patch: Partial<typeof stop>, key: string) =>
          put({ stops: stops.map((s, k) => (k === n ? { ...s, ...patch } : s)) }, key + n)
        return (
          <div className="s-strip fx-stop" key={n}>
            <Color label={'Color ' + (n + 1)} value={stop.color} set={(color) => edit({ color }, 'color')} />
            <Num
              label={'Color ' + (n + 1) + ' position'}
              caption="At"
              unit="%"
              compact
              min={0}
              max={100}
              value={stop.pos * 100}
              set={(p) => edit({ pos: p / 100 }, 'pos')}
            />
            {stops.length > 2 && (
              <IconButton
                icon={Minus}
                label={'Remove color ' + (n + 1)}
                run={() => put({ stops: stops.filter((_, k) => k !== n) }, '')}
              />
            )}
          </div>
        )
      })}
      <button
        className="s-chip"
        disabled={stops.length >= 12}
        onClick={() => {
          const [a, b] = [...stops].sort((a, b) => a.pos - b.pos).slice(-2)
          put({ stops: [...stops, { ...b, pos: (a.pos + b.pos) / 2 }] }, '')
        }}
      >
        <Plus size={13} /> Add color
      </button>
      {v.kind === 'Linear' && (
        <Slider label="Gradient angle" unit="°" min={-180} max={180} value={v.angle} set={(angle) => put({ angle })} />
      )}
      <Select
        label="Gradient blend"
        value={v.blend}
        values={blends}
        set={(blend) => put({ blend }, '')}
        format={blendName}
      />
      <Opacity value={v.opacity} set={(opacity) => put({ opacity })} />
    </>
  )
}
