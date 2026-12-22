import type { Layer, PixelData, Psd } from 'ag-psd'
import { unzlibSync } from 'fflate'
import type { Item } from '../suite/model'
import { canvas, encode } from '../suite/media'
import { type Paper, deepImage, deepReady, halves, readDeep, vivid } from '../suite/paper'

// Photoshop files with 16 bits a color, or with Display P3 colors.

/** Swap every canvas in a file for plain 16-bit pixels. */
export function toSixteen(psd: Psd) {
  const pixels = (c: HTMLCanvasElement): PixelData => {
    const { data, width, height } = readDeep(c.getContext('2d')!, 0, 0, c.width, c.height)
    return { width, height, data: Uint16Array.from(data, (v) => Math.max(0, Math.min(65535, v * 257 + 0.5))) }
  }
  const visit = (l: { canvas?: HTMLCanvasElement; imageData?: PixelData }) => {
    if (!l.canvas) return
    l.imageData = pixels(l.canvas)
    delete l.canvas
  }
  const walk = (l: Layer) => {
    visit(l)
    if (l.mask) visit(l.mask)
    l.children?.forEach(walk)
  }
  visit(psd)
  psd.children?.forEach(walk)
  psd.bitsPerChannel = 16
}
/** The browser's own description of Display P3, taken from a picture it saves. */
export async function wideProfile() {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  // A canvas that was never drawn on is saved without its profile.
  c.getContext('2d', { colorSpace: 'display-p3' })!.fillRect(0, 0, 1, 1)
  const png = new Uint8Array(await (await encode(c)).arrayBuffer()),
    view = new DataView(png.buffer)
  for (let at = 8; at + 12 <= png.length; at += 12 + view.getUint32(at)) {
    if (String.fromCharCode(...png.subarray(at + 4, at + 8)) !== 'iCCP') continue
    const body = png.subarray(at + 8, at + 8 + view.getUint32(at))
    return unzlibSync(body.subarray(body.indexOf(0) + 2))
  }
}
export function spaceOf(profile?: Uint8Array): Paper['space'] {
  if (!profile) return 'srgb'
  let text = ''
  for (const c of profile.subarray(0, 4096)) if (c) text += String.fromCharCode(c)
  return text.includes('Display P3') ? 'display-p3' : 'srgb'
}
/** Give every layer a canvas that holds all of its colors. */
export function fromPixels(psd: Psd, space: Paper['space']) {
  const make = ({ data, width, height }: PixelData) => {
    const c = canvas(width, height)
    if (!deepReady()) {
      const image = new ImageData(width, height),
        k = data instanceof Uint16Array ? 1 / 257 : 1
      for (let j = 0; j < data.length; j++) image.data[j] = data[j] * k
      c.getContext('2d')!.putImageData(image, 0, 0)
      return c
    }
    const top = data instanceof Uint16Array ? 65535 : 255,
      half = halves(data.length)
    for (let j = 0; j < half.length; j++) half[j] = data[j] / top
    const ctx = c.getContext('2d', {
      colorSpace: space,
      colorType: 'float16',
    } as CanvasRenderingContext2DSettings)!
    ctx.putImageData(deepImage(half, width, height, space), 0, 0)
    return c
  }
  const visit = (l: { canvas?: HTMLCanvasElement; imageData?: PixelData }) => {
    if (!l.imageData) return
    if (l.imageData.width && l.imageData.height) l.canvas = make(l.imageData)
    delete l.imageData
  }
  const walk = (l: Layer) => {
    visit(l)
    if (l.mask) visit(l.mask)
    l.children?.forEach(walk)
  }
  visit(psd)
  psd.children?.forEach(walk)
}
/** Colors in a Display P3 file are written as if they were sRGB. Read them as what they are. */
export function widen<T extends Partial<Item>>(value: T): T {
  const visit = (v: unknown, key = ''): unknown =>
    typeof v === 'string'
      ? /^#[\da-f]{6}$/i.test(v) && key !== 'text' && key !== 'name'
        ? vivid(v)
        : v
      : Array.isArray(v)
        ? v.map((q) => visit(q))
        : v && typeof v === 'object' && key !== 'smart'
          ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, visit(q, k)]))
          : v
  return visit(value) as T
}
