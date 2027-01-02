import { wideColor } from './paper'
import { creditSchema } from './credit'
import { z } from 'zod'

import { developmentSchema } from '../photo/develop/profile'
import { jobList, priority, due } from '../board/planner/schema'
import { repairs } from '../repair/model'
import { matteMime } from './objectMatte'
import { scripts } from '../code/script'
export const kinds = ['photo', 'video', 'board'] as const
export type Kind = (typeof kinds)[number]
export type Workspace = Kind | 'studio'
export const names = { studio: 'Music', photo: 'Photo', video: 'Video', board: 'Boards' }
export const accents = { studio: '#c0fa69', photo: '#ffac86', video: '#af9aff', board: '#79d4f6' }
export const nano = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
export const validID = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s)
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const round = (n: number, places = 3) => Number(n.toFixed(places))
export const blends = [
  'source-over',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'lighter',
] as const
/** Every way a layer can blend. The extra ones are worked out in blend.ts. */
export const layerBlends = [
  ...blends,
  'linear-burn',
  'linear-light',
  'vivid-light',
  'pin-light',
  'hard-mix',
  'subtract',
  'divide',
  'darker-color',
  'lighter-color',
] as const
export const fonts = [
  'Inter Variable',
  'Space Grotesk Variable',
  'Anton',
  'Bodoni Moda Variable',
  'IBM Plex Mono',
  'Georgia',
  'Arial',
  'Impact',
  'Times New Roman',
  'Verdana',
  'Courier New',
  'serif',
  'monospace',
] as const
/** A family from the list above, or one that someone added. Safe inside a quoted CSS name. */
export const fontName = z
  .string()
  .max(100)
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._&+'’()-]*$/u)
export const isBuiltinFont = (name: string) => (fonts as readonly string[]).includes(name)
export const fontMimes = new Set(['font/ttf', 'font/otf', 'font/woff', 'font/woff2'])
export const fontLimit = 32 * 1024 * 1024
export const motions = [
  'spectrum',
  'wave',
  'pulse',
  'orbit',
  'ribbon',
  'particles',
  'bars',
  'timecode',
  'countdown',
] as const
export const transitions = [
  'none',
  'fade',
  'wipe',
  'slide',
  'rise',
  'zoom',
  'iris',
  'blur',
  'blinds',
  'doors',
  'wipe-left',
  'wipe-up',
  'wipe-down',
  'diagonal',
  'clock',
  'diamond',
  'heart',
  'star',
  'vertical-blinds',
  'split',
  'checker',
  'sprinkle',
  'slide-left',
  'slide-up',
  'slide-down',
  'push-left',
  'push-right',
  'push-up',
  'push-down',
  'drop',
  'dip-black',
  'dip-white',
  'flash',
  'light-leak',
  'whip-left',
  'whip-right',
  'whip-up',
  'whip-down',
  'spin',
  'zoom-in',
  'zoom-out',
  'stretch',
  'glitch',
  'pixelate',
  'color-split',
] as const
export const clipEffects = [
  'beat-zoom',
  'beat-flash',
  'shake',
  'handheld',
  'glitch',
  'color-split',
  'tape',
  'film',
  'glow',
  'light-leak',
  'pixelate',
  'mirror',
] as const
export type ClipEffect = (typeof clipEffects)[number]
export const titleReveals = [
  'Letters',
  'Words',
  'Fade',
  'Rise',
  'Drop',
  'Pop',
  'Spin',
] as const
export const builtins = {
  afterglow: '/art/afterglow.png',
  signal: '/art/signal.ogg',
  drift: '/art/drift.webm',
}
const num = (a: number, b: number) => z.number().min(a).max(b)
const seconds = num(0, 86400),
  unit = num(0, 1)
