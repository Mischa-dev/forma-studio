import { memo, useEffect, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { brushGrains, brushTips, type BrushStyle, nano } from '../suite/model'
import { type FingerMode, fingerModes } from '../suite/Stage'
import { type PressureFeel, pressureFeels } from '../suite/pen'
import { Group, Help, IconButton, Select, Slider, Tabs } from '../suite/widgets'
import { type Brush, type BrushSetup, brushes, brushPicture, plainStyle, savedBrushes, saveBrushes } from './brushes'
import './brushes.css'

/** How someone holds the device. It belongs to the person, not to the project. */
export type Hand = { feel: PressureFeel; fingers: FingerMode }
const handKey = 'forma-pen'
export function useHand() {
  const [hand, set] = useState<Hand>(() => {
    let saved: Partial<Hand> = {}
    try {
      saved = JSON.parse(localStorage.getItem(handKey) || '{}') || {}
    } catch {
      // Start from the usual settings.
    }
    return {
      feel: pressureFeels.find((f) => f === saved.feel) || 'Normal',
      fingers: fingerModes.find((f) => f === saved.fingers) || 'Auto',
    }
  })
  const change = (next: Partial<Hand>) => {
    const all = { ...hand, ...next }
    set(all)
    try {
      localStorage.setItem(handKey, JSON.stringify(all))
    } catch {
      // Without storage the choice lasts until the page closes.
    }
  }
  return [hand, change] as const
}

const groups = [...new Set(brushes.map((b) => b.group))]
const width = 118,
  height = 38
export const Picture = memo(function Picture({ brush }: { brush: BrushSetup }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    // One at a time, so opening the panel never holds up a stroke.
    const timer = setTimeout(() => {
      const c = ref.current
      if (!c) return
      const zoom = Math.min(2, window.devicePixelRatio || 1),
        picture = brushPicture(brush, width, height, zoom)
      c.width = picture.width
      c.height = picture.height
      c.getContext('2d')?.drawImage(picture, 0, 0)
    })
    return () => clearTimeout(timer)
  }, [brush])
  return <canvas ref={ref} aria-hidden="true" />
})

