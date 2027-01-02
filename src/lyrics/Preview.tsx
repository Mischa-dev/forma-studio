import { useEffect, useRef } from 'react'
import type { Doc } from '../suite/model'
import { Painter } from '../suite/render'
import { movieFrame } from '../video/composite'
import { type DeskProps } from '../video/TimelineView'

const faces = [
  '400 80px "Anton"',
  'italic 560 80px "Bodoni Moda Variable"',
  '500 80px "Bodoni Moda Variable"',
  '700 80px "Space Grotesk Variable"',
  '500 80px "IBM Plex Mono"',
]
/** Resolves when every font the films use can be measured and drawn. */
export const typeReady = () => Promise.all(faces.map((f) => document.fonts.load(f, 'Aé'))).catch(() => {})
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A few seconds of the finished film, small, drawn the way the film itself is. */
export function Preview({ desk, doc, from, playing }: DeskProps & { doc?: Doc; from: number; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const time = useRef(0)
  useEffect(() => {
    const target = ref.current
    if (!doc || !target) return
    const k = 480 / Math.max(doc.width, doc.height)
    target.width = Math.round(doc.width * k)
    target.height = Math.round(doc.height * k)
    const painter = new Painter(desk.w.media)
    const paint = () => movieFrame(painter, doc, from + time.current, new Map(), target, undefined, true)
    if (!playing || still()) {
      time.current = 1.9
      paint()
      return
    }
    let id = 0,
      last = 0
    const start = performance.now() - time.current * 1000
    const tick = (now: number) => {
      id = requestAnimationFrame(tick)
      if (now - last < 40) return
      last = now
      time.current = ((now - start) / 1000) % 8
      paint()
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [doc, from, playing, desk])
  return <canvas ref={ref} aria-hidden />
}
