import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Clip } from './model'
import type { S } from './ui'
import { css } from './ui'
import type { MeterMap } from './conductor'
import { timing } from './conductor'
import { sourceClock } from './drumHits'
import { loopCore, passLength } from './regionLoops'
import { loadWave, range, type WaveData } from './waveData'

// Zoomed far in, a clip can be millions of pixels wide. These parts only draw
// the stretch near the window, from the recording itself instead of the short
// list of peaks that is saved with a song.

/** Quiet sound is drawn taller from far away. Close up the true shape matters. */
const lift = (samples: number) => 1 - 0.28 * Math.max(0, Math.min(1, Math.log10(samples / 20)))
const shape = (v: number, power: number) => Math.sign(v) * Math.abs(v) ** power

type View = { c: Clip; from: number; to: number }
function drawWave(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  { c, from, to }: View,
  clock: ReturnType<typeof sourceClock>,
  wave?: WaveData,
) {
  const core = loopCore(c),
    pass = passLength(c)
  const whole = clock.seconds(pass),
    offset = core.offset || 0
  const beats = (to - from) / w
  const scale = window.devicePixelRatio || 1
  const mid = h / 2,
    reach = h * 0.49
  /** Seconds into the recording. */
  const at = (beat: number) => {
    const s = clock.seconds(beat)
    return c.reverse ? offset + whole - s : offset + s
  }
  const per = wave ? Math.abs(at(beats) - at(0)) * wave.rate : Infinity
  if (wave && per < 4) {
    // Fewer than four samples to a pixel: join them up into the wave itself.
    const level = wave.peak || 1
    g.lineWidth = 1.4 * scale
    g.lineJoin = 'round'
    g.beginPath()
    let last = -1
    for (let x = 0; x <= w; x += 0.5) {
      const beat = from + x * beats
      const turn = Math.floor(beat / pass + 1e-9)
      const i = at(beat - turn * pass) * wave.rate
      const n = Math.floor(i)
      const a = wave.main[n] ?? 0,
        b = wave.main[n + 1] ?? a
      const y = mid - ((a + (b - a) * (i - n)) / level) * reach
      if (turn !== last) g.moveTo(x, y)
      else g.lineTo(x, y)
      last = turn
    }
    g.stroke()
    return
  }
  const power = lift(per)
  const peaks = c.peaks ?? []
  g.beginPath()
  for (let x = 0; x < w; x++) {
    const beat = from + x * beats
    const start = beat - Math.floor(beat / pass + 1e-9) * pass
    const end = Math.min(pass, start + beats)
    let low: number, high: number
    if (wave) {
      const [a, b] = [at(start) * wave.rate, at(end) * wave.rate].sort((m, n) => m - n)
      ;[low, high] = range(wave, a, b)
      low /= wave.peak || 1
      high /= wave.peak || 1
    } else {
      const part = c.reverse ? 1 - start / pass : start / pass
      high = peaks[Math.min(peaks.length - 1, Math.floor(part * peaks.length))] || 0
      low = -high
    }
    const top = mid - shape(high, wave ? power : 0.72) * reach,
      bottom = mid - shape(low, wave ? power : 0.72) * reach
    g.rect(x, top - 0.35 * scale, 1, bottom - top + 0.7 * scale)
  }
  g.fill()
}
function drawNotes(g: CanvasRenderingContext2D, w: number, h: number, { c, from, to }: View) {
  const { notes } = loopCore(c),
    pass = passLength(c)
  const low = notes.reduce((n, x) => Math.min(n, x.pitch), 127)
  const spread = Math.max(6, notes.reduce((n, x) => Math.max(n, x.pitch), 0) - low)
  const thick = h * 0.09,
    px = w / (to - from)
  for (let i = Math.floor(from / pass); i * pass < to; i++)
    for (const n of notes) {
      if (n.start >= pass) continue
      const x = (i * pass + n.start - from) * px,
        end = (i * pass + Math.min(pass, n.start + n.duration) - from) * px
      if (end < 0 || x > w) continue
      const left = Math.max(-4, x)
      g.fillRect(
        left,
        h * 0.95 - ((n.pitch - low) / spread) * h * 0.86 - thick / 2,
        Math.max(3, Math.min(w + 4, end) - left),
        thick,
      )
    }
}
/** The part of a clip between two beats, counted from its start. */
export function CloseUp({ s, c, from, to }: S & View) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [wave, setWave] = useState<WaveData>()
  const [size, setSize] = useState('')
  const url = c.audio
  useEffect(() => {
    if (!url) return
    let current = true
    // The saved peaks stay on screen if the recording can't be read.
    loadWave(url).then(
      (w) => current && setWave(w),
      () => {},
    )
    return () => void (current = false)
  }, [url])
  useLayoutEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(() => setSize(el.clientWidth + ' ' + el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { bpm, tempos, beats, meters } = s.project
  const clock = useMemo(
    () => (c.audio ? sourceClock(s.project, c) : undefined),
    [c, bpm, tempos, beats, meters],
  )
  useLayoutEffect(() => {
    const el = canvas.current!
    // Some browsers stop at 16,384 pixels.
    const scale = Math.min(window.devicePixelRatio || 1, 16384 / Math.max(1, el.clientWidth))
    el.width = Math.max(1, Math.round(el.clientWidth * scale))
    el.height = Math.max(1, Math.round(el.clientHeight * scale))
    const g = el.getContext('2d')
    if (!g || !(to > from)) return
    g.fillStyle = g.strokeStyle = getComputedStyle(el).color
    if (clock) drawWave(g, el.width, el.height, { c, from, to }, clock, wave)
    else drawNotes(g, el.width, el.height, { c, from, to })
  }, [c, from, to, wave, clock, size])
  const pass = passLength(c)
  const seams: number[] = []
  if (c.loop)
    for (let i = Math.max(1, Math.ceil(from / pass)); i * pass < Math.min(to, c.duration); i++)
      seams.push(i * pass)
  return (
    <>
      {c.loop && to > pass && (
        <div
          className="region-loops"
          style={{ left: Math.max(0, ((pass - from) / (to - from)) * 100) + '%' }}
        />
      )}
      <canvas ref={canvas} className={'close-up ' + (c.audio ? 'waveform' : 'pattern')} />
      {seams.map((beat) => (
        <i key={beat} className="close-seam" style={{ left: ((beat - from) / (to - from)) * 100 + '%' }} />
      ))}
    </>
  )
}

/** Pixels per beat from which the ruler counts inside the bar. */
export const closeScale = 200
type Mark = { beat: number; label: string; strong: boolean }
/** Beats, then sixteenths, then ever smaller parts of a sixteenth with the
 * time since it, in the part of the song between two beats. */
export function closeMarks(
  grid: MeterMap,
  seconds: (beat: number) => number,
  from: number,
  to: number,
  scale: number,
): Mark[] {
  const marks: Mark[] = []
  for (let bar = grid.bar(from); marks.length < 400; bar++) {
    const start = grid.start(bar)
    if (start >= to) break
    const { tick } = grid.at(start),
      end = grid.start(bar + 1)
    let part = 1
    while ((tick / part) * scale > 180) part *= 2
    const step = tick / part
    for (let k = Math.max(0, Math.ceil((from - start) / step)); marks.length < 400; k++) {
      const beat = start + k * step
      if (beat >= Math.min(to, end) - 1e-9) break
      const sixteenth = part <= 4 ? 0 : k % (part / 4)
      const label = sixteenth
        ? '+' + Number(((seconds(beat) - seconds(beat - sixteenth * step)) * 1000).toPrecision(3)) + ' ms'
        : [bar + 1, Math.floor(k / part) + 1, Math.floor(((k % part) * 4) / part) + 1]
            .join('.')
            .replace(/(\.1)+$/, '')
      marks.push({ beat, label, strong: k % part === 0 })
    }
  }
  return marks
}
type Window = { grid: MeterMap; from: number; to: number; total: number; scale: number }
export const CloseRuler = memo(({ s, grid, from, to, total, scale }: S & Window) => {
  const map = timing(s.project)
  const marks = closeMarks(grid, (b) => map.seconds(b), from, to, scale)
  return (
    <div className="close-ruler" aria-hidden>
      {marks.map((m) => (
        <span
          key={m.beat}
          className={m.strong ? 'strong' : ''}
          style={{ left: (m.beat / total) * 100 + '%' }}
        >
          {m.label}
        </span>
      ))}
    </div>
  )
})
export const CloseGrid = memo(({ s, grid, from, to, total, scale }: S & Window) => {
  const map = timing(s.project)
  return (
    <div className="close-grid" aria-hidden>
      {closeMarks(grid, (b) => map.seconds(b), from, to, scale).map((m) => (
        <i
          key={m.beat}
          className={m.strong ? 'strong' : ''}
          style={css({ left: (m.beat / total) * 100 + '%' })}
        />
      ))}
    </div>
  )
})