type Props = {
  setup: BrushSetup
  set: (change: Partial<BrushSetup>) => void
  picked: string
  pick: (b: Brush) => void
  tell: (message: string) => void
}
export function BrushPanel({ setup, set, picked, pick, tell }: Props) {
  const [mine, keep] = useState(savedBrushes)
  const all = [...brushes, ...mine],
    chosen = all.find((b) => b.id === picked)
  const [group, browse] = useState(chosen?.group || groups[0])
  const [name, rename] = useState('')
  const tabs = mine.length ? [...groups, 'Mine'] : groups
  const shown = tabs.includes(group) ? group : groups[0]
  const style = setup.style || plainStyle
  const feel = (change: Partial<BrushStyle>) => set({ style: { ...style, ...change } })
  const share = (label: string, key: 'flow' | 'scatter' | 'vary' | 'turn' | 'pressSize' | 'pressFlow' | 'tilt' | 'wet' | 'roundness' | 'spacing' | 'grainDepth', max = 100, min = 0) => (
    <Slider
      label={label}
      value={Math.round(style[key] * 100)}
      min={min}
      max={max}
      reset={Math.round((chosen?.style || plainStyle)[key] * 100)}
      set={(v) => feel({ [key]: v / 100 })}
      unit="%"
    />
  )
  function store(list: Brush[]) {
    try {
      saveBrushes(list)
      keep(list)
      return true
    } catch {
      tell('This browser has no room to save another brush.')
      return false
    }
  }
  function save() {
    const b: Brush = { ...setup, id: nano(), group: 'Mine', name: name.trim() || (chosen?.name || 'Brush') + ' copy' }
    if (!store([...mine, b])) return
    rename('')
    pick(b)
    browse('Mine')
    tell('Saved “' + b.name + '” on this device.')
  }
  return (
    <>
      <div className="br-groups" role="group" aria-label="Brush types">
        {tabs.map((t) => (
          <button key={t} className="s-chip" aria-pressed={t === shown} onClick={() => browse(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="br-list" role="group" aria-label={shown + ' brushes'}>
        {all
          .filter((b) => b.group === shown)
          .map((b) => (
            <button key={b.id} aria-pressed={b.id === picked} onClick={() => pick(b)}>
              <Picture brush={b} />
              <span>{b.name}</span>
            </button>
          ))}
      </div>
      <Slider
        label="Brush size"
        value={setup.size}
        min={1}
        max={Math.max(500, setup.size)}
        set={(size) => set({ size })}
        reset={chosen?.size ?? 42}
        unit="px"
      />
      <Slider
        label="Softness"
        value={setup.softness}
        set={(softness) => set({ softness })}
        reset={chosen?.softness ?? 20}
        unit="%"
      />
      <Slider
        label="Opacity"
        value={setup.opacity}
        min={1}
        set={(opacity) => set({ opacity })}
        reset={chosen?.opacity ?? 100}
        unit="%"
      />
      <Slider
        label="Smoothing"
        value={setup.smoothing}
        set={(smoothing) => set({ smoothing })}
        reset={chosen?.smoothing ?? 15}
        unit="%"
      />
      <Group title="Customize brush" initial={false}>
        <Select
          label="Tip"
          value={style.tip}
          values={brushTips}
          set={(tip) => feel({ tip, follow: tip === 'bristle' || tip === 'leaf' })}
        />
        {share('Flow', 'flow', 100, 1)}
        {share('Spacing', 'spacing', 200, 1)}
        {share('Scatter', 'scatter', 200)}
        {share('Size variation', 'vary', 95)}
        {share('Random turn', 'turn')}
        {share('Roundness', 'roundness', 100, 5)}
        <Slider label="Angle" value={style.angle} min={-180} max={180} set={(angle) => feel({ angle })} unit="°" />
        <Select
          label="Surface"
          value={style.grain || 'none'}
          values={['none', ...brushGrains] as const}
          set={(g) => feel(g === 'none' ? { grain: undefined } : { grain: g, grainDepth: style.grainDepth || 0.8 })}
        />
        {style.grain && (
          <>
            {share('Texture strength', 'grainDepth')}
            <Slider
              label="Texture size"
              value={Math.round(style.grainSize)}
              min={40}
              max={1500}
              reset={chosen?.style?.grainSize ?? 200}
              set={(grainSize) => feel({ grainSize })}
              unit="px"
            />
          </>
        )}
        {share('Wet edges', 'wet')}
        {share('Pressure to size', 'pressSize')}
        {share('Pressure to flow', 'pressFlow')}
        {share('Tilt shading', 'tilt')}
        <button className="s-chip" aria-pressed={setup.taper} onClick={() => set({ taper: !setup.taper })}>
          Thin out fast lines
        </button>
        <div className="br-save">
          <input
            aria-label="Brush name"
            placeholder={(chosen?.name || 'Brush') + ' copy'}
            value={name}
            maxLength={40}
            onChange={(e) => rename(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button className="s-chip" onClick={save}>
            <Plus size={13} /> Save brush
          </button>
          {chosen?.group === 'Mine' && (
            <IconButton
              label={'Delete ' + chosen.name}
              icon={Trash2}
              size={14}
              run={() => {
                if (store(mine.filter((b) => b.id !== picked))) pick(brushes[0])
              }}
            />
          )}
        </div>
      </Group>
    </>
  )
}

export function PenPanel({ hand, set }: { hand: Hand; set: (next: Partial<Hand>) => void }) {
  return (
    <Group title="Pen and touch" initial={false}>
      <span className="br-label">Pen pressure</span>
      <Tabs label="Pen pressure" options={pressureFeels} value={hand.feel} set={(feel) => set({ feel })} />
      <span className="br-label">One finger</span>
      <Tabs label="One finger" options={fingerModes} value={hand.fingers} set={(fingers) => set({ fingers })} />
      <Help>
        On Auto, fingers paint until you use a pen. After that they move the canvas, and a resting palm is ignored.
        Pinch to zoom, tap two fingers to undo and three to redo. A pen’s eraser end erases, and its side button picks
        a color.
      </Help>
    </Group>
  )
}
