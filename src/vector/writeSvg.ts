import { type Item, type Ink, type Doc, type Contour, round } from '../suite/model'
import { type Painter, wrap } from '../suite/render'
import { drawnBounds } from '../suite/geometry'
import { hasEffects } from '../suite/effectModel'
import { hasGrade } from '../suite/grade'
import { draw, canvas, fontFor } from '../suite/media'
import { pathD, measureCurve, reverseCurve } from './curves'
import { curvesOf, isVector, gradient } from './shapes'
import { inkCoords } from './paint'
import { isRich, lookOf } from '../suite/richText'
import { type Piece, layoutText } from '../suite/textLayout'

const esc = (s: string) =>
  s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const n = (x: number) => round(x, 5)
const attrs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o)
    .filter(([_, v]) => v !== undefined)
    .map(([k, v]) => k + '="' + esc(String(v)) + '"')
    .join(' ')
function def(i: Item, ink: Ink, id: string) {
  const { a, b, r } = inkCoords(i, ink)
  const radial = ink.kind === 'Radial'
  const tag = radial ? 'radialGradient' : 'linearGradient'
  const props = radial
    ? { cx: n(a.x), cy: n(a.y), r: n(r) }
    : { x1: n(a.x), y1: n(a.y), x2: n(b.x), y2: n(b.y) }
  const stops = ink.stops
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map(
      (s) =>
        '<stop offset="' + n(s.pos) + '" stop-color="' + s.color + '" stop-opacity="' + n(s.alpha) + '"/>',
    )
  return (
    '<' +
    tag +
    ' ' +
    attrs({ id, gradientUnits: 'userSpaceOnUse', ...props }) +
    '>' +
    stops.join('') +
    '</' +
    tag +
    '>'
  )
}
function vector(i: Item, index: number | string, defs: string[], outlines?: Contour[]) {
  const id = 'layer' + index,
    ink = i.ink || (i.shape === 'gradient' ? gradient(i) : undefined)
  const text = i.type === 'text'
  const curves = outlines || (!text ? curvesOf(i) : undefined)
  const open = !!curves && !curves.some((c) => c.closed)
  const width = i.outline ?? (open ? 3 : 0)
  const fill = i.fill === false || (open && !i.fill) ? 'none' : ink ? 'url(#' + id + 'fill)' : i.color
  if (ink) defs.push(def(i, ink, id + 'fill'))
  if (i.strokeInk) defs.push(def(i, i.strokeInk, id + 'line'))
  const common = attrs({
    id,
    'aria-label': i.name,
    opacity: n(i.opacity),
    transform:
      'translate(' +
      n(i.x) +
      ' ' +
      n(i.y) +
      ') rotate(' +
      n(i.rotation) +
      ') scale(' +
      n(i.scale * (i.flipX ? -1 : 1)) +
      ' ' +
      n(i.scale * (i.flipY ? -1 : 1)) +
      ') translate(' +
      n(-i.w / 2) +
      ' ' +
      n(-i.h / 2) +
      ')',
    fill,
    'fill-rule': i.rule,
    'fill-opacity': i.fillAlpha,
    stroke: width
      ? i.strokeInk
        ? 'url(#' + id + 'line)'
        : i.strokeColor || (text ? '#000000' : i.color)
      : 'none',
    'stroke-width': width ? n(width) : undefined,
    'stroke-opacity': i.strokeAlpha,
    'stroke-linejoin': i.join || 'round',
    'stroke-linecap': i.cap || 'round',
    'stroke-dasharray': i.dash?.map(n).join(' '),
    'stroke-dashoffset': i.dashOffset,
    'paint-order': text ? 'stroke fill' : undefined,
  })
  if (curves) return '<path ' + common + ' d="' + pathD(curves) + '"/>'
  const font = i.font || 'Inter Variable'
  const size = i.size || 48
  const props = attrs({
    'font-family': font,
    'font-size': size,
    'font-weight': i.weight || 400,
    'letter-spacing': i.tracking || 0,
    'font-style': i.italic ? 'italic' : undefined,
    'text-decoration': i.underline ? 'underline' : undefined,
    'xml:space': 'preserve',
    'data-frame': [n(i.w), n(i.h)].join(' '),
    'data-leading': i.leading,
    'data-align': i.align || 'center',
  })
  const ctx = draw(canvas())
  ctx.font = fontFor(i)
  ctx.letterSpacing = (i.tracking || 0) + 'px'
  if (i.lettering && i.contours) {
    const g = i.lettering,
      c = g.reverse ? reverseCurve(i.contours[0]) : i.contours[0]
    const path = measureCurve(c)
    const content = (i.text || '').replace(/[\r\n]+/g, ' ')
    const len = ctx.measureText(content).width
    const space = path.length * (c.closed ? 1 : 1 - g.offset)
    const align = i.align === 'left' ? 0 : i.align === 'right' ? 1 : 0.5
    let start = g.offset * path.length + (g.fit ? 0 : (space - len) * align)
    if (c.closed && path.length) start = ((start % path.length) + path.length) % path.length
    // A second lap lets the title wrap across the original seam.
    const pathId = id + 'baseline'
    defs.push('<path id="' + pathId + '" d="' + pathD(c.closed ? [c, c] : [c]) + '"/>')
    return (
      '<text ' +
      common +
      ' ' +
      props +
      ' dy="' +
      n(-g.rise) +
      '"><textPath ' +
      attrs({
        'xlink:href': '#' + pathId,
        startOffset: n(start),
        textLength: g.fit ? n(space) : undefined,
        lengthAdjust: g.fit ? 'spacingAndGlyphs' : undefined,
        'data-offset': g.offset,
        'data-reverse': g.reverse ? '1' : '0',
      }) +
      '>' +
      esc(content) +
      '</textPath></text>'
    )
  }
  if (isRich(i)) {
    const base = lookOf(i)
    const piece = (p: Piece) => {
      const look = lookOf(p.look),
        differs = <K extends keyof typeof look>(key: K) => (look[key] === base[key] ? undefined : look[key])
      const own = attrs({
        'font-family': differs('font'),
        'font-size': differs('size'),
        'font-weight': differs('weight'),
        'font-style': differs('italic') === undefined ? undefined : look.italic ? 'italic' : 'normal',
        'letter-spacing': differs('tracking'),
        'text-decoration': differs('underline') ? 'underline' : undefined,
        fill: differs('color'),
      })
      return '<tspan x="' + n(p.x) + '"' + (own && ' ' + own) + '>' + esc(p.text) + '</tspan>'
    }
    return (
      '<text ' +
      common +
      ' ' +
      props +
      '>' +
      layoutText(ctx, i)
        .filter((l) => l.pieces.length && l.y >= 0 && l.y <= i.h + l.size)
        .map(
          (l) => '<tspan x="' + n(l.x) + '" y="' + n(l.y) + '">' + l.pieces.map(piece).join('') + '</tspan>',
        )
        .join('') +
      '</text>'
    )
  }
  const x = i.align === 'left' ? 0 : i.align === 'right' ? i.w : i.w / 2
  const anchor = i.align === 'left' ? 'start' : i.align === 'right' ? 'end' : 'middle'
  const lines = wrap(ctx, i.text || '', i.w + 0.5)
  const m = ctx.measureText('Hj')
  const y =
    (i.h +
      (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) -
      (lines.length - 1) * size * (i.leading || 1.14)) /
    2
  return (
    '<text ' +
    common +
    ' ' +
    props +
    ' text-anchor="' +
    anchor +
    '">' +
    lines
      .map(
        (s, k) =>
          '<tspan x="' + n(x) + '" y="' + n(y + k * size * (i.leading || 1.14)) + '">' + esc(s) + '</tspan>',
      )
      .join('') +
    '</text>'
  )
}
export function vectorable(i: Item) {
  return (
    (isVector(i) || i.type === 'text') &&
    !i.textBox &&
    !i.shadow &&
    !hasEffects(i) &&
    !i.warp &&
    !i.strokes?.length &&
    !i.maskSource &&
    !i.maskInverted &&
    !hasGrade(i.grade)
  )
}
export const flattenUntil = (d: Doc) =>
  d.items.findLastIndex((i) => !i.hidden && (i.type === 'adjust' || i.clipBelow || i.blend !== 'source-over'))
