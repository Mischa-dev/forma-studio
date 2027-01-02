import { paper, tone } from '../suite/paper'
import { type Item, type Point, type Doc, type Source, nano, item, clamp, fit, canvasFor, unshaped } from '../suite/model'
import { encode, canvas, draw, sourceItem } from '../suite/media'
import { pathOf, withPath } from '../suite/groups'
import { type Workbench } from '../suite/workbench'
import { replaceMedia } from '../suite/replace'
import { isPale } from '../suite/effectModel'
import { type Box, move, enclose, drawnBounds, toLocal, contains } from '../suite/geometry'

export function cropDoc(d: Doc, b: Box) {
  const x = Math.round(b.x),
    y = Math.round(b.y)
  const width = Math.max(1, Math.round(b.w)),
    height = Math.max(1, Math.round(b.h))
  if (width * height > 64 * 1024 * 1024 || width > 16384 || height > 16384)
    throw Error('Choose a smaller crop.')
  return {
    ...d,
    width,
    height,
    ...(d.artboards ? { artboards: d.artboards.map((a) => ({ ...a, x: a.x - x, y: a.y - y })) } : {}),
    items: d.items.map((i) =>
      i.type === 'adjust' ? { ...i, w: width, h: height, x: width / 2, y: height / 2 } : move(i, -x, -y),
    ),
  }
}
export function rotateDoc(d: Doc, left = false) {
  const items = d.items.map((i) =>
    i.type === 'adjust'
      ? { ...i, w: d.height, h: d.width, x: d.height / 2, y: d.width / 2 }
      : {
          ...i,
          rotation: (i.rotation + (left ? -90 : 90)) % 360,
          x: left ? i.y : d.height - i.y,
          y: left ? d.width - i.x : i.x,
        },
  )
  const artboards = d.artboards?.map((a) => ({
    ...a,
    ...(a.stack
      ? {
          stack: a.stack.map((s) => ({
            ...s,
            dx: (left ? 1 : -1) * (s.dy ?? 0),
            dy: (left ? -1 : 1) * (s.dx ?? 0),
          })),
        }
      : {}),
    w: a.h,
    h: a.w,
    x: left ? a.y : d.height - a.y - a.h,
    y: left ? d.width - a.x - a.w : a.x,
  }))
  return { ...d, width: d.height, height: d.width, items, ...(artboards ? { artboards } : {}) }
}
export function vectorPath(
  points: Point[],
  color: string,
  outline: number,
  closed: boolean,
  smooth: boolean,
) {
  const pad = Math.max(1, outline)
  const b = enclose(points.map((p) => ({ x: p.x - pad, y: p.y - pad, w: pad * 2, h: pad * 2 })))
  return item('path', 'Pen path', {
    x: b.x + b.w / 2,
    y: b.y + b.h / 2,
    w: b.w,
    h: b.h,
    closed,
    smooth,
    outline,
    color,
    strokeColor: color,
    path: points.map((p) => ({ x: p.x - b.x, y: p.y - b.y })),
  })
}
export function paintLayer(d: Doc) {
  return item('draw', 'Paint ' + (d.items.filter((i) => i.type === 'draw').length + 1), {
    x: d.width / 2,
    y: d.height / 2,
    w: d.width,
    h: d.height,
    strokes: [],
  })
}
export function titleLayer(d: Doc, p?: Point) {
  const n = Math.min(d.width, d.height),
    w = d.width * 0.68,
    h = n * 0.19
  // Placed near an edge, it still starts out whole.
  const x = p?.x ?? d.width / 2,
    y = p?.y ?? d.height / 2
  // White words can't be read on an empty white page.
  const page = isPale(d.background) && !d.items.some((i) => !i.hidden && !['adjust', 'draw', 'text'].includes(i.type) && contains(i, { x, y }, 0))
  const inside = (at: number, size: number, page: number) => clamp(at, size / 2, page - size / 2)
  return item('text', 'New title', {
    text: 'New title',
    ...(page && { color: '#17181c' }),
    x: inside(x, w, d.width),
    y: inside(y, h, d.height),
    w,
    h,
    size: clamp(n * 0.094, 1, 8192),
    weight: 650,
    font: 'Space Grotesk Variable',
  })
}
export async function asSource(w: Workbench, c: HTMLCanvasElement, name: string) {
  const blob = await encode(c)
  return w.media.add(new File([blob], name.slice(0, 220) + '.png', { type: blob.type }))
}
export async function flatten(w: Workbench, all = false) {
  const original = w.d
  const include = all ? original.items : w.movable
  if (!include.length) throw Error('Select a layer first.')
  await w.media.ready(original)
  const b = all ? { x: 0, y: 0, w: original.width, h: original.height } : enclose(include.map(drawnBounds))
  const width = Math.max(1, Math.ceil(b.w)),
    height = Math.max(1, Math.ceil(b.h))
  if (width * height > 64 * 1024 * 1024 || Math.max(width, height) > 16384)
    throw Error('Selection too large to merge.')
  const list = include.map((i) => move(i, -b.x, -b.y))
  const c = w.paint.render({
    ...original,
    width,
    height,
    items: list,
    background: all ? original.background : 'transparent',
  })
  const name = all ? 'Composite' : list.length > 1 ? 'Merged layers' : list[0].name
  const source = await asSource(w, c, name)
  const layer = sourceItem(source, original, {
    name,
    x: b.x + width / 2,
    y: b.y + height / 2,
    w: width,
    h: height,
  })
  const merged = new Set(include.map((i) => i.id))
  const items: Item[] = []
  const top = original.items.findLast((i) => merged.has(i.id))!
  for (const i of original.items) {
    if (!merged.has(i.id)) items.push(i)
    if (i === top) items.push(layer)
  }
  if (w.d !== original) throw Error('The document changed. Try merging again.')
  w.s.update(
    { items, sources: [...original.sources, source], ...(all ? { background: 'transparent' } : {}) },
    all ? 'Flatten image' : 'Rasterize selection',
  )
  w.s.select(layer.id)
}
export function selectRegion(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  tolerance: number,
  contiguous = true,
) {
  const count = width * height,
    seen = new Uint8Array(count),
    selected = new Uint8Array(count)
  const at = clamp(Math.floor(y), 0, height - 1) * width + clamp(Math.floor(x), 0, width - 1)
  const target = at * 4
  const threshold = (tolerance * 4.42) ** 2
  const match = (k: number) => {
    const j = k * 4
    if (!pixels[j + 3] && !pixels[target + 3]) return true
    let d = 0
    for (let n = 0; n < 4; n++) d += (pixels[j + n] - pixels[target + n]) ** 2
    return d <= threshold
  }
  if (contiguous) {
    const queue = new Uint32Array(count)
    let first = 0,
      last = 1
    queue[0] = at
    seen[at] = 1
    function visit(p: number) {
      if (!seen[p]) {
        queue[last++] = p
        seen[p] = 1
      }
    }
    while (first < last) {
      const k = queue[first++]
      if (!match(k)) continue
      selected[k] = 1
      if (k % width) visit(k - 1)
      if (k % width !== width - 1) visit(k + 1)
      if (k >= width) visit(k - width)
      if (k + width < count) visit(k + width)
    }
  } else for (let k = 0; k < count; k++) if (match(k)) selected[k] = 1
  return selected
}
export async function flood(
  w: Workbench,
  i: Item,
  p: Point,
  color: string,
  tolerance: number,
  contiguous: boolean,
  erase: boolean,
) {
  if (i.locked || i.type === 'adjust') throw Error('Select an unlocked image, shape or paint layer.')
  if (i.type === 'smart')
    throw Error('Double-click this smart object and use the tool on the layers inside, or rasterize it first.')
  if (i.w * i.h > 25e6 || Math.max(i.w, i.h) > 16384)
    throw Error('Resize to under 25 megapixels to use Color selection.')
  await w.media.ready(w.d)
  const raw = w.paint.layer(i, 1, i.source ? w.media.images.get(i.source) : undefined)
  const c = canvas(raw.width, raw.height),
    ctx = draw(c, true)
  ctx.drawImage(raw, 0, 0)
  const q = toLocal(i, p)
  if (q.x < 0 || q.y < 0 || q.x > i.w || q.y > i.h) throw Error('Click inside the selected layer.')
  const pixels = ctx.getImageData(0, 0, c.width, c.height),
    data = pixels.data
  const selected = selectRegion(data, c.width, c.height, q.x, q.y, tolerance, contiguous)
  const [r, g, b] = tone(color)
  if (paper().deep) {
    // Writing these pixels back would round the whole layer to 8 bits.
    const area = canvas(c.width, c.height),
      mask = new ImageData(c.width, c.height)
    for (let j = 0; j < selected.length; j++) if (selected[j]) mask.data[j * 4 + 3] = 255
    draw(area).putImageData(mask, 0, 0)
    if (!erase) {
      const ink = draw(area)
      ink.globalCompositeOperation = 'source-in'
      ink.fillStyle = color
      ink.fillRect(0, 0, c.width, c.height)
    }
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    ctx.drawImage(area, 0, 0)
  } else {
    for (let j = 0; j < selected.length; j++) {
      if (!selected[j]) continue
      const at = j * 4
      if (erase) data[at + 3] = 0
      else {
        data[at] = r
        data[at + 1] = g
        data[at + 2] = b
        data[at + 3] = 255
      }
    }
    ctx.putImageData(pixels, 0, 0)
  }
  const src = await asSource(w, c, i.name)
  if (!w.d.items.includes(i)) throw Error('This layer changed. Please try again.')
  const next = item('image', i.name, {
    id: i.id,
    x: i.x,
    y: i.y,
    w: i.w,
    h: i.h,
    rotation: i.rotation,
    opacity: i.opacity,
    scale: i.scale,
    source: src.id,
    group: i.group,
    groupName: i.groupName,
    nest: i.nest,
    flipX: i.flipX,
    flipY: i.flipY,
    shadow: i.shadow,
    shadowColor: i.shadowColor,
    shadowOpacity: i.shadowOpacity,
    shadowX: i.shadowX,
    shadowY: i.shadowY,
    effects: i.effects,
    clipBelow: i.clipBelow,
    blend: i.blend,
  })
  w.s.update(
    { sources: [...w.d.sources, src], items: w.d.items.map((a) => (a.id === i.id ? next : a)) },
    erase ? 'Remove color' : 'Flood fill',
  )
}
/** A Photoshop file says so in its first bytes, even if its name was lost on the way. */
export async function isPsd(file?: File) {
  if (!file) return false
  if (/\.psd$/i.test(file.name)) return true
  return file.size >= 26 && (await file.slice(0, 4).text()) === '8BPS'
}
/** Whether a picture covers everything behind it. Checked on a small copy, where any clear area still shows. */
function solid(img: HTMLImageElement) {
  const size = fit(img.naturalWidth, img.naturalHeight, 512, 512)
  const c = canvas(Math.max(1, Math.round(size.w)), Math.max(1, Math.round(size.h)))
  const ctx = draw(c)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  const { data } = ctx.getImageData(1, 1, Math.max(1, c.width - 2), Math.max(1, c.height - 2))
  for (let k = 3; k < data.length; k += 4) if (data[k] < 250) return false
  return true
}
export async function addPictures(w: Workbench, files: File[], at?: Point, flatten = false) {
  const sources: Source[] = [],
    layers: Item[] = []
  let d = w.d
  const open = !w.outer && unshaped(d)
  if (files.some((file) => /\.svg$/i.test(file.name) || file.type === 'image/svg+xml')) {
    if (files.length !== 1) throw Error('Place one SVG at a time.')
    return (await import('../vector/readSvg')).placeSvg(w, files[0], at)
  }
  if (files.length === 1 && (await isPsd(files[0]))) {
    const { readLayers } = await import('./psd')
    const { doc, skipped, type, masks, effects, skippedEffects, smart, adjusts, groups, lost } = await readLayers(files[0], w.media, flatten)
    if (w.d !== d) throw Error('The canvas changed during import. Try again.')
    if (d.sources.length + doc.sources.length > 500 || d.items.length + doc.items.length > 3000)
      throw Error('This PSD has too many layers for this project. Open a blank image first.')
    if (!w.d.items.length) {
      w.s.edit(doc, 'Import PSD')
      w.s.select(doc.items.at(-1)!.id)
    } else {
      const dx = (at?.x ?? d.width / 2) - doc.width / 2,
        dy = (at?.y ?? d.height / 2) - doc.height / 2
      const folder = { id: nano(), name: doc.name }
      w.add(
        doc.items.map((i) => withPath(move(i, dx, dy), [folder, ...pathOf(i)])),
        'Place PSD',
        { sources: [...w.d.sources, ...doc.sources] },
      )
    }
    w.s.tell(
      [
        'PSD imported',
        type ? type + ' editable text' : '',
        masks ? masks + ' masks' : '',
        smart ? smart + ' smart objects' : '',
        adjusts ? adjusts + ' adjustments' : '',
        groups ? groups + ' groups kept as smart objects' : '',
        effects ? effects + ' layer effects' : '',
        skippedEffects ? skippedEffects + ' effects have no match here' : '',
        skipped ? skipped + ' unsupported layers skipped' : '',
        lost.length ? 'left out: ' + lost.join(', ') : '',
        doc.depth && !w.d.depth ? 'this file has 16 bits a color, so choose High color depth to keep them' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
    return
  }
  // In a template, the first picture takes the place of the stand-in.
  const stand = files.length === 1 && d.items.find((i) => i.type === 'image' && !i.locked && /\(replace me\)$/.test(i.name))
  const old = stand && d.sources.find((q) => q.id === stand.source && q.builtin)
  for (const file of files) {
    const src = await w.media.add(file)
    if (!src.mime.startsWith('image/')) throw Error('Use a photo or a PSD. For movies and sound, open Video.')
    if (old && w.d.items.some((i) => i.id === stand.id)) {
      const next = replaceMedia(w.d, old, src, false, [stand.id])
      w.s.edit(
        { ...next, items: next.items.map((i) => (i.id === stand.id ? { ...i, name: src.name } : i)) },
        'Replace the stand-in picture',
      )
      w.s.select(stand.id)
      return
    }
    sources.push(src)
    // An empty picture takes the shape of the first photo, so no bands show around it.
    if (sources.length === 1 && open) d = { ...d, ...canvasFor(src.width, src.height) }
    const dims = fit(src.width, src.height, d.width, d.height)
    const size = d.items.length || sources.length > 1 ? Math.min(1, dims.w / src.width) : dims.w / src.width
    layers.push(
      sourceItem(src, d, {
        x: (at?.x ?? d.width / 2) + (layers.length % 8) * 14,
        y: (at?.y ?? d.height / 2) + (layers.length % 8) * 14,
        w: src.width * size,
        h: src.height * size,
      }),
    )
  }
  // A first photo that fills a white page is the page now, so removing its background leaves it clear.
  const covers =
    !w.outer &&
    !w.d.items.length &&
    d.background === '#ffffff' &&
    layers[0].w >= d.width - 1 &&
    layers[0].h >= d.height - 1 &&
    solid(await w.media.image(sources[0]))
  w.add(layers, 'Import photos', {
    sources: [...w.d.sources, ...sources],
    ...(open && { width: d.width, height: d.height }),
    ...(covers && { background: 'transparent' }),
  })
}
