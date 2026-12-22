import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Minus, Plus, RotateCcw, ScanSearch } from 'lucide-react'
import type { Item, MaskWindow } from '../suite/model'
import type { ObjectMatte } from '../suite/objectMatte'
import { fromSource, objectStencil } from '../suite/objects'
import { draw } from '../suite/media'
import { trackPointer, Help, Select, Slider } from '../suite/widgets'
import { type ObjectTool, details } from './useObject'

export const lasting = (s: number) =>
  s < 50 ? 'under a minute' : s < 90 ? 'about a minute' : 'about ' + Math.round(s / 60) + ' minutes'

/** The outline found so far, over the picture, with a dot for every click. */
export function ObjectGuide({
  tool,
  mask,
  matte,
  i,
  at,
  footage,
  width,
  height,
}: {
  tool: ObjectTool
  mask: MaskWindow
  matte?: ObjectMatte
  i: Item
  /** Seconds into the clip, and into its footage. */
  at: number
  footage: number
  width: number
  height: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [box, drag] = useState<{ x: number; y: number; w: number; h: number }>()
  useLayoutEffect(() => {
    const c = ref.current!,
      k = Math.min(2, devicePixelRatio)
    c.width = Math.round(width * k)
    c.height = Math.round(height * k)
    if (!matte) return
    const found = objectStencil(
      { mattes: { get: () => matte } },
      { ...i, warp: undefined },
      { ...mask, feather: 0 },
      i.start + at,
      c.width,
      c.height,
    )
    if (!found) return
    const g = draw(c)
    // A line around the shape: the shape drawn slightly to every side, less itself.
    for (let a = 0; a < 8; a++)
      g.drawImage(found, Math.cos((a * Math.PI) / 4) * 1.5 * k, Math.sin((a * Math.PI) / 4) * 1.5 * k)
    g.globalCompositeOperation = 'destination-out'
    g.drawImage(found, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 0.32
    g.drawImage(found, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = '#b59bff'
    g.fillRect(0, 0, c.width, c.height)
  }, [matte, mask.edge, i, at, width, height])
  function down(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation()
    if (e.button || tool.busy || tool.following) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    const keep = !(tool.take !== e.altKey)
    let moved: [number, number] | undefined
    trackPointer(
      e,
      (_, dx, dy) => {
        if (!moved && Math.hypot(dx, dy) < 7) return
        moved = [x + dx / r.width, y + dy / r.height]
        drag({
          x: Math.min(x, moved[0]) * width,
          y: Math.min(y, moved[1]) * height,
          w: Math.abs(dx),
          h: Math.abs(dy),
        })
      },
      () => {
        drag(undefined)
        void tool.pick(x, y, keep, moved)
      },
    )
  }
  const here = mask.picks?.find((p) => Math.abs(p.at - footage) < 0.045)
  return (
    <div
      className="wm-pick"
      data-busy={tool.busy || undefined}
      onPointerDown={down}
      role="application"
      aria-label="Click the object to mask"
    >
      <canvas ref={ref} />
      {matte &&
        here?.clicks.map((c, k) => {
          const [x, y] = fromSource(i, matte, c.x, c.y)
          return (
            <i key={k} data-keep={c.keep} style={{ left: 100 * x + '%', top: 100 * y + '%' }}>
              {c.keep ? <Plus size={9} /> : <Minus size={9} />}
            </i>
          )
        })}
      {box && <b style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
    </div>
  )
}
export function ObjectPanel({
  tool,
  mask,
  matte,
  video,
  ready,
  behind,
  setBehind,
  change,
}: {
  tool: ObjectTool
  mask: MaskWindow
  matte?: ObjectMatte
  video: boolean
  ready: boolean
  behind: boolean
  setBehind: (v: boolean) => void
  change: (patch: Partial<MaskWindow>, group?: string) => void
}) {
  useEffect(tool.prepare, [])
  if (!matte)
    return (
      <>
        <p className="wm-lead">
          <ScanSearch size={18} />
          {tool.opening !== undefined
            ? 'Getting ready…'
            : tool.busy
              ? 'Looking…'
              : 'Click the object in the picture'}
        </p>
        {tool.opening !== undefined && <progress max={1} value={tool.opening} aria-label="Getting ready" />}
        <Help>
          Forma finds its outline. You can also drag a box around it. Your {video ? 'video' : 'picture'} stays
          on this computer.
        </Help>
      </>
    )
  return (
    <>
      <div className="s-tabs" role="group" aria-label="What a click does">
        <button aria-pressed={!tool.take} onClick={() => tool.setTake(false)}>
          Add
        </button>
        <button aria-pressed={tool.take} onClick={() => tool.setTake(true)}>
          Take away
        </button>
      </div>
      {tool.sizes.length > 1 && (
        <div className="s-tabs" role="group" aria-label="How much to include">
          {tool.sizes.map((id, k) => (
            <button key={id} aria-pressed={id === mask.matte} onClick={() => tool.choose(id)}>
              {tool.sizes.length === 2 ? ['Less', 'More'][k] : ['Part', 'More', 'All'][k]}
            </button>
          ))}
        </div>
      )}
      <Slider
        label="Edge"
        min={-100}
        max={100}
        unit="%"
        value={Math.round(100 * (mask.edge || 0))}
        set={(n) => change({ edge: n ? n / 100 : undefined }, 'edge')}
      />
      {video && (
        <>
          <button
            className="s-action"
            disabled={!ready || tool.busy}
            onClick={() => void tool.trace([1, -1])}
          >
            Follow through clip
          </button>
          <div className="s-grid2">
            <button className="s-chip" disabled={!ready || tool.busy} onClick={() => void tool.trace([-1])}>
              <ArrowLeft size={13} /> Only back
            </button>
            <button className="s-chip" disabled={!ready || tool.busy} onClick={() => void tool.trace([1])}>
              Only forward <ArrowRight size={13} />
            </button>
          </div>
          <Select label="Detail" values={details} value={tool.detail} set={tool.setDetail} />
          {tool.card === false && (
            <Help>
              Forma can’t use a graphics card here, so following is slow. Quick checks the object less often
              and fills in the movement between.
            </Help>
          )}
        </>
      )}
      <label className="wm-pin">
        <input type="checkbox" checked={behind} onChange={(e) => setBehind(e.currentTarget.checked)} />
        Put the object on its own track
      </label>
      {behind && <Help>Titles and pictures on the tracks in between then pass behind it.</Help>}
      <button className="s-chip" onClick={tool.clear}>
        <RotateCcw size={13} /> Choose another object
      </button>
    </>
  )
}