const coordinate = num(-1000000, 1000000)
export const itemDimensions = { min: 0.001, max: 1000000 } as const
const length = num(itemDimensions.min, itemDimensions.max)
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/)
// Projects with wide color can also hold colors that six digits cannot say.
const paint = z.union([hex, z.string().max(48).regex(wideColor)])
/** Read a color written as #rgb, #rrggbb or rgb(…). */
export function colorHexOf(value: string) {
  const v = value.trim().toLowerCase()
  if (/^#[\da-f]{6}$/.test(v)) return v
  if (/^#[\da-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('')
  const m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(v)
  const parts = m?.slice(1).map(Number)
  if (parts?.every((n) => n <= 255)) return '#' + parts.map((n) => n.toString(16).padStart(2, '0')).join('')
}
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const name = z.string().max(256)
const point = z.object({ x: coordinate, y: coordinate, p: unit.optional() })
export const brushTips = [
  'round',
  'flat',
  'bristle',
  'pencil',
  'chalk',
  'charcoal',
  'sponge',
  'spray',
  'splatter',
  'star',
  'leaf',
] as const
export type BrushTip = (typeof brushTips)[number]
export const brushGrains = ['paper', 'canvas', 'grit', 'wash'] as const
export type BrushGrain = (typeof brushGrains)[number]
/** How a textured brush stamps its tip. A stroke without one is a plain line. */
export const brushSchema = z.object({
  tip: z.enum(brushTips),
  /** Paint in each mark. Marks build up to the stroke's opacity. */
  flow: num(0.01, 1),
  /** Distance between marks, as a share of their width. */
  spacing: num(0.01, 4),
  /** How far marks stray, as a share of the brush size. */
  scatter: num(0, 4),
  /** Random change in size and in angle. */
  vary: num(0, 0.95),
  turn: unit,
  angle: num(-360, 360),
  roundness: num(0.05, 1),
  /** Turn the tip with the line. */
  follow: z.boolean().optional(),
  /** How much pen pressure changes size and strength, and pen tilt shades. */
  pressSize: unit,
  pressFlow: unit,
  tilt: unit,
  grain: z.enum(brushGrains).optional(),
  grainDepth: unit,
  /** Layer units until the surface repeats. */
  grainSize: num(0.1, 100000),
  /** Paint that gathers at the edge, like watercolor. */
  wet: unit,
})
export type BrushStyle = z.infer<typeof brushSchema>
// Pen tilt runs from 0 upright to 1 flat, and `a` is the way it leans, in radians.
const strokePoint = point.extend({ t: unit.optional(), a: num(-10, 10).optional() })
export type StrokePoint = z.infer<typeof strokePoint>
const strokeSchema = z.object({
  id,
  color: paint,
  size: num(0.05, 4000),
  opacity: unit,
  softness: unit,
  mode: z.enum(['paint', 'erase', 'hide', 'show', 'clone']),
  points: z.array(strokePoint).min(1).max(30000),
  brush: brushSchema.optional(),
  offsetX: coordinate.optional(),
  offsetY: coordinate.optional(),
})
const ratio = num(-100, 100)
const triple = z.tuple([ratio, ratio, ratio])
export const cubeSize = 17
export const toneBands = ['lowTone', 'midTone', 'highTone'] as const
export const hueFamilies = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'violet', 'magenta'] as const
export const gradeSchema = z
  .object({
    lowTone: triple,
    midTone: triple,
    highTone: triple,
    hues: z.partialRecord(z.enum(hueFamilies), triple),
    lut: z.object({
      name: z.string().max(100),
      rgb: z
        .string()
        .length(cubeSize ** 3 * 8)
        .regex(/^[a-zA-Z0-9+/]+$/),
    }),
    lutMix: num(0, 100),
    exposure: num(-4, 4),
    brightness: num(-100, 100),
    contrast: num(-100, 100),
    saturation: num(-100, 150),
    hue: num(-180, 180),
    warmth: num(-100, 100),
    tint: num(-100, 100),
    highlights: num(-100, 100),
    shadows: num(-100, 100),
    blacks: num(-100, 100),
    whites: num(-100, 100),
    vibrance: num(-100, 100),
    fade: num(0, 100),
    grain: num(0, 100),
    vignette: num(-100, 100),
    blur: num(0, 80),
    sharpen: num(0, 100),
    split: num(-80, 80),
    pixelate: num(0, 150),
    posterize: num(0, 32),
    solarize: num(0, 100),
    sepia: num(0, 100),
    invert: num(0, 100),
    mono: num(0, 100),
    // Curves are piecewise linear, in normalised input and output space.
    curve: z.array(z.tuple([unit, unit])).max(32),
    redCurve: z.array(z.tuple([unit, unit])).max(32),
    greenCurve: z.array(z.tuple([unit, unit])).max(32),
    blueCurve: z.array(z.tuple([unit, unit])).max(32),
    key: hex,
    tolerance: num(0, 100),
    softness: num(0, 100),
    spill: num(0, 100),
  })
  .partial()
export const warpSize = 97
const meshBytes = warpSize * warpSize * 4
const uv = z.tuple([unit, unit])
const warpSchema = z.object({
  corners: z.tuple([uv, uv, uv, uv]).optional(),
  rectify: z.boolean().optional(),
  lens: num(-0.8, 0.8).optional(),
  zoom: num(0.5, 2).optional(),
  field: z
    .string()
    .length(4 * Math.ceil(meshBytes / 3))
    .regex(/^[A-Za-z0-9+/]+==$/)
    .optional(),
})
export type Warp = z.infer<typeof warpSchema>
export const linearChannels = ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'scale', 'volume'] as const
export type Channel = (typeof linearChannels)[number]
const simpleEase = z.enum(['linear', 'smooth', 'in', 'out', 'hold'])
// Bezier handles are stored on an outgoing segment. Time is a fraction of
// its duration. The value is an offset from that handle's endpoint.
const handle = z.tuple([unit, num(-2000000, 2000000)])
const curve = z.union([
  z.object({ mode: simpleEase }),
  z.object({ mode: z.literal('bezier'), a: handle, b: handle }).refine((v) => v.a[0] <= v.b[0]),
])
export type Curve = z.infer<typeof curve>
const keys = z.object({
  id,
  at: seconds,
  ease: simpleEase,
  curves: z.partialRecord(z.enum(linearChannels), curve).optional(),
  values: z
    .object({
      x: coordinate,
      y: coordinate,
      w: length,
      h: length,
      rotation: num(-36000, 36000),
      opacity: unit,
      scale: num(0.001, 100),
      volume: num(0, 4),
    })
    .partial(),
})
export const mediaMimes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/x-m4v',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/aac',
  'audio/flac',
  'audio/x-m4a',
  // An object mask. Forma makes these; nobody imports one.
  matteMime,
])
export const projectRef = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  kind: z.enum(['studio', ...kinds]),
  version: z.int().nonnegative(),
  mode: z.enum(['image', 'movie', 'frame', 'mix']),
  at: seconds.optional(),
  beats: z.tuple([num(0, 32768), num(0, 32768)]).optional(),
  // Follow the source: a newer save replaces this copy without being asked.
  // Links made before this existed don't have it, and stay as they are.
  live: z.boolean().optional(),
})
export type Reference = z.infer<typeof projectRef>
const sourceSchema = z.object({
  credit:creditSchema.optional(),
  project: projectRef.optional(),
  id: z.string().regex(/^[a-f0-9]{32}$/),
  name,
  mime: z.string().refine((m) => mediaMimes.has(m)),
  bytes: z.int().min(0).max(2147483648),
  width: z.int().min(0).max(65536),
  height: z.int().min(0).max(65536),
  duration: seconds,
  builtin: z.enum(['afterglow', 'signal', 'drift']).optional(),
  hasAudio: z.boolean().optional(),
  peaks: z.array(unit).max(4096).optional(),
})
// One font file, carried by each project that uses it so that the design opens
// the same for people who never installed the font.
const faceSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  name,
  mime: z.string().refine((m) => fontMimes.has(m)),
  bytes: z.int().min(1).max(fontLimit),
  family: fontName.refine((n) => !isBuiltinFont(n)),
  // The weights it can draw. Both are the same unless the font is variable.
  from: z.int().min(1).max(1000),
  to: z.int().min(1).max(1000),
  italic: z.boolean(),
  postscript: z.string().max(128).optional(),
})
export type Face = z.infer<typeof faceSchema>
const soundSchema = z
  .object({
    bypass: z.boolean(),
    highPass: num(0, 400),
    low: num(-18, 18),
    presence: num(-18, 18),
    frequency: num(160, 9500),
    air: num(-18, 18),
    width: num(0, 2),
    expander: num(-78, 0),
    deEss: unit,
    threshold: num(-60, 0),
    ratio: num(1, 20),
    attack: num(1, 120),
    release: num(20, 900),
    makeup: num(-18, 18),
    duckBy: id,
    duck: num(0, 42),
    trigger: num(-64, -6),
    recovery: num(25, 1800),
    onset: num(2, 200),
  })
  .partial()
