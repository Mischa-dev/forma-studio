import {
  type Point,
  type Contour,
  type Item,
  type Ink,
  item,
  blank,
  clamp,
  fonts,
  nano,
  docSchema,
} from '../suite/model'
import { canvas, draw, fontFor, type Resources } from '../suite/media'
import { familyNamed, fontsReady } from '../suite/fonts'
import type { Workbench } from '../suite/workbench'
import { mapCurves, reverseCurve, point, curveBounds } from './curves'
import { boxPath, ellipse, makeVector } from './shapes'
import { parseD } from './svgPaths'

const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g
const numbers = (s?: string | null) => (s?.match(number) || []).map(Number)
const tag = (e: Element) => e.localName.toLowerCase()
const href = (e: Element) => e.getAttribute('href') || e.getAttribute('xlink:href') || ''
function size(s: string | null | undefined, base = 1, fallback = 0) {
  if (!s) return fallback
  const n = parseFloat(s)
  if (!Number.isFinite(n)) return fallback
  const unit = (s.trim().match(/[a-z%]+$/i)?.[0] || '').toLowerCase()
  return (
    n *
    ((
      { in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16, '%': base / 100 } as Record<string, number>
    )[unit] ?? 1)
  )
}
const fraction = (s?: string | null, fallback = 1) => clamp(size(s, 1, fallback), 0, 1)
function transform(s: string | null) {
  const out = new DOMMatrix()
  if (!s) return out
  for (const op of s.matchAll(/([a-z]+)\s*\(([^)]*)\)/gi)) {
    const n = numbers(op[2])
    if (n.some((x) => !Number.isFinite(x))) throw Error('This SVG has a part Forma can’t read. Save it again as a plain SVG, then try that copy.')
    switch (op[1].toLowerCase()) {
      case 'matrix':
        if (n.length === 6) out.multiplySelf(new DOMMatrix(n))
        break
      case 'translate':
        out.translateSelf(n[0], n[1] || 0)
        break
      case 'scale':
        out.scaleSelf(n[0], n[1] ?? n[0])
        break
      case 'rotate': {
        const [a, x = 0, y = 0] = n
        out.translateSelf(x, y).rotateSelf(a).translateSelf(-x, -y)
        break
      }
      case 'skewx':
        out.skewXSelf(n[0])
        break
      case 'skewy':
        out.skewYSelf(n[0])
        break
    }
  }
  return out
}
const apply = (m: DOMMatrix, p: Point) => point(p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f)
const determinant = (m: DOMMatrix) => m.a * m.d - m.b * m.c
const hints = [
  'visibility',
  'display',
  'color',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'fill-rule',
  'font-size',
  'font-family',
  'font-style',
  'font-weight',
  'letter-spacing',
  'text-anchor',
  'text-decoration',
  'opacity',
  'stop-color',
  'stop-opacity',
  'mask',
  'clip-path',
  'filter',
]
type Styles = Record<string, string>
function declarations(value: string) {
  const out: Styles = {}
  for (const part of value.split(';')) {
    const k = part.indexOf(':')
    if (k < 0) continue
    const key = part.slice(0, k).trim().toLowerCase()
    if (hints.includes(key))
      out[key] = part
        .slice(k + 1)
        .replace(/\s*!important\s*$/, '')
        .trim()
  }
  return out
}
function style(e: Element, rules: Map<string, Styles>) {
  const out: Styles = {}
  for (const a of hints) {
    const value = e.getAttribute(a)
    if (value && value !== 'inherit') out[a] = value
  }
  for (const key of [tag(e), ...[...e.classList].map((s) => '.' + s), '#' + e.id])
    Object.assign(out, rules.get(key))
  return Object.assign(out, declarations(e.getAttribute('style') || ''))
}
function readColor(ctx: CanvasRenderingContext2D, text: string, fallback = '#000000') {
  ctx.fillStyle = fallback
  if (text === 'none' || text === 'transparent') return { color: fallback, alpha: 0 }
  if (text && text.length < 180 && !/^url\(/i.test(text)) ctx.fillStyle = text
  if (/^#[a-f0-9]{6}$/i.test(ctx.fillStyle)) return { color: ctx.fillStyle, alpha: 1 }
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  return { color: '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join(''), alpha: a / 255 }
}
function geometry(e: Element, w: number, h: number): Contour[] {
  const x = (k: string) => size(e.getAttribute(k), w),
    y = (k: string) => size(e.getAttribute(k), h)
  switch (tag(e)) {
    case 'path':
      return parseD(e.getAttribute('d') || '')
    case 'circle':
    case 'ellipse': {
      const r = size(e.getAttribute('r'), Math.hypot(w, h) / Math.SQRT2)
      const rx = x('rx') || r,
        ry = y('ry') || r
      return rx && ry ? [ellipse(x('cx') - rx, y('cy') - ry, rx * 2, ry * 2)] : []
    }
    case 'rect': {
      const rx = x('rx'),
        ry = y('ry')
      return x('width') && y('height')
        ? [boxPath(x('x'), y('y'), x('width'), y('height'), rx || ry, ry || rx)]
        : []
    }
    case 'line':
      return [{ closed: false, nodes: [point(x('x1'), y('y1')), point(x('x2'), y('y2'))] }]
    case 'polygon':
    case 'polyline': {
      const list = numbers(e.getAttribute('points'))
      if (list.length > 24000) throw Error('Simplify this shape before importing it.')
      if (list.length < 4) return []
      return [
        {
          closed: tag(e) === 'polygon',
          nodes: Array.from({ length: Math.floor(list.length / 2) }, (_, j) =>
            point(list[2 * j], list[2 * j + 1]),
          ),
        },
      ]
    }
    default:
      return []
  }
}
function fitTransform(m: DOMMatrix, w: number, h: number) {
  const p = apply(m, point(w / 2, h / 2))
  const sx = Math.hypot(m.a, m.b),
    sy = Math.hypot(m.c, m.d)
  const factor = Math.max(0.001, Math.min(sx, sy))
  return {
    ...p,
    w: w * sx,
    h: h * sy,
    rotation: (Math.atan2(m.b, m.a) * 180) / Math.PI,
    flipY: determinant(m) < 0,
    factor,
  }
}
type State = { style: Styles; matrix: DOMMatrix; opacity: number; group?: string; groupName?: string }
const maxSvg = 108 * 1024 * 1024

// Parse a bounded subset into native layers. The file is never attached to
// the page, and the only image data we decode is embedded raster content.
export async function readSvg(file: File, resources: Resources) {
  if (!file.size || file.size > maxSvg) throw Error('Choose an SVG up to 108 MB.')
  const source = await file.text()
  await fontsReady()
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(source)) throw Error('Export the SVG without external entities.')
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = xml.documentElement
  if (tag(root) !== 'svg' || xml.querySelector('parsererror')) throw Error('This SVG couldn’t be read. Save it again as a plain SVG, then try that copy.')
  const elements = xml.querySelectorAll('*')
  if (elements.length > 30000) throw Error('This SVG contains too many elements.')
  const ids = new Map<string, Element>(),
    css = new Map<string, Styles>()
  let skipped = 0,
    partial = 0,
    nodes = 0,
    steps = 0
  for (const e of elements) {
    if (e.id) ids.set(e.id, e)
    if (tag(e) === 'style') {
      const text = (e.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '')
      if (text.length > 200000) {
        partial++
        continue
      }
      for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const props = declarations(match[2])
        for (const sel of match[1].split(',').map((v) => v.trim())) {
          if (/^[.#]?[\w-]+$/.test(sel)) css.set(sel, { ...css.get(sel), ...props })
          else partial++
        }
      }
    }
  }
  const view = numbers(root.getAttribute('viewBox'))
  const [left = 0, top = 0, viewWidth, viewHeight] = view
  const width = Math.round(size(root.getAttribute('width'), viewWidth || 300, viewWidth || 300))
  const height = Math.round(size(root.getAttribute('height'), viewHeight || 150, viewHeight || 150))
  const w = viewWidth || width,
    h = viewHeight || height
  if (
    w <= 0 ||
    h <= 0 ||
    width < 1 ||
    height < 1 ||
    width > 16384 ||
    height > 16384 ||
    width * height > 64 * 1024 * 1024
  )
    throw Error('Use an SVG up to 16,384 pixels per side and 64 megapixels.')
  const doc = blank('photo', width, height)
  doc.name = (
    (root.querySelector(':scope > title')?.textContent || '').trim() ||
    file.name.replace(/\.svg$/i, '') ||
    'Vector'
  ).slice(0, 240)
  const fit = root.getAttribute('preserveAspectRatio') || 'xMidYMid meet'
  const k = fit.includes('slice') ? Math.max(width / w, height / h) : Math.min(width / w, height / h)
  const base = fit.startsWith('none')
    ? new DOMMatrix().scale(width / w, height / h)
    : new DOMMatrix()
        .translate(
          (width - k * w) * (fit.includes('xMin') ? 0 : fit.includes('xMax') ? 1 : 0.5),
          (height - k * h) * (fit.includes('YMin') ? 0 : fit.includes('YMax') ? 1 : 0.5),
        )
        .scale(k)
  base.translateSelf(-left, -top)
  const ctx = draw(canvas(), true)
  function colors(brush: string, features: Styles) {
    const value = brush === 'currentColor' ? features.color : brush
    return readColor(ctx, value || '#000000')
  }
  function ink(ref: string, original: Contour[], i: Item, m: DOMMatrix) {
    const fragment = ref?.match(/^url\(\s*['"]?#([^'")]+)['"]?\s*\)/)?.[1]
    if (!fragment) return
    const origin = ids.get(fragment)
    if (!origin || !['lineargradient', 'radialgradient'].includes(tag(origin))) {
      partial++
      return
    }
    let source = origin
    const chain = [origin]
    for (let j = 0; j < 12; j++) {
      const link = href(source)
      if (!link.startsWith('#')) break
      const next = ids.get(link.slice(1))
      if (!next || chain.includes(next)) break
      chain.push(next)
      source = next
    }
    const get = (a: string) => chain.find((e) => e.hasAttribute(a))?.getAttribute(a)
    const list = chain.find((e) => e.querySelector('stop'))?.querySelectorAll('stop')
    if (!list?.length) return
    const stops: Ink['stops'] = []
    for (const e of [...list].slice(0, 32)) {
      const s = style(e, css),
        color = colors(s['stop-color'], s)
      stops.push({
        pos: Math.max(stops.at(-1)?.pos || 0, fraction(e.getAttribute('offset'), 0)),
        color: color.color,
        alpha: color.alpha * fraction(s['stop-opacity']),
      })
    }
    if (stops.length === 1) stops.push({ ...stops[0], pos: 1 })
    const user = get('gradientUnits') === 'userSpaceOnUse',
      box = curveBounds(original)
    const scaleX = user ? w : 1,
      scaleY = user ? h : 1
    const matrix = (user ? m : m.translate(box.x, box.y).scale(box.w, box.h)).multiply(
      transform(get('gradientTransform') || null),
    )
    function norm(p: Point) {
      const q = apply(matrix, p)
      return point((q.x - i.x) / i.w + 0.5, (q.y - i.y) / i.h + 0.5)
    }
    const radial = tag(origin) === 'radialgradient'
    const a = radial
      ? point(size(get('cx'), scaleX, scaleX * 0.5), size(get('cy'), scaleY, scaleY * 0.5))
      : point(size(get('x1'), scaleX), size(get('y1'), scaleY))
    const b = radial
      ? point(a.x + size(get('r'), scaleX, scaleX * 0.5), a.y)
      : point(size(get('x2'), scaleX, scaleX), size(get('y2'), scaleY))
    return { kind: radial ? 'Radial' : 'Linear', a: norm(a), b: norm(b), stops } as Ink
  }

  async function visit(e: Element, parent: State, depth: number) {
    if (++steps > 40000 || depth > 64 || doc.items.length >= 3000 || doc.sources.length >= 500)
      throw Error('This SVG has too many layers or nested objects.')
    const name = tag(e)
    if (
      [
        'style',
        'defs',
        'metadata',
        'title',
        'desc',
        'symbol',
        'clippath',
        'filter',
        'mask',
        'pattern',
        'lineargradient',
        'radialgradient',
        'script',
        'foreignobject',
      ].includes(name)
    )
      return
    const own = style(e, css)
    const styles = { ...parent.style, ...own }
    if (styles.display === 'none' || styles.visibility === 'hidden') return
    if (own.mask || own['clip-path'] || own.filter) partial++
    const m = parent.matrix.multiply(transform(e.getAttribute('transform')))
    if (!Number.isFinite(determinant(m)) || Math.abs(determinant(m)) < 1e-12) return
    const opacity = fraction(own.opacity) * parent.opacity
    const state = { ...parent, opacity, style: styles, matrix: m }
    const id = (
      e.getAttribute('aria-label') ||
      e.getAttribute('inkscape:label') ||
      e.id ||
      name[0].toUpperCase() + name.slice(1)
    ).slice(0, 228)
    if (name === 'svg' || name === 'g' || name === 'a') {
      if (name === 'g' && e.children.length > 1) {
        state.group = nano()
        state.groupName = id
      }
      for (const child of e.children) await visit(child, state, depth + 1)
      return
    }
    const x = size(e.getAttribute('x'), w),
      y = size(e.getAttribute('y'), h)
    if (name === 'use') {
      const link = href(e)
      const el = link.startsWith('#') && ids.get(link.slice(1))
      if (!el) {
        skipped++
        return
      }
      state.matrix = m.translate(x, y)
      if (tag(el) === 'symbol') for (const child of el.children) await visit(child, state, depth + 1)
      else await visit(el, state, depth + 1)
      return
    }
    const common = { opacity, group: parent.group, groupName: parent.groupName }
    if (name === 'image') {
      const src = href(e)
      const embedded = src.match(/^data:(image\/(?:png|jpeg|webp|gif|bmp|avif));base64,/i)
      if (!embedded) {
        skipped++
        return
      }
      const data = Uint8Array.from(atob(src.slice(embedded[0].length)), (c) => c.charCodeAt(0))
      const actual = await resources.add(
        new File([data], id + '.' + embedded[1].split('/')[1], { type: embedded[1].toLowerCase() }),
      )
      const bw = size(e.getAttribute('width'), w, actual.width),
        bh = size(e.getAttribute('height'), h, actual.height)
      const { factor, ...props } = fitTransform(m.translate(x, y), bw, bh)
      doc.sources.push(actual)
      doc.items.push(
        item('image', id, {
          ...props,
          ...common,
          source: actual.id,
          fit: e.getAttribute('preserveAspectRatio') === 'none' ? 'stretch' : 'contain',
        }),
      )
      return
    }
    const fill = styles.fill || '#000000',
      edge = styles.stroke || 'none'
    const paint = colors(fill, styles),
      line = colors(edge, styles)
    const alpha = fraction(styles['fill-opacity']) * paint.alpha
    const strokeAlpha = fraction(styles['stroke-opacity']) * line.alpha
    const scale =
      e.getAttribute('vector-effect') === 'non-scaling-stroke' ? 1 : Math.sqrt(Math.abs(determinant(m)))
    const width = strokeAlpha ? clamp(size(styles['stroke-width'], 1, 1) * scale, 0, 1024) : 0
    const props: Partial<Item> = {
      ...common,
      color: paint.color,
      fill: alpha > 0,
      outline: width,
      strokeColor: line.color,
      fillAlpha: alpha,
      strokeAlpha: strokeAlpha || (!width ? 1 : 0),
    }
    if (name === 'text') {
      const tp = e.querySelector('textPath')
      const spans = e.querySelectorAll('tspan')
      const text = (
        spans.length ? [...spans].map((e) => e.textContent || '').join('\n') : e.textContent || ''
      ).slice(0, 32000)
      if (!text.trim()) return
      const face = styles['font-family']?.split(',')[0].trim().replace(/["']/g, '').toLowerCase() || 'inter'
      const font =
        fonts.find((f) => f.toLowerCase() === face || f.toLowerCase().replace(' variable', '') === face) ??
        familyNamed(face)
      if (!font) partial++
      const align = e.getAttribute('data-align')
      const i = item('text', id, {
        ...props,
        font: font || 'Inter Variable',
        text,
        size: clamp(size(styles['font-size'], 16, 16), 1, 8192),
        weight:
          styles['font-weight'] === 'bold' ? 700 : clamp(size(styles['font-weight'], 1, 400), 100, 1000),
        italic: styles['font-style'] === 'italic',
        underline: styles['text-decoration'] === 'underline',
        align:
          align === 'left' || align === 'center' || align === 'right'
            ? align
            : styles['text-anchor'] === 'middle'
              ? 'center'
              : styles['text-anchor'] === 'end'
                ? 'right'
                : 'left',
        leading: clamp(size(e.getAttribute('data-leading'), 1, 1.14), 0.5, 4),
        tracking: clamp(size(styles['letter-spacing']), -1024, 1024),
      })
      const [fw, fh] = numbers(e.getAttribute('data-frame'))
      const left = size(spans[0]?.getAttribute('x'), w, x),
        baseline = size(spans[0]?.getAttribute('y'), h, y)
      await document.fonts.load(fontFor(i), text.slice(0, 160)).catch(() => [])
      ctx.font = fontFor(i)
      ctx.letterSpacing = (i.tracking || 0) + 'px'
      const metrics = ctx.measureText('Hj'),
        n = i.size!,
        lines = text.split('\n')
      const bw = fw || Math.max(1, ...lines.map((s) => ctx.measureText(s).width)) + 0.5,
        bh = fh || n * lines.length * i.leading!
      const offsetX = i.align === 'left' ? 0 : i.align === 'center' ? bw / 2 : bw
      const offsetY =
        (bh +
          metrics.actualBoundingBoxAscent -
          metrics.actualBoundingBoxDescent -
          (lines.length - 1) * n * i.leading!) /
        2
      const tm = fw && fh ? m : m.translate(left - offsetX, baseline - offsetY)
      const { factor, ...t } = fitTransform(tm, bw, bh)
      Object.assign(i, t, {
        size: clamp(n * factor, 1, 8192),
        tracking: clamp((i.tracking || 0) * factor, -1024, 1024),
      })
      if (tp) {
        const ref = href(tp),
          el = ref.startsWith('#') ? ids.get(ref.slice(1)) : undefined
        const curve = el && geometry(el, w, h)[0]
        if (curve) {
          const reverse = tp.getAttribute('data-reverse') === '1'
          const raw = reverse ? reverseCurve(curve) : curve
          i.lettering = {
            fit: tp.hasAttribute('textLength') || e.hasAttribute('textLength'),
            reverse,
            rise: -size(e.getAttribute('dy')) * factor,
            offset: fraction(tp.getAttribute('data-offset') || tp.getAttribute('startOffset'), 0),
          }
          if (fw && fh) i.contours = mapCurves([raw], (p) => point((p.x * i.w) / fw, (p.y * i.h) / fh))
          else {
            const paths = mapCurves([raw], (p) => apply(m, p))
            const b = curveBounds(paths, n * factor * 2)
            Object.assign(i, {
              rotation: 0,
              flipY: false,
              x: b.x + b.w / 2,
              y: b.y + b.h / 2,
              w: b.w,
              h: b.h,
              contours: mapCurves(paths, (p) => point(p.x - b.x, p.y - b.y)),
            })
          }
        } else partial++
      }
      doc.items.push(i)
      return
    }
    const original = geometry(e, w, h)
    if (!original.length) {
      skipped++
      return
    }
    if (!alpha && !width) return
    if (
      e.getAttribute('data-background') === '1' &&
      name === 'rect' &&
      alpha === 1 &&
      !doc.items.length &&
      opacity === 1
    ) {
      doc.background = paint.color
      return
    }
    nodes += original.reduce((n, c) => n + c.nodes.length, 0)
    if (nodes > 160000) throw Error('This SVG exceeds 160,000 editable points.')
    const paths = mapCurves(original, (p) => apply(m, p))
    const dash = numbers(styles['stroke-dasharray'])
      .slice(0, 64)
      .map((n) => clamp(n * scale, 0, 100000))
    const a = styles['stroke-linecap'],
      j = styles['stroke-linejoin']
    const row = makeVector(paths, id, {
      ...props,
      rule: styles['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
      dash: dash.length ? dash : undefined,
      dashOffset: size(styles['stroke-dashoffset']) * scale,
      cap: a === 'square' || a === 'round' ? a : 'butt',
      join: j === 'round' || j === 'bevel' ? j : 'miter',
    })
    row.ink = ink(fill, original, row, m)
    row.strokeInk = ink(edge, original, row, m)
    doc.items.push(row)
  }
  await visit(root, { matrix: base, opacity: 1, style: {} }, 0)
  if (!doc.items.length && doc.background === 'transparent')
    throw Error('This SVG contains no supported visible paths, text or embedded pictures.')
  const check = docSchema.safeParse(doc)
  if (!check.success) throw Error('Some SVG geometry exceeds the editor limits. Try simplifying it.')
  return { doc: check.data, skipped, partial }
}

export async function placeSvg(w: Workbench, file: File, at?: Point) {
  const before = w.d
  const { doc, skipped, partial } = await readSvg(file, w.media)
  if (w.d !== before) throw Error('The canvas changed during import. Please try again.')
  if (doc.items.length + before.items.length > 3000 || doc.sources.length + before.sources.length > 500)
    throw Error('These layers exceed the project limit. Open a blank image first.')
  if (!before.items.length) {
    w.s.edit(doc, 'Import SVG')
    w.s.select(doc.items.at(-1)?.id || '')
  } else {
    const cx = at?.x ?? before.width / 2,
      cy = at?.y ?? before.height / 2
    const ratio = Math.min(1, before.width / doc.width, before.height / doc.height),
      group = nano()
    const placed = doc.items.map((i) => ({
      ...i,
      x: cx + (i.x - doc.width / 2) * ratio,
      y: cy + (i.y - doc.height / 2) * ratio,
      scale: Math.max(0.001, i.scale * ratio),
      group,
      groupName: doc.name,
    }))
    if (doc.background !== 'transparent')
      placed.unshift(
        item('shape', 'Background', {
          x: cx,
          y: cy,
          w: doc.width * ratio,
          h: doc.height * ratio,
          color: doc.background,
          group,
          groupName: doc.name,
        }) as (typeof placed)[number],
      )
    w.add(placed, 'Place SVG', { sources: [...before.sources, ...doc.sources] })
  }
  w.s.tell(
    [
      'SVG imported',
      doc.items.length + ' layers',
      skipped ? skipped + ' unsupported elements skipped' : '',
      partial ? 'Some styles approximated' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  )
}
