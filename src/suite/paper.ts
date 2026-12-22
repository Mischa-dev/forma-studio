import type { Doc } from './model'

// What pictures are drawn on. Most projects use 8 bits a color in sRGB, like
// the web. A Photo project can ask for 16 bits, and for the wider Display P3
// colors. The open project sets this once, and every new canvas follows it.
export type Paper = { deep: boolean; space: 'srgb' | 'display-p3' }
type Settings = CanvasRenderingContext2DSettings & { colorType?: 'unorm8' | 'float16' }
const plain: Paper = { deep: false, space: 'srgb' }
let current = plain,
  able: boolean | undefined
/** Whether this browser can keep more than 8 bits a color. */
export function deepReady() {
  if (able === undefined) {
    try {
      const settings: Settings = { colorSpace: 'display-p3', colorType: 'float16' }
      const ctx = document.createElement('canvas').getContext('2d', settings)
      const got = ctx?.getContextAttributes?.() as Settings | undefined
      able = got?.colorType === 'float16' && got.colorSpace === 'display-p3'
    } catch {
      able = false
    }
  }
  return able
}
export const paperOf = (d?: Pick<Doc, 'depth' | 'gamut'>): Paper =>
  d?.depth === 16 && deepReady() ? { deep: true, space: d.gamut || 'srgb' } : plain
export function setPaper(next?: Paper) {
  next ??= plain
  if (next.deep !== current.deep || next.space !== current.space) current = next
}
export const paper = () => current
export const paperSettings = (): Settings =>
  current.deep ? { colorSpace: current.space, colorType: 'float16' } : {}
/** Whether a canvas that was drawn on before still suits the open project. */
export function suits(ctx: CanvasRenderingContext2D) {
  const got = ctx.getContextAttributes?.() as Settings | undefined
  return (got?.colorType === 'float16') === current.deep && (got?.colorSpace || 'srgb') === current.space
}

type RGB = [number, number, number]
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const curved = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const through = (m: number[], c: RGB): RGB => {
  const [r, g, b] = c.map(linear)
  return [0, 3, 6].map((k) => curved(m[k] * r + m[k + 1] * g + m[k + 2] * b)) as RGB
}
/** Colors from 0 to 1, from sRGB to Display P3 and back. */
export const toP3 = (c: RGB) =>
  through([0.8224621, 0.177538, 0, 0.0331941, 0.9668058, 0, 0.0170827, 0.0723974, 0.9105199], c)
export const fromP3 = (c: RGB) =>
  through([1.2249401, -0.2249404, 0, -0.0420569, 1.0420571, 0, -0.0196376, -0.0786361, 1.0982735], c)

// A color outside sRGB is written the way CSS does, so canvases and SVG files
// understand it as it is. All others stay in the usual six digits.
export const wideColor = /^color\(display-p3 ([01]?\.?\d{0,4}) ([01]?\.?\d{0,4}) ([01]?\.?\d{0,4})\)$/
export const isWide = (color: string) => color.startsWith('color(')
export function p3Of(color: string): RGB {
  const m = wideColor.exec(color)
  if (m) return [+m[1], +m[2], +m[3]]
  const v = Number.parseInt(color.slice(1), 16)
  return toP3([((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255])
}
const digits = (c: RGB) =>
  '#' +
  c
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
/** Write a Display P3 color, in six digits when sRGB has it too. */
export function fromWide(c: RGB) {
  const s = fromP3(c)
  if (s.every((v) => v > -0.004 && v < 1.004)) return digits(s)
  return 'color(display-p3 ' + c.map((v) => +Math.min(1, Math.max(0, v)).toFixed(4)).join(' ') + ')'
}
/** The nearest color in six digits. */
export const nearest = (color: string) => (isWide(color) ? digits(fromP3(p3Of(color))) : color)
/** The same numbers read as Display P3: the most vivid version of a color. */
export const vivid = (hex: string) => {
  const v = Number.parseInt(nearest(hex).slice(1), 16)
  return fromWide([((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255])
}
/** The sRGB color that `vivid` turns into this one. */
export const calm = (color: string) => digits(p3Of(color))
/** A color with an opacity, for gradients and outlines. */
export function faded(color: string, alpha: number) {
  if (isWide(color)) return color.replace(')', ' / ' + alpha + ')')
  const v = Number.parseInt(color.slice(1), 16)
  return 'rgba(' + [(v >> 16) & 255, (v >> 8) & 255, v & 255].join() + ',' + alpha + ')'
}
/** A color as the numbers stored in the pixels of the open project, 0 to 255. */
export function tone(color: string): RGB {
  if (current.space === 'display-p3') return p3Of(color).map((v) => v * 255) as RGB
  const v = Number.parseInt(nearest(color).slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

type HalfImage = { data: Float32Array; width: number; height: number }
declare const Float16Array: undefined | (new (n: number) => Float32Array)
/** Read pixels at full depth, in the usual 0 to 255 but with fractions. */
export function readDeep(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): HalfImage {
  const settings = { pixelFormat: 'rgba-float16' } as ImageDataSettings
  const half = ctx.getImageData(x, y, w, h, settings).data as unknown as ArrayLike<number>
  const data = new Float32Array(half.length)
  for (let j = 0; j < data.length; j++) data[j] = half[j] * 255
  return { data, width: w, height: h }
}
/** Pixels with 16 bits a color, from numbers between 0 and 1. */
export function deepImage(half: Float32Array, width: number, height: number, space = current.space) {
  const settings = { pixelFormat: 'rgba-float16', colorSpace: space } as ImageDataSettings
  const Pixels = ImageData as unknown as new (
    d: Float32Array,
    w: number,
    h: number,
    s: ImageDataSettings,
  ) => ImageData
  return new Pixels(half, width, height, settings)
}
export const halves = (n: number) => new Float16Array!(n)
export function writeDeep(ctx: CanvasRenderingContext2D, { data, width, height }: HalfImage, x = 0, y = 0) {
  const half = halves(data.length)
  for (let j = 0; j < data.length; j++) half[j] = data[j] / 255
  ctx.putImageData(deepImage(half, width, height), x, y)
}
/** Pixels in the numbers of the open project. */
export const pixelsOf = (data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number) =>
  new ImageData(data, w, h, { colorSpace: current.space })
