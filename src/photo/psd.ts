import { deepReady, paper } from '../suite/paper'
import { fromPixels, spaceOf, toSixteen, wideProfile, widen } from './psdDeep'
import { readPsd, writePsd, type Layer, type LinkedFile, type PlacedLayer, type Psd } from 'ag-psd'
import { type Item, type Doc, type Smart, allItems, blank, nano, clamp, docSchema, item, smartDepth } from '../suite/model'
import { canvas, draw, encode, sourceItem, type Resources } from '../suite/media'
import { type Painter } from '../suite/render'
import { drawnBounds, resizeDoc, toWorld } from '../suite/geometry'
import { hasEffects } from '../suite/effectModel'
import { hasGrade } from '../suite/grade'
import { type Folder, pathOf, withPath } from '../suite/groups'
import { contentsOf } from './smart'
import { formaBlend, psdBlend, readEffects, writeEffects } from './psdEffects'
import { psdText, asText, prepareType } from './psdType'
import { readMask, writeMask, masked } from './psdMask'

export async function readLayers(file: File, r: Resources, flatten = false, depth = 0) {
  if (file.size > 450 * 1024 ** 2) throw Error('PSD import supports files up to 450 MB.')
  // Photoshop keeps smart objects in its large document format.
  const kinds = depth ? [1, 2] : [1]
  const header = new DataView(await file.slice(0, 26).arrayBuffer())
  if (header.byteLength < 26 || header.getUint32(0) !== 0x38425053 || !kinds.includes(header.getUint16(4)))
    throw Error('Choose a standard PSD file.')
  const w = header.getUint32(18),
    h = header.getUint32(14)
  if (!w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 * 1024)
    throw Error('This Photoshop file is over 64 megapixels or 16,384 pixels on one side. Save a smaller copy, then try again.')
  const buffer = await file.arrayBuffer()
  const look = readPsd(buffer, { skipThumbnail: true, skipLayerImageData: true, skipCompositeImageData: true })
  const space = spaceOf(look.imageResources?.iccProfile),
    deep = look.bitsPerChannel === 16 || space !== 'srgb'
  const psd = readPsd(buffer, { skipThumbnail: true, skipLayerImageData: flatten, useImageData: deep })
  if (deep) fromPixels(psd, space)
  await prepareType(psd.children)
  const doc = blank('photo', psd.width, psd.height)
  if (deep && deepReady()) {
    doc.depth = 16
    if (space === 'display-p3') doc.gamut = space
  }
  doc.name = file.name.replace(/\.psd$/i, '').slice(0, 200) || 'Imported PSD'
  let skipped = 0,
    type = 0,
    masks = 0,
    effects = 0,
    skippedEffects = 0,
    smart = 0
  // Copies of a smart object point to one file, which only needs reading once.
  const contents = new Map<string, Promise<Smart | undefined>>()
  async function inside(link: LinkedFile): Promise<Smart | undefined> {
    const { data } = link
    if (!data?.length || depth + 1 >= smartDepth) return
    const bytes = data as Uint8Array<ArrayBuffer>
    const starts = (...head: number[]) => head.every((n, k) => bytes[k] === n)
    if (starts(0x38, 0x42, 0x50, 0x53)) {
      const { doc: inner } = await readLayers(new File([bytes], link.name || 'Contents.psd'), r, false, depth + 1)
      if (doc.sources.length + inner.sources.length > 500) return
      doc.sources.push(...inner.sources)
      return { id: nano(), width: inner.width, height: inner.height, items: inner.items }
    }
    const mime = starts(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : starts(0xff, 0xd8) ? 'image/jpeg' : ''
    if (!mime || doc.sources.length >= 500) return
    const src = await r.add(new File([bytes], link.name || 'Contents', { type: mime }))
    if (src.width > 16384 || src.height > 16384) return
    doc.sources.push(src)
    return {
      id: nano(),
      width: src.width,
      height: src.height,
      items: [sourceItem(src, blank('photo', src.width, src.height))],
    }
  }
  async function asSmart(l: Layer, name: string) {
    const placed = l.placedLayer,
      link = placed && psd.linkedFiles?.find((f) => f.id === placed.id),
      box = placed && placement(placed)
    if (!link || !box || flatten) return
    // Anything unreadable falls back to the pixels that Photoshop drew.
    if (!contents.has(link.id)) contents.set(link.id, inside(link).catch(() => undefined))
    const found = await contents.get(link.id)
    if (!found) return
    const scale = clamp(box.w / found.width, 0.001, 100)
    smart++
    return item('smart', name, {
      ...box,
      w: found.width,
      h: Math.max(0.001, box.h / scale),
      scale,
      smart: found,
    })
  }
  async function source(c: HTMLCanvasElement, label: string) {
    if (doc.sources.length >= 500)
      throw Error('This Photoshop file has over 500 layers and masks. Use “Open PSD as one layer” instead.')
    const src = await r.add(new File([await encode(c)], label + '.png', { type: 'image/png' }))
    doc.sources.push(src)
    return src
  }
  async function add(l: Layer, hidden = false, path: Folder[] = [], opacity = 1) {
    if (l.children) {
      const folder = { id: nano(), name: l.name?.slice(0, 180) || 'Group' }
      for (const child of l.children)
        await add(child, hidden || l.hidden, [...path, folder], opacity * (l.opacity ?? 1))
      return
    }
    if (doc.items.length >= 500) throw Error('Import up to 500 layers or open the flattened preview.')
    const name = l.name?.slice(0, 220) || 'Layer ' + (doc.items.length + 1)
    let i = asText(l, name)
    if (i) type++
    else i = await asSmart(l, name)
    if (!i) {
      if (!l.canvas?.width || !l.canvas.height) {
        skipped++
        return
      }
      const src = await source(l.canvas, name)
      i = sourceItem(src, doc, {
        name,
        x: (l.left || 0) + src.width / 2,
        y: (l.top || 0) + src.height / 2,
        w: src.width,
        h: src.height,
      })
    }
    const matte = readMask(l, i)
    if (matte) {
      i.maskSource = (await source(matte, name + ' mask')).id
      i.maskDensity = clamp(l.mask?.userMaskDensity ?? 1, 0, 1)
      i.maskFeather = clamp((l.mask?.userMaskFeather || 0) / i.scale, 0, 256)
      i.maskDisabled = !!l.mask?.disabled
      masks++
    }
    const styled = readEffects(l, i)
    effects += styled.count
    skippedEffects += styled.skipped
    const wide = <T extends Partial<Item>>(v: T) => (space === 'srgb' ? v : widen(v))
    doc.items.push({
      ...withPath(wide(i), path),
      ...wide(styled.patch),
      opacity: clamp(opacity * (l.opacity ?? 1), 0, 1),
      hidden: !!(hidden || l.hidden),
      blend: formaBlend(l.blendMode),
      clipBelow: l.clipping,
    })
  }
  if (!flatten) for (const layer of psd.children || []) await add(layer)
  if (!doc.items.length && psd.canvas) await add({ canvas: psd.canvas, name: doc.name })
  if (!doc.items.length) throw Error('No raster layers found. Save the PSD with compatibility enabled.')
  if (!docSchema.safeParse(doc).success)
    throw Error('One or more layers are out of bounds. Import the flattened PSD preview.')
  return { doc, skipped, type, masks, effects, skippedEffects, smart }
}
export function liveType(i: Item) {
  return i.type === 'text' && !!psdText(i)
}
export function psdSummary(d: Doc) {
  const through = d.items.findLastIndex((i) => i.type === 'adjust' && !i.hidden)
  const layers = d.items.slice(through + 1).filter((i) => i.type !== 'adjust')
  return {
    through,
    type: layers.filter(liveType).length,
    masks: layers.filter(masked).length,
    effects: layers.filter((i) => i.shadow || hasEffects(i)).length,
    smart: layers.filter(liveSmart).length,
    layers: layers.length,
  }
}
// Photoshop redraws a smart object from its contents when they change, so one
// whose look depends on Forma's color, warp or paint stays as pixels.
export function liveSmart(i: Item) {
  return (
    !!i.smart &&
    !i.warp &&
    !i.radius &&
    !hasGrade(i.grade) &&
    !i.strokes?.some((s) => s.mode !== 'show' && s.mode !== 'hide')
  )
}
/** Where a placed file sits, if it is only moved, resized, turned or flipped. */
function placement(p: PlacedLayer) {
  const t = p.nonAffineTransform || p.transform
  if (p.filter?.enabled || p.external || t?.length !== 8 || !t.every((n) => Number.isFinite(n))) return
  const [ax, ay, bx, by, cx, cy, dx, dy] = t
  const w = Math.hypot(bx - ax, by - ay),
    h = Math.hypot(dx - ax, dy - ay)
  const near = (n: number) => Math.abs(n) < 0.5 + (w + h) * 0.0005
  if (w < 0.1 || h < 0.1 || !near(ax + cx - bx - dx) || !near(ay + cy - by - dy)) return
  // The sides have to meet at right angles.
  if (!near(((bx - ax) * (dx - ax) + (by - ay) * (dy - ay)) / Math.max(w, h))) return
  if (!unwarped(p)) return
  const flipY = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) < 0
  return {
    x: (ax + cx) / 2,
    y: (ay + cy) / 2,
    w,
    h,
    rotation: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI,
    ...(flipY ? { flipY } : {}),
  }
}
function unwarped({ warp }: PlacedLayer) {
  if (!warp?.style || warp.style === 'none') return true
  const mesh = warp.customEnvelopeWarp,
    b = warp.bounds
  if (warp.style !== 'custom' || !mesh || !b || mesh.meshPoints.length !== 16) return false
  // A custom warp that nobody bent is an even grid.
  const w = b.right.value - b.left.value,
    h = b.bottom.value - b.top.value
  return mesh.meshPoints.every(
    (p, n) =>
      Math.abs(p.x - b.left.value - (w * (n % 4)) / 3) < 0.5 + w * 0.001 &&
      Math.abs(p.y - b.top.value - (h * Math.floor(n / 4)) / 3) < 0.5 + h * 0.001,
  )
}
const guid = () => nano().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
/** Put the contents of a smart object in the file, and return where they are placed. */
async function writeSmart(d: Doc, i: Item, painter: Painter, linked: Map<string, LinkedFile>) {
  const { id, width, height, items, background } = i.smart!
  // Copies share one file, as they do here.
  let link = linked.get(id)
  if (!link) {
    const only = items.length === 1 && !background ? items[0] : undefined,
      source = only && d.sources.find((s) => s.id === only.source)
    if (source && /^image\/(png|jpeg)$/.test(source.mime) && untouched(only, width, height)) {
      const bytes = new Uint8Array(await (await painter.resources.files.blob(source)).arrayBuffer())
      link = { id: guid(), name: source.name, data: bytes }
    } else {
      // Pixels in a Photoshop file have one size, so write the contents as
      // large as the sharpest picture inside deserves.
      let doc = contentsOf(d, i)
      const sharpest = Math.max(
        1,
        ...allItems(items).map((q) => {
          const image = d.sources.find((s) => s.id === q.source)
          return image && q.type === 'image' ? image.width / (q.w * q.scale) : 0
        }),
      )
      const k = Math.min(sharpest, Math.sqrt(16e6 / (width * height)), 16384 / Math.max(width, height))
      if (k > 1.01) doc = resizeDoc(doc, Math.round(width * k), Math.round(height * k), 'scale')
      const blob = await writeLayers(doc, painter)
      link = {
        id: guid(),
        name: (i.name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim() || 'Smart object') + '.psd',
        data: new Uint8Array(await blob.arrayBuffer()),
      }
    }
    linked.set(id, link)
  }
  const file = link.data!,
    psd = file[0] === 0x38
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const source = psd ? undefined : d.sources.find((s) => s.id === items[0].source)
  const corner = (x: number, y: number) => {
    const p = toWorld(i, { x, y })
    return [p.x, p.y]
  }
  const placed: PlacedLayer = {
    id: link.id,
    placed: guid(),
    type: 'raster',
    transform: [corner(0, 0), corner(i.w, 0), corner(i.w, i.h), corner(0, i.h)].flat(),
    width: psd ? view.getUint32(18) : source!.width,
    height: psd ? view.getUint32(14) : source!.height,
  }
  return placed
}
/** A picture that fills its smart object exactly, with nothing done to it. */
function untouched(i: Item, width: number, height: number) {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01
  const plain = ['rotation', 'flipX', 'flipY', 'warp', 'maskSource', 'maskInverted', 'radius', 'shadow', 'hidden'] as const
  return (
    i.type === 'image' &&
    plain.every((key) => !i[key]) &&
    !i.sourceRect &&
    (!i.fit || i.fit === 'stretch') &&
    !i.strokes?.length &&
    !hasGrade(i.grade) &&
    !hasEffects(i) &&
    i.opacity === 1 &&
    near(i.w * i.scale, width) &&
    near(i.h * i.scale, height) &&
    near(i.x, width / 2) &&
    near(i.y, height / 2)
  )
}
// Preserve appearance with a composite and per-layer canvases. Write editable
// type and greyscale masks where they match the Photoshop composition model.
export async function writeLayers(d: Doc, painter: Painter, editable = true): Promise<Blob> {
  await painter.resources.ready(d)
  const composite = painter.render(d)
  const layers: Layer[] = [],
    linked = new Map<string, LinkedFile>()
  const { through } = psdSummary(d)
  if (through >= 0 || d.background !== 'transparent') {
    layers.push({
      name: through >= 0 ? 'Adjusted base' : 'Background',
      canvas: painter.render({ ...d, items: d.items.slice(0, through + 1) }),
    })
  }
  let pixels = d.width * d.height
  // The groups that the last layer went into, from the outermost in.
  let open: { id: string; layers: Layer[] }[] = []
  for (const i of d.items.slice(through + 1)) {
    if (i.type === 'adjust') continue
    // Photoshop draws live effects itself, so the layer holds only its own pixels.
    const bare = editable ? { ...i, shadow: 0, effects: undefined } : i
    const box = drawnBounds(bare),
      pad = 1
    const x = Math.floor(box.x - pad),
      y = Math.floor(box.y - pad)
    const width = Math.ceil(box.x + box.w + pad) - x,
      height = Math.ceil(box.y + box.h + pad) - y
    const hasMask = editable && masked(i)
    pixels += width * height * (hasMask ? 2 : 1)
    if (width > 16384 || height > 16384 || pixels > 100e6)
      throw Error('This layer stack exceeds the PSD memory budget. Merge or resize layers before exporting.')
    const c = canvas(width, height),
      ctx = draw(c)
    ctx.translate(-x, -y)
    painter.single(ctx, {
      ...bare,
      maskDisabled: hasMask || i.maskDisabled,
      blend: 'source-over',
      opacity: 1,
      hidden: false,
    })
    const layer: Layer = {
      canvas: c,
      left: x,
      top: y,
      name: i.name,
      blendMode: psdBlend(i.blend),
      hidden: i.hidden,
      opacity: i.opacity,
      clipping: i.clipBelow,
    }
    if (editable) {
      layer.text = psdText(i)
      Object.assign(layer, writeEffects(i))
      if (liveSmart(i)) layer.placedLayer = await writeSmart(d, i, painter, linked)
    }
    if (hasMask) layer.mask = writeMask(i, painter, x, y, width, height)
    // Only coalesce adjacent members. Changing stack order to build a PSD
    // group would change how layers blend.
    const path = pathOf(i)
    let depth = 0
    while (open[depth] && open[depth].id === path[depth]?.id) depth++
    open = open.slice(0, depth)
    for (const g of path.slice(depth)) {
      const children: Layer[] = []
      ;(open.at(-1)?.layers || layers).push({ name: g.name, blendMode: 'pass through', opened: true, children })
      open.push({ id: g.id, layers: children })
    }
    ;(open.at(-1)?.layers || layers).push(layer)
  }
  if (!layers.length) layers.push({ name: 'Canvas', canvas: composite })
  const psd: Psd = {
    width: d.width,
    height: d.height,
    canvas: composite,
    children: layers,
    ...(linked.size ? { linkedFiles: [...linked.values()] } : {}),
  }
  const { deep, space } = paper()
  if (deep) {
    if (space === 'display-p3') {
      const iccProfile = await wideProfile()
      if (iccProfile) psd.imageResources = { iccProfile }
    }
    toSixteen(psd)
  }
  const bytes = writePsd(psd, { trimImageData: true })
  return new Blob([bytes], { type: 'image/vnd.adobe.photoshop' })
}
