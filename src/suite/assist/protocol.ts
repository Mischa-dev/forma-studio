import { z } from 'zod'
import { due, priority, stages } from '../../board/planner/schema'
import { presets } from '../../video/animation/keys'
import { type RampShape, rampShapes } from '../../video/speed'
import { titleLooks } from '../../video/titles'
import {
  artboardSchema,
  clipEffects,
  effectNames,
  transitions,
  fonts,
  fontName,
  kinds,
  itemSchema,
  gradeSchema,
  linearChannels,
  type Doc,
  round,
  getTime,
} from '../model'
const num = (min: number, max: number) => z.number().min(min).max(max)
const index = z.int().min(1).max(3000)
const text = z.string().trim().min(1).max(3000)
const name = z.string().max(120)
const font = z
  .union([z.enum(fonts), fontName])
  .describe('A built-in family, or an added one that this project already uses')
const color = z.string().regex(/^#[a-f0-9]{6}$/i)
const props = itemSchema
  .pick({
    name: true,
    x: true,
    y: true,
    w: true,
    h: true,
    rotation: true,
    scale: true,
    opacity: true,
    blend: true,
    flipX: true,
    flipY: true,
    hidden: true,
    fit: true,
    color: true,
    strokeColor: true,
    fill: true,
    outline: true,
    radius: true,
    shadow: true,
    shadowColor: true,
    shadowX: true,
    shadowY: true,
    shape: true,
    contours: true,
    rule: true,
    join: true,
    cap: true,
    dash: true,
    dashOffset: true,
    ink: true,
    strokeInk: true,
    fillAlpha: true,
    strokeAlpha: true,
    lettering: true,
    path: true,
    closed: true,
    smooth: true,
    arrow: true,
    maskDensity: true,
    maskDisabled: true,
    maskFeather: true,
    maskInverted: true,
    clipBelow: true,
    sourceRect: true,
    warp: true,
    windows: true,
    develop: true,
    text: true,
    font: true,
    size: true,
    weight: true,
    italic: true,
    underline: true,
    align: true,
    tracking: true,
    leading: true,
    textBox: true,
    gradientAngle: true,
    volume: true,
    pan: true,
    muted: true,
    start: true,
    duration: true,
    offset: true,
    fadeIn: true,
    fadeOut: true,
    audioIn: true,
    audioOut: true,
    transitionIn: true,
    transitionOut: true,
    motion: true,
    density: true,
    intensity: true,
    rate: true,
    colors: true,
  })
  .partial()
  .strict()
  .extend({ text: text.optional(), font: font.optional() })
const target = z
  .union([
    index,
    z.array(index).min(1).max(100),
    z.enum(['selection', 'all', 'text', 'images', 'audio', 'footage']),
  ])
  .optional()
const number = z.number().min(-1e6).max(1e6)
const seconds = num(0, 86400)
const select = { target }
const move = {
  x: number.optional(),
  y: number.optional(),
  rotate: num(-3600, 3600).optional(),
  scale: num(0.01, 100).optional(),
}
const mode = z.enum([
  'fade',
  'zoom in',
  'zoom out',
  'pan left',
  'pan right',
  'slide up',
  'pulse',
  'spin',
  'bounce',
  'drift',
])
export const effectChoices = [...new Set([...effectNames, ...clipEffects])]
export const rampChoices = [...(Object.keys(rampShapes) as RampShape[]), 'None'] as const
export const titleStyles = Object.keys(titleLooks)
export const action = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('effect'),
    ...select,
    name: z.enum([...effectChoices, 'all']),
    amount: num(0, 1).optional(),
    size: num(0, 1000).optional(),
    color: color.optional(),
    colors: z.array(color).min(2).max(8).optional(),
    remove: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('smart'),
    ...select,
    release: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('transition'),
    ...select,
    style: z.enum(transitions),
    seconds: num(0.05, 10).optional(),
    all: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('ramp'),
    ...select,
    shape: z.enum(rampChoices),
  }),
  z.strictObject({
    op: z.literal('title'),
    style: z.enum(titleStyles),
    text: text.optional(),
    subtitle: name.optional(),
    at: seconds.optional(),
  }),
  artboardSchema.omit({ id: true }).extend({ op: z.literal('artboard') }),
  z.strictObject({
    op: z.literal('asset'),
    font: font.optional(),
    id: name,
    title: name.optional(),
    subtitle: name.optional(),
    color: color.optional(),
    tempo: num(20, 400).optional(),
  }),
  z.strictObject({
    op: z.literal('range'),
    from: num(0, 86400),
    to: num(0, 86400),
    mode: z.enum(['Lift', 'Extract', 'Repeat', 'Keep']),
  }),
  z.strictObject({ op: z.literal('set'), ...select, props }),
  z.strictObject({ op: z.literal('move'), ...select, ...move }),
  z.strictObject({
    op: z.literal('add'),
    type: z.enum([
      'shape',
      'path',
      'text',
      'note',
      'tasks',
      'palette',
      'frame',
      'motion',
      'caption',
      'adjust',
    ]),
    props: props.optional(),
  }),
  z.strictObject({
    op: z.literal('look'),
    ...select,
    preset: name.optional(),
    values: gradeSchema.omit({ lut: true }).strict().optional(),
    relative: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('align'),
    ...select,
    how: z.enum(['left', 'right', 'center', 'top', 'middle', 'bottom', 'spaceX', 'spaceY', 'both']),
  }),
  z.strictObject({
    op: z.literal('order'),
    ...select,
    how: z.enum(['front', 'back', 'up', 'down']),
  }),
  z.strictObject({
    op: z.literal('group'),
    ...select,
    release: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('repeat'),
    ...select,
    copies: z.int().min(1).max(32),
    columns: z.int().min(1).max(33).optional(),
    dx: number.optional(),
    dy: number.optional(),
    rotate: number.optional(),
    scale: z.number().min(0.1).max(3).optional(),
    fade: z.number().min(0).max(1).optional(),
    delay: z.number().min(0).max(86400).optional(),
  }),
  z.strictObject({
    op: z.literal('duplicate'),
    ...select,
    x: number.optional(),
    y: number.optional(),
  }),
  z.strictObject({
    op: z.literal('remove'),
    ...select,
    ripple: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('background'),
    color: z.union([color, z.literal('transparent')]),
  }),
  z.strictObject({
    op: z.literal('resize'),
    width: z.int().min(1).max(16384),
    height: z.int().min(1).max(16384),
    fit: z.enum(['canvas', 'contain', 'cover', 'scale']).optional(),
  }),
  z.strictObject({ op: z.literal('split'), ...select, at: seconds.optional() }),
  z.strictObject({
    op: z.literal('trim'),
    ...select,
    from: seconds.optional(),
    to: seconds.optional(),
  }),
  z.strictObject({ op: z.literal('speed'), ...select, value: num(0.05, 16) }),
  z.strictObject({
    op: z.literal('key'),
    ...select,
    at: seconds,
    values: z.partialRecord(z.enum(linearChannels), number),
    ease: z.enum(['smooth', 'linear', 'in', 'out', 'hold']).optional(),
  }),
  z.strictObject({
    op: z.literal('animate'),
    ...select,
    style: mode,
    amount: num(0.01, 5).optional(),
  }),
  z.strictObject({
    op: z.literal('marker'),
    at: seconds.optional(),
    name,
    color: color.optional(),
  }),
  z.strictObject({
    op: z.literal('sequence'),
    bpm: num(20, 400).optional(),
    fps: z.int().min(1).max(120).optional(),
    master: num(0, 4).optional(),
  }),
  z.strictObject({
    op: z.literal('lane'),
    number: z.int().min(1).max(64),
    name: name.optional(),
    volume: num(0, 4).optional(),
    pan: num(-1, 1).optional(),
    mute: z.boolean().optional(),
    solo: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('schedule'),
    ...select,
    line: z.int().min(1).max(1000).optional(),
    owner: z.string().trim().min(1).max(100).optional(),
    due: due.optional(),
    priority: priority.optional(),
    stage: z.enum(stages).optional(),
  }),
  z.strictObject({
    op: z.literal('ease'),
    ...select,
    channel: z.enum(linearChannels),
    style: z.enum(presets),
  }),
  z.strictObject({
    op: z.literal('story'),
    shots: z.array(text).min(1).max(18),
    duration: num(0.1, 600).optional(),
  }),
  z.strictObject({
    op: z.literal('idea'),
    from: index,
    name: name.min(1),
    text: z.string().min(1).max(2400),
  }),
  z.strictObject({
    op: z.literal('connect'),
    from: index,
    to: index,
    color: color.optional(),
  }),
  z.strictObject({
    op: z.literal('grid'),
    ...select,
    columns: z.int().min(1).max(20).optional(),
    gap: num(0, 500).optional(),
  }),
])
export type Operation = z.infer<typeof action>
export type EffectChoice = Extract<Operation, { op: 'effect' }>['name']
export type Props = z.infer<typeof props>
export type Target = z.infer<typeof target>
export const visualPlan = z.object({
  answer: z.string().max(4000),
  actions: z.array(action).max(24),
})
export type Plan = z.infer<typeof visualPlan>
const short = z.string().max(88)
const summary = z.object({
  number: index,
  type: itemSchema.shape.type,
  name: short,
  locked: z.boolean(),
  hidden: z.boolean(),
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  rotation: number,
  opacity: number,
  color,
  outline: number.optional(),
  font: short.optional(),
  size: number.optional(),
  look: z.array(short).max(40).optional(),
  start: number.optional(),
  duration: number.optional(),
  speed: number.optional(),
  volume: number.optional(),
  muted: z.boolean().optional(),
  lane: index.optional(),
  text: z.string().max(600).optional(),
  keys: z.array(number).max(24).optional(),
})
export const visualContext = z.object({
  kind: z.enum(kinds),
  artboards: z.array(artboardSchema).max(64).optional(),
  width: number,
  height: number,
  background: short,
  count: z.int().min(0).max(3000),
  selection: z.array(index).max(64),
  items: z.array(summary).max(48),
  fps: number.optional(),
  bpm: number.optional(),
  master: number.optional(),
  at: number.optional(),
  duration: number.optional(),
  lanes: z
    .array(
      z.object({
        number: index,
        name: short,
        type: short,
        locked: z.boolean(),
        volume: number,
        pan: number,
        muted: z.boolean(),
      }),
    )
    .max(64)
    .optional(),
  markers: z
    .array(z.tuple([short, number]))
    .max(50)
    .optional(),
})
export type VisualContext = z.infer<typeof visualContext>

