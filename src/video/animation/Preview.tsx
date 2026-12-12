import { useEffect, useRef, useMemo } from 'react'
import type { Desk } from '../Desk'
import { type Item, type Keyframe } from '../../suite/model'
import { atValue } from './curves'
import { positions } from './graph'
import { addKey } from './keys'
import { trackPointer } from '../../suite/widgets'

export default function Preview({
  desk,
  i,
  data,
  at,
  path,
  commit,
  draft,
}: {
  desk: Desk
  i: Item
  data: Item
  at: number
  path: boolean
  commit: (keys: Keyframe[], label: string) => void
  draft: (keys?: Keyframe[]) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { player: p, d } = desk
  useEffect(() => {
    let serial = -1
    function paint() {
      const source = p.canvas,
        el = ref.current
      if (source && el && source.width && source.height && p.drawSerial !== serial) {
        const max = Math.min(1, 860 / Math.max(source.width, source.height))
        const width = Math.max(1, Math.round(max * source.width)),
          height = Math.max(1, Math.round(max * source.height))
        if (el.width !== width || el.height !== height) {
          el.width = width
          el.height = height
        }
        el.getContext('2d')!.drawImage(source, 0, 0, width, height)
        serial = p.drawSerial
      }
      id = requestAnimationFrame(paint)
    }
    let id = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(id)
  }, [p])
  const points = useMemo(() => path && positions(data), [path, data])
  const scale = Math.max(d.width, d.height) / 365
  return (
    <div className="mg-monitor">
      <div
        style={{
          aspectRatio: d.width + '/' + d.height,
          width: 'min(100cqw, ' + (100 * d.width) / d.height + 'cqh)',
        }}
      >
        <canvas ref={ref} aria-label="Animation preview" />
        {path && (
          <svg viewBox={'0 0 ' + d.width + ' ' + d.height} aria-label="Motion path">
            {points && (
              <polyline
                points={points.map((q) => q.join(',')).join(' ')}
                fill="none"
                stroke="#fff"
                opacity=".88"
                strokeWidth={scale * 1.35}
                strokeDasharray={scale * 4 + ' ' + scale * 4}
              />
            )}
            {points &&
              points
                .filter((_, n) => n % Math.max(1, Math.ceil(points.length / 16)) === 0)
                .map(([x, y], n) => <circle key={n} cx={x} cy={y} r={scale * 2.3} fill="#fff" />)}
            <circle
              aria-label="Drag clip position"
              className="mg-center"
              cx={atValue(data, 'x', at)}
              cy={atValue(data, 'y', at)}
              r={scale * 7}
              strokeWidth={scale * 2}
              onPointerDown={(e) => {
                if (p.running) p.pause()
                const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
                const x = atValue(i, 'x', at),
                  y = atValue(i, 'y', at)
                let keys: Keyframe[] | undefined
                trackPointer(
                  e,
                  (m, dx, dy) => {
                    if (m.shiftKey) {
                      if (Math.abs(dx) > Math.abs(dy)) dy = 0
                      else dx = 0
                    }
                    const first = addKey(i, 'x', at, x + (dx * d.width) / rect.width)
                    keys = addKey({ ...i, keys: first }, 'y', at, y + (dy * d.height) / rect.height)
                    draft(keys)
                  },
                  (m) => {
                    draft()
                    if (keys && m.type !== 'pointercancel') commit(keys, 'Set motion path')
                  },
                )
              }}
            />
          </svg>
        )}
      </div>
    </div>
  )
}
