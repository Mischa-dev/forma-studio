import { type BrushStyle, type Stroke, type StrokePoint, brushSchema, clamp, nano } from '../suite/model'
import { canvas } from '../suite/media'
import { raster, StrokePixels } from '../suite/strokes'

/** Everything the brush panel can set, apart from the color. */
export type BrushSetup = {
  size: number
  softness: number
  opacity: number
  /** How much the line is steadied, from 0 to 100. */
  smoothing: number
  /** Without a pen, thin the line as the hand speeds up. */
  taper: boolean
  /** A plain round line when missing. */
  style?: BrushStyle
}
export type Brush = BrushSetup & { id: string; name: string; group: string }

export const plainStyle: BrushStyle = {
  tip: 'round',
  flow: 1,
  spacing: 0.06,
  scatter: 0,
  vary: 0,
  turn: 0,
  angle: 0,
  roundness: 1,
  pressSize: 1,
  pressFlow: 0,
  tilt: 0,
  grainDepth: 0,
  grainSize: 200,
  wet: 0,
}
const brush = (
  group: string,
  name: string,
  size: number,
  softness: number,
  opacity: number,
  smoothing: number,
  style?: Partial<BrushStyle>,
  taper = false,
): Brush => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  group,
  name,
  size,
  softness,
  opacity,
  smoothing,
  taper,
  style: style && { ...plainStyle, ...style },
})
export const brushes: Brush[] = [
  brush('Basic', 'Round', 42, 20, 100, 15),
  brush('Basic', 'Soft', 100, 80, 60, 15),
  brush('Basic', 'Airbrush', 240, 100, 100, 10, { flow: 0.05, spacing: 0.08, pressSize: 0, pressFlow: 1 }),
  brush('Basic', 'Marker', 34, 0, 50, 20),
  brush('Ink', 'Ink pen', 12, 4, 100, 45, { spacing: 0.04 }, true),
  brush('Ink', 'Brush pen', 34, 6, 100, 40, { tip: 'round', spacing: 0.03, roundness: 0.5, angle: -35 }, true),
  brush('Ink', 'Calligraphy', 36, 0, 100, 40, { tip: 'flat', spacing: 0.02, angle: -45, pressSize: 0.25 }),
  brush(
    'Ink',
    'Dry ink',
    40,
    0,
    100,
    30,
    { tip: 'bristle', spacing: 0.03, follow: true, pressSize: 0.6, grain: 'grit', grainDepth: 0.8, grainSize: 150 },
    true,
  ),
  brush('Sketch', 'Pencil', 7, 0, 95, 15, {
    tip: 'pencil',
    flow: 0.55,
    spacing: 0.12,
    turn: 1,
    pressSize: 0.35,
    pressFlow: 0.8,
    tilt: 1,
    grain: 'paper',
    grainDepth: 0.75,
    grainSize: 170,
  }),
  brush('Sketch', 'Charcoal', 52, 0, 90, 10, {
    tip: 'charcoal',
    flow: 0.3,
    spacing: 0.08,
    scatter: 0.05,
    vary: 0.2,
    turn: 0.12,
    follow: true,
    pressSize: 0.3,
    pressFlow: 0.8,
    tilt: 0.7,
    grain: 'paper',
    grainDepth: 0.95,
    grainSize: 330,
  }),
  brush('Sketch', 'Chalk', 38, 0, 95, 10, {
    tip: 'chalk',
    flow: 0.5,
    spacing: 0.1,
    vary: 0.15,
    turn: 1,
    pressSize: 0.3,
    pressFlow: 0.7,
    tilt: 0.5,
    grain: 'grit',
    grainDepth: 0.95,
    grainSize: 210,
  }),
  brush('Sketch', 'Crayon', 22, 0, 100, 15, {
    tip: 'pencil',
    flow: 0.8,
    spacing: 0.08,
    turn: 1,
    pressSize: 0.2,
    pressFlow: 0.6,
    tilt: 0.4,
    grain: 'paper',
    grainDepth: 0.95,
    grainSize: 210,
  }),
  brush('Paint', 'Watercolor', 90, 25, 80, 20, {
    tip: 'round',
    flow: 0.6,
    spacing: 0.06,
    vary: 0.15,
    pressSize: 0.7,
    pressFlow: 0.3,
    grain: 'wash',
    grainDepth: 0.8,
    grainSize: 600,
    wet: 0.95,
  }),
  brush('Paint', 'Gouache', 60, 0, 100, 20, {
    tip: 'chalk',
    flow: 0.85,
    spacing: 0.04,
    turn: 1,
    vary: 0.08,
    pressSize: 0.5,
    pressFlow: 0.2,
    grain: 'paper',
    grainDepth: 0.18,
    grainSize: 380,
  }),
  brush('Paint', 'Oil bristle', 74, 0, 100, 25, {
    tip: 'bristle',
    flow: 0.75,
    spacing: 0.025,
    follow: true,
    pressSize: 0.3,
    pressFlow: 0.4,
    grain: 'canvas',
    grainDepth: 0.22,
    grainSize: 200,
  }),
  brush('Paint', 'Sponge', 90, 0, 85, 0, {
    tip: 'sponge',
    flow: 0.45,
    spacing: 0.3,
    scatter: 0.12,
    vary: 0.3,
    turn: 1,
    pressSize: 0.2,
    pressFlow: 0.6,
  }),
  brush('Effects', 'Spray paint', 120, 20, 100, 0, {
    tip: 'spray',
    flow: 0.6,
    spacing: 0.12,
    turn: 1,
    vary: 0.2,
    pressSize: 0.2,
    pressFlow: 0.6,
  }),
  brush('Effects', 'Splatter', 80, 0, 100, 0, {
    tip: 'splatter',
    spacing: 0.7,
    scatter: 0.5,
    vary: 0.7,
    turn: 1,
    pressSize: 0.5,
  }),
  brush('Effects', 'Stars', 60, 0, 100, 0, {
    tip: 'star',
    spacing: 0.9,
    scatter: 0.7,
    vary: 0.8,
    turn: 1,
    pressSize: 0.6,
  }),
  brush('Effects', 'Leaves', 70, 0, 100, 0, {
    tip: 'leaf',
    spacing: 0.55,
    scatter: 0.45,
    vary: 0.6,
    turn: 0.6,
    follow: true,
    pressSize: 0.6,
  }),
]