export type SoundShape = z.infer<typeof soundSchema>
const trackSchema = z.object({
  sound: soundSchema.optional(),
  id,
  name,
  type: z.enum(['audio', 'picture', 'title']),
  locked: z.boolean(),
  mute: z.boolean(),
  solo: z.boolean(),
  volume: num(0, 4),
  pan: num(-1, 1),
  color: hex,
})
export const framings = [
  'Unspecified',
  'Extreme wide',
  'Wide',
  'Full',
  'Medium',
  'Close-up',
  'Extreme close-up',
  'Over shoulder',
  'POV',
  'Detail',
  'Top down',
] as const
export const movements = [
  'Static',
  'Push in',
  'Pull out',
  'Pan left',
  'Pan right',
  'Tilt up',
  'Tilt down',
  'Track',
  'Handheld',
  'Orbit',
] as const
export const shotStatus = ['Planned', 'Ready', 'Filmed', 'Approved', 'Reshoot'] as const
const shotSchema = z
  .object({
    due,
    priority,
    framing: z.enum(framings),
    movement: z.enum(movements),
    status: z.enum(shotStatus),
    direction: z.string().max(4000),
    dialogue: z.string().max(2000),
    location: z.string().max(120),
    owner: z.string().max(100),
    lens: z.string().max(60),
    take: z.string().max(140),
  })
  .partial()
