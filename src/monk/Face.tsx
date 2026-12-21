import { useEffect, useRef } from 'react'
import { css } from '../ui'

const lerp = (points: number[], v: number) => {
  const x = Math.min(0.9999, Math.max(0, v)) * (points.length - 1),
    i = Math.floor(x)
  return points[i] + (points[i + 1] - points[i]) * (x - i)
}
// Mouth width and height for Oo, Oh, Ah, Ay and Ee.
const wide = [7, 11, 16, 21, 25],
  tall = [8, 14, 19, 11, 6]

function Head({ faint }: { faint?: boolean }) {
  return (
    <>
      <path
        className="mk-head"
        d="M100 26c36 0 57 27 57 65 0 42-24 75-57 75s-57-33-57-75c0-38 21-65 57-65Z"
      />
      {!faint && (
        <>
          <g className="mk-cheeks">
            <ellipse cx="66" cy="112" rx="9" ry="6" />
            <ellipse cx="134" cy="112" rx="9" ry="6" />
          </g>
          <g className="mk-eyes">
            <path d="M66 88q10 9 20 0" />
            <path d="M114 88q10 9 20 0" />
          </g>
          <g className="mk-brows">
            <path d="M65 72q10-6 20-2" />
            <path d="M115 70q10-4 20 2" />
          </g>
          <path className="mk-nose" d="M100 92v13q-1 4-6 4" />
          <ellipse className="mk-mouth" cx="100" cy="134" rx="16" ry="4" />
        </>
      )}
    </>
  )
}

/** The singer. Its mouth follows the vowel and the sound that is playing. */
export function Face({
  size,
  voices,
  read,
}: {
  size: number
  voices: number
  read: () => { vowel: number; level: number; lift: number }
}) {
  const root = useRef<SVGSVGElement>(null)
  const latest = useRef(read)
  latest.current = read
  useEffect(() => {
    const el = root.current!
    const mouth = el.querySelector('.mk-mouth')!,
      brows = el.querySelector('.mk-brows')!
    let frame = 0,
      open = 0,
      last = ''
    const draw = () => {
      const { vowel, level, lift } = latest.current()
      const target = Math.min(1, level * 5)
      open += (target - open) * (target > open ? 0.45 : 0.16)
      if (open < 0.004) open = 0
      const rx = lerp(wide, vowel) * (0.72 + 0.28 * open),
        ry = Math.max(1.4, lerp(tall, vowel) * (0.12 + 0.88 * open))
      const next = [rx.toFixed(1), ry.toFixed(1), (open * (2 + lift * 7)).toFixed(1)]
      if (next.join() !== last) {
        last = next.join()
        mouth.setAttribute('rx', next[0])
        mouth.setAttribute('ry', next[1])
        brows.setAttribute('transform', 'translate(0 ' + -next[2] + ')')
        el.dataset.singing = String(open > 0.05)
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [])
  const behind = Math.min(4, voices - 1)
  // A larger setting is a smaller, higher singer, as in the original.
  const scale = 1.08 - size * 0.26
  return (
    <svg ref={root} className="mk-face" viewBox="0 0 200 190" aria-hidden>
      {Array.from({ length: behind }, (_, i) => {
        const side = i % 2 ? 1 : -1,
          row = Math.floor(i / 2) + 1
        return (
          <g
            key={i}
            className="mk-behind"
            transform={`translate(${side * (18 + row * 21)} ${-row * 5}) translate(100 180) scale(${scale * (1 - row * 0.13)}) translate(-100 -180)`}
            style={css({ '--row': row })}
          >
            <Head faint />
          </g>
        )
      }).reverse()}
      <g transform={`translate(100 180) scale(${scale}) translate(-100 -180)`}>
        <Head />
      </g>
    </svg>
  )
}
