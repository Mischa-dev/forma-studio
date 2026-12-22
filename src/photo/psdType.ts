import { tone } from '../suite/paper'
import type { Layer, LayerTextData, TextStyle } from 'ag-psd'
import { fonts, item, clamp, isBuiltinFont, type Item } from '../suite/model'
import { canvas, draw, fontFor } from '../suite/media'
import { faceByPostscript, faceFor, fontsReady } from '../suite/fonts'
import { wrap } from '../suite/render'
import { restyle } from '../suite/richText'
import { layoutText } from '../suite/textLayout'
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
    i.inside ||
    i.flipX ||
    i.flipY ||
    hasGrade(i.grade) ||
    i.strokes?.some((s) => s.mode !== 'show' && s.mode !== 'hide')
  )
    return
  if (i.styles?.length) return mixedText(i)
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
  return {
    text: lines.join('\n'),
    ...pointText(i, x, y),
    style: styleOf(i, name, spacing),
  }
}
/** Where point text starts, and the box it was set in. */
function pointText(i: Item, x: number, y: number) {
  const anchor = toWorld(i, { x, y }),
    a = radians(i.rotation),
    c = i.scale * Math.cos(a),
    s = i.scale * Math.sin(a)
  return {
    orientation: 'horizontal',
    antiAlias: 'smooth',
    shapeType: 'point',
    transform: [c, s, -s, c, anchor.x, anchor.y],
    left: -x,
    top: -y,
    right: i.w - x,
    bottom: i.h - y,
    paragraphStyle: { justification: i.align || 'center', autoHyphenate: false },
  } satisfies Partial<LayerTextData>
}
function styleOf(i: Item, name: string, leading: number) {
  const [r, g, b] = tone(i.color).map(Math.round)
  return {
    font: { name },
    fontSize: i.size || 48,
    fauxBold: name.startsWith('Anton') && (i.weight || 400) >= 700,
    fauxItalic: i.italic && !/italic|oblique/i.test(name),
    fillColor: { r, g, b },
    tracking: Math.round(((i.tracking || 0) * 1000) / (i.size || 48)),
    autoLeading: false,
    leading,
    underline: i.underline,
  } satisfies TextStyle
}
/** Text that mixes styles becomes one run for each stretch. */
function mixedText(i: Item): LayerTextData | undefined {
  const lines = layoutText(draw(canvas()), i)
  if (!lines.length) return
  const x = i.align === 'left' ? 0 : i.align === 'right' ? i.w : i.w / 2
  const styleRuns: NonNullable<LayerTextData['styleRuns']> = []
  let text = ''
  for (const [n, line] of lines.entries()) {
    // Photoshop measures leading from the baseline above.
    const leading = n ? line.y - lines[n - 1].y : line.size * (i.leading || 1.14)
    const pieces = line.pieces.length ? line.pieces : [{ text: '', look: i }]
    for (const [k, p] of pieces.entries()) {
      const name = face(p.look)
      if (!name) return
      const piece = p.text + (k === pieces.length - 1 && n < lines.length - 1 ? '\n' : '')
      text += piece
      styleRuns.push({ length: piece.length, style: styleOf(p.look, name, leading) })
    }
  }
  return { text, ...pointText(i, x, lines[0].y), style: styleRuns[0].style, styleRuns }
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
    for (const style of [l.text?.style, ...(l.text?.styleRuns?.map((r) => r.style) || [])])
      if (style?.font?.name) names.add(style.font.name)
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
/** One Photoshop style in Forma's terms, if every part of it can be kept. */
function lookFrom(style: TextStyle) {
  const face = style.font?.name || ''
  const added = faceByPostscript(face)
  const font = added?.family ?? familyFor(face)
  if (!font || style.strokeFlag || style.fillFlag === false) return
  const size = style.fontSize || 48
  if (!(size >= 1 && size <= 8192)) return
  const color = style.fillColor
  if (color && !('r' in color)) return
  return {
    font,
    size,
    weight: style.fauxBold ? 700 : added ? clamp(weight(face), added.from, added.to) : weight(face),
    italic: !!(style.fauxItalic || /italic|oblique/i.test(face)),
    underline: !!style.underline,
    tracking: clamp(Math.round((((style.tracking || 0) * size) / 1000) * 1000) / 1000, -1024, 1024),
    color: color
      ? '#' +
        [color.r, color.g, color.b]
          .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
          .join('')
      : '#000000',
  }
}
/** Read text with several styles, as long as its lines keep their places. */
function mixedFrom(
  ctx: CanvasRenderingContext2D,
  i: Item,
  t: LayerTextData,
  runs: NonNullable<LayerTextData['styleRuns']>,
  [a, b, c, d, tx, ty]: number[],
): Item | undefined {
  const styles: NonNullable<Item['styles']> = [],
    leadings: { from: number; to: number; leading: number }[] = []
  let at = 0
  for (const run of runs) {
    const style = { ...t.style, ...run.style },
      look = lookFrom(style),
      to = Math.min(i.text!.length, at + run.length)
    if (!look) return
    if (to > at) {
      styles.push({ from: at, to, ...look })
      leadings.push({
        from: at,
        to,
        leading: !style.autoLeading && style.leading ? style.leading : look.size * 1.2,
      })
    }
    at = to
  }
  // The look with the most letters is the layer's own.
  const letters = new Map<string, number>()
  const key = ({ from: _from, to: _to, ...look }: (typeof styles)[number]) => JSON.stringify(look)
  for (const s of styles) letters.set(key(s), (letters.get(key(s)) || 0) + s.to - s.from)
  const main = [...letters].sort((a, b) => b[1] - a[1])[0]
  if (!main) return
  Object.assign(i, JSON.parse(main[0]))
  i.styles = restyle({ ...i, styles }, 0, 0, {})
  // Set every paragraph on one line first, to learn its width and height.
  i.w = 1e6
  i.h = 1
  i.leading = 1
  let lines = layoutText(ctx, i)
  if (!lines.length || lines.length !== i.text!.split('\n').length) return
  const gaps = lines.map((l) =>
    Math.max(
      0,
      ...leadings.filter((q) => q.from < Math.max(l.to, l.from + 1) && q.to > l.from).map((q) => q.leading),
    ),
  )
  if (lines.length > 1) {
    // Find the line spacing that puts the baselines where Photoshop has them.
    const heights =
      (lines[0].size + lines.at(-1)!.size) / 2 + lines.slice(1, -1).reduce((n, l) => n + l.size, 0)
    const wanted = gaps.slice(1).reduce((n, g) => n + g, 0)
    i.leading = 1 + (wanted - (lines.at(-1)!.y - lines[0].y)) / heights
    if (!(i.leading >= 0.5 && i.leading <= 4)) return
    lines = layoutText(ctx, i)
    if (lines.some((l, n) => n && Math.abs(l.y - lines[n - 1].y - gaps[n]) > l.size * 0.06)) return
  }
  const align = i.align,
    width = lines.reduce((n, l) => Math.max(n, l.width), 0),
    fw = (t.right || 0) - (t.left || 0),
    fh = (t.bottom || 0) - (t.top || 0),
    side = align === 'left' ? 0 : align === 'right' ? 1 : 0.5
  const box = fw >= width && fh >= 1 && fw < 65536 && fh < 65536 && Math.abs((t.left || 0) + fw * side) < 0.01
  i.w = box ? fw : Math.max(1, width + 2)
  i.h = box ? fh : lines.reduce((n, l) => n + l.size * i.leading!, 0) + i.size! * 0.36
  const dx = i.w * (0.5 - side),
    dy = i.h / 2 - layoutText(ctx, i)[0].y
  i.x = tx + a * dx + c * dy
  i.y = ty + b * dx + d * dy
  if (![i.w, i.h, i.x, i.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)) return
  return i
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
    new Set(t.paragraphStyleRuns?.map((r) => r.style.justification)).size > 1
  )
    return
  const runs = (t.styleRuns?.length || 0) > 1 ? t.styleRuns! : undefined
  if ((runs?.length || 0) > 4000) return
  const style = { ...t.style, ...t.styleRuns?.[0]?.style }
  const look = lookFrom(style)
  if (!look) return
  const { size } = look
  const [a, b, c, d, tx, ty] = t.transform || [1, 0, 0, 1, l.left || 0, l.top || 0]
  const scale = Math.hypot(a, b)
  if (scale < 0.001 || scale > 100 || Math.abs(a - d) > 0.001 || Math.abs(b + c) > 0.001) return
  const align = t.paragraphStyleRuns?.[0]?.style.justification || t.paragraphStyle?.justification || 'left'
  if (align !== 'left' && align !== 'right' && align !== 'center') return
  const i = item('text', name, {
    text: t.text.replace(/\r/g, '\n'),
    ...look,
    align,
    leading: clamp(!style.autoLeading && style.leading ? style.leading / size : 1.14, 0.5, 4),
    rotation: (Math.atan2(b, a) * 180) / Math.PI,
    scale,
  })
  const ctx = draw(canvas())
  if (runs) return mixedFrom(ctx, i, t, runs, [a, b, c, d, tx, ty])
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
