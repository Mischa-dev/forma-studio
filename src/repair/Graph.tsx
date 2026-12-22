import { tone, useLight } from '../look/look'
import {
  useEffect,
  useState,
  useRef,
  useLayoutEffect,
  type PointerEvent as ReactPointer,
  type CSSProperties,
} from 'react'
import { Minus, Plus, Maximize, ChevronLeft, ChevronRight, Scan, LoaderCircle } from 'lucide-react'
import { clamp, round } from '../suite/model'
import { draw } from '../suite/media'
import { trackPointer, IconButton } from '../suite/widgets'
import { plotY, plotFrequency, type Plot } from './spectrum'
import type { Region, Repair, Channel } from './model'
import type { Listen } from './listen'
import { hz, short } from './tools'
import { inspect } from './cache'

const stops = [
  [16, 17, 23],
  [23, 23, 42],
  [46, 37, 74],
  [92, 51, 115],
  [174, 68, 107],
  [255, 134, 95],
  [255, 222, 144],
  [255, 255, 236],
]
export function spectrogram(c: HTMLCanvasElement, plot: Plot, range: number) {
  const { width, height, peaks, power } = plot
  c.width = width
  c.height = height
  const g = draw(c)
  const img = g.createImageData(width, height)
  const palette = new Uint8ClampedArray(1024)
  for (let k = 0; k < 256; k++) {
    const pos = clamp((1 - ((1 - k / 255) * 108) / range) * (stops.length - 1), 0, stops.length - 1.001)
    const a = Math.floor(pos)
    for (let ch = 0; ch < 3; ch++)
      palette[k * 4 + ch] = stops[a][ch] + (stops[a + 1][ch] - stops[a][ch]) * (pos - a)
    palette[k * 4 + 3] = 255
  }
  for (let k = 0; k < power.length; k++) {
    const q = 4 * power[k],
      id = 4 * k
    img.data[id] = palette[q]
    img.data[id + 1] = palette[q + 1]
    img.data[id + 2] = palette[q + 2]
    img.data[id + 3] = 255
  }
  g.putImageData(img, 0, 0)
}
export function waveform(c: HTMLCanvasElement, plot: Plot) {
  c.width = plot.width
  c.height = 144
  const g = draw(c),
    h = c.height
  g.strokeStyle = tone('#63656c')
  g.beginPath()
  g.moveTo(0, h / 2)
  g.lineTo(c.width, h / 2)
  g.stroke()
  let peak = 0
  for (const v of plot.peaks) peak = Math.max(peak, Math.abs(v))
  const scale = (h * 0.46) / Math.max(peak, 0.04)
  for (let i = 0; i < c.width; i++) {
    const a = plot.peaks[i * 2],
      b = plot.peaks[i * 2 + 1]
    g.fillStyle = tone(a <= -1 || b >= 1 ? '#fc706a' : '#c9c6d1')
    g.fillRect(i, h / 2 - b * scale, 1, Math.max(1, (b - a) * scale))
  }
}
type GraphProps = {
  buffer: AudioBuffer
  channel: Channel
  range: Region
  selection: Region
  change: (r: Region) => void
  mode: 'Time' | 'Box' | 'Band'
  band: boolean
  size: number
  contrast: number
  playing?: Listen
  warn: (v: string) => void
  profile?: [number, number]
}
export default function Graph({
  buffer,
  range,
  channel,
  selection,
  change,
  mode,
  band,
  size,
  contrast,
  playing,
  warn,
  profile,
}: GraphProps) {
  const light = useLight()
  const wave = useRef<HTMLCanvasElement>(null),
    heat = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLDivElement>(null)
  const [view, set] = useState<[number, number]>([range.from, range.to])
  const [plot, record] = useState<Plot>(),
    [pending, wait] = useState(false)
  const [point, show] = useState<{ x: number; y: number; bar: boolean }>()
  const [left, right] = view,
    span = right - left,
    full = range.to - range.from
  const max = buffer.sampleRate / 2
  const x = (n: number) => (n - left) / span
  const y = (n: number) => 1 - plotY(n, max)
  function focus(a: number, b: number) {
    const length = clamp(b - a, Math.min(full, 0.02), full)
    const l = clamp((a + b - length) / 2, range.from, range.to - length)
    set([l, l + length])
  }
  function zoom(factor: number) {
    const cursor = playing?.now ?? (selection.from + selection.to) * 0.5
    const center = cursor >= left && cursor <= right ? cursor : (left + right) * 0.5
    focus(center - (span * factor) / 2, center + (span * factor) / 2)
  }
  useEffect(() => {
    const ctrl = new AbortController()
    const id = setTimeout(() => {
      wait(true)
      inspect(buffer, channel, left, right, size, ctrl.signal)
        .then((data) => {
          if (!ctrl.signal.aborted) record(data)
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) warn(String(e))
        })
        .finally(() => {
          if (!ctrl.signal.aborted) wait(false)
        })
    }, 60)
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [buffer, left, right, channel, size])
  useLayoutEffect(() => {
    if (!plot) return
    if (heat.current) spectrogram(heat.current, plot, contrast)
    if (wave.current) waveform(wave.current, plot)
  }, [plot, contrast, light])
  useEffect(() => {
    if (!playing) return
    let id = 0
    function tick() {
      if (live.current) live.current.style.left = x(playing!.now) * 100 + '%'
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [playing, left, right])
  function begin(e: ReactPointer, bar: boolean) {
    const target = e.currentTarget.getBoundingClientRect()
    const fx = (v: number) => clamp((v - target.left) / target.width, 0, 1)
    const fy = (v: number) => 1 - clamp((v - target.top) / target.height, 0, 1)
    const old = selection
    const a = fx(e.clientX),
      b = fy(e.clientY)
    const slide = e.shiftKey || e.button === 1
    const move = e.altKey
    const adjust = (event: PointerEvent) => {
      const u = fx(event.clientX),
        v = fy(event.clientY)
      if (slide) {
        focus(left + (a - u) * span, right + (a - u) * span)
        return
      }
      const useTime = mode !== 'Band' || bar || !band
      const useFreq = mode !== 'Time' && !bar && band
      if (move) {
        const dx = useTime ? clamp((u - a) * span, range.from - old.from, range.to - old.to) : 0
        const lo = plotY(old.low, max),
          hi = plotY(old.high, max)
        const dy = useFreq ? clamp(v - b, -lo, 1 - hi) : 0
        change({
          ...old,
          from: old.from + dx,
          to: old.to + dx,
          low: dy ? plotFrequency(lo + dy, max) : old.low,
          high: dy ? plotFrequency(hi + dy, max) : old.high,
        })
        return
      }
      const min = Math.min(0.0005, span / 6)
      const from = useTime ? Math.min(right - min, left + Math.min(a, u) * span) : old.from
      const to = useTime ? Math.max(from + min, left + Math.max(a, u) * span) : old.to
      const low = useFreq
        ? Math.min(max - 1, plotFrequency(Math.min(b, v), max))
        : mode === 'Time' && !bar
          ? 0
          : old.low
      const high = useFreq
        ? Math.max(low + 1, plotFrequency(Math.max(b, v), max))
        : mode === 'Time' && !bar
          ? max
          : old.high
      change({ from, to, low, high })
    }
    trackPointer(e, adjust, (event) => {
      if (
        !slide &&
        !move &&
        Math.abs(event.clientX - e.clientX) < 2 &&
        Math.abs(event.clientY - e.clientY) < 2
      ) {
        if (mode === 'Band' && !bar && band) return
        change({ ...selection, from: Math.min(right - 0.001, left + a * span), to: right })
      }
    })
  }
  const rect = (a: number, b: number, l: number, h: number): CSSProperties => ({
    left: x(a) * 100 + '%',
    width: ((b - a) * 100) / span + '%',
    top: y(h) * 100 + '%',
    height: (y(l) - y(h)) * 100 + '%',
  })
  const hint = point && !point.bar ? plotFrequency(1 - point.y, max) : undefined
  const info =
    point && plot && !point.bar
      ? plot.power[
          clamp(Math.floor(point.x * plot.width), 0, plot.width - 1) +
            clamp(Math.floor(point.y * plot.height), 0, plot.height - 1) * plot.width
        ]
      : undefined
  return (
    <>
      <div className="rp-actions">
        <div className="s-strip">
          <IconButton
            label="Pan left"
            icon={ChevronLeft}
            size={14}
            disabled={left <= range.from + 0.00001}
            run={() => focus(left - span * 0.45, right - span * 0.45)}
          />
          <IconButton
            label="Zoom out"
            icon={Minus}
            size={14}
            disabled={span >= full - 0.00001}
            run={() => zoom(2)}
          />
          <IconButton label="Zoom in" icon={Plus} size={14} disabled={span <= 0.02} run={() => zoom(0.5)} />
          <IconButton
            label="Pan right"
            icon={ChevronRight}
            size={14}
            disabled={right >= range.to - 0.00001}
            run={() => focus(left + span * 0.45, right + span * 0.45)}
          />
          <IconButton
            label="Zoom to selection"
            icon={Scan}
            size={15}
            run={() => focus(selection.from, selection.to)}
          />
          <IconButton
            label="Show full region"
            icon={Maximize}
            size={14}
            run={() => set([range.from, range.to])}
          />
        </div>
        <span>
          {pending ? (
            <LoaderCircle size={14} />
          ) : point ? (
            <>
              {short(left + point.x * span)}
              {hint !== undefined &&
                ' · ' + hz(hint) + ' Hz · ' + Math.round(((info ?? 0) / 255 - 1) * 108) + ' dB'}
            </>
          ) : (
            short(span) + ' visible'
          )}
        </span>
      </div>
      <div className="rp-graph">
        {[5, 3].map((count) => (
          <div key={count} className={'rp-ruler rp-ticks-' + count}>
            {Array.from({ length: count + 1 }, (_, k) => (
              <span key={k} style={{ left: (k / count) * 100 + '%' }}>
                {round(left + (k * span) / count, span >= 30 ? 1 : span > 1 ? 2 : 3)}s
              </span>
            ))}
          </div>
        ))}
        <div className="rp-curves">
          {[true, false].map((bar) => (
            <div
              key={String(bar)}
              className={bar ? 'rp-wave' : 'rp-heat'}
              onPointerDown={(e) => begin(e, bar)}
              onDoubleClick={() => change({ ...range })}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                show({
                  x: clamp((e.clientX - r.left) / r.width, 0, 1),
                  y: clamp((e.clientY - r.top) / r.height, 0, 1),
                  bar,
                })
              }}
              onPointerLeave={() => show(undefined)}
            >
              <canvas aria-label={bar ? 'Source waveform' : 'Spectrogram'} ref={bar ? wave : heat} />
              {!bar &&
                [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
                  .filter((h) => h <= max)
                  .map((h) => <i key={h} style={{ top: y(h) * 100 + '%' }} />)}
              <div
                className="rp-target"
                style={rect(
                  selection.from,
                  selection.to,
                  bar || !band ? 0 : selection.low,
                  bar || !band ? max : selection.high,
                )}
              />
              {!!profile && <div className="rp-noise-print" style={rect(...profile, 0, max)} />}
              {point && <div className="rp-cross" style={{ left: point.x * 100 + '%' }} />}
              {point && !bar && !point.bar && (
                <div className="rp-cross-h" style={{ top: point.y * 100 + '%' }} />
              )}
            </div>
          ))}
          {playing && <div className="rp-live" ref={live} />}
        </div>
        <div className="rp-yaxis">
          <span>Hz</span>
          <div>
            {[50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
              .filter((h) => h <= max)
              .map((h) => (
                <b key={h} style={{ top: y(h) * 100 + '%' }}>
                  {hz(h)}
                </b>
              ))}
          </div>
        </div>
      </div>
    </>
  )
}