export type Shot = z.infer<typeof shotSchema>
export const windowShapes = ['Ellipse', 'Box', 'Polygon', 'Object'] as const
export const windowEffects = [
  'Blur',
  'Mosaic',
  'Spotlight',
  'Color',
  'Light',
  'Mono',
  'Cutout',
  'Track only',
] as const
const windowKey = z.object({
  at: seconds,
  x: num(-2, 3),
  y: num(-2, 3),
  w: num(0.001, 4),
  h: num(0.001, 4),
  angle: num(-36000, 36000),
})
const windowSchema = z.object({
  id,
  name,
  shape: z.enum(windowShapes),
  effect: z.enum(windowEffects),
  strength: unit,
  feather: unit,
  invert: z.boolean().optional(),
  disabled: z.boolean().optional(),
  color: paint.optional(),
  points: z.array(uv).min(3).max(48).optional(),
  keys: z.array(windowKey).min(1).max(4096),
  /** The file with the outline of an object, and the clicks that chose it. */
  matte: id.optional(),
  picks: z
    .array(
      z.object({
        /** Seconds into the footage. */
        at: seconds,
        clicks: z.array(z.object({ x: unit, y: unit, keep: z.boolean() })).max(64),
        box: z.tuple([unit, unit, unit, unit]).optional(),
      }),
    )
    .max(64)
    .optional(),
  /** Moves the outline in or out. */
  edge: num(-1, 1).optional(),
  /** The moment of the footage that a still picture shows. */
  still: seconds.optional(),
})
export type WindowKey = z.infer<typeof windowKey>
export type MaskWindow = z.infer<typeof windowSchema>
export const lyricModes = ['Plain', 'Word', 'Sweep', 'Trail', 'Reveal'] as const
const lyricSchema = z.object({
  mode: z.enum(lyricModes),
  color: paint,
  times: z.array(unit).max(4096).optional(),
  span: z.tuple([unit, unit]).optional(),
  /** When the last word has been sung, for a clip that stays on screen longer. */
  done: unit.optional(),
})
export type Lyrics = z.infer<typeof lyricSchema>
// Cubic anchors use the same unscaled, top-left coordinate system as paint.
// Handles are absolute so arbitrary affine transforms preserve the curve.
const anchor = z.object({
  x: coordinate,
  y: coordinate,
  in: point.optional(),
  out: point.optional(),
  smooth: z.boolean().optional(),
})
const contour = z.object({ nodes: z.array(anchor).min(1).max(12000), closed: z.boolean() })
const ink = z.object({
  kind: z.enum(['Linear', 'Radial']),
  a: point,
  b: point,
  stops: z
    .array(z.object({ pos: unit, color: paint, alpha: unit }))
    .min(2)
    .max(32),
})
export type Anchor = z.infer<typeof anchor>
export type Contour = z.infer<typeof contour>
export type Ink = z.infer<typeof ink>
const rampPoint = z.object({
  id,
  /** Seconds into the footage. */
  at: seconds,
  speed: num(0.05, 16),
  ease: z.enum(['smooth', 'linear', 'hold']),
})
export type RampPoint = z.infer<typeof rampPoint>
export const songSectionSchema = z.object({
  map: id,
  slot: z.string().regex(/^[0-9]{8}:[a-zA-Z0-9_-]{1,64}$/),
  detail: id,
  bars: z.int().min(1).max(512),
  numerator: z.int().min(1).max(32),
  denominator: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(4),
    z.literal(8),
    z.literal(16),
    z.literal(32),
  ]),
  bpm: num(20, 400),
})
export const effectNames = ['outline', 'glow', 'innerGlow', 'innerShadow', 'bevel', 'gradient'] as const
export type EffectName = (typeof effectNames)[number]
const effectSize = num(0, 1000)
// Sizes use the layer's own units, like its shadow. Light and shadow
// directions belong to the canvas, so they stay put when a layer turns.
const effectsSchema = z
  .object({
    hidden: z.boolean(),
    /** Opacity of the layer's own pixels, leaving its effects as they are. */
    fill: unit,
    outline: z.object({
      off: z.boolean().optional(),
      color: paint,
      opacity: unit,
      size: effectSize,
      position: z.enum(['Outside', 'Center', 'Inside']),
    }),
    glow: z.object({
      off: z.boolean().optional(),
      color: paint,
      opacity: unit,
      size: effectSize,
      spread: unit,
    }),
    innerGlow: z.object({ off: z.boolean().optional(), color: paint, opacity: unit, size: effectSize }),
    innerShadow: z.object({
      off: z.boolean().optional(),
      color: paint,
      opacity: unit,
      size: effectSize,
      x: num(-10000, 10000),
      y: num(-10000, 10000),
    }),
    bevel: z.object({
      off: z.boolean().optional(),
      size: effectSize,
      soften: effectSize,
      depth: num(0.01, 10),
      angle: num(-360, 360),
      altitude: num(0, 90),
      sunken: z.boolean().optional(),
      light: paint,
      lightOpacity: unit,
      shade: paint,
      shadeOpacity: unit,
    }),
    gradient: z.object({
      off: z.boolean().optional(),
      kind: ink.shape.kind,
      angle: num(-360, 360),
      opacity: unit,
      blend: z.enum(blends),
      stops: ink.shape.stops,
    }),
  })
  .partial()
