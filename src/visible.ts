import { useLayoutEffect, useRef, useState, type DependencyList, type RefObject } from 'react'

// Long songs hold far more regions and notes than fit on screen. The editors
// keep every lane and row at its real size, so scrolling and hit areas do not
// change, and only fill the part near the visible window.

/** Fractions of the full width that are drawn, the rows that are drawn, and the full width in pixels. */
export type Drawn = { from: number; to: number; first: number; last: number; width: number }

/** Widen a visible span by at least half a screen on both sides. The result
 * moves in steps, so most scroll events need no drawing at all. */
export function nearby(start: number, size: number, whole: number): [number, number] {
  if (!(whole > 0) || !(size > 0)) return [0, 1]
  const step = size / 2
  const from = Math.floor(start / step) - 1,
    to = Math.ceil((start + size) / step) + 1
  return [Math.max(0, Math.min(1, (from * step) / whole)), Math.max(0, Math.min(1, (to * step) / whole))]
}
export function nearbyRows(top: number, height: number, row: number, margin = 4): [number, number] {
  if (!(row > 0)) return [0, 32]
  const step = 4
  const first = Math.floor((top / row - margin) / step),
    last = Math.ceil(((top + height) / row + margin) / step)
  return [Math.max(0, first * step), Math.max(step, last * step)]
}
export const overlaps = (start: number, length: number, from: number, to: number) =>
  start <= to && start + length >= from

/** Follow the scroll position of `box`. `measure` returns the part to draw. */
export function useDrawn(
  box: RefObject<HTMLElement | null>,
  measure: (el: HTMLElement) => Drawn | undefined,
  deps: DependencyList,
): Drawn {
  const [drawn, set] = useState<Drawn>({ from: 0, to: 1, first: 0, last: 32, width: 0 })
  const latest = useRef(measure)
  latest.current = measure
  const update = useRef(() => {
    const next = box.current && latest.current(box.current)
    if (!next) return
    set((old) => ((Object.keys(next) as (keyof Drawn)[]).every((key) => old[key] === next[key]) ? old : next))
  }).current
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
    // The box itself can be replaced, for example by the live grid.
  }, deps)
  // Zooming changes the content without a scroll or a resize of the box.
  useLayoutEffect(update, deps)
  return drawn
}

const painters = new Set<(time: number) => void>()
let frame = 0
function paint(time: number) {
  frame = painters.size ? requestAnimationFrame(paint) : 0
  for (const draw of painters) draw(time)
}
/** Run `draw` every frame while the element is on screen. All meters share one loop. */
export function onScreen(el: Element, draw: (time: number) => void) {
  const run = (time: number) => draw(time)
  const observer = new IntersectionObserver((entries) => {
    if (entries.at(-1)!.isIntersecting) {
      painters.add(run)
      frame ||= requestAnimationFrame(paint)
    } else painters.delete(run)
  })
  observer.observe(el)
  return () => {
    observer.disconnect()
    painters.delete(run)
  }
}
