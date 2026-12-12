import { z } from 'zod'

export const rawExtensions =
  '.dng,.nef,.nrw,.arw,.srf,.sr2,.cr2,.cr3,.crw,.raf,.orf,.rw2,.rwl,.pef,.3fr,.fff,.iiq,.mef,.mos,.srw,.kdc,.mrw,.erf,.x3f,.dcr,.raw'
export const isRaw = (file: File) =>
  rawExtensions.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))
const pct = z.number().min(-100).max(100)
const positive = z.number().min(0).max(100)
const unit = z.number().min(0).max(1)
const stop = z.number().min(-5).max(5)
const uv = z.tuple([unit, unit])
const pin = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,64}$/),
  name: z.string().max(72),
  shape: z.enum(['Radial', 'Linear', 'Brush']),
  a: uv,
  b: uv,
  ratio: z.number().min(0.1).max(8),
  feather: unit,
  brush: z
    .array(
      z.object({
        radius: z.number().min(0.001).max(1),
        erase: z.boolean(),
        points: z.array(uv).min(1).max(8000),
      }),
    )
    .max(1000)
    .refine((strokes) => strokes.reduce((n, s) => n + s.points.length, 0) <= 48000),
  invert: z.boolean(),
  off: z.boolean(),
  exposure: stop,
  warmth: pct,
  tint: pct,
  saturation: pct,
  contrast: pct,
})
export const settingsSchema = z.object({
  exposure: stop,
  contrast: pct,
  highlights: pct,
  shadows: pct,
  whites: pct,
  blacks: pct,
  warmth: pct,
  tint: pct,
  vibrance: pct,
  saturation: pct,
  denoise: positive,
  clarity: pct,
  sharpen: positive,
  dehaze: pct,
  mono: z.boolean(),
  pins: z.array(pin).max(12),
})
// A developed layer displays the baked PNG in every workspace. Only Photo
// needs the original RGB source and the instructions for making a fresh print.
export const developmentSchema = z.object({
  negative: z.string().regex(/^[a-f0-9]{32}$/),
  linear: z.boolean(),
  settings: settingsSchema,
})
export type Settings = z.infer<typeof settingsSchema>
export type Pin = z.infer<typeof pin>
export type Tone = Omit<Settings, 'pins'>
export type Key = Exclude<keyof Tone, 'mono'>
export type UV = Pin['a']
export const neutral: Settings = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  warmth: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
  denoise: 0,
  clarity: 0,
  sharpen: 0,
  dehaze: 0,
  mono: false,
  pins: [],
}
export const profiles: Record<string, Partial<Tone>> = {
  Natural: {},
  Daylight: { vibrance: 17, warmth: 7, highlights: -24, shadows: 19, contrast: 6, clarity: 8 },
  'Soft skin': {
    tint: 5,
    warmth: 10,
    contrast: -10,
    shadows: 16,
    highlights: -32,
    saturation: -8,
    clarity: -18,
    denoise: 21,
  },
  Alpine: {
    vibrance: 26,
    saturation: 4,
    highlights: -38,
    shadows: 22,
    dehaze: 24,
    clarity: 23,
    sharpen: 18,
    warmth: -6,
  },
  'Blue hour': {
    warmth: -26,
    tint: 12,
    vibrance: 32,
    shadows: 32,
    blacks: -13,
    highlights: -31,
    denoise: 26,
    clarity: 12,
  },
  Newsprint: { mono: true, whites: 12, blacks: -12, contrast: 30, clarity: 32, sharpen: 30 },
  Silver: { mono: true, highlights: -24, blacks: 20, shadows: 15, contrast: 11, clarity: 12, denoise: 14 },
}
export type LinearImage = { width: number; height: number; rgb: Uint16Array; alpha?: Uint8ClampedArray }
export type Negative = { image: LinearImage; info: string; raw: boolean }
export type Histogram = { channels: [number[], number[], number[]]; shadows: number; highlights: number }
export type Proof = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer>; hist: Histogram }
export type DevelopInput = { file: Blob; kind: 'camera' | 'negative' | 'image'; small?: boolean }
export type Request =
  | { type: 'load'; input: DevelopInput }
  | { type: 'preview'; serial: number; settings: Settings; mask?: string; clip?: boolean; fast?: boolean }
  | { type: 'print'; settings: Settings; retain: boolean; download: boolean }
export type Report =
  | { type: 'loaded'; width: number; height: number; info: string; auto: Partial<Tone>; before: Proof }
  | { type: 'preview'; serial: number; proof: Proof }
  | { type: 'progress'; value: number; message: string }
  | { type: 'print'; negative?: Blob; print: Blob; download: boolean }
  | { type: 'error'; message: string }