export type Effects = z.infer<typeof effectsSchema>
/** A stretch of letters inside a text layer that looks different from the rest. */
const textStyleSchema = z.object({
  /** Where it starts and ends in the text. */
  from: z.int().min(0).max(32000),
  to: z.int().min(1).max(32000),
  font: fontName.optional(),
  size: num(1, 8192).optional(),
  weight: num(100, 1000).optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  tracking: num(-1024, 1024).optional(),
  color: paint.optional(),
})
export type TextStyle = z.infer<typeof textStyleSchema>
const layerSchema = z.object({
  effects: effectsSchema.optional(),
  section: songSectionSchema.optional(),
  component: id.optional(),
  develop: developmentSchema.optional(),
  contours: z
    .array(contour)
    .min(1)
    .max(1200)
    .refine((rows) => rows.reduce((n, p) => n + p.nodes.length, 0) <= 12000)
    .optional(),
  rule: z.enum(['nonzero', 'evenodd']).optional(),
  join: z.enum(['round', 'bevel', 'miter']).optional(),
  cap: z.enum(['round', 'butt', 'square']).optional(),
  dash: z.array(num(0, 100000)).max(64).optional(),
  dashOffset: coordinate.optional(),
  ink: ink.optional(),
  strokeInk: ink.optional(),
  fillAlpha: unit.optional(),
  strokeAlpha: unit.optional(),
  lettering: z
    .object({ offset: unit, rise: num(-32768, 32768), reverse: z.boolean(), fit: z.boolean() })
    .optional(),
  /** Fill the closed `contours` with the text, this far from their edge. */
  inside: z.object({ pad: num(0, 32768) }).optional(),
  /** Letters that differ from the layer's own font, size and color. */
  styles: z.array(textStyleSchema).max(4000).optional(),
  sequence: z
    .array(z.object({ id, name: z.string().trim().min(1).max(80) }))
    .min(1)
    .max(8)
    .refine((x) => new Set(x.map((n) => n.id)).size === x.length)
    .optional(),
  lyrics: lyricSchema.optional(),
  repair: repairs.optional(),
  id,
  name,
  type: z.enum([
    'image',
    'video',
    'audio',
    'text',
    'shape',
    'draw',
    'path',
    'adjust',
    'motion',
    'note',
    'tasks',
    'palette',
    'link',
    'frame',
    'caption',
    'smart',
  ]),
  x: coordinate,
  y: coordinate,
  w: length,
  h: length,
  rotation: num(-36000, 36000),
  scale: num(0.001, 100),
  opacity: unit,
  locked: z.boolean(),
  hidden: z.boolean(),
  blend: z.enum(layerBlends),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  color: paint,
  strokeColor: paint.optional(),
  fill: z.boolean().optional(),
  outline: num(0, 1024).optional(),
  radius: num(0, 10000).optional(),
  shadow: num(0, 1000).optional(),
  shadowColor: paint.optional(),
  shadowOpacity: unit.optional(),
  shadowX: coordinate.optional(),
  shadowY: coordinate.optional(),
  shape: z
    .enum(['box', 'ellipse', 'star', 'triangle', 'line', 'arrow', 'diamond', 'polygon', 'gradient'])
    .optional(),
  text: z.string().max(32000).optional(),
  font: fontName.optional(),
  size: num(1, 8192).optional(),
  weight: num(100, 1000).optional(),
  italic: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  tracking: num(-1024, 1024).optional(),
  leading: num(0.5, 4).optional(),
  underline: z.boolean().optional(),
  textBox: paint.optional(),
  windows: z.array(windowSchema).max(12).optional(),
  cutout: z
    .object({
      marks: z
        .array(z.object({ keep: z.boolean(), radius: num(0.001, 0.2), path: z.array(uv).min(1).max(8000) }))
        .max(512),
      bias: ratio,
      subjects: z.enum(['all', 'largest', 'marked']).optional(),
      guidedOnly: z.boolean().optional(),
      grow: num(-32, 32),
      detail: num(0, 100),
    })
    .optional(),
  maskSource: id.optional(),
  maskFeather: num(0, 256).optional(),
  maskDensity: unit.optional(),
  strokes: z.array(strokeSchema).max(20000).optional(),
  maskInverted: z.boolean().optional(),
  maskDisabled: z.boolean().optional(),
  path: z.array(point).max(12000).optional(),
  closed: z.boolean().optional(),
  smooth: z.boolean().optional(),
  arrow: z.boolean().optional(),
  source: id.optional(),
  fit: z.enum(['contain', 'cover', 'stretch']).optional(),
  sourceRect: z.tuple([unit, unit, unit, unit]).optional(),
  warp: warpSchema.optional(),
  grade: gradeSchema.optional(),
  group: id.optional(),
  groupName: name.optional(),
  /** Groups inside that group which hold this layer, from the outermost in. */
  nest: z.array(z.object({ id, name })).max(16).optional(),
  clipBelow: z.boolean().optional(),
  /** What this layer was in the Photoshop file it came from, to save it as the same thing. */
  photoshop: z
    .object({
      adjustment: z
        .record(z.string().max(40), z.json())
        .refine((a) => JSON.stringify(a).length <= 20000)
        .optional(),
      group: z.boolean().optional(),
    })
    .optional(),
  gradientAngle: num(-360, 360).optional(),
  start: seconds,
  duration: num(0.001, 86400),
  lane: id.optional(),
  offset: seconds,
  speed: num(0.05, 16),
  // Multiplies the speed above. Points sit on the footage, not the timeline.
  ramp: z.array(rampPoint).min(1).max(64).optional(),
  // Sound keeps its pitch at any speed. Clips from before this existed leave it out, and change pitch.
  holdPitch: z.boolean().optional(),
  volume: num(0, 4),
  pan: num(-1, 1).optional(),
  muted: z.boolean().optional(),
  fadeIn: seconds.optional(),
  fadeOut: seconds.optional(),
  flow: z.boolean().optional(),
  titleReveal: z.enum(titleReveals).optional(),
  // Moving looks in Video, drawn in order over the finished clip.
  looks: z
    .array(z.object({ type: z.enum(clipEffects), amount: unit }))
    .max(clipEffects.length)
    .optional(),
  transitionIn: z.enum(transitions).optional(),
  transitionOut: z.enum(transitions).optional(),
  audioIn: seconds.optional(),
  audioOut: seconds.optional(),
  keys: z.array(keys).max(4096).optional(),
  motion: z.enum(motions).optional(),
  density: num(1, 512).optional(),
  intensity: num(0, 10).optional(),
  rate: num(-10, 10).optional(),
  jobs: jobList.optional(),
  colors: z.array(paint).max(64).optional(),
  checks: z.array(z.boolean()).max(1000).optional(),
  url: z.string().max(2048).optional(),
  /** A link card that stands for another Forma project. */
  opens: z.object({ id: z.string().regex(/^[a-f0-9]{32}$/), kind: z.enum(['studio', ...kinds]) }).optional(),
  /** A note that shows its font. */
  specimen: z.boolean().optional(),
  shotLabel: z
    .object({ frame: id, field: z.enum(['time', 'title', 'camera', 'divider', 'shade']) })
    .optional(),
  poster: seconds.optional(),
  shot: shotSchema.optional(),
  carry: z.boolean().optional(),
  from: id.optional(),
  to: id.optional(),
  order: z.int().min(0).max(100000).optional(),
})
/**
 * A smart object keeps its original layers inside it and draws them at
 * whatever size is needed. Copies with the same id share their contents.
 */
