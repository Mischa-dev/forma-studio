import { reduceColors } from '../suite/palette'
export { reduceColors } from '../suite/palette'
import { taskY } from './planner/jobs'
export { taskY } from './planner/jobs'
import { mediaCard, isClip, loadPosters } from './media'
import { loadProjects, paintLink, paintProject } from './live'
import { contrast, domainOf } from './cards'
export { contrast, webURL } from './cards'
import { fontLabel } from '../suite/fonts'
import { type Doc, type Item, type Point, round, fit } from '../suite/model'
import { type Workbench } from '../suite/workbench'
import { type Box, bounds, enclose, overlap } from '../suite/geometry'
import { canvas, draw, rgb, sourceItem, mini, encode, safeFilename } from '../suite/media'
import { type Ctx, type Painter, wrap } from '../suite/render'
import { toShelf } from '../suite/storage'

export const tones = ['#ffb997', '#d9e78e', '#acc8ff', '#b6a0f2', '#ffa6c2', '#8be5d0', '#f5e6b5', '#32353e']
export const fallback = ['#1b202a', '#7a8291', '#79d4f6', '#c1fc74', '#f6ad81']
export async function extract(w: Workbench, i: Item, n = 5) {
  const src = w.d.sources.find((a) => a.id === i.source)
  if (!src) throw Error('Select an image to sample its colors.')
  const img = await w.media.image(src)
  const c = w.paint.layer(i, 144 / Math.max(i.w, i.h), img)
  return reduceColors(draw(c).getImageData(0, 0, c.width, c.height).data, n)
}
function text(
  c: Ctx,
  txt: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 480,
  font = 'Inter Variable',
  max?: number,
) {
  c.fillStyle = color
  c.font = weight + ' ' + size + 'px "' + font + '",sans-serif'
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  if (max) c.fillText(txt, x, y, max)
  else c.fillText(txt, x, y)
}
function box(c: Ctx, x: number, y: number, w: number, h: number, r: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
function edge(from: Item, to: Item) {
  const a = bounds(from)
  const dx = to.x - from.x,
    dy = to.y - from.y
  const k = Math.min(a.w / 2 / Math.max(0.001, Math.abs(dx)), a.h / 2 / Math.max(0.001, Math.abs(dy)))
  return { x: from.x + dx * k, y: from.y + dy * k }
}
export function endpoints(i: Item, items: Item[]) {
  const a = items.find((q) => q.id === i.from),
    b = items.find((q) => q.id === i.to)
  if (!a || !b || a.hidden || b.hidden || a === b) return
  return { p: edge(a, b), q: edge(b, a) }
}
export function arrow(c: Ctx, p: Point, q: Point, color: string, width: number, head = true) {
  c.save()
  c.strokeStyle = c.fillStyle = color
  c.lineWidth = width
  c.lineCap = 'round'
  const dx = q.x - p.x,
    dy = q.y - p.y
  const horizontal = Math.abs(dx) > Math.abs(dy)
  const delta = horizontal ? { x: dx * 0.58, y: 0 } : { x: 0, y: dy * 0.58 }
  const angle = Math.atan2(delta.y, delta.x)
  const r = width * 2 + 7
  c.beginPath()
  c.moveTo(p.x, p.y)
  c.bezierCurveTo(p.x + delta.x, p.y + delta.y, q.x - delta.x, q.y - delta.y, q.x, q.y)
  c.stroke()
  if (head) {
    c.translate(q.x, q.y)
    c.rotate(angle)
    c.beginPath()
    c.moveTo(-r, -r * 0.57)
    c.lineTo(0, 0)
    c.lineTo(-r, r * 0.57)
    c.stroke()
  }
  c.restore()
}
export function card(c: Ctx, i: Item) {
  const { w, h, color } = i,
    fg = contrast(color),
    pad = Math.min(28, w * 0.071, h * 0.15),
    size = i.size || 24,
    rows = (i.text || '').split('\n')
  const heading = Math.min(26, size * 1.04)
  if (i.type === 'frame') return
  box(c, 0, 0, w, h, i.radius ?? Math.min(21, h * 0.1), color)
  if (i.type === 'palette') {
    const colors = i.colors?.length ? i.colors : fallback
    const pad = Math.min(13, h * 0.06),
      gap = 3,
      cell = (w - 2 * pad - (colors.length - 1) * gap) / colors.length
    colors.forEach((v, k) => {
      const x = k * (cell + gap) + pad
      box(c, x, pad, cell, h - pad - (i.textBox ? pad : h * 0.245), 9, v)
      if (!i.textBox)
        text(
          c,
          v.toUpperCase(),
          x + 5,
          h - h * 0.126,
          Math.min(cell / 8.3, h * 0.11),
          fg,
          500,
          'IBM Plex Mono',
        )
    })
    return
  }
  if (i.type === 'tasks') {
    const n = i.checks?.filter(Boolean).length || 0
    text(
      c,
      i.name,
      pad,
      pad + heading / 2,
      heading,
      fg,
      620,
      'Space Grotesk Variable',
      w - 2 * pad - size * 3,
    )
    text(
      c,
      n + '/' + rows.length,
      w - pad - 2 * size,
      pad + heading / 2,
      size * 0.68,
      fg,
      500,
      'IBM Plex Mono',
      2 * size,
    )
    box(c, pad, pad + heading * 1.74, w - pad * 2, 6, 4, fg + '26')
    if (n) box(c, pad, pad + heading * 1.74, ((w - pad * 2) * n) / rows.length, 6, 4, '#91d9fa')
    for (let j = 0; j < rows.length; j++) {
      const y = taskY(i, j),
        on = !!i.checks?.[j]
      if (y > h) break
      const r = size * 0.4
      c.strokeStyle = on ? '#91d9fa' : fg + 'a0'
      c.lineWidth = size * 0.073
      c.beginPath()
      c.roundRect(pad, y - r, 2 * r, 2 * r, r * 0.27)
      c.stroke()
      if (on) {
        c.beginPath()
        c.moveTo(pad + r * 0.4, y)
        c.lineTo(pad + r * 0.87, y + r * 0.48)
        c.lineTo(pad + r * 1.72, y - r * 0.54)
        c.stroke()
      }
      text(
        c,
        rows[j],
        pad + 1.55 * size,
        y,
        size,
        fg + (on ? '83' : 'ff'),
        470,
        'Inter Variable',
        w - 2 * pad - 1.5 * size,
      )
      if (on) {
        c.beginPath()
        c.moveTo(pad + 1.55 * size, y)
        c.lineTo(Math.min(w - pad, pad + 1.55 * size + c.measureText(rows[j]).width), y)
        c.strokeStyle = fg + '88'
        c.stroke()
      }
    }
    return
  }
  if (i.specimen) {
    const font = i.font || 'Inter Variable',
      weight = i.weight || 500,
      big = Math.min(h * 0.42, w * 0.32)
    text(c, 'Aa', pad, pad + big * 0.55, big, fg, weight, font, w - 2 * pad)
    text(c, fontLabel(font), pad, h - pad - size * 0.4, size * 0.66, fg + 'b8', 500, 'IBM Plex Mono', w - 2 * pad)
    c.font = weight + ' ' + size + 'px "' + font + '","Inter Variable",sans-serif'
    const top = pad + big * 1.2 + size * 0.6,
      count = Math.max(0, Math.floor((h - pad - size * 1.5 - top) / (size * 1.3)) + 1)
    wrap(c, i.text || '', w - 2 * pad)
      .slice(0, count)
      .forEach((line, n) => text(c, line, pad, top + n * size * 1.3, size, fg, weight, font, w - 2 * pad))
    return
  }
  const link = i.type === 'link'
  text(c, i.name, pad, pad + heading / 2, heading, fg, 660, 'Space Grotesk Variable', w - 2 * pad)
  c.font = '440 ' + size + 'px "Inter Variable",sans-serif'
  const lines = wrap(c, i.text || '', w - 2 * pad)
  for (let j = 0; j < lines.length; j++)
    text(
      c,
      lines[j],
      pad,
      pad + heading * 1.9 + size * 0.5 + j * size * 1.39,
      size,
      fg,
      440,
      'Inter Variable',
      w - 2 * pad,
    )
  if (link && i.url) {
    const domain = domainOf(i) || 'Add a website'
    text(c, '↗   ' + domain, pad, h - pad, size * 0.75, fg + 'cd', 500, 'IBM Plex Mono', w - 2 * pad)
  }
}
import { story, shotName, shotNo, sequence } from '../suite/shotPlan'
export { story }
export function boardBounds(d: Doc) {
  const nodes = d.items.filter((i) => !i.hidden && !i.from)
  if (!nodes.length) return { x: 0, y: 0, w: d.width, h: d.height }
  const b = enclose(nodes.map(bounds)),
    p = Math.max(24, Math.max(b.w, b.h) * 0.046)
  return { x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p }
}
import { songStamps } from './songMap'
/** `screen` shows frames and controls, 'show' only the controls, and false neither. */
export function paintBoard(
  ctx: Ctx,
  d: Doc,
  painter: Painter,
  view?: Box,
  z = 1,
  screen: boolean | 'show' = true,
) {
  ctx.save()
  const visible = d.items.filter((i) => !i.hidden && (!view || i.from || overlap(bounds(i), view)))
  if (screen === true) {
    for (const [index, i] of story(d).entries()) {
      const b = bounds(i)
      ctx.save()
      ctx.strokeStyle = '#ffffff66'
      ctx.lineWidth = 1.3 / z
      ctx.fillStyle = '#ffffff04'
      ctx.fillRect(b.x, b.y, b.w, b.h)
      ctx.strokeRect(b.x, b.y, b.w, b.h)
      text(
        ctx,
        String(index + 1).padStart(2, '0') + '   ' + i.name,
        b.x,
        b.y - 15 / z,
        12 / z,
        '#b8bcc4',
        550,
        'Inter Variable',
        i.w,
      )
      ctx.restore()
    }
  }
  for (const i of visible)
    if (i.from) {
      const ends = endpoints(i, d.items)
      if (ends) arrow(ctx, ends.p, ends.q, i.color, i.outline || 4, i.arrow)
    }
  const stamps = songStamps(d)
  const labels = new Map(sequence(story(d), d.fps).map((s) => [s.frame.id, s]))
  for (const i of visible)
    if (!i.from && i.type !== 'frame') {
      const stamp = stamps.get(i.id)
      let live = stamp ? { ...i, text: stamp + (i.text ? '\n' + i.text : '') } : i
      const label = i.shotLabel,
        ref = label && labels.get(label.frame)
      if (label && ref && i.type === 'text') {
        const { frame, index, duration } = ref
        const text =
          label.field === 'title'
            ? shotName(frame, index)
            : label.field === 'time'
              ? shotNo(index) + '  /  ' + round(duration, 3) + 's'
              : ((frame.shot?.framing || '') + '  /  ' + (frame.shot?.movement || 'Static')).toUpperCase()
        live = {
          ...i,
          text,
          size: Math.max(1, Math.min(i.size || 32, (i.w * 1.55) / Math.max(1, text.length))),
        }
      }
      if (isClip(live))
        painter.single(
          ctx,
          { ...live, type: 'link' },
          { special: (g) => mediaCard(g, live, d, painter.resources, !!screen), preview: !!screen },
        )
      else
        painter.single(ctx, live, {
          special: live.opens
            ? (g) => paintProject(g, live, !!screen)
            : live.type === 'link' && live.source
              ? (g) => paintLink(g, live, painter.resources)
              : card,
          preview: !!screen,
        })
    }
  ctx.restore()
}
/** Everything a board needs before it can be drawn. */
export const loadBoard = (media: Workbench['media'], d: Doc) =>
  Promise.all([media.ready(d), loadPosters(media, d), loadProjects(d)])
export async function boardImage(
  w: Pick<Workbench, 'media' | 'paint'>,
  d: Doc,
  b: Box,
  scale: number,
  bg?: string,
) {
  const width = Math.ceil(b.w * scale),
    height = Math.ceil(b.h * scale)
  if (width > 16384 || height > 16384 || width * height > 64 * 1024 ** 2)
    throw Error('This view is too large. Choose a smaller scale or export a single frame.')
  await loadBoard(w.media, d)
  const c = canvas(width, height),
    ctx = draw(c)
  const color = bg || d.background
  if (color !== 'transparent') {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, width, height)
  }
  ctx.scale(scale, scale)
  ctx.translate(-b.x, -b.y)
  paintBoard(ctx, d, w.paint, b, scale, false)
  return c
}
export function storyView(d: Doc, labelled = false) {
  const audio = new Set(d.items.filter((i) => i.type === 'audio').map((i) => i.id))
  if (audio.size)
    d = {
      ...d,
      items: d.items.filter((i) => !audio.has(i.id) && !audio.has(i.from || '') && !audio.has(i.to || '')),
    }
  if (labelled || !d.items.some((i) => i.shotLabel)) return d
  const refs = d.items.filter((i) => i.type === 'image' && !i.hidden)
  const images = new Set(
    story(d)
      .filter((f) => refs.some((i) => Math.abs(i.x - f.x) <= f.w / 2 && Math.abs(i.y - f.y) <= f.h / 2))
      .map((f) => f.id),
  )
  return { ...d, items: d.items.filter((i) => !i.shotLabel || !images.has(i.shotLabel.frame)) }
}
export async function storyStills(
  w: Workbench,
  frames: Item[],
  width: number,
  height: number,
  labelled = false,
  lossless = false,
) {
  const d = storyView(w.d, labelled)
  const ids: string[] = []
  for (const [n, frame] of frames.entries()) {
    w.s.setBusy('Rendering frame ' + (n + 1) + ' of ' + frames.length + '…')
    const { file, thumb } = await storyStill(w, d, frame, width, height, lossless)
    const entry = await toShelf(
      file,
      safeFilename(d.name + ' ' + (n + 1) + ' ' + frame.name).slice(0, 110) + (lossless ? '.png' : '.jpg'),
      'board',
      undefined,
      thumb,
    )
    ids.push(entry.id)
  }
  return ids
}
/** One shot at the size of the movie. A clear one keeps its background transparent. */
export async function storyStill(
  w: Workbench,
  d: Doc,
  frame: Item,
  width: number,
  height: number,
  lossless = false,
  clear = false,
) {
  const box = bounds(frame)
  const k = Math.min(width / box.w, height / box.h)
  const raw = await boardImage(w, d, box, k)
  const c = canvas(width, height),
    ctx = draw(c)
  if (!clear) {
    ctx.fillStyle = d.background === 'transparent' ? '#151619' : d.background
    ctx.fillRect(0, 0, width, height)
  }
  ctx.drawImage(raw, (width - raw.width) / 2, (height - raw.height) / 2)
  return { file: await encode(c, lossless ? 'image/png' : 'image/jpeg', 0.95), thumb: mini(c, width, height) }
}
// Find the closest free spot for audio pins. They carry no picture, and
// placing a memo directly over the selected frame makes it hard to edit.
export function audioSpot(refs: Item[], p: Point, w: number, h: number) {
  const obstacles = refs.filter((i) => !i.hidden && !i.from).map(bounds)
  const free = ({ x, y }: Point) =>
    !obstacles.some((b) => overlap(b, { x: x - w / 2 - 14, y: y - h / 2 - 14, w: w + 28, h: h + 28 }))
  if (free(p)) return p
  const options = obstacles.flatMap((b) => [
    { x: b.x + b.w / 2, y: b.y + b.h + h / 2 + 24 },
    { x: b.x + b.w / 2, y: b.y - h / 2 - 54 },
    { x: b.x + b.w + w / 2 + 24, y: b.y + b.h / 2 },
    { x: b.x - w / 2 - 24, y: b.y + b.h / 2 },
  ])
  const dist = (t: Point) => (p.x - t.x) ** 2 + (p.y - t.y) ** 2
  options.sort((a, b) => dist(a) - dist(b))
  return options.slice(0, 90).find(free) || { x: p.x, y: enclose(obstacles).y - h / 2 - 54 }
}
export async function addReferences(w: Workbench, files: File[], center: Point, explicit = false) {
  const layers: Item[] = [],
    sources = []
  for (const [j, f] of files.entries()) {
    const src = await w.media.add(f)
    const audio = src.mime.startsWith('audio/'),
      video = src.mime.startsWith('video/')
    const { w: width, h: height } = audio
      ? { w: 500, h: 198 }
      : fit(src.width, src.height, 500, video ? 364 : 420)
    const h = video ? height + Math.min(56, width * 0.1175) : height
    const target = { x: center.x + (j % 3) * 540, y: center.y + Math.floor(j / 3) * 460 }
    const { x, y } = audio && !explicit ? audioSpot([...w.d.items, ...layers], target, width, h) : target
    layers.push(
      sourceItem(src, w.d, { x, y, w: width, h, radius: 14, shadow: 13, shadowY: 6, shadowColor: '#000000' }),
    )
    sources.push(src)
  }
  if (layers.length + w.d.items.length > 3000 || sources.length + w.d.sources.length > 500)
    throw Error('Too many files for this project. Use fewer references.')
  w.add(layers, 'Pin references', { sources: [...w.d.sources, ...sources] })
}
