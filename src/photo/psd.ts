import { readPsd, writePsd, type Layer, type BlendMode } from 'ag-psd'
import { type Item, type Doc, blank, nano, blends, clamp, docSchema } from '../suite/model'
import { canvas, draw, encode, sourceItem, type Resources } from '../suite/media'
import { type Painter } from '../suite/render'
import { bounds } from '../suite/geometry'
import { psdText, asText, prepareType } from './psdType'
import { readMask, writeMask, masked } from './psdMask'

function blend(psd?: BlendMode): Item['blend'] {
  if (psd === 'linear dodge') return 'lighter'
  return blends.find((m) => m.replaceAll('-', ' ') === psd) || 'source-over'
}
export async function readLayers(file: File, r: Resources, flatten = false) {
  if (file.size > 450 * 1024 ** 2) throw Error('PSD import supports files up to 450 MB.')
  const header = new DataView(await file.slice(0, 26).arrayBuffer())
  if (header.byteLength < 26 || header.getUint32(0) !== 0x38425053 || header.getUint16(4) !== 1)
    throw Error('Choose a standard PSD file.')
  const w = header.getUint32(18),
    h = header.getUint32(14)
  if (!w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 * 1024)
    throw Error('This Photoshop file is over 64 megapixels or 16,384 pixels on one side. Save a smaller copy, then try again.')
  const psd = readPsd(await file.arrayBuffer(), { skipThumbnail: true, skipLayerImageData: flatten })
  await prepareType(psd.children)
  const doc = blank('photo', psd.width, psd.height)
  doc.name = file.name.replace(/\.psd$/i, '').slice(0, 200) || 'Imported PSD'
  let skipped = 0,
    type = 0,
    masks = 0
  async function source(c: HTMLCanvasElement, label: string) {
    if (doc.sources.length >= 500)
      throw Error('This Photoshop file has over 500 layers and masks. Use “Open PSD as one layer” instead.')
    const src = await r.add(new File([await encode(c)], label + '.png', { type: 'image/png' }))
    doc.sources.push(src)
    return src
  }
  async function add(l: Layer, hidden = false, group?: string, opacity = 1, groupName?: string) {
    if (l.children) {
      const id = group || nano()
      const label = groupName || l.name?.slice(0, 180) || 'Group'
      for (const child of l.children)
        await add(child, hidden || l.hidden, id, opacity * (l.opacity ?? 1), label)
      return
    }
    if (doc.items.length >= 500) throw Error('Import up to 500 layers or open the flattened preview.')
    const name = l.name?.slice(0, 220) || 'Layer ' + (doc.items.length + 1)
    let i = asText(l, name)
    if (i) type++
    else {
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
    doc.items.push({
      ...i,
      group,
      groupName,
      opacity: clamp(opacity * (l.opacity ?? 1), 0, 1),
      hidden: !!(hidden || l.hidden),
      blend: blend(l.blendMode),
      clipBelow: l.clipping,
    })
  }
  if (!flatten) for (const layer of psd.children || []) await add(layer)
  if (!doc.items.length && psd.canvas) await add({ canvas: psd.canvas, name: doc.name })
  if (!doc.items.length) throw Error('No raster layers found. Save the PSD with compatibility enabled.')
  if (!docSchema.safeParse(doc).success)
    throw Error('One or more layers are out of bounds. Import the flattened PSD preview.')
  return { doc, skipped, type, masks }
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
    masks: layers.filter((i) => !i.shadow && masked(i)).length,
    layers: layers.length,
  }
}
// Preserve appearance with a composite and per-layer canvases. Write editable
// type and greyscale masks where they match the Photoshop composition model.
export async function writeLayers(d: Doc, painter: Painter, editable = true) {
  await painter.resources.ready(d)
  const composite = painter.render(d)
  const layers: Layer[] = []
  const { through } = psdSummary(d)
  if (through >= 0 || d.background !== 'transparent') {
    layers.push({
      name: through >= 0 ? 'Adjusted base' : 'Background',
      canvas: painter.render({ ...d, items: d.items.slice(0, through + 1) }),
    })
  }
  let pixels = d.width * d.height,
    group = '',
    parent: Layer | undefined
  for (const i of d.items.slice(through + 1)) {
    if (i.type === 'adjust') continue
    const box = bounds(i),
      pad = i.shadow
        ? Math.ceil(i.shadow * 2 + Math.max(Math.abs(i.shadowX || 0), Math.abs(i.shadowY || 0)))
        : 1
    const x = Math.floor(box.x - pad),
      y = Math.floor(box.y - pad)
    const width = Math.ceil(box.x + box.w + pad) - x,
      height = Math.ceil(box.y + box.h + pad) - y
    const hasMask = editable && !i.shadow && masked(i)
    pixels += width * height * (hasMask ? 2 : 1)
    if (width > 16384 || height > 16384 || pixels > 100e6)
      throw Error('This layer stack exceeds the PSD memory budget. Merge or resize layers before exporting.')
    const c = canvas(width, height),
      ctx = draw(c)
    ctx.translate(-x, -y)
    painter.single(ctx, {
      ...i,
      maskDisabled: hasMask || i.maskDisabled,
      blend: 'source-over',
      opacity: 1,
      hidden: false,
    })
    const blendMode: BlendMode =
      i.blend === 'source-over'
        ? 'normal'
        : i.blend === 'lighter'
          ? 'linear dodge'
          : (i.blend.replaceAll('-', ' ') as BlendMode)
    const layer: Layer = {
      canvas: c,
      left: x,
      top: y,
      name: i.name,
      blendMode,
      hidden: i.hidden,
      opacity: i.opacity,
      clipping: i.clipBelow,
    }
    if (editable) layer.text = psdText(i)
    if (hasMask) layer.mask = writeMask(i, painter, x, y, width, height)
    // Only coalesce adjacent members. Changing stack order to build a PSD
    // group would change how layers blend.
    if (i.group !== group) {
      group = i.group || ''
      parent = i.group
        ? { name: i.groupName || 'Group', blendMode: 'pass through', opened: true, children: [] }
        : undefined
      if (parent) layers.push(parent)
    }
    if (parent?.children) parent.children.push(layer)
    else layers.push(layer)
  }
  if (!layers.length) layers.push({ name: 'Canvas', canvas: composite })
  const bytes = writePsd(
    { width: d.width, height: d.height, canvas: composite, children: layers },
    { trimImageData: true },
  )
  return new Blob([bytes], { type: 'image/vnd.adobe.photoshop' })
}
