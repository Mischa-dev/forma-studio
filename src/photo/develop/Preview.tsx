import {
  useRef,
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { ChevronsLeftRight, ZoomIn, ZoomOut, Triangle, Scan, Move, Pipette } from 'lucide-react'
import { clamp } from '../../suite/model'
import { cx, trackPointer, IconButton, Tabs } from '../../suite/widgets'
import type { UV, Pin, Proof, Histogram } from './profile'

export type Compare = 'Before' | 'Split' | 'After'
type Props = {
  before: Proof
  proof: Proof
  dimensions: number[]
  pin?: Pin
  pins: Pin[]
  set: (p: Partial<Pin>, key?: string) => void
  pick: (id: string) => void
  compare: Compare
  mode: (v: Compare) => void
  sample?: (p: UV) => void
  sampler: () => void
  clip: boolean
  toggle: () => void
  brush: number
  erase: boolean
  overlay: boolean
  tint: () => void
}

export function Graph({ data, clip, toggle }: { data: Histogram; clip: boolean; toggle: () => void }) {
  const peak = Math.max(...data.channels.map((c) => Math.max(...c.slice(2, -2))), 1)
  const line = (c: number[]) =>
    'M0 80 ' +
    c.map((n, j) => 'L' + j + ' ' + Math.max(0, 79 - Math.sqrt(n / peak) * 74)).join(' ') +
    ' L255 80 Z'
  return (
    <div className="pd-hist">
      <svg viewBox="0 0 255 80" preserveAspectRatio="none" role="img" aria-label="RGB histogram">
        {[0.25, 0.5, 0.75].map((t) => (
          <path className="pd-tick" d={'M' + t * 255 + ' 0v80'} key={t} />
        ))}
        {data.channels.map((values, j) => (
          <path key={j} d={line(values)} fill={['#f04d43', '#56bd77', '#405bfd'][j]} />
        ))}
      </svg>
      <button
        aria-description="Show clipped pixels. The first percentage is shadows and the second is highlights."
        aria-keyshortcuts="J"
        title="Clipping warnings · J"
        aria-pressed={clip}
        onClick={toggle}
      >
        <span>
          <Triangle size={10} />
          {(data.shadows * 100).toFixed(1)}%
        </span>
        <span>CLIPPING</span>
        <span>
          {(data.highlights * 100).toFixed(1)}%<Triangle size={10} />
        </span>
      </button>
    </div>
  )
}
function Display({ image, name }: { image: Proof; name: string }) {
  const el = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = el.current?.getContext('2d')
    ctx?.putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0)
  }, [image])
  return <canvas ref={el} aria-label={name} width={image.width} height={image.height} />
}
export function Preview({
  before,
  proof,
  pin,
  pins,
  set,
  pick,
  compare,
  mode,
  sample,
  sampler,
  clip,
  toggle,
  brush,
  erase,
  overlay,
  tint,
  dimensions,
}: Props) {
  const canvas = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const cursor = useRef<HTMLSpanElement>(null)
  const [zoom, setZoom] = useState(1),
    [pan, move] = useState([0, 0])
  const [hand, hold] = useState(false)
  const [[pw, ph], resize] = useState([600, 400])
  const [split, divide] = useState(0.5)
  const factor = Math.min((pw - 24) / before.width, (ph - 24) / before.height)
  const w = Math.max(1, before.width * factor * zoom),
    h = Math.max(1, before.height * factor * zoom)
  const limit = (x: number, y: number) => [
    clamp(x, -Math.max(0, (w - pw) / 2 + 20), Math.max(0, (w - pw) / 2 + 20)),
    clamp(y, -Math.max(0, (h - ph) / 2 + 20), Math.max(0, (h - ph) / 2 + 20)),
  ]
  const [left, top] = limit(pan[0], pan[1])
  function enlarge(k: number) {
    const n = clamp(k, 1, 10)
    setZoom(n)
    if (n <= 1) {
      hold(false)
      move([0, 0])
    }
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([r]) => resize([r.contentRect.width, r.contentRect.height]))
    observer.observe(panel.current!)
    return () => observer.disconnect()
  }, [])
  function point(e: { clientX: number; clientY: number }): UV {
    const p = canvas.current!.getBoundingClientRect()
    return [clamp((e.clientX - p.x) / p.width, 0, 1), clamp((e.clientY - p.y) / p.height, 0, 1)]
  }
  function translate(mask: Pin, dx: number, dy: number, dragging = false) {
    const u = clamp(dx, -Math.min(mask.a[0], mask.b[0]), 1 - Math.max(mask.a[0], mask.b[0]))
    const v = clamp(dy, -Math.min(mask.a[1], mask.b[1]), 1 - Math.max(mask.a[1], mask.b[1]))
    if (!dragging && !u && !v) return
    set({ a: [mask.a[0] + u, mask.a[1] + v], b: [mask.b[0] + u, mask.b[1] + v] }, 'position')
  }
  function position([x, y]: UV) {
    return Math.round(x * 100) + '% across, ' + Math.round(y * 100) + '% down.'
  }
  function nudge(e: KeyboardEvent, mask: Pin, extent = false) {
    if (e.altKey || e.ctrlKey || e.metaKey || mask.id !== pin?.id) return
    const step = e.shiftKey ? 0.1 : 0.01
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    if (!dx && !dy) return
    e.preventDefault()
    if (!extent) return translate(mask, dx, dy)
    const b: UV = [clamp(mask.b[0] + dx, 0, 1), clamp(mask.b[1] + dy, 0, 1)]
    if (b[0] === mask.b[0] && b[1] === mask.b[1]) return
    if (Math.hypot((b[0] - mask.a[0]) * w, (b[1] - mask.a[1]) * h) > 3) set({ b }, 'radius')
  }
  function modify(e: ReactPointerEvent, handle?: 'center' | 'radius') {
    if (!e.isPrimary || e.button > 1) return
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    if (e.button === 1 || hand || (!pin && !sample)) {
      if (zoom > 1) trackPointer(e, (_, dx, dy) => move(limit(left + dx, top + dy)))
      return
    }
    if (sample) {
      sample(p)
      return
    }
    if (!pin) return
    if (pin.shape === 'Brush') {
      const path: UV[] = [p]
      const show = () =>
        set(
          { brush: [...pin.brush, { erase: erase || e.altKey, radius: brush, points: [...path] }] },
          'brush',
        )
      if (pin.brush.length >= 1000 || pin.brush.reduce((n, s) => n + s.points.length, 0) >= 40000) return
      show()
      trackPointer(e, (ev) => {
        if (path.length >= 8000) return
        const q = point(ev),
          a = path.at(-1)!
        if (Math.hypot((q[0] - a[0]) * w, (q[1] - a[1]) * h) < Math.max(1, brush * Math.min(w, h) * 0.1))
          return
        path.push(q)
        show()
      })
      return
    }
    if (handle === 'center') {
      trackPointer(e, (_, dx, dy) => translate(pin, dx / w, dy / h, true))
    } else {
      const a = handle === 'radius' ? pin.a : p
      trackPointer(
        e,
        (ev) => {
          const b = point(ev)
          if (Math.hypot((b[0] - a[0]) * w, (b[1] - a[1]) * h) > 3) set({ a, b }, 'radius')
        },
        (ev) => {
          const b = point(ev)
          if (!handle && Math.hypot((b[0] - a[0]) * w, (b[1] - a[1]) * h) <= 3) {
            translate(pin, a[0] - pin.a[0], a[1] - pin.a[1])
          }
        },
      )
    }
  }
  const [ax, ay] = [w * (pin?.a[0] || 0), h * (pin?.a[1] || 0)]
  const [bx, by] = [w * (pin?.b[0] || 0), h * (pin?.b[1] || 0)]
  const radius = Math.hypot(bx - ax, by - ay)
  const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
  const drags = !!pin && !hand && !sample && compare !== 'Before'
  return (
    <div className="pd-live">
      <div
        className="pd-view"
        ref={panel}
        onWheel={(e) => {
          enlarge(zoom * (e.deltaY < 0 ? 1.16 : 0.86))
        }}
      >
        <div
          className="pd-image checker"
          ref={canvas}
          aria-label="Develop preview"
          style={{
            width: w,
            height: h,
            transform: 'translate(' + left + 'px,' + top + 'px)',
            cursor: sample
              ? 'crosshair'
              : drags
                ? pin.shape === 'Brush'
                  ? 'none'
                  : 'crosshair'
                : zoom > 1
                  ? 'grab'
                  : 'default',
          }}
          onPointerDown={(e) => {
            if (compare !== 'Before' || sample || hand || !pin) modify(e)
          }}
          onPointerMove={(e) => {
            if (!cursor.current) return
            const p = point(e)
            Object.assign(cursor.current.style, {
              left: p[0] * 100 + '%',
              top: p[1] * 100 + '%',
              visibility: 'visible',
            })
          }}
          onPointerLeave={() => {
            if (cursor.current) cursor.current.style.visibility = 'hidden'
          }}
        >
          <Display image={proof} name="Developed image" />
          {compare !== 'After' && (
            <div
              className="pd-before"
              style={{ clipPath: 'inset(0 ' + (compare === 'Before' ? 0 : (1 - split) * 100) + '% 0 0)' }}
            >
              <Display image={before} name="Unadjusted image" />
            </div>
          )}
          {drags && pin.shape !== 'Brush' && (
            <>
              <svg className="pd-geometry" width={w} height={h}>
                <g transform={'translate(' + ax + ' ' + ay + ') rotate(' + angle + ')'}>
                  {pin.shape === 'Radial' ? (
                    <>
                      <ellipse rx={radius} ry={radius * pin.ratio} />
                      <ellipse
                        rx={radius * (1 - pin.feather)}
                        ry={radius * pin.ratio * (1 - pin.feather)}
                        strokeDasharray="4 4"
                      />
                    </>
                  ) : (
                    [0, 0.5, 1].map((k) => (
                      <path
                        key={k}
                        d={'M' + radius * (0.5 + (k - 0.5) * pin.feather) + ' -20000v40000'}
                        strokeDasharray={k === 0.5 ? 'none' : '4 4'}
                      />
                    ))
                  )}
                  <path d={'M0 0H' + radius} />
                </g>
              </svg>
              {pins
                .filter((other) => other.shape !== 'Brush')
                .map((q) => (
                  <button
                    key={q.id}
                    aria-label={'Move ' + q.name}
                    aria-pressed={q.id === pin.id}
                    aria-description={
                      q.id === pin.id
                        ? position(q.a) + ' Move with arrow keys. Shift moves ten times farther.'
                        : 'Activate to select this mask.'
                    }
                    className={cx('pd-pin', q.id === pin.id && 'active')}
                    style={{ left: q.a[0] * w, top: q.a[1] * h }}
                    onKeyDown={(e) => nudge(e, q)}
                    onClick={() => {
                      if (q.id !== pin.id) pick(q.id)
                    }}
                    onPointerDown={(e) => {
                      if (q.id === pin.id) modify(e, 'center')
                      else {
                        e.stopPropagation()
                        pick(q.id)
                      }
                    }}
                  />
                ))}
              <button
                aria-label="Mask extent"
                aria-description={position(pin.b) + ' Resize with arrow keys. Shift moves ten times farther.'}
                className="pd-pin pd-end"
                style={{ left: bx, top: by }}
                onKeyDown={(e) => nudge(e, pin, true)}
                onPointerDown={(e) => modify(e, 'radius')}
              />
            </>
          )}
          {drags && pin.shape === 'Brush' && (
            <span
              ref={cursor}
              className={cx('pd-outline', erase && 'erase')}
              style={{ width: 2 * brush * Math.min(w, h), height: 2 * brush * Math.min(w, h) }}
            />
          )}
          {compare === 'Split' && (
            <button
              className="pd-divider"
              aria-label="Before and after divider"
              style={{ left: split * w }}
              onPointerDown={(e) => {
                e.stopPropagation()
                trackPointer(e, (m) => divide(clamp(point(m)[0], 0.02, 0.98)))
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                  divide(clamp(split + (e.key === 'ArrowLeft' ? -0.05 : 0.05), 0.02, 0.98))
              }}
            >
              <ChevronsLeftRight size={21} />
            </button>
          )}
        </div>
        {compare !== 'After' && <span className="pd-id">BEFORE</span>}
        {compare === 'Split' && <span className="pd-id pd-right">AFTER</span>}
        {sample && <div className="pd-tip">Pick a neutral midtone</div>}
      </div>
      <div className="pd-foot-tools">
        <Tabs label="Comparison" options={['Before', 'Split', 'After']} value={compare} set={mode} />
        <span className="grow" />
        {pin && <IconButton label="Mask overlay" icon={Scan} active={overlay} run={tint} />}
        <IconButton
          label="White balance picker"
          icon={Pipette}
          active={!!sample}
          run={() => {
            hold(false)
            sampler()
          }}
        />
        <IconButton label="Clipping warnings" icon={Triangle} active={clip} run={toggle} />
        <IconButton
          label="Pan picture"
          icon={Move}
          active={hand}
          run={() => hold(!hand)}
          disabled={zoom <= 1}
        />
        <IconButton label="Zoom out" icon={ZoomOut} run={() => enlarge(zoom / 1.35)} disabled={zoom <= 1} />
        <button
          className="s-chip"
          aria-label="Fit preview"
          title={dimensions.join(' × ')}
          onClick={() => {
            enlarge(1)
            hold(false)
          }}
        >
          {zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'}
        </button>
        <IconButton label="Zoom in" icon={ZoomIn} run={() => enlarge(zoom * 1.35)} disabled={zoom >= 10} />
      </div>
    </div>
  )
}