// No source URLs, paths, binary data, masks, thumbnails, account details,
// project storage keys, or project notes are included in the provider request.
export function contextFor(
  doc: Doc,
  ids: string[],
  time: number,
  includeText = false,
  firstItem?: number,
): VisualContext {
  const { kind, width, height, background, fps, bpm, master } = doc
  const timeline = kind === 'video'
  const index = new Set(ids)
  const selection = doc.items.flatMap((i, k) => (index.has(i.id) ? [k + 1] : [])).slice(0, 64)
  const numbers = doc.items.map((_, k) => k + 1)
  const visible = timeline
    ? numbers
        .filter((n) => {
          const i = doc.items[n - 1]
          return !i.hidden && i.start <= time && time < i.start + i.duration
        })
        .reverse()
    : []
  const positions =
    firstItem !== undefined
      ? numbers.slice(firstItem - 1, firstItem + 47)
      : Array.from(new Set([...selection, ...visible, ...numbers.reverse()])).slice(0, 48)
  let left = 3000
  const shorten = (s: string) => s.replace(/data:[^ ]{40,}/gi, '[media]').slice(0, 80)
  const items = positions.map((n) => {
    const i = doc.items[n - 1]
    const text =
      includeText && i.text && left > 0 ? shortenURL(i.text).slice(0, Math.min(left, 600)) : undefined
    left -= text?.length || 0
    const label = !includeText && i.text?.startsWith(i.name) ? i.type + ' ' + n : i.name
    return {
      number: n,
      type: i.type,
      name: shorten(label),
      locked: i.locked,
      hidden: i.hidden,
      x: round(i.x),
      y: round(i.y),
      w: round(i.w),
      h: round(i.h),
      scale: round(i.scale),
      rotation: round(i.rotation),
      opacity: round(i.opacity),
      color: i.color,
      outline: i.outline,
      font: i.font,
      size: i.size,
      text,
      look: i.grade
        ? Object.entries(i.grade)
            .filter(([, v]) => typeof v === 'number')
            .map(([k, v]) => k + ' ' + v)
        : undefined,
      ...(timeline
        ? {
            start: round(i.start),
            duration: round(i.duration),
            speed: round(i.speed),
            volume: round(i.volume),
            muted: i.muted,
            lane: doc.lanes.findIndex((l) => l.id === i.lane) + 1,
            keys: i.keys?.slice(0, 24).map((k) => round(k.at)),
          }
        : {}),
    }
  })
  return visualContext.parse({
    kind,
    width,
    height,
    background,
    // A placement stack can contain thousands of internal layer IDs.
    // Framing suggestions only need the named rectangles.
    artboards: doc.artboards?.map(({ id, name, x, y, w, h, background }) => ({
      id,
      name: shorten(name) || 'Artboard',
      x,
      y,
      w,
      h,
      background,
    })),
    count: doc.items.length,
    selection,
    items,
    ...(timeline
      ? {
          at: round(time),
          fps,
          bpm,
          master,
          duration: round(getTime(doc)),
          lanes: doc.lanes.map((l, i) => ({
            number: i + 1,
            name: shorten(l.name),
            type: l.type,
            locked: l.locked,
            volume: l.volume,
            pan: l.pan,
            muted: l.mute,
          })),
          markers: doc.markers.slice(0, 50).map((m) => [shorten(m.name), round(m.at)]),
        }
      : {}),
  })
}
function shortenURL(s: string) {
  return s.replace(/data:[^\s]{30,}/gi, '[media]').replace(/https?:\/\/\S+/gi, '[link]')
}
