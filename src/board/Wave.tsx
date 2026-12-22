import { tone, useLight } from '../look/look'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { type Source, clamp } from '../suite/model'
import { draw, openVideo, releaseMedia } from '../suite/media'
import { videoPicture } from './media'
import { trackPointer } from '../suite/widgets'
export function Wave({
  src,
  from = 0,
  to = src.duration,
  a = from,
  b = to,
  time,
  seek,
  children,
  url,
}: {
  src: Source
  url?: string
  from?: number
  to?: number
  a?: number
  b?: number
  time: number
  seek: (n: number) => void
  children?: ReactNode
}) {
  const light = useLight()
  const ref = useRef<HTMLCanvasElement>(null)
  const length = to - from
  const thumbs = useRef<HTMLCanvasElement[]>([])
  const paint = useRef(() => {})
  useLayoutEffect(() => {
    if (!url) return
    const shots: HTMLCanvasElement[] = (thumbs.current = [])
    let live = true
    const video = openVideo(url)
    const n = src.bytes > 100 * 1024 ** 2 ? 5 : 10
    ;(async () => {
      try {
        for (let i = 0; i < n && live; i++) {
          const img = await videoPicture(video, ((i + 0.5) / n) * src.duration, 282)
          if (live) {
            shots.push(img)
            paint.current()
          }
        }
      } catch {
        /* The player can still scrub videos without thumbnails. */
      } finally {
        if (live) releaseMedia(video)
      }
    })()
    return () => {
      live = false
      thumbs.current = []
      releaseMedia(video)
    }
  }, [url, src.id])
  useLayoutEffect(() => {
    const c = ref.current!
    const redraw = () => {
      const w = (c.width = Math.max(1, Math.round(c.clientWidth * 2))),
        h = (c.height = Math.max(1, Math.round(c.clientHeight * 2)))
      const g = draw(c),
        peaks = src.peaks || []
      const thumbsList = thumbs.current
      if (url && thumbsList.length) {
        const count = src.bytes > 100 * 1024 ** 2 ? 5 : 10
        const power = peaks.some((n) => n > 0),
          height = power ? h * 0.65 : h
        const cols = Math.max(
          2,
          Math.min(count, Math.ceil(w / height / (src.width / Math.max(1, src.height)))),
        )
        for (let x = 0; x < cols; x++) {
          const thumb = thumbsList[Math.min(count - 1, Math.floor(((x + 0.5) * count) / cols))]
          if (!thumb) continue
          const span = w / cols,
            k = Math.max(height / thumb.height, span / thumb.width)
          const sw = span / k,
            sh = height / k
          g.drawImage(
            thumb,
            (thumb.width - sw) / 2,
            (thumb.height - sh) / 2,
            sw,
            sh,
            span * x,
            0,
            span + 0.5,
            height,
          )
        }
        g.fillStyle = '#0c0e14b3'
        g.fillRect(0, 0, (a / src.duration) * w, height)
        g.fillRect((b / src.duration) * w, 0, w, height)
        if (!power) return
        g.translate(0, height)
        g.scale(1, (h - height) / h)
      }
      for (let x = 0; x < w; x += 4) {
        const t = from + (x / w) * length
        let p = 0
        for (
          let j = Math.floor((t / src.duration) * peaks.length);
          j < ((t + (length * 4) / w) / src.duration) * peaks.length && j < peaks.length;
          j++
        )
          p = Math.max(p, peaks[j])
        const z = Math.max(2, Math.min(h, p * h * 0.93))
        g.fillStyle = tone(t >= a && t < b ? '#81e5c6' : '#484d57')
        g.fillRect(x, (h - z) / 2, 3, z)
      }
    }
    paint.current = redraw
    const observer = new ResizeObserver(redraw)
    observer.observe(c)
    redraw()
    return () => observer.disconnect()
  }, [a, b, to, from, length, src, url, light])
  return (
    <div className="br-wave">
      <canvas
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Reference waveform"
        aria-valuenow={time}
        aria-valuemin={from}
        aria-valuemax={to}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const move = (p: { clientX: number }) =>
            seek(clamp((p.clientX - r.x) / r.width, 0, 1) * length + from)
          move(e)
          trackPointer(e, move)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            e.stopPropagation()
            seek(clamp(time + (e.key === 'ArrowRight' ? 0.1 : -0.1), from, to))
          }
        }}
      />
      {children}
      <i className="br-needle" style={{ left: clamp((time - from) / length, 0, 1) * 100 + '%' }} />
    </div>
  )
}
