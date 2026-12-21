import { targets, type Parameter, type CurveParam, type Track, type AutomationPoint as Point } from './model'

export const lanes: Parameter[] = ['volume', ...targets]
export const laneNames: Record<Parameter, string> = {
  volume: 'Volume',
  pan: 'Pan',
  cutoff: 'Filter cutoff',
  resonance: 'Resonance',
  drive: 'Drive',
  reverb: 'Reverb send',
  delay: 'Delay send',
  eqLow: 'Low shelf',
  eqMid: 'Mid gain',
  eqHigh: 'High shelf',
  eqFreq: 'Mid frequency',
  bend: 'Pitch bend',
  macroX: 'Orbit X',
  macroY: 'Orbit Y',
}

/** The two macro lanes mean something specific on a singing track. */
export const laneName = (key: Parameter, t?: Track) =>
  t?.monk && key === 'macroX' ? 'Vowel' : t?.monk && key === 'macroY' ? 'Vibrato' : laneNames[key]

export function points(t: Track, param: Parameter) {
  return (param === 'volume' ? t.automation : t.curves?.[param]) || []
}
export function curvePatch(t: Track, param: Parameter, next: Point[]): Partial<Track> {
  if (param === 'volume') return { automation: next.length ? next : undefined }
  const curves = { ...t.curves }
  if (next.length) curves[param] = next
  else delete curves[param]
  return { curves: Object.keys(curves).length ? curves : undefined }
}
export function toValue(param: Parameter, value: number) {
  switch (param) {
    case 'bend':
      return (value - 0.5) * 400
    case 'pan':
      return value * 2 - 1
    case 'cutoff':
      return 20 * 1200 ** value
    case 'eqFreq':
      return 200 * 30 ** value
    case 'eqLow':
    case 'eqMid':
    case 'eqHigh':
      return value * 24 - 12
    default:
      return value
  }
}
export function initial(t: Track, param: Parameter) {
  switch (param) {
    case 'bend':
      return 0.5
    case 'macroX':
    case 'macroY':
      return t[param] ?? 0
    case 'volume':
      return 1
    case 'pan':
      return (t.pan + 1) / 2
    case 'cutoff':
      return Math.log(t.cutoff / 20) / Math.log(1200)
    case 'eqFreq':
      return Math.log((t.eqFreq ?? 1000) / 200) / Math.log(30)
    case 'eqLow':
    case 'eqMid':
    case 'eqHigh':
      return ((t[param] || 0) + 12) / 24
    default:
      return t[param]
  }
}
export function pointLabel(target: Parameter, value: number) {
  const v = toValue(target, value)
  const round = (x: number) => Math.round(x * 10) / 10
  switch (target) {
    case 'bend':
      return round(v / 100) + ' st'
    case 'pan':
      return Math.abs(v) < 0.01 ? 'Center' : Math.round(Math.abs(v) * 100) + (v < 0 ? ' L' : ' R')
    case 'cutoff':
    case 'eqFreq':
      return v >= 1000 ? round(v / 1000) + ' kHz' : Math.round(v) + ' Hz'
    case 'eqLow':
    case 'eqMid':
    case 'eqHigh':
      return (v > 0 ? '+' : '') + round(v) + ' dB'
    case 'volume':
      return v ? round(20 * Math.log10(v)) + ' dB' : '−∞ dB'
    default:
      return Math.round(v * 100) + '%'
  }
}
export function valueAt(sorted: Point[], beat: number, base = 1) {
  if (!sorted.length) return base
  let a = 0,
    b = sorted.length
  while (a < b) {
    const idx = (a + b) >> 1
    if (sorted[idx].beat <= beat) a = idx + 1
    else b = idx
  }
  const left = sorted[a - 1],
    right = sorted[a]
  if (!left) return right.value
  if (!right) return left.value
  return left.value + ((right.value - left.value) * (beat - left.beat)) / (right.beat - left.beat)
}
export function orderedPoints(input: Point[]) {
  const sorted = input.slice().sort((a, b) => a.beat - b.beat)
  return sorted.filter((p, i) => sorted[i + 1]?.beat !== p.beat)
}
export function cutCurve(input: Point[] | undefined, start: number, end: number) {
  if (!input?.length) return
  const sorted = orderedPoints(input)
  return [
    { beat: 0, value: valueAt(sorted, start) },
    ...sorted.filter((p) => p.beat > start && p.beat < end).map((p) => ({ ...p, beat: p.beat - start })),
    { beat: end - start, value: valueAt(sorted, end) },
  ]
}
export function mapCurves(t: Track, fn: (curve: Point[]) => Point[] | undefined) {
  const curves: Track['curves'] = {}
  for (const k of targets)
    if (t.curves?.[k]?.length) {
      const next = fn(t.curves[k]!)
      if (next?.length) curves[k] = next
    }
  return {
    automation: t.automation?.length ? fn(t.automation) : undefined,
    curves: Object.keys(curves).length ? curves : undefined,
  }
}