export interface Smart {
  id: string
  width: number
  height: number
  background?: string
  items: Item[]
}
type Fields = z.infer<typeof layerSchema>
export type Item = Fields & { smart?: Smart }
const smartSchema = (inner: z.ZodType<Item>) =>
  z.object({
    id,
    width: z.int().min(1).max(16384),
    height: z.int().min(1).max(16384),
    background: paint.optional(),
    items: z.array(inner).max(3000).refine(unique),
  })
/** Smart objects can hold smart objects, up to this many deep. */
export const smartDepth = 5
// Nesting is spelled out to a fixed depth, so a hostile file can't exhaust the stack.
let nested: z.ZodType<Item> = layerSchema.extend({ smart: z.never().optional() })
for (let n = 1; n < smartDepth; n++) nested = layerSchema.extend({ smart: smartSchema(nested).optional() })
export const itemSchema = layerSchema.extend({ smart: smartSchema(nested).optional() })
/** Every layer, including those inside smart objects. */
export function allItems(items: Item[]): Item[] {
  if (!items.some((i) => i.smart)) return items
  return items.flatMap((i) => (i.smart ? [i, ...allItems(i.smart.items)] : [i]))
}
/** Every file a layer needs, including those used inside a smart object. */
export const mediaOf = (i: Item) =>
  allItems([i]).flatMap((q) => 
    [q.source, q.maskSource, q.develop?.negative, ...(q.windows || []).map((m) => m.matte)].filter(
      (id) => id !== undefined,
    ),
  )
