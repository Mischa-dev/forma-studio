import type { Layer, LayerTextData } from 'ag-psd'
import { fonts, item, clamp, isBuiltinFont, type Item } from '../suite/model'
import { canvas, draw, fontFor, rgb } from '../suite/media'
import { faceByPostscript, faceFor, fontsReady } from '../suite/fonts'
import { wrap } from '../suite/render'
import { hasGrade } from '../suite/grade'
import { radians, toWorld } from '../suite/geometry'

const names: Partial<Record<NonNullable<Item['font']>, string>> = {
  'Inter Variable': 'Inter',
  'Space Grotesk Variable': 'SpaceGrotesk',
  'Bodoni Moda Variable': 'BodoniModa',
  Anton: 'Anton',
  'IBM Plex Mono': 'IBMPlexMono',
  'Times New Roman': 'TimesNewRomanPS',
  Arial: 'Arial',
  Georgia: 'Georgia',
  Impact: 'Impact',
  Verdana: 'Verdana',
  'Courier New': 'CourierNewPS',
}
const weights = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black']
function face(i: Item) {
  if (i.font && !isBuiltinFont(i.font)) return faceFor(i)?.postscript
  const family = names[i.font || 'Inter Variable']
  if (!family) return
  const weight = clamp(Math.round((i.weight || 400) / 100), 1, 9)
  if (family === 'Anton') return 'Anton-Regular'
  if (family === 'Impact') return family
  if (['Georgia', 'Arial', 'TimesNewRomanPS', 'CourierNewPS', 'Verdana'].includes(family)) {
    const suffix = (weight >= 6 ? 'Bold' : '') + (i.italic ? 'Italic' : '')
    return family + (suffix ? '-' + suffix : '') + (['Georgia', 'Verdana'].includes(family) ? '' : 'MT')
  }
  return family + '-' + weights[weight - 1]
}
function familyFor(name: string) {
  const a = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const key = fonts.find((f) => names[f] && a.startsWith(names[f]!.toLowerCase()))
  return (
    key ||
    (a.startsWith('timesnewroman')
      ? 'Times New Roman'
      : a.startsWith('couriernew')
        ? 'Courier New'
        : undefined)
  )
}
export function psdText(i: Item): LayerTextData | undefined {
  if (
    i.type !== 'text' ||
    !i.text ||
    i.warp ||
    i.lettering ||
    i.ink ||
    i.textBox ||
    i.outline ||
    i.shadow ||
    i.flipX ||
    i.flipY ||
    hasGrade(i.grade) ||
    i.strokes?.some((s) => s.mode !== 'show' && s.mode !== 'hide')
  )
    return
  const name = face(i)
  if (!name) return
  const ctx = draw(canvas()),
    size = i.size || 48,
    spacing = size * (i.leading || 1.14)
  ctx.font = fontFor(i)
  if ('letterSpacing' in ctx) ctx.letterSpacing = (i.tracking || 0) + 'px'
  const lines = wrap(ctx, i.text, i.w + 0.5)
  const m = ctx.measureText('Hj')
  const x = i.align === 'left' ? 0 : i.align === 'right' ? i.w : i.w / 2
  const y = (i.h - (lines.length - 1) * spacing + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
  const anchor = toWorld(i, { x, y }),
    a = radians(i.rotation),
    c = i.scale * Math.cos(a),
    s = i.scale * Math.sin(a)
  const [r, g, b] = rgb(i.color)
  return {
    text: lines.join('\n'),
    orientation: 'horizontal',
    antiAlias: 'smooth',
    shapeType: 'point',
    transform: [c, s, -s, c, anchor.x, anchor.y],
    left: -x,
    top: -y,
    right: i.w - x,
    bottom: i.h - y,
    paragraphStyle: { justification: i.align || 'center', autoHyphenate: false },
    style: {
      font: { name },
      fontSize: size,
      fauxBold: name.startsWith('Anton') && (i.weight || 400) >= 700,
      fauxItalic: i.italic && !/italic|oblique/i.test(name),
      fillColor: { r, g, b },
      tracking: Math.round(((i.tracking || 0) * 1000) / size),
      autoLeading: false,
      leading: spacing,
      underline: i.underline,
    },
  }
}
function weight(name: string) {
  const normalized = name.toLowerCase().replace(/\s+/g, '')
  const index = weights
    .map((q, j) => ({ label: q.toLowerCase(), value: (j + 1) * 100 }))
    .sort((a, b) => b.label.length - a.label.length)
    .find((q) => normalized.includes(q.label))
  return index?.value || 400
}
/** Load the added fonts a Photoshop file names, so its text can be measured. */
export async function prepareType(layers: Layer[] = []) {
  await fontsReady()
  const names = new Set<string>()
  const visit = (l: Layer) => {
    const name = l.text?.styleRuns?.[0]?.style.font?.name ?? l.text?.style?.font?.name
    if (name) names.add(name)
    l.children?.forEach(visit)
  }
  layers.forEach(visit)
  await Promise.all(
    [...names].map((name) => {
      const face = faceByPostscript(name)
      if (!face) return
      const { family: font, from: weight, italic } = face
      return document.fonts.load(fontFor(item('text', '', { font, weight, italic }))).catch(() => [])
    }),
  )
}
// Simple point text can retain its real type controls. If the browser cannot
// represent the original type layout, use its Photoshop-rendered raster layer.
export function asText(l: Layer, name: string): Item | undefined {
  const t = l.text
  if (
    !t?.text ||
    t.text.length > 32000 ||
    t.orientation === 'vertical' ||
    (t.warp?.style && t.warp.style !== 'none') ||
    t.textOnPath ||
    t.shapeType === 'box' ||
    (t.styleRuns?.length || 0) > 1 ||
    (t.paragraphStyleRuns?.length || 0) > 1
  )
    return
  const style = { ...t.style, ...t.styleRuns?.[0]?.style }
  const face = style.font?.name || ''
  const added = faceByPostscript(face)
  const font = added?.family ?? familyFor(face)
  if (!font || style.strokeFlag || style.fillFlag === false) return
  const size = style.fontSize || 48
  if (!(size >= 1 && size <= 8192)) return
  const color = style.fillColor
  if (color && !('r' in color)) return
  const hex = color
    ? '#' +
      [color.r, color.g, color.b]
        .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
        .join('')
    : '#000000'
  const [a, b, c, d, tx, ty] = t.transform || [1, 0, 0, 1, l.left || 0, l.top || 0]
  const scale = Math.hypot(a, b)
  if (scale < 0.001 || scale > 100 || Math.abs(a - d) > 0.001 || Math.abs(b + c) > 0.001) return
  const align = t.paragraphStyleRuns?.[0]?.style.justification || t.paragraphStyle?.justification || 'left'
  if (align !== 'left' && align !== 'right' && align !== 'center') return
  const i = item('text', name, {
    text: t.text.replace(/\r/g, '\n'),
    font,
    size,
    align,
    weight: style.fauxBold ? 700 : added ? clamp(weight(face), added.from, added.to) : weight(face),
    italic: !!(style.fauxItalic || /italic|oblique/i.test(face)),
    underline: !!style.underline,
    tracking: clamp(Math.round((((style.tracking || 0) * size) / 1000) * 1000) / 1000, -1024, 1024),
    leading: clamp(!style.autoLeading && style.leading ? style.leading / size : 1.14, 0.5, 4),
    color: hex,
    rotation: (Math.atan2(b, a) * 180) / Math.PI,
    scale,
  })
  const ctx = draw(canvas())
  ctx.font = fontFor(i)
  if ('letterSpacing' in ctx) ctx.letterSpacing = (i.tracking || 0) + 'px'
  const lines = i.text!.split('\n')
  const width = lines.reduce((n, s) => Math.max(n, ctx.measureText(s).width), 0)
  const m = ctx.measureText('Hj')
  const fw = (t.right || 0) - (t.left || 0),
    fh = (t.bottom || 0) - (t.top || 0)
  const box =
    fw >= 1 &&
    fh >= 1 &&
    fw < 65536 &&
    fh < 65536 &&
    Math.abs((t.left || 0) + (align === 'left' ? 0 : align === 'right' ? fw : fw / 2)) < 0.01
  i.w = box ? fw : Math.max(1, width + 2)
  i.h = box ? fh : size * (1.5 + i.leading! * (lines.length - 1))
  const dx = i.w / 2 + (box ? t.left! : align === 'left' ? 0 : align === 'right' ? -i.w : -i.w / 2)
  const dy = box
    ? i.h / 2 + t.top!
    : (size * i.leading! * (lines.length - 1) - m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 2
  i.x = tx + a * dx + c * dy
  i.y = ty + b * dx + d * dy
  if (![i.w, i.h, i.x, i.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)) return
  return i
}