/** Color and layer aside, the stroke this setup paints. Sizes are in layer units. */
export const strokeOf = (b: BrushSetup, scale = 1): Pick<Stroke, 'size' | 'softness' | 'opacity' | 'brush'> => ({
  size: clamp(b.size / scale, 0.05, 4000),
  softness: b.softness / 100,
  opacity: b.opacity / 100,
  ...(b.style ? { brush: { ...b.style, grainSize: clamp(b.style.grainSize / scale, 0.1, 100000) } } : {}),
})

/** A wave that swells in the middle, painted with the brush itself. */
export function brushPicture(b: BrushSetup, w: number, h: number, zoom: number) {
  const size = Math.min(b.size, b.style?.scatter ? h * 0.42 : h * 0.62),
    k = size / b.size,
    pad = Math.min(w * 0.12, size / 2 + 3)
  const points: StrokePoint[] = Array.from({ length: 28 }, (_, j) => {
    const t = j / 27
    return {
      x: pad + (w - 2 * pad) * t,
      y: h / 2 - Math.sin(t * Math.PI * 2) * h * 0.15,
      p: b.style ? 0.15 + 0.85 * Math.sin(Math.PI * t) ** 0.8 : undefined,
    }
  })
  const plain = strokeOf(b)
  const stroke: Stroke = {
    ...plain,
    id: 'preview',
    mode: 'paint',
    color: '#ffffff',
    size,
    points,
    ...(plain.brush ? { brush: { ...plain.brush, grainSize: Math.max(60, plain.brush.grainSize * k) } } : {}),
  }
  const place = { w, h } as Parameters<typeof raster>[0]
  const r = raster(place, Math.round(w * zoom), Math.round(h * zoom), zoom)
  return new StrokePixels(r, false, () => canvas(r.w, r.h), [stroke]).live
}

const storage = 'forma-brushes'
const between = (v: unknown, low: number, high: number, other: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, low, high) : other
/** Brushes saved on this device. */
export function savedBrushes(): Brush[] {
  try {
    const list = JSON.parse(localStorage.getItem(storage) || '[]')
    if (!Array.isArray(list)) return []
    return list.flatMap((q) => {
      if (!q || typeof q.name !== 'string') return []
      const style = brushSchema.safeParse(q.style)
      return [
        {
          id: typeof q.id === 'string' ? q.id : nano(),
          group: 'Mine',
          name: q.name.slice(0, 40),
          size: between(q.size, 1, 2000, 42),
          softness: between(q.softness, 0, 100, 20),
          opacity: between(q.opacity, 1, 100, 100),
          smoothing: between(q.smoothing, 0, 100, 15),
          taper: q.taper === true,
          style: style.success ? style.data : undefined,
        },
      ]
    })
  } catch {
    return []
  }
}
export function saveBrushes(list: Brush[]) {
  localStorage.setItem(storage, JSON.stringify(list))
}
