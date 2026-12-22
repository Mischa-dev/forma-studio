import { useEffect, useReducer, useRef } from 'react'
import { type Doc, type Item } from '../suite/model'
import { fromScreen } from '../suite/geometry'
import { type Ctx } from '../suite/render'
import { type Viewport } from '../suite/Stage'
import { type Workbench } from '../suite/workbench'
import { type Detail, detailBox, renderDetail } from '../suite/detail'

type Props = {
  w: Workbench
  v: Viewport
  // Pixels per document unit in the picture of the whole document.
  preview: number
  // Changes when an image or font finishes loading.
  stamp: number
  // Only the untouched picture, for Compare.
  original?: Item[]
  /** A last change to what is on screen, such as print colors. */
  finish?: { stamp: string; show: (c: HTMLCanvasElement, stamp: unknown) => HTMLCanvasElement }
}
type Shown = Detail & { d: Doc; stamp: number; compared: boolean; scale: number }
const wait = 140
// Quick enough to follow a slider without waiting for a pause.
const quick = 7

export function useDetail({ w, v, preview, stamp, original, finish }: Props) {
  const d = w.d,
    compared = !!original
  const shown = useRef<Shown | undefined>(undefined),
    cost = useRef(Infinity)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const { view, size } = v
  const scale = Math.min(2, view.zoom * Math.min(window.devicePixelRatio || 1, 2))
  const needed = scale > preview * 1.02
  const current = (s: Shown | undefined) =>
    !!s && s.d === d && s.stamp === stamp && s.compared === compared && s.scale === scale
  function update() {
    const a = fromScreen(view, 0, 0),
      b = fromScreen(view, size.width, size.height)
    const box = detailBox(d, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, scale)
    const start = performance.now()
    const detail = box && renderDetail(w.paint, d, box, scale, { soft: preview, items: original, plain: compared })
    cost.current = performance.now() - start
    shown.current = detail && { ...detail, d, stamp, compared, scale }
  }
  useEffect(() => {
    if (!needed) {
      shown.current = undefined
      return
    }
    const timer = setTimeout(() => {
      update()
      redraw()
    }, wait)
    return () => clearTimeout(timer)
  }, [needed, d, view.x, view.y, scale, size.width, size.height, stamp, compared])
  return {
    paint(ctx: Ctx, whole: () => void) {
      // Follow quick edits right away. Brushes wait for the end of the stroke.
      if (
        needed &&
        shown.current &&
        shown.current.d !== d &&
        shown.current.scale === scale &&
        cost.current < quick &&
        !d.items.some((i) => i.strokes?.length)
      )
        update()
      const s = needed ? shown.current : undefined
      if (!s || !current(s)) return whole()
      const { x, y, w: width, h: height } = s.box
      // Leave a hole for the sharp part, or transparent pixels would double.
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, d.width, d.height)
      ctx.rect(x, y, width, height)
      ctx.clip('evenodd')
      whole()
      ctx.restore()
      ctx.drawImage(finish ? finish.show(s.canvas, s) : s.canvas, x, y, width, height)
    },
  }
}
