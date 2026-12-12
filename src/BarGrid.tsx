import { memo } from 'react'
import { Waypoints } from 'lucide-react'
import { type S, css } from './ui'
import { type MeterMap, timing, meter, tempoPath } from './conductor'

export const BarGrid = memo(function Bars({
  grid,
  from = 0,
  to,
}: {
  grid: MeterMap
  from?: number
  to: number
}) {
  return (
    <div className="bar-grid" aria-hidden>
      {grid.bars.map((segment, k) => {
        const a = Math.max(from, segment.beat),
          b = Math.min(to, grid.bars[k + 1]?.beat ?? to)
        if (b <= a) return
        const w = b - a
        const phase = (segment.beat - a) % segment.size
        return (
          <i
            key={segment.beat}
            style={css({
              left: ((a - from) * 100) / (to - from) + '%',
              width: (w * 100) / (to - from) + '%',
              '--span': (100 * segment.size) / w + '%',
              '--unit': (100 * segment.tick) / w + '%',
              '--bar-shift': (w === segment.size ? 0 : (100 * phase) / (w - segment.size)) + '%',
              '--beat-shift':
                (w === segment.tick ? 0 : (100 * (phase % segment.tick)) / (w - segment.tick)) + '%',
            })}
          />
        )
      })}
    </div>
  )
})

export function MapStrip({ s, total }: S & { total: number }) {
  const p = s.project,
    points = timing(p).segments,
    signatures = meter(p).bars
  const low = Math.min(...points.map((t) => t.bpm)),
    high = Math.max(...points.map((t) => t.bpm))
  const x = (beat: number) => (1000 * beat) / total
  const y = (tempo: number) => (low === high ? 14 : 24 - (19 * (tempo - low)) / (high - low))
  return (
    <div className="map-strip">
      <button className="marker-title" aria-label="Edit tempo and meter" onClick={() => s.show('tempoMap')}>
        <Waypoints size={13} />
        TEMPO <span>↗</span>
      </button>
      <button className="map-summary" title="Open tempo map" onClick={() => s.show('tempoMap')}>
        <svg viewBox="0 0 1000 29" preserveAspectRatio="none">
          <path
            d={tempoPath(p, x, y, total)}
            stroke="var(--lime)"
            fill="none"
            strokeWidth={1.45}
            vectorEffect="non-scaling-stroke"
          />
          {points.map((t) => (
            <path
              key={t.beat}
              d={'M' + x(t.beat) + ' ' + (y(t.bpm) - 2.5) + 'v5'}
              stroke="var(--lime)"
              strokeWidth={4}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {signatures.map((v, k) =>
          k === 0 || (((signatures[k + 1]?.beat ?? total) - v.beat) * s.zoom) / total > 0.065 ? (
            <small key={v.beat} style={{ left: (v.beat * 100) / total + '%' }}>
              {v.beats}/{v.unit}
            </small>
          ) : null,
        )}
      </button>
    </div>
  )
}