/** Files that people chose, without the masks that Forma keeps beside them. */
export const isMatte = (s: Pick<Source, 'mime'>) => s.mime === matteMime
const marker = z.object({ id, at: seconds, name, color: hex })
function unique(items: { id: string }[]) {
  return new Set(items.map((x) => x.id)).size === items.length
}
export const styleSchema = z.object({
  name: name.min(1),
  paper: hex,
  ink: hex,
  accent: hex,
  secondary: hex,
  display: fontName,
  detail: fontName,
  weight: z.int().min(100).max(1000),
})
export type Identity = z.infer<typeof styleSchema>
export const artboardSchema = z.strictObject({
  stack: z
    .array(z.strictObject({ id, dx: coordinate.optional(), dy: coordinate.optional() }))
    .max(3000)
    .refine(unique)
    .optional(),
  background: z.union([paint, z.literal('transparent')]).optional(),
  id,
  name: name.min(1),
  x: coordinate,
  y: coordinate,
  w: z.int().min(1).max(16384),
  h: z.int().min(1).max(16384),
})
export type Artboard = z.infer<typeof artboardSchema>
export const printProfiles = ['fogra39', 'gracol', 'swop'] as const
export const printIntents = ['perceptual', 'relative'] as const
const printSchema = z.object({
  profile: z.enum(printProfiles),
  intent: z.enum(printIntents),
  /** Print exact grays with black ink alone. */
  plainBlack: z.boolean().optional(),
})
export type PrintColors = z.infer<typeof printSchema>
export const docSchema = z
  .object({
    score: z.object({ item: id, repeat: z.boolean(), fade: num(0, 30) }).optional(),
    style: styleSchema.optional(),
    artboards: z
      .array(artboardSchema)
      .max(64)
      .refine(unique)
      .refine((rows) => rows.every((a) => a.w * a.h <= 64 * 1024 * 1024))
      .optional(),
    hideArtboards: z.boolean().optional(),
    version: z.literal(1),
    kind: z.enum(kinds),
    name: name.min(1),
    width: z.int().min(1).max(16384),
    height: z.int().min(1).max(16384),
    background: z.union([paint, z.literal('transparent')]),
    /** Bits a color, when more than the usual 8. */
    depth: z.literal(16).optional(),
    /** Colors beyond sRGB. Needs the extra depth. */
    gamut: z.literal('display-p3').optional(),
    print: printSchema.optional(),
    fps: z.int().min(1).max(120),
    bpm: num(20, 400),
    master: num(0, 4),
    ceiling: num(-18, 0).optional(),
    items: z.array(itemSchema).max(3000).refine(unique),
    sources: z.array(sourceSchema).max(500).refine(unique),
    fonts: z.array(faceSchema).max(200).refine(unique).optional(),
    lanes: z.array(trackSchema).max(64).refine(unique),
    markers: z.array(marker).max(2000).refine(unique),
    scripts: scripts.optional(),
  })
  .refine((d) => d.width * d.height <= 64 * 1024 * 1024, 'Canvas cannot exceed 64 megapixels')
  .refine((d) => {
    const files = new Set(d.sources.map((s) => s.id)),
      lanes = new Set(d.lanes.map((l) => l.id))
    const masks = new Set(d.sources.filter((s) => s.mime.startsWith('image/')).map((s) => s.id))
    const mattes = new Set(d.sources.filter(isMatte).map((s) => s.id))
    const every = allItems(d.items)
    if (every.length > 6000 || (d.kind === 'video' && d.items.some((i) => !i.lane || !lanes.has(i.lane))))
      return false
    return every.every(
      (i) =>
        (i.type === 'smart') === !!i.smart &&
        (!i.source || files.has(i.source)) &&
        (!i.maskSource || masks.has(i.maskSource)) &&
        (!i.windows || i.windows.every((m) => !m.matte || mattes.has(m.matte))) &&
        (!i.develop || (i.type === 'image' && !!i.source && masks.has(i.develop.negative))),
    )
  }, 'A layer is missing its media or track')
