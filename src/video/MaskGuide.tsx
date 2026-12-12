import type { PointerEvent as ReactPointerEvent } from 'react'
import { clamp, type MaskWindow, type WindowKey } from '../suite/model'
import { defaultPath } from '../suite/windows'
import { trackPointer } from '../suite/widgets'

export function MaskGuide({
  mask,
  k,
  width,
  height,
  change,
}: {
  mask: MaskWindow
  k: WindowKey
  width: number
  height: number
  change: (patch: Partial<WindowKey>, group: string, points?: [number, number][]) => void
}) {
  const cx = k.x * width,
    cy = k.y * height,
    a = (k.w * width) / 2,
    b = (k.h * height) / 2
  const points = mask.points || defaultPath
  function down(e: ReactPointerEvent<SVGElement>, kind: 'move' | 'size' | 'rotate' | 'point', m = 0, n = 0) {
    e.stopPropagation()
    const g = 'shape-' + e.timeStamp
    const rad = (k.angle * Math.PI) / 180,
      cs = Math.cos(rad),
      sn = Math.sin(rad)
    const r = e.currentTarget.closest('svg')!.getBoundingClientRect()
    const angle = (p: PointerEvent) => Math.atan2(p.clientY - r.top - cy, p.clientX - r.left - cx)
    const initial = angle(e.nativeEvent)
    trackPointer(e, (ev, dx, dy) => {
      const x = dx * cs + dy * sn,
        y = dy * cs - dx * sn
      if (kind === 'move')
        change({ x: clamp(k.x + dx / width, -1, 2), y: clamp(k.y + dy / height, -1, 2) }, g)
      if (kind === 'size') {
        const w = clamp(k.w + (2 * x * m) / width, 0.012, 2),
          h = clamp(k.h + (2 * y * n) / height, 0.012, 2)
        if (ev.shiftKey) {
          const scale = clamp(Math.max(w / k.w, h / k.h), 0.05, 3)
          change({ w: clamp(k.w * scale, 0.012, 2), h: clamp(k.h * scale, 0.012, 2) }, g)
        } else change({ w, h }, g)
      }
      if (kind === 'rotate') {
        const delta = angle(ev) - initial
        const v = k.angle + (Math.atan2(Math.sin(delta), Math.cos(delta)) * 180) / Math.PI
        change({ angle: clamp(ev.shiftKey ? Math.round(v / 15) * 15 : v, -36000, 36000) }, g)
      }
      if (kind === 'point') {
        const next = points.slice()
        next[m] = [clamp(points[m][0] + x / (2 * a), 0, 1), clamp(points[m][1] + y / (2 * b), 0, 1)]
        change({}, g, next)
      }
    })
  }
  const path = points.map(([x, y]) => [(x * 2 - 1) * a, (y * 2 - 1) * b])
  return (
    <svg width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} aria-hidden="true">
      <g
        transform={'translate(' + cx + ' ' + cy + ') rotate(' + k.angle + ')'}
        stroke="#f3f0ff"
        strokeWidth="1.4"
        fill="none"
      >
        <g className="wm-object" fill="#b59bff12" onPointerDown={(e) => down(e, 'move')}>
          {mask.shape === 'Box' ? (
            <rect x={-a} y={-b} width={a * 2} height={b * 2} />
          ) : mask.shape === 'Ellipse' ? (
            <ellipse rx={a} ry={b} />
          ) : (
            <polygon points={path.map((q) => q.join(',')).join(' ')} />
          )}
          <path d="M-6 0H6 M0 -6V6" />
        </g>
        <path d={'M0 ' + -b + ' v-20'} />
        <circle className="wm-spin" onPointerDown={(e) => down(e, 'rotate')} cy={-b - 20} r={5} />
        {[-1, 1].flatMap((x) =>
          [-1, 1].map((y) => (
            <rect
              className="wm-corner"
              x={x * a - 5}
              y={y * b - 5}
              width={10}
              height={10}
              rx={1}
              onPointerDown={(e) => down(e, 'size', x, y)}
              key={x + '_' + y}
            />
          )),
        )}
        {mask.shape === 'Polygon' &&
          path.map(([x, y], j) => {
            const end = (j + 1) % path.length
            return (
              <g key={j}>
                {points.length < 48 && (
                  <circle
                    className="wm-mid"
                    cx={(x + path[end][0]) * 0.5}
                    cy={(y + path[end][1]) * 0.5}
                    r={3.5}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      const next = points.slice()
                      next.splice(j + 1, 0, [
                        (points[j][0] + points[end][0]) / 2,
                        (points[j][1] + points[end][1]) / 2,
                      ])
                      change({}, '', next)
                    }}
                  />
                )}
                <circle
                  className="wm-vertex"
                  cx={x}
                  cy={y}
                  r={4.8}
                  onPointerDown={(e) => down(e, 'point', j)}
                  onDoubleClick={() => {
                    if (points.length > 3)
                      change(
                        {},
                        '',
                        points.filter((_, i) => j !== i),
                      )
                  }}
                />
              </g>
            )
          })}
      </g>
    </svg>
  )
}
