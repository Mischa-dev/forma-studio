import { useEffect, useRef } from 'react'
import { type Doc, errorText } from '../suite/model'
import type { Image } from '../suite/render'
import type { DeskProps } from './TimelineView'
import { movieFrame } from './composite'

export type Scene = { doc: Doc; media?: Map<string, Image>; still: number; length: number }
/** A small picture of a look. It plays while the pointer or focus is on it. */
export function LivePreview({ desk, scene, play }: { scene: Scene; play: boolean } & DeskProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = ref.current!
    let frame = 0,
      closed = false
    const show = (t: number) => {
      try {
        movieFrame(desk.w.paint, scene.doc, t, scene.media || new Map(), node, undefined, true)
      } catch (e) {
        console.warn(errorText(e))
      }
    }
    if (!play) {
      show(scene.still)
      // Titles use fonts that may still be on their way.
      void desk.w.media.ready(scene.doc).then(
        () => !closed && show(scene.still),
        () => {},
      )
    } else {
      const start = performance.now()
      const tick = () => {
        show(((performance.now() - start) / 1000) % scene.length)
        frame = requestAnimationFrame(tick)
      }
      tick()
    }
    return () => {
      closed = true
      cancelAnimationFrame(frame)
    }
  }, [desk, scene, play])
  return <canvas ref={ref} width={176} height={100} aria-hidden="true" />
}