export type Doc = z.infer<typeof docSchema>
export type Source = z.infer<typeof sourceSchema>
/** What storage needs to know about a file that belongs to a project. */
export type Stored = Pick<Source, 'id' | 'name' | 'mime' | 'bytes' | 'builtin'>
export const filesOf = (d: Pick<Doc, 'sources' | 'fonts'>): Stored[] => [...d.sources, ...(d.fonts ?? [])]
/** Families in use that did not ship with Forma. */
export function addedFonts(d: Pick<Doc, 'items' | 'style'>) {
  const used = new Set<string>()
  for (const i of allItems(d.items))
    for (const { font } of [i, ...(i.styles ?? [])]) if (font && !isBuiltinFont(font)) used.add(font)
  for (const f of [d.style?.display, d.style?.detail]) if (f && !isBuiltinFont(f)) used.add(f)
  return used
}
export type Lane = z.infer<typeof trackSchema>
export type Mark = z.infer<typeof marker>
export type Grade = z.infer<typeof gradeSchema>
export type Keyframe = z.infer<typeof keys>
export type Stroke = z.infer<typeof strokeSchema>
export type Point = z.infer<typeof point>
export const item = (type: Item['type'], name: string, props: Partial<Item> = {}): Item => ({
  id: nano(),
  type,
  name,
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  scale: 1,
  rotation: 0,
  opacity: 1,
  hidden: false,
  locked: false,
  color: '#f3f4f6',
  blend: 'source-over',
  start: 0,
  duration: 4,
  offset: 0,
  speed: 1,
  volume: 1,
  ...props,
})
export const lane = (type: Lane['type'], name: string, color?: string): Lane => ({
  id: nano(),
  type,
  name,
  color: color || { picture: '#a898ff', title: '#ffbb83', audio: '#70d7bc' }[type],
  locked: false,
  mute: false,
  solo: false,
  volume: 1,
  pan: 0,
})
export function blank(
  kind: Kind,
  width = kind === 'video' ? 1920 : 1600,
  height = kind === 'video' ? 1080 : kind === 'board' ? 1000 : 1600,
): Doc {
  return {
    version: 1,
    kind,
    name: 'Untitled ' + { photo: 'image', video: 'movie', board: 'board' }[kind],
    width,
    height,
    background: kind === 'photo' ? 'transparent' : kind === 'board' ? '#202226' : '#090a0d',
    fps: 30,
    bpm: 120,
    master: 1,
    items: [],
    sources: [],
    markers: [],
    lanes:
      kind === 'video'
        ? [
            lane('title', 'Graphics'),
            lane('picture', 'Overlay', '#899ff9'),
            lane('picture', 'Video'),
            lane('audio', 'Audio'),
          ]
        : [],
  }
}
export function fit(w: number, h: number, maxW: number, maxH: number, cover = false) {
  const r = (cover ? Math.max : Math.min)(maxW / Math.max(1, w), maxH / Math.max(1, h))
  return { w: Math.max(1, w * r), h: Math.max(1, h * r) }
}
export function changeItem(d: Doc, id: string, props: Partial<Item>) {
  return { ...d, items: d.items.map((x) => (x.id === id ? { ...x, ...props } : x)) }
}
export function getTime(d: Doc) {
  return Math.max(0, ...d.items.map((x) => x.start + x.duration))
}
export function timecode(t: number, fps = 30, frames = true) {
  const n = Math.round(Math.max(0, t) * fps)
  const two = (x: number) => String(Math.floor(x)).padStart(2, '0')
  return (
    (n >= 3600 * fps ? two(n / fps / 3600) + ':' : '') +
    two((n / fps / 60) % 60) +
    ':' +
    two((n / fps) % 60) +
    (frames ? ':' + two(n % fps) : '')
  )
}
export const sizeText = (n: number) =>
  n < 1024
    ? 'under 1 KB'
    : n < 1048576
      ? Math.ceil(n / 1024) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(1) + ' GB'
/** The canvas a picture fits exactly, within what a project can hold. */
export function canvasFor(w: number, h: number) {
  const k = Math.min(1, 16384 / Math.max(w, h), Math.sqrt((64 * 1024 * 1024) / (w * h)))
  return { width: Math.max(1, Math.floor(w * k)), height: Math.max(1, Math.floor(h * k)) }
}
/** A movie in a clip's own shape, at the usual 1080 lines. Exporting larger still uses the clip's full detail. */
export function movieFor(w: number, h: number) {
  const k = Math.min(1080 / Math.min(w, h), 3840 / Math.max(w, h))
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2)
  return { width: even(w), height: even(h) }
}
/** Nothing is in this project yet and nobody chose its size, so the first picture or clip may. */
export function unshaped(d: Doc) {
  const plain = blank(d.kind)
  return (
    !d.items.length &&
    !d.sources.length &&
    !d.artboards?.length &&
    d.width === plain.width &&
    d.height === plain.height
  )
}
export { errorText } from '../explain'
export const projectURL = (kind: Workspace, id: string) =>
  location.origin + '/' + (kind === 'studio' ? '?studio#room=' : '?' + kind + '#' + kind + '=') + id