export type Binding = { key: CurveParam; param: AudioParam; transform?: (v: number) => number }
/** Schedule an interpolated chase at a seek or a loop boundary, followed by sample-accurate ramps. */
export function scheduleCurve(
  param: AudioParam,
  input: Point[],
  beat: number,
  at: number,
  spb: number | import('./conductor').TempoMap,
  boundary: number,
  rate: number,
  transform = (x: number) => x,
  log = false,
) {
  if (!input.length) return
  const points = orderedPoints(input)
  param.cancelScheduledValues(at)
  param.setValueAtTime(transform(valueAt(points, beat)), at)
  const samples =
    typeof spb === 'number' || spb.segments.length === 1
      ? []
      : spb.samples(beat, Math.min(boundary, points.at(-1)!.beat), 0.5)
  const knots = samples.length
    ? orderedPoints([...points, ...samples.map((x) => ({ beat: x, value: valueAt(points, x) }))])
    : points
  for (const p of knots) {
    if (p.beat <= beat) continue
    const stop = p.beat >= boundary
    const to = stop ? boundary : p.beat
    const time = Math.max(
      at,
      at + (typeof spb === 'number' ? (to - beat) * spb : spb.span(beat, to)) - (stop ? 1 / rate : 0),
    )
    const v = transform(stop ? valueAt(points, boundary) : p.value)
    if (log) param.exponentialRampToValueAtTime(v, time)
    else param.linearRampToValueAtTime(v, time)
    if (stop) break
  }
}

export function shapeCurve(
  t: Track,
  key: Parameter,
  start: number,
  end: number,
  mode: 'rise' | 'fall' | 'swell' | 'pump' | 'reset',
  beats: number,
) {
  const old = orderedPoints(points(t, key))
  const from = valueAt(old, start, initial(t, key))
  const to = valueAt(old, end, initial(t, key))
  const peak = key === 'volume' ? 1 : 1,
    low = key === 'cutoff' ? 0.26 : 0
  const next = old.filter((p) => p.beat < start || p.beat > end)
  if (mode === 'pump') {
    const unit = Math.max(1, (end - start) / 4000)
    for (let at = start; at < end; at += unit) {
      next.push(
        { beat: at, value: key === 'volume' ? 0.16 : low },
        { beat: Math.min(at + unit * 0.7, end), value: peak },
      )
      if (at + unit < end) next.push({ beat: at + unit * 0.99, value: peak })
    }
    next.push({ beat: end, value: peak })
  } else if (mode !== 'reset') {
    next.push(
      { beat: start, value: mode === 'fall' ? peak : mode === 'swell' ? from : low },
      { beat: end, value: mode === 'rise' ? peak : mode === 'swell' ? to : low },
    )
    if (mode === 'swell') next.push({ beat: (start + end) / 2, value: peak })
  }
  if (next.length > 16384) throw Error('Shorten this range or clear some points first.')
  return curvePatch(t, key, orderedPoints(next))
}
