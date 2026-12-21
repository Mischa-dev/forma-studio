import { type Item, type Source, type Identity, item, blank, nano, round } from '../suite/model'
import { shade } from '../suite/identity'
import { resizeDoc } from '../suite/geometry'
import { fontFor, canvas, draw } from '../suite/media'
import { fontsReady } from '../suite/fonts'
export const designs = ['Orbit', 'Horizon', 'Sleeve', 'Echo'] as const
export type Design = (typeof designs)[number]
export type Brief = {
  artist: string
  title: string
  catalog: string
  bpm: number
  key?: string
  design: Design
  style: Identity
}
export async function prepareFonts(style: Identity) {
  if (typeof document === 'undefined') return
  await fontsReady()
  await Promise.all([
    document.fonts.load(style.weight + ' 80px "' + style.display + '"'),
    document.fonts.load('500 20px "' + style.detail + '"'),
  ])
}
let calibration: CanvasRenderingContext2D | undefined
export function fitText(
  text: string,
  w: number,
  size: number,
  face: Item['font'],
  weight: number,
  tracking = 0,
) {
  if (!text) return size
  const space = w - Math.max(0, tracking) * text.length
  if (typeof document === 'undefined') return Math.max(1, Math.min(size, space / (text.length * 0.64)))
  const g = (calibration ??= draw(canvas(1, 1)))
  const style = item('text', '', { font: face, weight, size: 100 })
  if ('letterSpacing' in g) g.letterSpacing = '0px'
  g.font = fontFor(style)
  const width = g.measureText(text).width / 100
  const estimated = Math.max(1, Math.min(size, (space * 0.956) / Math.max(0.05, width)))
  return fitRendered(g, style, text, estimated, w, tracking)
}

// Glyph advances can round at the final size. On long credit lines that
// difference accumulates and can force the catalog number onto another line.
function fitRendered(
  g: CanvasRenderingContext2D,
  style: Item,
  text: string,
  size: number,
  width: number,
  tracking: number,
) {
  if ('letterSpacing' in g) g.letterSpacing = tracking + 'px'
  const fits = (px: number) => {
    g.font = fontFor(style, px)
    return g.measureText(text).width <= width
  }
  if (fits(size)) return size
  let low = 1,
    high = size
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2
    if (fits(mid)) low = mid
    else high = mid
  }
  return low
}
export const type =
  (b: Brief, large = false) =>
  (name: string, str: string, x: number, y: number, w: number, size: number, props: Partial<Item> = {}) => {
    const font = props.font ?? (large ? b.style.display : b.style.detail)
    const weight = props.weight ?? (large ? b.style.weight : 500)
    const color = props.color || b.style.ink
    // Leave the space to the letters instead of shrinking a long credit to
    // compensate for the airy tracking designed for short artist names.
    const spacing = props.tracking ?? (large ? 0 : Math.min(size * 0.105, (w / (str.length + 1)) * 0.1))
    const tracking = Math.min(spacing, (w * 0.18) / Math.max(1, str.length))
    const final = fitText(str, w, size, font, weight, tracking)
    return item('text', name, {
      font,
      weight,
      w,
      h: size * 1.56,
      text: str,
      x,
      y,
      color,
      ...props,
      size: final,
      tracking,
    })
  }
