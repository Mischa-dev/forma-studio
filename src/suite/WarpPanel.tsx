import { useEffect, useState, useRef, useLayoutEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, Grid3X3, Undo2, Redo2, RotateCcw, SplitSquareHorizontal } from 'lucide-react'
import type { WorkProps } from './workbench'
import { clamp, type Warp, type Item, errorText } from './model'
import {
  type UV,
  type Brush,
  type Quad,
  convex,
  square,
  matrix,
  project,
  distort,
  liquify,
  unpackField,
  packField,
  emptyWarp,
} from './warp'
import { graphicsCard } from './gpu'
import { draw } from './media'
import { Help, Slider, Tabs, Select, Num, IconButton, trackPointer, cx } from './widgets'
import './warp.css'
type Draft = { warp: Warp; mesh?: Float32Array }
type Page = 'Pin' | 'Straighten' | 'Liquify' | 'Lens'
const corners = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const fromLayer = (i: Item): Draft => {
  const { field, ...warp } = i.warp || {}
  return { warp, mesh: field ? unpackField(field) : undefined }
}
const pin = (d: Draft) => d.warp.corners || square()
const supported = (i?: Item) => !!i && !i.locked && ['image', 'text', 'path', 'shape'].includes(i.type)
function Guide({
  points,
  active,
  grid,
  scale,
}: {
  points: Quad
  active: number
  grid: boolean
  scale: number
}) {
  const m = matrix({ corners: points, rectify: true })
  const pos = (x: number, y: number) => project(m, x, y).map((n) => n * 1000)
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
      {grid &&
        [1, 2, 3, 4, 5].map((n) => (
          <path
            key={n}
            d={'M' + pos(n / 6, 0) + ' L' + pos(n / 6, 1) + ' M' + pos(0, n / 6) + ' L' + pos(1, n / 6)}
            opacity={0.6}
            vectorEffect="non-scaling-stroke"
            stroke="white"
          />
        ))}
      {active >= 0 && (
        <polygon
          points={points.map((p) => p.map((x) => x * 1000).join(',')).join(' ')}
          vectorEffect="non-scaling-stroke"
          stroke="var(--accent)"
          fill="none"
          strokeWidth={1.5}
        />
      )}
    </svg>
  )
}
function Edit({ w, i }: WorkProps & { i: Item }) {
  const [draft, set] = useState(() => fromLayer(i))
  const ref = useRef(draft)
  const { warp, mesh } = draft
  const stack = useRef<{ past: Draft[]; next: Draft[]; group?: string | symbol; at: number }>({
    past: [],
    next: [],
    at: 0,
  })
  const [tab, show] = useState<Page>(warp.rectify ? 'Straighten' : 'Pin')
  const [active, choose] = useState(0)
  const [brush, select] = useState<Brush>('Push')
  const [size, radius] = useState(33),
    [strength, power] = useState(65)
  const [compare, before] = useState(false),
    [grid, lines] = useState(true)
  const [message, warn] = useState(''),
    [surface, preview] = useState<HTMLCanvasElement>()
  const target = useRef<HTMLCanvasElement>(null),
    small = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null),
    circle = useRef<HTMLElement>(null)
  const [space, resize] = useState({ width: 500, height: 450 })
  const pinning = tab === 'Pin' || tab === 'Straighten'
  const points = pin(draft)
  const zoom = Math.min((space.width - 36) / i.w, (space.height - 36) / i.h)
  const scale = Math.max(0.001, zoom)
  const width = Math.max(2, i.w * scale),
    height = Math.max(2, i.h * scale)
  const stale = !w.d.items.some(
    (q) =>
      q.id === i.id &&
      supported(q) &&
      q.source === i.source &&
      JSON.stringify(q.warp) === JSON.stringify(i.warp),
  )
  function write(next: Draft) {
    ref.current = next
    set(next)
  }
  function record(next: Draft, group?: string | symbol) {
    const h = stack.current,
      now = performance.now()
    // Small keyboard and numeric edits coalesce briefly. A drag stays one
    // undo step even when the user pauses or the next frame is delayed.
    if (!group || group !== h.group || (typeof group === 'string' && now - h.at > 600)) {
      h.past.push(ref.current)
      if (h.past.length > 40) h.past.shift()
    }
    h.group = group
    h.at = now
    h.next = []
    write(next)
    before(false)
  }
  function undo(forward = false) {
    const { past, next } = stack.current
    const value = (forward ? next : past).pop()
    if (value) {
      ;(forward ? past : next).push(ref.current)
      stack.current.group = undefined
      write(value)
      before(false)
      if (pinning) show(value.warp.rectify ? 'Straighten' : 'Pin')
    }
  }
  function patch(p: Partial<Warp>, key?: string | symbol) {
    record({ ...ref.current, warp: { ...ref.current.warp, ...p } }, key)
  }
  function corner(n: number, q: UV, key?: string | symbol) {
    const list = pin(ref.current).slice() as Quad
    list[n] = q
    if (convex(list)) patch({ corners: list }, key)
  }
  function display(page: Page) {
    show(page)
    before(false)
    if ((page === 'Pin' || page === 'Straighten') && !!warp.rectify !== (page === 'Straighten'))
      patch({ rectify: page === 'Straighten' })
  }
  function commit() {
    if (stale) return
    const field = mesh && packField(mesh)
    const result = { ...warp, field }
    w.s.patch(i.id, { warp: emptyWarp(result) ? undefined : result }, 'Warp layer')
    w.close()
  }
  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => resize({ width: el.clientWidth, height: el.clientHeight })
    const obs = new ResizeObserver(measure)
    obs.observe(el)
    measure()
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    let live = true
    const paint = async () => {
      await w.media.ready({ ...w.d, items: [i] })
      if (!live) return
      const image = i.source ? w.media.images.get(i.source) : undefined
      preview(
        w.paint.layer({ ...i, warp: undefined }, Math.min(2, 930 / Math.max(i.w, i.h)), image, {
          plain: true,
        }),
      )
    }
    void paint().catch((e) => live && warn(errorText(e)))
    return () => {
      live = false
    }
  }, [i])
  useLayoutEffect(() => {
    if (!surface) return
    const main = target.current!,
      mini = small.current
    const raf = requestAnimationFrame(() => {
      try {
        const output = tab === 'Straighten' && mini ? mini : main
        const paint = (el: HTMLCanvasElement) => {
          if (el.width !== surface.width) el.width = surface.width
          if (el.height !== surface.height) el.height = surface.height
          const g = draw(el, !graphicsCard())
          g.clearRect(0, 0, el.width, el.height)
          g.drawImage(surface, 0, 0)
        }
        if (output !== main) paint(main)
        paint(output)
        if (!compare || output !== main) distort(output, warp, mesh)
      } catch (e) {
        warn(errorText(e))
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [surface, warp, mesh, compare, tab])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
      } else if (e.key === '[' || e.key === ']') {
        e.preventDefault()
        radius((n) => clamp(n + (e.key === ']' ? 2 : -2), 5, 100))
      } else if (
        e.key.startsWith('Arrow') &&
        pinning &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const [x, y] = points[active]
        corner(
          active,
          [
            clamp(x + (step * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'))) / i.w, 0, 1),
            clamp(y + (step * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'))) / i.h, 0, 1),
          ],
          'arrows',
        )
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  function pointer(e: ReactPointerEvent<HTMLDivElement>) {
    if (!surface || compare || tab === 'Lens' || e.button !== 0) return
    const box = e.currentTarget.getBoundingClientRect()
    const pos = (p: PointerEvent): UV => [
      clamp((p.clientX - box.left) / box.width, 0, 1),
      clamp((p.clientY - box.top) / box.height, 0, 1),
    ]
    const group = Symbol('stroke')
    let last = pos(e.nativeEvent)
    if (pinning) {
      const distance = points.map(([x, y]) => Math.hypot((x - last[0]) * width, (y - last[1]) * height))
      const n = distance.indexOf(Math.min(...distance))
      choose(n)
      if (distance[n] > 16) corner(n, last, group)
      trackPointer(e, (event) => corner(n, pos(event), group))
      return
    }
    const aspect = i.w / i.h,
      scaleX = Math.max(1, aspect),
      scaleY = Math.max(1, 1 / aspect)
    function stroke(event: PointerEvent, first = false) {
      const p = pos(event)
      const dx = p[0] - last[0],
        dy = p[1] - last[1]
      const len = Math.hypot(dx * scaleX, dy * scaleY),
        r = size / 200
      if ((first && brush === 'Push') || (!first && len < 0.000002)) return
      const steps = clamp(Math.ceil((len / r) * 3), 1, 64)
      let field = ref.current.mesh || unpackField()
      let a = last
      const mode = event.shiftKey ? 'Restore' : brush
      for (let n = 1; n <= steps; n++) {
        const b: UV = [last[0] + (dx * n) / steps, last[1] + (dy * n) / steps]
        const pressure = event.pointerType === 'pen' ? Math.max(0.05, event.pressure) : 1
        field = liquify(field, mode, a, b, aspect, r, (pressure * strength) / 100, event.altKey)
        a = b
      }
      last = p
      record({ warp: ref.current.warp, mesh: field }, group)
    }
    stroke(e.nativeEvent, true)
    trackPointer(e, (ev) => stroke(ev))
  }

  const diameter = (size / 100) * Math.min(width, height)
  return (
    <>
      <div className="wr-bar">
        <div className="s-strip">
          <IconButton
            icon={Undo2}
            label="Undo warp edit"
            disabled={!stack.current.past.length}
            run={() => undo()}
          />
          <IconButton
            icon={Redo2}
            label="Redo warp edit"
            disabled={!stack.current.next.length}
            run={() => undo(true)}
          />
          <IconButton
            icon={RotateCcw}
            label="Reset warp"
            run={() => {
              record({ warp: {} })
              show('Pin')
            }}
          />
        </div>
        <div className="grow" />
        <IconButton icon={Grid3X3} active={grid} label="Warp grid" run={() => lines(!grid)} />
        <IconButton
          icon={SplitSquareHorizontal}
          active={compare}
          label="Show unwarped source"
          run={() => before(!compare)}
        >
          Original
        </IconButton>
      </div>
      <div className="wr-wrap">
        <div className="wr-stage" ref={stage}>
          <div
            className={cx('wr-work', 'checker', !compare && tab === 'Liquify' && 'paint')}
            style={{ width, height }}
            onPointerDown={pointer}
            onPointerMove={(e) => {
              if (!circle.current) return
              const box = e.currentTarget.getBoundingClientRect()
              circle.current.style.left = e.clientX - box.left + 'px'
              circle.current.style.top = e.clientY - box.top + 'px'
            }}
          >
            <canvas aria-label="Warp preview" ref={target} />
            {!compare && (grid || pinning) && (
              <Guide
                points={pinning ? points : square()}
                grid={grid}
                scale={scale}
                active={pinning ? active : -1}
              />
            )}
            {pinning &&
              !compare &&
              points.map(([x, y], j) => (
                <b key={j} data-active={j === active} style={{ left: x * 100 + '%', top: y * 100 + '%' }} />
              ))}
            {tab === 'Liquify' && !compare && (
              <i ref={circle} style={{ width: diameter, height: diameter }} />
            )}
          </div>
          {compare && <span>Original</span>}
        </div>
        <div className="wr-controls">
          <Tabs
            label="Warp mode"
            options={['Pin', 'Straighten', 'Liquify', 'Lens']}
            value={tab}
            set={display}
          />
          {pinning ? (
            <>
              <Help>
                {tab === 'Straighten'
                  ? 'Mark the four corners of a tilted surface. The result below fills the layer.'
                  : 'Drag the corners to fit your layer onto a surface. Arrow keys nudge the active corner.'}
              </Help>
              <div className="s-grid2">
                {corners.map((label, n) => (
                  <button className="s-chip" key={n} aria-pressed={active === n} onClick={() => choose(n)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="s-grid2">
                {(['X', 'Y'] as const).map((label, n) => (
                  <Num
                    compact
                    key={label}
                    label={'Corner ' + label}
                    caption={label}
                    unit="%"
                    value={points[active][n] * 100}
                    min={0}
                    max={100}
                    step={0.1}
                    set={(value) => {
                      const next = points[active].slice() as UV
                      next[n] = value / 100
                      corner(active, next, label + active)
                    }}
                  />
                ))}
              </div>
              <button className="s-chip" onClick={() => patch({ corners: undefined })}>
                Reset corners
              </button>
              {tab === 'Straighten' && (
                <canvas className="wr-result checker" aria-label="Straightened result" ref={small} />
              )}
            </>
          ) : tab === 'Liquify' ? (
            <>
              <Select
                label="Brush"
                values={['Push', 'Bloat', 'Pinch', 'Twirl', 'Restore']}
                value={brush}
                set={select}
              />
              <Slider label="Diameter" reset={33} value={size} min={5} unit="%" set={radius} />
              <Slider label="Strength" reset={65} value={strength} min={1} unit="%" set={power} />
              <button className="s-chip" disabled={!mesh} onClick={() => record({ warp })}>
                Reset brush strokes
              </button>
              <Help>
                Drag to sculpt. Hold Shift to restore the original shape, or Alt to reverse the brush. Use [
                and ] to adjust diameter.
              </Help>
            </>
          ) : (
            <>
              <Slider
                label="Distortion"
                value={(warp.lens || 0) * 100}
                set={(n) => patch({ lens: n / 100 }, 'lens')}
                min={-80}
                max={80}
              />
              <Slider
                label="Zoom"
                unit="%"
                min={50}
                max={200}
                value={(warp.zoom || 1) * 100}
                reset={100}
                set={(n) => patch({ zoom: n / 100 }, 'zoom')}
              />
              <button className="s-chip" onClick={() => patch({ zoom: undefined, lens: undefined })}>
                Reset lens
              </button>
              <Help>Correct barrel or pincushion distortion. Increase zoom to hide the empty edges.</Help>
            </>
          )}
          <div className="grow" />
          <Help>Previewing the layer before paint, masks and color. Changes remain editable.</Help>
          {(message || stale) && (
            <p role="alert">
              {message || 'This layer changed. Close and reopen Warp to edit its current version.'}
            </p>
          )}
        </div>
      </div>
      <div className="wr-bar">
        <strong title={i.name}>{i.name}</strong>
        <button className="s-chip" onClick={w.close}>
          Cancel
        </button>
        <button className="s-action" onClick={commit} disabled={stale || !surface}>
          <Check size={14} />
          Apply warp
        </button>
      </div>
    </>
  )
}
export default function WarpPanel({ w }: WorkProps) {
  const [layer] = useState(() => w.record)
  if (!layer || !supported(layer)) return <Help>Select an unlocked image, text, shape or path.</Help>
  return <Edit i={layer} w={w} />
}
