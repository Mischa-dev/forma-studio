import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import {
  BoxSelect,
  Eraser,
  Feather,
  UserRound,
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
import {
  type Words,
  ObjectFinder,
  findSubject,
  hairReach,
  likely,
  outlineOf,
  patiently,
  refineHair,
} from './assist'
import type { Answer } from '../vision/types'
import { draw } from '../suite/media'
import './selection.css'

const pickers = [
  ['Object', BoxSelect],
  ['Rectangle', SquareDashed],
  ['Ellipse', CircleDashed],
  ['Lasso', Lasso],
  ['Wand', WandSparkles],
  ['Hair', Feather],
] as const
const sizes = ['Part', 'More', 'Whole'] as const
const repairs = ['Smart fill', 'Quick blend'] as const
const operations = ['New', 'Add', 'Subtract', 'Intersect'] as const
type ObjectChoice = { answers: Answer[]; at: number; before?: Area; how: Operation }
type SelectionStep = { area?: Area; found?: ObjectChoice }
const empty = { steps: [{}] as SelectionStep[], index: 0 }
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
  const [history, remember] = useState(empty),
    [picker, choose] = useState<Picker>('Rectangle'),
    [mode, change] = useState<Operation>('New')
  const { steps, index } = history
  const { area, found } = steps[index]
  const [repairing, method] = useState<(typeof repairs)[number]>('Smart fill')
  const finder = useRef<ObjectFinder>(undefined)
  useEffect(() => () => finder.current?.close(), [])
  const [merged, combine] = useState(true),
    [continuous, connect] = useState(true)
  const [tolerance, range] = useState(18),
    [width, amount] = useState(5),
    [overlay, shade] = useState(true)
  const drawing = useRef<Point[]>([])
  const clear = () => {
    remember(empty)
    drawing.current = []
    change('New')
  }
  useLayoutEffect(() => {
    clear()
  }, [s, d.width, d.height, active, healing])
  // An edit such as changing layer opacity takes priority in document history.
  // Keep the current region available as long as the canvas still fits it.
  useLayoutEffect(() => {
    if (!active) return
    remember((h) => {
      if (h.steps.length === 1) return h
      const { area } = h.steps[h.index]
      return area ? { steps: [{ area }], index: 0 } : empty
    })
  }, [d])
  const undo = index > 0 ? () => remember({ steps, index: index - 1 }) : undefined
  const redo = index + 1 < steps.length ? () => remember({ steps, index: index + 1 }) : undefined
  useLayoutEffect(() => {
    if (active && (undo || redo)) return s.toolHistory({ label: 'selection step', undo, redo })
  }, [s, active, history])
  function update(next?: Area, choice?: ObjectChoice, replace = false) {
    if (next === area && !choice) return
    // Count both directions toward the same limit. Each step holds a full alpha mask.
    const end = replace ? index : index + 1
    const limit = d.width * d.height > 4e6 ? 1 : 4
    const kept = steps.slice(Math.max(0, end - limit), end)
    remember({ steps: [...kept, { area: next, found: choice }], index: kept.length })
  }
  function deselect() {
    update()
    change('New')
  }
  function selectAll() {
    update(
      selectedArea(
        d,
        drawArea(d, 'Rectangle', [
          { x: 0, y: 0 },
          { x: d.width, y: d.height },
        ]),
      ),
    )
  }
  function refineEdge(op: 'grow' | 'shrink' | 'invert' | 'soften') {
    if (!area) return
    update(refine(d, area, op, width))
  }
  async function run(op: Patch) {
    if (!area) return
    const a = area
    const slow = op === 'fill gap' || (a.fine && (op === 'merged' || op === 'copy'))
    const apply = async (say?: Words, signal?: AbortSignal) => {
      await applySelection(w, a, op, color, say, signal)
      clear()
      if (op === 'blur' || op === 'adjust') adjust()
      else if (op !== 'fill gap') done()
    }
    if (slow) await patiently(w, op === 'fill gap' ? 'Filling the gap' : 'Cleaning up the edges', apply)
    else await s.task(op === 'repair' ? 'Repairing selection…' : 'Applying selection…', () => apply())
  }
  const layer = merged || !i || i.type === 'adjust' ? undefined : i
  /** Changing the picture while it is being studied would put the answer in the wrong place. */
  const unchanged = (signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (w.d !== d) throw Error('The project changed. Please try that selection again.')
  }
  function subject() {
    if (!active) open()
    void patiently(w, 'Finding the subject', async (say, signal) => {
      const c = await findSubject(w, layer, say, signal)
      unchanged(signal)
      const next = selectedArea(d, c, area, mode)
      if (!next) s.tell('The selection is empty.')
      update(next)
    })
  }
  function refineHairs(loose?: HTMLCanvasElement) {
    const a = area
    if (!a) return
    void patiently(w, 'Finding hair and fine edges', async (say, signal) => {
      // A brushed area says where to look, so leave the rest of the edge alone.
      const next = await refineHair(w, a, loose ? 2 : hairReach(a, width), layer, say, signal, loose)
      signal.throwIfAborted()
      update(next)
    })
  }
  async function useAnswer(choice: ObjectChoice) {
    const c = await outlineOf(w, layer, choice.answers[choice.at])
    unchanged()
    const next = selectedArea(d, c, choice.before, choice.how)
    if (!next) s.tell('The selection is empty.')
    return next
  }
  function pickObject(points: Point[], how: Operation) {
    const [a, b = a] = points
    const boxed = Math.hypot(b.x - a.x, b.y - a.y) > Math.min(d.width, d.height) * 0.012
    void patiently(w, 'Finding the object', async (say, signal) => {
      finder.current ??= new ObjectFinder()
      const answers = await finder.current.find(
        w,
        layer,
        boxed
          ? {
              clicks: [],
              box: [
                Math.min(a.x, b.x) / d.width,
                Math.min(a.y, b.y) / d.height,
                Math.max(a.x, b.x) / d.width,
                Math.max(a.y, b.y) / d.height,
              ],
            }
          : { clicks: [{ x: a.x / d.width, y: a.y / d.height, keep: true }] },
        say,
        signal,
      )
      if (!answers.length) throw Error('Nothing stood out there. Try drawing a box around it.')
      const choice = { answers, at: likely(answers), before: area, how }
      const next = await useAnswer(choice)
      signal.throwIfAborted()
      update(next, answers.length > 1 ? choice : undefined)
    })
  }
  function resizeObject(at: number) {
    if (!found) return
    const choice = { ...found, at }
    void s.task('Finding the object…', async () => {
      // This replaces the last pick, so undo still returns to what came before it.
      update(await useAnswer(choice), choice, true)
    })
  }
  const enabled = i && !i.locked
  const applyCommands: Command[] = [
    {
      name: 'Remove and fill',
      icon: Eraser,
      run: () => run('fill gap'),
      keys: '⇧ ⌫',
      hint: 'Fill the gap with what was probably behind it.',
    },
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
  const objects: Command = {
    name: 'Select an object',
    icon: BoxSelect,
    run: () => {
      if (!active) open()
      choose('Object')
    },
    hint: 'Click something in the picture, then remove, move or recolor it',
  }
  const refineCommands: Command[] = [
    objects,
    { name: 'Select all pixels', keys: '⌘ A', run: selectAll },
    {
      name: 'Select subject',
      icon: UserRound,
      run: subject,
      hint: 'The person, animal or thing the picture is about',
    },
    {
      name: 'Refine hair and edges',
      icon: Feather,
      disabled: !area,
      run: () => refineHairs(),
      hint: 'Pick out single hairs, fur and soft edges',
    },
    {
      name: 'Select plain backdrop subject',
      icon: ScanLine,
      run: () => pick('subject'),
      hint: 'Quick, for drawings and products on one color',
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
    { name: 'Deselect pixels', disabled: !area, run: deselect, keys: 'Esc' },
  ]
  // The workspace already includes the active undo and redo in command search.
  const refineMenu: Command[] = [
    ...refineCommands,
    { name: 'Undo selection step', disabled: !undo, run: s.undo, keys: '⌘ Z' },
    { name: 'Redo selection step', disabled: !redo, run: s.redo, keys: '⇧ ⌘ Z' },
  ]
  function brushArea(points: Point[]) {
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
    return c
  }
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
      // A second finger cancels the tap and starts a pinch or undo gesture.
      return {
        end: (_, cancelled) => {
          if (!cancelled) pick('wand', start, how)
        },
      }
    }
    if (!healing && picker === 'Hair' && !area) {
      s.tell('Select the subject first, then brush over loose hair.')
      return true
    }
    const brushed = healing || picker === 'Hair'
    drawing.current = [start]
    return {
      move: (q) => {
        const current = drawing.current
        if (brushed || picker === 'Lasso') {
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
        if (brushed) {
          const c = brushArea(points)
          if (!healing) return refineHairs(c)
          const mask = selectedArea(d, c)
          if (!mask) return
          if (repairing === 'Smart fill')
            void patiently(w, 'Filling the gap', (say, signal) =>
              applySelection(w, mask, 'fill gap', color, say, signal),
            )
          else
            void s.task('Healing spot…', () =>
              applySelection(
                w,
                refine(d, mask, 'soften', clamp(brush * 0.055, 0.55, 8)) || mask,
                'repair',
                color,
              ),
            )
          return
        }
        if (picker === 'Object') {
          pickObject(points, how)
          return
        }
        if (points.length < 2) {
          if (how === 'New') deselect()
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
    if (healing || picker === 'Hair') {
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
        deselect()
        return true
      }
      return false
    }
    if (picker === 'Hair' && (k === '[' || k === ']')) {
      radius(clamp(brush + (k === '[' ? -1 : 1) * Math.max(1, Math.round(brush * 0.2)), 2, 600))
      return true
    }
    if ((k === 'shift+delete' || k === 'shift+backspace') && area) {
      void run('fill gap')
      return true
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
      selectAll()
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
      <Select label="Repair method" value={repairing} set={method} values={repairs} hide />
      <span className="p-tip">
        {repairing === 'Smart fill'
          ? 'Paint over anything you want gone, shadow included'
          : 'Paint over a small spot on a smooth surface'}
      </span>
    </>
  ) : (
    <>
      {pickers.map(([name, Icon]) => (
        <IconButton
          key={name}
          label={name === 'Hair' ? 'Hair brush' : name + ' selection'}
          icon={Icon}
          active={picker === name}
          run={() => choose(name)}
        />
      ))}
      <i />
      <Select label="Selection mode" value={mode} set={change} values={operations} hide />
      <button className="s-chip" onClick={subject}>
        <UserRound size={14} /> Select subject
      </button>
      {picker === 'Hair' && <Num label="Diameter" min={2} max={600} unit="px" value={brush} set={radius} />}
      {wand && <Num label="Tolerance" min={0} max={100} unit="%" value={tolerance} set={range} />}
      <Popup commands={refineMenu} label="Refine selection">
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
    <Group title="Remove and repair" always>
      <Tabs label="Repair method" options={repairs} value={repairing} set={method} />
      <Slider label="Diameter" min={2} max={600} unit="px" value={brush} set={radius} reset={42} />
      <Help>
        {repairing === 'Smart fill'
          ? 'Brush over a person, object or mark, along with its shadow. Forma fills the gap to match what is around it, on a new layer. It works best when the background is not too busy, and can take up to a minute.'
          : 'Brush over a blemish on a smooth surface. Nearby colors blend into a separate patch right away.'}
      </Help>
    </Group>
  ) : (
    <Group
      title="Pixel selection"
      always
      trail={
        <span className="p-selection-bounds" role="status" aria-label="Selection bounds">
          {area ? area.box.w + ' × ' + area.box.h + ' px' : 'No selection'}
        </span>
      }
    >
      <Tabs label="Selection operation" options={operations} value={mode} set={change} />
      {picker === 'Hair' ? (
        <Slider label="Diameter" min={2} max={600} unit="px" value={brush} set={radius} reset={42} />
      ) : (
        <Slider label="Tolerance" value={tolerance} unit="%" set={range} reset={18} />
      )}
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
      <button className="s-secondary" onClick={subject}>
        <UserRound size={15} /> Select subject
      </button>
      <Help>
        {picker === 'Object'
          ? 'Click a thing, or drag a box around it. Shift adds. Alt subtracts.'
          : picker === 'Hair'
            ? 'Brush over loose hair or fur. Use [ and ] to change the diameter.'
            : 'Shift adds. Alt subtracts. Ctrl or ⌘ constrains proportions.'}
      </Help>
      {area && (
        <>
          <button className="s-secondary" onClick={() => refineHairs()}>
            <Feather size={15} /> Refine hair and edges
          </button>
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
    <div className="p-quick" role="group" aria-label="Selected pixels">
      <span>
        {area.box.w} × {area.box.h}
      </span>
      {found && (
        <Tabs
          label="How much to select"
          options={sizes.slice(-found.answers.length)}
          value={sizes.slice(-found.answers.length)[found.at]}
          set={(size) => resizeObject(sizes.slice(-found.answers.length).indexOf(size))}
        />
      )}
      <IconButton icon={Eraser} label="Remove and fill" run={() => run('fill gap')}>
        <span className="s-optional">Remove</span>
      </IconButton>
      <IconButton icon={Feather} label="Refine hair and edges" run={() => refineHairs()}>
        <span className="s-optional">Refine</span>
      </IconButton>
      <IconButton icon={Layers2} label="Lift visible pixels" run={() => run('merged')}>
        <span className="s-optional">Lift</span>
      </IconButton>
      <IconButton icon={CircleDashed} label="Apply layer mask" disabled={!enabled} run={() => run('mask')}>
        <span className="s-optional">Mask</span>
      </IconButton>
      <IconButton
        icon={SlidersHorizontal}
        cls="p-quick-adjust"
        label="Add masked adjustment"
        run={() => run('adjust')}
      >
        <span className="s-optional">Adjust</span>
      </IconButton>
      <Popup commands={[...applyCommands, ...refineMenu]} align="right" label="Selection actions">
        <ChevronUp size={16} />
      </Popup>
      <i />
      <IconButton icon={X} label="Clear pixel selection" run={deselect} />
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
      : [objects],
  }
}