function rings(b: Brief, short = false) {
  // A tilted bundle of closed Bézier-like loops. Every trace is an ordinary
  // path in the editor, grouped to keep the layers list compact.
  const group = nano()
  const steps = short ? 27 : 58
  const result: Item[] = []
  const { accent, secondary, ink } = b.style
  for (let k = 0; k < steps; k++) {
    const hue = k / (steps - 1),
      phase = hue * Math.PI * 1.6
    const path = []
    for (let j = 0; j < 160; j++) {
      const t = (j * Math.PI) / 80
      const r = 292 + 56 * Math.sin(3 * t + phase * 0.46) + 57 * Math.cos(phase * 1.18)
      const a = t - 0.9 + hue * 0.36
      const x = r * Math.cos(a),
        y = r * Math.sin(a)
      const z = 65 * Math.sin(phase) + 64 * Math.sin(2 * t + phase * 0.86)
      path.push({
        x: round(500 + x * 0.94 + y * 0.035, 2),
        y: round(500 + y * 0.65 + 0.66 * z - 0.19 * x, 2),
      })
    }
    const color = hue < 0.62 ? shade(secondary, accent, hue / 0.62) : shade(accent, ink, (hue - 0.62) * 1.95)
    result.push(
      item('path', 'Contour ' + String(k + 1).padStart(2, '0'), {
        group,
        groupName: 'Orbit',
        x: 500,
        y: 525,
        w: 1000,
        h: 925,
        color,
        strokeColor: color,
        closed: true,
        path,
        outline: short ? 2.2 : 1.73,
        fill: false,
        opacity: 0.97,
      }),
    )
  }
  return result
}
export function coverArt(b: Brief, src: Source | undefined, size = 2048, fast = false) {
  const d = blank('photo', 1000, 1000)
  d.style = b.style
  d.name = b.title.slice(0, 220) + ' · Cover'
  d.bpm = b.bpm
  const { paper, ink, accent, secondary } = b.style
  d.background = paper
  const title = type(b, true),
    sub = type(b)
  const artist = b.artist.trim(),
    song = b.title.trim()
  const number = b.catalog.trim()
  const items = d.items
  const box = (
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    props: Partial<Item> = {},
  ) => item('shape', name, { shape: 'box', x, y, w, h, color, ...props })
  const photo = (name: string, x: number, y: number, w: number, h: number, props: Partial<Item> = {}) =>
    item('image', name, { source: src?.id, x, y, w, h, fit: 'cover', ...props })
  const tag = (terms: string[]) => terms.filter(Boolean).join('  /  ')
  if (b.design === 'Orbit') {
    if (src) items.push(photo('Background', 500, 500, 1000, 1000, { opacity: 0.48, grade: { mono: 100 } }))
    items.push(...rings(b, fast))
    items.push(
      sub('Artist', artist.toUpperCase(), 268, 63, 418, 18, { align: 'left' }),
      sub('Catalog', number, 732, 63, 418, 18, { align: 'right' }),
      title('Title', song, 500, 167, 904, 136, { tracking: -2.5 }),
      box('Rule', 500, 896, 886, 2, ink),
      sub('Format', tag([b.bpm + ' BPM', b.key || 'STEREO']).toUpperCase(), 300, 940, 480, 16, {
        align: 'left',
        color: accent,
      }),
    )
    const group = nano()
    for (let n = 0; n < 14; n++)
      items.push(
        box(
          'Pulse ' + (n + 1),
          784 + 11.7 * n,
          939,
          5,
          8 + Math.abs(Math.sin(n * 0.74) * Math.cos(0.34 * n)) * 29,
          ink,
          { group, groupName: 'Waveform', radius: 3 },
        ),
      )
  } else if (b.design === 'Horizon') {
    if (src) items.push(photo('Photograph', 500, 500, 1000, 1000))
    items.push(
      box('Toning', 500, 500, 1000, 1000, paper, { opacity: 0.25, blend: 'multiply' }),
      title('Title', song, 500, 146, 906, 167, { tracking: -3, shadow: 25, shadowY: 4, shadowColor: paper }),
      sub('Artist', artist.toUpperCase(), 500, 280, 780, 21, {
        tracking: Math.min(8, 230 / Math.max(1, artist.length)),
      }),
      box('Hairline', 500, 894, 874, 2, ink),
      sub('Catalog', number, 247, 938, 365, 17, { align: 'left' }),
      sub('Format', tag(['STEREO', b.bpm + ' BPM']), 753, 938, 365, 17, { align: 'right' }),
    )
    for (let n = -1; n <= 1; n++)
      items.push(
        box('Orbit', 500 + 10 * n, 939, 46, 27, accent, {
          shape: 'ellipse',
          outline: 2,
          rotation: -36,
          fill: false,
          strokeColor: ink,
        }),
      )
  } else if (b.design === 'Sleeve') {
    if (src)
      items.push(photo('Photograph', 500, 556, 903, 544, { grade: { mono: 100, grain: 5, contrast: 19 } }))
    items.push(
      title('Title', song.toUpperCase(), 435, 151, 774, 177, { align: 'left' }),
      box('Label', 893, 144, 114, 114, accent, { shape: 'ellipse' }),
      sub('Side', 'A', 893, 144, 84, 51, { color: paper, weight: 700 }),
      box('Edge', 67, 556, 38, 544, accent),
      sub('Format', tag([b.bpm + ' BPM', b.key || 'STEREO']).toUpperCase(), 67, 556, 422, 13, {
        rotation: -90,
        color: paper,
      }),
      box('Rule', 500, 858, 902, 3, ink),
      sub('Artist', artist, 357, 921, 615, 43, { align: 'left', weight: 680, tracking: 0 }),
      sub('Catalog', number, 823, 924, 254, 22, { align: 'right', tracking: 2 }),
    )
  } else {
    if (src) {
      const group = nano()
      const bars = 7
      const sx = Math.min(1, (src.height / src.width) * 1.5),
        sy = Math.min(1, src.width / src.height / 1.5)
      for (let n = 0; n < bars; n++) {
        const a = n / bars,
          y = (1 - sy) * 0.5
        items.push(
          photo('Slice ' + (n + 1), 87 + 137.5 * n, 433, 135, 665 - 58 * Math.cos(n * 0.78), {
            group,
            groupName: 'Echo strips',
            sourceRect: [0.5 + sx * (a - 0.5), y, sx / bars, sy],
            fit: 'stretch',
            grade:
              n === 1 || n === 5
                ? { hue: 90, saturation: 16 }
                : n === 3
                  ? { mono: 100, contrast: 32 }
                  : n % 2
                    ? { saturation: -20 }
                    : {},
          }),
        )
      }
    }
    items.push(
      box('Strip tint', 500, 426, 1000, 776, secondary, { opacity: 0.36, blend: 'color' }),
      title('Title', song.toUpperCase(), 500, 740, 910, 199, {
        shadow: 32,
        shadowColor: paper,
        tracking: -2,
      }),
      sub('Artist', artist.toUpperCase(), 357, 926, 605, 22, { align: 'left' }),
      sub('Catalog', tag([number, b.bpm + ' BPM']), 796, 926, 283, 15, { align: 'right', color: accent }),
      box('Line', 500, 877, 894, 2, ink),
      box('Alignment', 500, 49, 74, 5, accent),
      box('Alignment', 500, 49, 5, 74, accent),
    )
  }
  if (src && items.some((i) => i.source === src.id)) d.sources = [src]
  d.items = items.filter((i) => i.type !== 'text' || !!i.text)
  const cover = resizeDoc(d, size, size, 'scale')
  // The cover was designed on a 1000 px grid. Verify the exported size too.
  if (calibration)
    for (const layer of cover.items) {
      if (layer.type === 'text' && layer.text && layer.size)
        layer.size = fitRendered(calibration, layer, layer.text, layer.size, layer.w, layer.tracking ?? 0)
    }
  return cover
}
