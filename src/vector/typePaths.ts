import { create, type Face } from 'fontkit'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import space from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url'
import bodoni from '@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-wght-normal.woff2?url'
import anton from '@fontsource/anton/files/anton-latin-400-normal.woff2?url'
import plex from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?url'
import { type Contour, type Item, itemSchema, clamp, nano } from '../suite/model'
import { canvas, draw, fontFor } from '../suite/media'
import { wrap } from '../suite/render'
import { isRich, looksOf } from '../suite/richText'
import { layoutText, typeset } from '../suite/textLayout'
import { mapCurves, point } from './curves'
import { parseD } from './svgPaths'
import { faceFor, fontLabel, fontsReady } from '../suite/fonts'
import { boxPath, fitCurves } from './shapes'
import { pathGlyphs } from './paint'
import type { Workbench } from '../suite/workbench'

const faces: Record<string, string> = {
  'Inter Variable': inter,
  'Space Grotesk Variable': space,
  'Bodoni Moda Variable': bodoni,
  'IBM Plex Mono': plex,
  Anton: anton,
}
const memory = new Map<string, Promise<Face>>()
async function loadFace(i: Item) {
  await fontsReady()
  const name = i.font || 'Inter Variable',
    url = faces[name],
    added = url ? undefined : faceFor(i),
    key = url || added?.id
  if (!key)
    throw Error('Forma needs the font file to outline ' + fontLabel(name) + '. Add it from the font list.')
  if (!memory.has(key))
    memory.set(
      key,
      (added ? added.blob.arrayBuffer() : fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())))
        .then((data) => create(new Uint8Array(data)))
        .catch(() => {
          memory.delete(key)
          throw Error('The font could not be loaded.')
        }),
    )
  const font = await memory.get(key)!
  const axis = font.variationAxes?.wght
  return {
    font: axis ? font.getVariation({ wght: clamp(i.weight || 400, axis.min, axis.max) }) : font,
    // A real italic already leans.
    slant: i.italic && !added?.italic ? 0.21 : 0,
  }
}
export type Outline = { look: Item; contours: Contour[] }
/** The letters of a layer as curves, in one part for each color. */
export async function outlines(i: Item): Promise<Outline[]> {
  if (i.type !== 'text' || !i.text?.trim()) throw Error('Select a text layer with some letters.')
  if (i.text.length > 4096) throw Error('Split this text into shorter layers before outlining.')
  const ctx = draw(canvas())
  typeset(ctx, i)
  // Everything that draws below uses one of these looks.
  const faces = new Map<string, Awaited<ReturnType<typeof loadFace>> & { cache: Map<number, Contour[]> }>()
  for (const look of looksOf(i))
    if (!faces.has(fontFor(look, 1))) faces.set(fontFor(look, 1), { ...(await loadFace(look)), cache: new Map() })
  const result = new Map<string, Outline>()
  let nodes = 0,
    count = 0
  function add(look: Item, rows: Contour[]) {
    nodes += rows.reduce((n, c) => n + c.nodes.length, 0)
    count += rows.length
    if (nodes > 12000 || count > 1200)
      throw Error('These letters need too many points. Try outlining a shorter line.')
    const key = look.ink ? '' : look.color
    const part = result.get(key)
    if (part) part.contours.push(...rows)
    else result.set(key, { look, contours: [...rows] })
  }
  function line(
    look: Item,
    s: string,
    origin: number,
    baseline: number,
    width: number,
    tracking: number,
    angle = 0,
    scale = 1,
  ) {
    if (!s) return
    const size = look.size || 48,
      { font, slant, cache } = faces.get(fontFor(look, 1))!,
      unit = size / font.unitsPerEm
    const run = font.layout(s)
    if (run.glyphs.some((g) => !g.id))
      throw Error(
        'This font outline does not include all the characters. Keep the text editable or use a shorter title.',
      )
    const scaleX = run.advanceWidth > 0 ? (width - tracking * run.glyphs.length) / run.advanceWidth : unit
    const xform = (x: number, y: number) => {
      const t = x * scale
      return point(
        origin + t * Math.cos(angle) - y * Math.sin(angle),
        baseline + y * Math.cos(angle) + t * Math.sin(angle),
      )
    }
    let x = 0
    run.glyphs.forEach((glyph, k) => {
      if (!cache.has(glyph.id)) {
        const d = glyph.path.toSVG()
        cache.set(glyph.id, d ? parseD(d) : [])
      }
      const { xOffset, yOffset, xAdvance } = run.positions[k]
      add(
        look,
        mapCurves(cache.get(glyph.id)!, (p) =>
          xform(
            x + (p.x + xOffset) * scaleX + (p.y + yOffset) * unit * slant,
            -(p.y + yOffset) * unit,
          ),
        ),
      )
      x += xAdvance * scaleX + tracking
    })
    if (look.underline) add(look, mapCurves([boxPath(0, size * 0.09, width, size * 0.055)], (p) => xform(p.x, p.y)))
  }
  if (i.lettering && i.contours) {
    for (const g of pathGlyphs(ctx, i)) {
      const delta = (g.width * g.scale) / 2
      line(
        g.look,
        g.char,
        g.x - delta * Math.cos(g.angle),
        g.y - delta * Math.sin(g.angle),
        g.width,
        0,
        g.angle,
        g.scale,
      )
    }
  } else if (isRich(i)) {
    for (const { y, size, pieces } of layoutText(ctx, i)) {
      if (y < 0 || y > i.h + size) continue
      for (const p of pieces) line(p.look, p.text, p.x, y, p.width, p.look.tracking || 0)
    }
  } else {
    const size = i.size || 48,
      tracking = i.tracking || 0
    const lines = wrap(ctx, i.text, i.w + 0.5)
    const m = ctx.measureText('Hj'),
      center = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
    const spacing = size * (i.leading || 1.14)
    lines.forEach((s, k) => {
      const y = (i.h - (lines.length - 1) * spacing) / 2 + k * spacing + center
      if (y < 0 || y > i.h + size) return
      const width = ctx.measureText(s).width
      const x = i.align === 'left' ? 0 : i.align === 'right' ? i.w - width : (i.w - width) / 2
      line(i, s, x, y, width, tracking)
    })
  }
  if (!result.size) throw Error('This text layer has no visible outlines.')
  return [...result.values()]
}
export async function outlineText(w: Workbench, i: Item) {
  if (i.locked || i.maskSource || i.warp || i.strokes?.length || i.textBox)
    throw Error('Choose unlocked type without a background, mask or warp.')
  await w.media.ready(w.d)
  const parts = await outlines(i)
  if (!w.d.items.includes(i)) throw Error('The type changed. Try converting it again.')
  const paths = parts.map(({ look, contours }, n): Item => ({
    ...i,
    ...fitCurves({ ...i, lettering: undefined }, contours),
    ...(n ? { id: nano() } : {}),
    type: 'path',
    color: look.color,
    ink: look.ink,
    lettering: undefined,
    inside: undefined,
    styles: undefined,
    fill: true,
    text: undefined,
    tracking: undefined,
    size: undefined,
    align: undefined,
    weight: undefined,
    font: undefined,
    underline: undefined,
    italic: undefined,
    leading: undefined,
    rule: 'nonzero',
  }))
  if (!paths.every((p) => itemSchema.safeParse(p).success))
    throw Error('This type exceeds the path editor limits. Please choose a shorter line.')
  // Letters in several colors become one path for each color, kept together.
  const group = i.group || (paths.length > 1 ? nano() : undefined)
  const rows = paths.map((p) => ({ ...p, group, groupName: i.groupName || (group ? i.name : undefined) }))
  w.s.update({ items: w.d.items.flatMap((q) => (q === i ? rows : [q])) }, 'Convert type to outlines')
  w.s.select(rows.map((p) => p.id))
}
