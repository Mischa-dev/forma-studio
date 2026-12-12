import { useState, useRef, useEffect } from 'react'
import {
  CircleDashed,
  Crop,
  Layers2,
  Blend,
  Contrast,
  Lasso,
  ScanLine,
  ChevronDown,
  ChevronUp,
  Bandage,
  Slice,
  X,
  SquareDashed,
  WandSparkles,
  Copy,
  PaintBucket,
  SlidersHorizontal,
} from 'lucide-react'
import { type Workbench } from '../suite/workbench'
import { type Point, clamp } from '../suite/model'
import { type View, dist } from '../suite/geometry'
import { type Ctx, outline } from '../suite/render'
import { type Gesture, type StagePoint } from '../suite/Stage'
import {
  type Command,
  Help,
  IconButton,
  Popup,
  Group,
  Slider,
  Color,
  Num,
  Tabs,
  Select,
} from '../suite/widgets'
import {
  type Area,
  type Operation,
  type Picker,
  type Patch,
  shape,
  drawArea,
  refine,
  applySelection,
  sampleSelection,
  selectedArea,
  stamp,
} from './pixels'
import { draw } from '../suite/media'
import './selection.css'

const pickers = [
  ['Rectangle', SquareDashed],
  ['Ellipse', CircleDashed],
  ['Lasso', Lasso],
  ['Wand', WandSparkles],
] as const
const operations = ['New', 'Add', 'Subtract', 'Intersect'] as const
function dash(ctx: Ctx, z: number, path?: Path2D) {
  ctx.lineWidth = 1.8 / z
  ctx.strokeStyle = '#090b10ee'
  if (path) ctx.stroke(path)
  else ctx.stroke()
  ctx.lineWidth = 1.2 / z
  ctx.strokeStyle = '#ffffff'
  ctx.setLineDash([5 / z, 4 / z])
  if (path) ctx.stroke(path)
  else ctx.stroke()
}
type Settings = {
  w: Workbench
  color: string
  paint: (value: string) => void
  brush: number
  radius: (n: number) => void
  active: boolean
  healing: boolean
  done: () => void
  open: () => void
  adjust: () => void
}
export function usePixels({ w, color, paint, brush, radius, active, healing, done, open, adjust }: Settings) {
  const d = w.d,
    s = w.s,
    i = w.record
  const [area, set] = useState<Area>(),
    [picker, choose] = useState<Picker>('Rectangle'),
    [mode, change] = useState<Operation>('New')
  const [merged, combine] = useState(true),
    [continuous, connect] = useState(true)
  const [tolerance, range] = useState(18),
    [width, amount] = useState(5),
    [overlay, shade] = useState(true)
  const drawing = useRef<Point[]>([])
  const stack = useRef<(Area | undefined)[]>([])
  const clear = () => {
    stack.current = []
    set(undefined)
    drawing.current = []
    change('New')
  }
  useEffect(() => {
    clear()
  }, [d.width, d.height, active, healing])
  function update(next?: Area) {
    if (next === area) return
    if (stack.current.length >= (d.width * d.height > 4e6 ? 1 : 4)) stack.current.shift()
    stack.current.push(area)
    set(next)
  }
  function refineEdge(op: 'grow' | 'shrink' | 'invert' | 'soften') {
    if (!area) return
    update(refine(d, area, op, width))
  }
  async function run(op: Patch) {
    if (!area) return
    const a = area
    await s.task(op === 'repair' ? 'Repairing selection…' : 'Applying selection…', async () => {
      await applySelection(w, a, op, color)
      clear()
      if (op === 'blur' || op === 'adjust') adjust()
      else done()
    })
  }
  const enabled = i && !i.locked
  const applyCommands: Command[] = [
    {
      name: 'Mask selected layer',
      icon: CircleDashed,
      run: () => run('mask'),
      disabled: !enabled,
      hint: 'Keep only this area. Replaces the mask.',
    },
    {
      name: 'Hide selection',
      icon: Slice,
      run: () => run('hide'),
      disabled: !enabled,
      keys: '⌫',
      hint: 'Hide this area with a new mask.',
    },
    { name: 'Copy merged to new layer', icon: Layers2, run: () => run('merged') },
    {
      name: 'Copy from selected layer',
      icon: Copy,
      run: () => run('copy'),
      disabled: !i || i.type === 'adjust',
    },
    { name: 'Fill on new layer', icon: PaintBucket, run: () => run('fill') },
    { name: 'Adjust selected area', icon: SlidersHorizontal, run: () => run('adjust') },
    { name: 'Blur background', icon: Blend, run: () => run('blur') },
    { name: 'Repair selection', icon: Bandage, run: () => run('repair') },
    { name: 'Crop to selection', icon: Crop, run: () => run('crop') },
  ]
  const cropPoint = (p: Point) => ({ x: clamp(p.x, 0, d.width), y: clamp(p.y, 0, d.height) })
  function pick(action: 'subject' | 'wand' | 'alpha', p: Point = { x: 0, y: 0 }, use = mode) {
    if (!active) open()
    const id = w.record?.id
    void s.task('Finding pixels…', async () => {
      const c = await sampleSelection(w, action, p, tolerance, continuous, action !== 'alpha' && merged)
      if (w.d !== d || w.record?.id !== id)
        throw Error('The project changed. Please try that selection again.')
      const next = selectedArea(d, c, area, use)
      if (!next) s.tell('No pixels matched. Adjust the tolerance or choose another point.')
      update(next)
    })
  }
  const refineCommands: Command[] = [
    {
      name: 'Select simple subject',
      icon: ScanLine,
      run: () => pick('subject'),
      hint: 'Best against a plain backdrop',
    },
    {
      name: 'Load layer transparency',
      icon: Layers2,
      disabled: !i || i.type === 'adjust',
      run: () => pick('alpha'),
    },
    {
      name: 'Invert selection',
      icon: Contrast,
      keys: '⇧ ⌘ I',
      disabled: !area,
      run: () => refineEdge('invert'),
    },
    ...(['grow', 'shrink', 'soften'] as const).map((op, k) => ({
      name: ['Expand', 'Contract', 'Feather'][k] + ' by ' + width + ' px',
      disabled: !area,
      run: () => refineEdge(op),
    })),
    { name: 'Selection tint', active: overlay, run: () => shade(!overlay) },
    { name: 'Undo selection step', disabled: !stack.current.length, run: () => set(stack.current.pop()) },
    { name: 'Deselect pixels', disabled: !area, run: clear, keys: 'Esc' },
  ]
  function begin(p: StagePoint): Gesture | true {
    const start = cropPoint(p)
    const how = p.event.altKey
      ? p.event.shiftKey
        ? 'Intersect'
        : 'Subtract'
      : p.event.shiftKey
        ? 'Add'
        : mode
    if (!healing && picker === 'Wand') {
      pick('wand', start, how)
      return true
    }
    drawing.current = [start]
    return {
      move: (q) => {
        const current = drawing.current
        if (healing || picker === 'Lasso') {
          if (current.length < 16000 && dist(start, q) >= 0.3 / q.z && dist(current.at(-1)!, q) > 0.9 / q.z)
            current.push(cropPoint(q))
        } else {
          let next = cropPoint(q)
          if (q.event.ctrlKey || q.event.metaKey) {
            const dx = next.x - start.x,
              dy = next.y - start.y
            const side = Math.min(Math.abs(dx), Math.abs(dy))
            next = { x: start.x + Math.sign(dx) * side, y: start.y + Math.sign(dy) * side }
          }
          drawing.current = [start, next]
        }
      },
      end: (_, cancelled) => {
        const points = drawing.current
        drawing.current = []
        if (cancelled) return
        if (healing) {
          void s.task('Healing spot…', async () => {
            const c = stamp(d),
              ctx = draw(c)
            ctx.scale(c.width / d.width, c.height / d.height)
            ctx.lineJoin = ctx.lineCap = 'round'
            ctx.lineWidth = brush
            ctx.fillStyle = ctx.strokeStyle = '#fff'
            ctx.beginPath()
            if (points.length === 1) {
              ctx.arc(points[0].x, points[0].y, brush / 2, 0, Math.PI * 2)
              ctx.fill()
            } else {
              outline(ctx, points, true)
              ctx.stroke()
            }
            const mask = selectedArea(d, c)
            if (mask)
              await applySelection(
                w,
                refine(d, mask, 'soften', clamp(brush * 0.055, 0.55, 8)) || mask,
                'repair',
                color,
              )
          })
          return
        }
        if (points.length < 2) {
          if (how === 'New') clear()
          return
        }
        const next = selectedArea(d, drawArea(d, picker, points), area, how)
        if (!next) s.tell('The selection is empty.')
        update(next)
      },
    }
  }
  function paintOverlay(ctx: Ctx, v: View, p?: StagePoint) {
    if (!active && !healing) return
    ctx.save()
    if (area) {
      if (overlay) {
        ctx.globalAlpha = 0.18
        ctx.drawImage(area.tint, 0, 0, d.width, d.height)
        ctx.globalAlpha = 1
      }
      dash(ctx, v.zoom, area.edges)
      ctx.setLineDash([])
    }
    const points = drawing.current
    if (healing) {
      if (points.length) {
        ctx.strokeStyle = '#fd8f6bad'
        ctx.lineCap = ctx.lineJoin = 'round'
        ctx.lineWidth = brush
        ctx.beginPath()
        outline(ctx, points, true)
        ctx.stroke()
      }
      if (p) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, brush / 2, 0, Math.PI * 2)
        dash(ctx, v.zoom)
      }
    } else if (points.length > 1) {
      shape(ctx, picker, points)
      ctx.fillStyle = '#ff9e724a'
      ctx.fill()
      dash(ctx, v.zoom)
    }
    ctx.restore()
  }
  function keys(k: string) {
    if (!active) return false
    if (k === 'escape' || k === 'mod+d') {
      if (area) {
        clear()
        return true
      }
      return false
    }
    if ((k === 'delete' || k === 'backspace') && area) {
      void run('hide')
      return true
    }
    if (k === 'mod+shift+i' && area) {
      refineEdge('invert')
      return true
    }
    if (k === 'mod+a') {
      update(
        selectedArea(
          d,
          drawArea(d, 'Rectangle', [
            { x: 0, y: 0 },
            { x: d.width, y: d.height },
          ]),
        ),
      )
      return true
    }
    if (k === 'mod+z' && stack.current.length) {
      set(stack.current.pop())
      return true
    }
    if (k === 'enter' && area) {
      void run('merged')
      return true
    }
    return false
  }
  const wand = picker === 'Wand'
  const context = healing ? (
    <>
      <Num label="Diameter" min={2} max={600} unit="px" value={brush} set={radius} />
      <span>Paint over a small spot to repair it on a new layer</span>
    </>
  ) : (
    <>
      {pickers.map(([name, Icon]) => (
        <IconButton
          key={name}
          label={name + ' selection'}
          icon={Icon}
          active={picker === name}
          run={() => choose(name)}
        />
      ))}
      <i />
      <Select label="Selection mode" value={mode} set={change} values={operations} hide />
      {wand && <Num label="Tolerance" min={0} max={100} unit="%" value={tolerance} set={range} />}
      <Popup commands={refineCommands} label="Refine selection">
        Refine <ChevronDown size={13} />
      </Popup>
      {area && (
        <Popup commands={applyCommands} label="Use selection" className="s-chip">
          Apply <ChevronDown size={13} />
        </Popup>
      )}
    </>
  )
  const properties = healing ? (
    <Group title="Spot repair" always>
      <Slider label="Diameter" min={2} max={600} unit="px" value={brush} set={radius} reset={42} />
      <Help>
        Brush over a blemish on a smooth surface. Forma blends nearby colors into a separate patch. For
        textures, use Clone stamp.
      </Help>
    </Group>
  ) : (
    <Group title="Pixel selection" always>
      <Tabs label="Selection operation" options={operations} value={mode} set={change} />
      <Slider label="Tolerance" value={tolerance} unit="%" set={range} reset={18} />
      <div className="s-grid2">
        <button className="s-chip" onClick={() => combine(!merged)} aria-pressed={merged}>
          Sample merged
        </button>
        <button
          className="s-chip"
          disabled={!wand}
          onClick={() => connect(!continuous)}
          aria-pressed={continuous}
        >
          Contiguous
        </button>
      </div>
      <button className="s-secondary" onClick={() => pick('subject')}>
        <ScanLine size={15} /> Select simple subject
      </button>
      <Help>
        Works best on a plain background. Shift adds. Alt subtracts. Ctrl or ⌘ constrains proportions.
      </Help>
      {area && (
        <>
          <Slider label="Edge width" min={1} max={128} value={width} unit="px" set={amount} reset={5} />
          <div className="s-looks">
            {['grow', 'shrink', 'soften'].map((op, k) => (
              <button
                className="s-chip"
                key={op}
                onClick={() => refineEdge(op as 'grow' | 'shrink' | 'soften')}
              >
                {['Expand', 'Contract', 'Feather'][k]}
              </button>
            ))}
          </div>
          <div className="s-grid2">
            <button className="s-chip" onClick={() => refineEdge('invert')}>
              Invert
            </button>
            <button className="s-chip" aria-pressed={overlay} onClick={() => shade(!overlay)}>
              Tint
            </button>
          </div>
          <Color label="Fill color" value={color} set={paint} />
          <Popup label="Apply selection" commands={applyCommands} className="s-secondary">
            Use selected pixels <ChevronDown size={14} />
          </Popup>
        </>
      )}
    </Group>
  )
  const quick = active && area && (
    <div className="p-quick">
      <span>
        {area.box.w} × {area.box.h}
      </span>
      <IconButton icon={Layers2} label="Lift visible pixels" run={() => run('merged')}>
        <span className="s-optional">Lift</span>
      </IconButton>
      <IconButton icon={CircleDashed} label="Apply layer mask" disabled={!enabled} run={() => run('mask')}>
        <span className="s-optional">Mask</span>
      </IconButton>
      <IconButton icon={SlidersHorizontal} label="Add masked adjustment" run={() => run('adjust')}>
        <span className="s-optional">Adjust</span>
      </IconButton>
      <Popup commands={[...applyCommands, ...refineCommands]} align="right" label="Selection actions">
        <ChevronUp size={16} />
      </Popup>
      <i />
      <IconButton icon={X} label="Clear pixel selection" run={clear} />
    </div>
  )
  return {
    begin,
    paintOverlay,
    keys,
    context,
    properties,
    quick,
    commands: active
      ? [...refineCommands, ...applyCommands.map((c) => ({ ...c, disabled: !area || c.disabled }))]
      : [],
  }
}