export async function writeSvg(d: Doc, painter: Painter, outline = false) {
  await painter.resources.ready(d)
  const defs: string[] = [],
    body: string[] = []
  const { width, height } = d
  const through = flattenUntil(d)
  let bytes = 0,
    outlined = 0,
    embedded = 0,
    kept = 0
  function image(c: HTMLCanvasElement, x: number, y: number, name: string) {
    const src = c.toDataURL('image/png')
    if (!src.startsWith('data:image/png;')) throw Error('This layer is too large to embed.')
    bytes += src.length
    if (bytes > 100 * 1024 * 1024) throw Error('This SVG would exceed 100 MB. Try a smaller canvas.')
    body.push(
      '<image ' +
        attrs({ 'aria-label': name, x, y, width: c.width, height: c.height }) +
        ' xlink:href="' +
        src +
        '"/>',
    )
    embedded++
  }
  if (through >= 0) image(painter.render(d, { items: d.items.slice(0, through + 1) }), 0, 0, 'Composite')
  else if (d.background !== 'transparent')
    body.push(
      '<rect data-background="1" width="' + width + '" height="' + height + '" fill="' + d.background + '"/>',
    )
  for (const [j, i] of d.items.entries()) {
    if (i.hidden || i.opacity === 0 || j <= through) continue
    if (vectorable(i)) {
      if (outline && i.type === 'text') {
        try {
          const paths = await (await import('./typePaths')).outlines(i)
          body.push(
            ...paths.map((p, n) =>
              vector(
                { ...i, color: p.look.color, ink: p.look.ink },
                j + (n ? '-' + n : ''),
                defs,
                p.contours,
              ),
            ),
          )
          outlined++
          continue
        } catch {
          /* Unsupported fonts are embedded as pixels to preserve the design. */
        }
      } else if (!i.lettering || !i.styles) {
        body.push(vector(i, j, defs))
        kept++
        continue
      }
    }
    const b = drawnBounds(i),
      pad = 2
    const x = Math.max(0, Math.floor(b.x - pad)),
      y = Math.max(0, Math.floor(b.y - pad))
    const w = Math.min(width, Math.ceil(b.x + b.w + pad)) - x,
      h = Math.min(height, Math.ceil(b.y + b.h + pad)) - y
    if (w <= 0 || h <= 0) continue
    const c = canvas(w, h),
      ctx = draw(c)
    ctx.translate(-x, -y)
    painter.single(ctx, i)
    image(c, x, y, i.name)
  }
  const xml =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '">\n<title>' +
    esc(d.name) +
    '</title>\n<defs>' +
    defs.join('\n') +
    '</defs>\n' +
    body.join('\n') +
    '\n</svg>'
  return { blob: new Blob([xml], { type: 'image/svg+xml' }), embedded, outlined, kept }
}
