import { deepReady, paper } from '../suite/paper'
import { fromPixels, spaceOf, toSixteen, wideProfile, widen } from './psdDeep'
import { readPsd, writePsd, type Layer, type LinkedFile, type PlacedLayer, type Psd } from 'ag-psd'
import { type Item, type Doc, type Smart, allItems, blank, nano, clamp, docSchema, item, smartDepth } from '../suite/model'
import { canvas, draw, encode, sourceItem, type Resources } from '../suite/media'
import { type Painter } from '../suite/render'
import { drawnBounds, enclose, move, resizeDoc, toWorld } from '../suite/geometry'
import { hasEffects } from '../suite/effectModel'
import { hasGrade } from '../suite/grade'
import { type Folder, pathOf, withPath } from '../suite/groups'
import { contentsOf } from './smart'
import { formaBlend, hex, psdBlend, readEffects, writeEffects } from './psdEffects'
import { psdText, asText, prepareType } from './psdType'
import { readMask, writeMask, masked } from './psdMask'
import { readAdjustment } from './psdAdjust'

const outline = { skipThumbnail: true, skipLayerImageData: true, skipCompositeImageData: true }
async function bytesOf(file: File, depth = 0) {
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
  return file.arrayBuffer()
}
/** Throws in plain words when a Photoshop file can’t be opened. Much quicker than reading its pixels. */
export async function checkPsd(file: File) {
  readPsd(await bytesOf(file), outline)
}
export async function readLayers(file: File, r: Resources, flatten = false, depth = 0) {
  const buffer = await bytesOf(file, depth)
  const look = readPsd(buffer, outline)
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
    smart = 0,
    adjusts = 0,
    groups = 0,
    count = 0
  // What the picture loses, in words for the person who opened it.
  const lost = new Set<string>()
  // Copies of a smart object point to one file, which only needs reading once.
  const contents = new Map<string, Promise<Smart | undefined>>()
  async function inside(link: LinkedFile, level: number): Promise<Smart | undefined> {
    const { data } = link
    if (!data?.length || level + 1 >= smartDepth) return
    const bytes = data as Uint8Array<ArrayBuffer>
    const starts = (...head: number[]) => head.every((n, k) => bytes[k] === n)
    if (starts(0x38, 0x42, 0x50, 0x53)) {
      const { doc: inner, lost: also } = await readLayers(new File([bytes], link.name || 'Contents.psd'), r, false, level + 1)
      if (doc.sources.length + inner.sources.length > 500) return
      doc.sources.push(...inner.sources)
      for (const what of also) lost.add(what)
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
  async function asSmart(l: Layer, name: string, level: number) {
    const placed = l.placedLayer,
      link = placed && psd.linkedFiles?.find((f) => f.id === placed.id),
      box = placed && placement(placed)
    if (!link || !box || flatten) return
    // Anything unreadable falls back to the pixels that Photoshop drew.
    const key = link.id + ' ' + level
    if (!contents.has(key)) contents.set(key, inside(link, level).catch(() => undefined))
    const found = await contents.get(key)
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
  // Where a layer goes, and what the groups around it do to it.
  type Place = {
    items: Item[]
    hidden: boolean
    path: Folder[]
    opacity: number
    masks: Layer[]
    level: number
  }
  const wide = <T extends Partial<Item>>(v: T) => (space === 'srgb' ? v : widen(v))
  /** The mask of a layer together with those of the groups around it. */
  async function addMask(l: Layer, i: Item, around: Layer[], name: string) {
    const own = [l, ...around].flatMap((from) => {
      const matte = from.mask?.disabled && from !== l ? undefined : readMask(from, i)
      return matte ? [{ matte, mask: from.mask! }] : []
    })
    if (!own.length) return
    const [{ matte, mask }, ...more] = own
    i.maskDisabled = !!mask.disabled && !more.length
    let density = clamp(mask.userMaskDensity ?? 1, 0, 1)
    if (more.length) {
      // One mask has to do the work of several, so how strong each one is goes into it.
      const all = canvas(matte.width, matte.height),
        ctx = draw(all)
      for (const { matte, mask } of own) {
        if (mask.disabled) continue
        const c = canvas(all.width, all.height),
          to = draw(c)
        to.globalAlpha = clamp(mask.userMaskDensity ?? 1, 0, 1)
        to.drawImage(matte, 0, 0)
        to.globalAlpha = 1 - to.globalAlpha
        to.globalCompositeOperation = 'lighter'
        to.fillStyle = 'white'
        to.fillRect(0, 0, c.width, c.height)
        ctx.drawImage(c, 0, 0)
        ctx.globalCompositeOperation = 'destination-in'
      }
      density = 1
      i.maskSource = (await source(all, name + ' mask')).id
    } else i.maskSource = (await source(matte, name + ' mask')).id
    i.maskDensity = density
    i.maskFeather = clamp(Math.max(...own.map((o) => o.mask.userMaskFeather || 0)) / i.scale, 0, 256)
    masks++
  }
  async function finish(l: Layer, i: Item, name: string, at: Place) {
    await addMask(l, i, at.masks, name)
    const styled = readEffects(l, i)
    effects += styled.count
    skippedEffects += styled.skipped
    if (l.vectorMask && !l.vectorMask.disable && !l.vectorFill) lost.add('vector masks')
    if (l.blendMode === 'dissolve' && (l.opacity ?? 1) < 1) lost.add('Dissolve blending')
    at.items.push({
      ...withPath(wide(i), at.path),
      ...wide(styled.patch),
      opacity: clamp(at.opacity * (l.opacity ?? 1), 0, 1),
      hidden: !!(at.hidden || l.hidden),
      blend: formaBlend(l.blendMode),
      clipBelow: l.clipping,
    })
  }
  /** Whether what is in a group changes the picture below it, not only covers it. */
  const mixes = (rows: Layer[]): boolean =>
    rows.some(
      (l) =>
        !l.hidden &&
        (!!l.adjustment ||
          (l.children ? !through(l) && l.blendMode !== 'normal' : (l.blendMode || 'normal') !== 'normal') ||
          (!!l.children && through(l) && mixes(l.children))),
    )
  const through = (l: Layer) => !l.blendMode || l.blendMode === 'pass through'
  async function addGroup(l: Layer, at: Place, based: boolean) {
    const name = l.name?.slice(0, 180) || 'Group',
      children = l.children!,
      live = !!l.mask?.canvas && !l.mask.disabled
    const styled = readEffects(l, item('shape', name)),
      dressed = !!Object.keys(styled.patch).length,
      faint = (l.opacity ?? 1) < 1 || live
    const blended = mixes(children)
    // A plain group only sorts its layers. Others work as one picture, which here is a smart object.
    const whole = through(l)
      ? dressed || based || !!l.clipping || (faint && !blended)
      : dressed || based || !!l.clipping || faint || blended || l.blendMode !== 'normal'
    if (whole && at.level + 1 < smartDepth) {
      const items: Item[] = []
      await addAll(children, { items, hidden: false, path: [], opacity: 1, masks: [], level: at.level + 1 })
      if (!items.length) return
      const page = { x: 0, y: 0, w: psd.width, h: psd.height }
      const fixed = items.some((i) => i.type === 'adjust')
      let b = fixed ? page : enclose(items.map(drawnBounds))
      if (!fixed && (b.w > 16000 || b.h > 16000 || b.w * b.h > 64 * 1024 * 1024)) b = page
      const x = Math.floor(b.x),
        y = Math.floor(b.y),
        w = Math.max(1, Math.ceil(b.x + b.w) - x),
        h = Math.max(1, Math.ceil(b.y + b.h) - y)
      const i = item('smart', name, {
        x: x + w / 2,
        y: y + h / 2,
        w,
        h,
        smart: { id: nano(), width: w, height: h, items: items.map((q) => move(q, -x, -y)) },
      })
      groups++
      count++
      await finish(l, i, name, at)
      return
    }
    if (whole) lost.add('some group settings, nested too deep')
    await addAll(children, {
      ...at,
      hidden: at.hidden || !!l.hidden,
      path: [...at.path, { id: nano(), name }],
      opacity: at.opacity * (l.opacity ?? 1),
      masks: live ? [l, ...at.masks] : at.masks,
    })
  }
  async function addAll(rows: Layer[], at: Place) {
    for (const [n, l] of rows.entries()) {
      if (l.children) await addGroup(l, at, !!rows[n + 1]?.clipping && !l.clipping)
      else await add(l, at)
    }
  }
  async function add(l: Layer, at: Place) {
    if (count >= 500) throw Error('Import up to 500 layers or open the flattened preview.')
    const name = l.name?.slice(0, 220) || 'Layer ' + (count + 1)
    const page = { x: psd.width / 2, y: psd.height / 2, w: psd.width, h: psd.height }
    if (l.adjustment) {
      const grade = readAdjustment(l.adjustment)
      if (!grade) {
        lost.add('the ' + l.adjustment.type + ' adjustment')
        return
      }
      count++
      adjusts++
      await finish({ ...l, effects: undefined, fillOpacity: undefined }, item('adjust', name, { ...page, grade }), name, at)
      return
    }
    let i = asText(l, name)
    if (i) type++
    else i = await asSmart(l, name, at.level)
    if (!i && !l.canvas?.width) {
      // A fill layer covers the page and has no pixels of its own.
      const fill = l.vectorMask ? undefined : l.vectorFill
      if (fill?.type === 'color' || fill?.type === 'solid') {
        i = item('shape', name, { ...page, shape: 'box', color: '#000000', fill: true, outline: 0 })
        if (fill.type === 'color') i.color = hex(fill.color, '#000000')
        else {
          const own = l.effects?.disabled ? undefined : l.effects,
            overlay = { enabled: true, opacity: 1, blendMode: 'normal', gradient: fill, type: fill.style, angle: fill.angle, reverse: fill.reverse }
          l = { ...l, effects: { ...own, gradientOverlay: [...[own?.gradientOverlay || []].flat(), overlay] } }
          // The gradient is the layer itself, not something added to it.
          effects--
        }
      }
    }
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
    count++
    await finish(l, i, name, at)
  }
  const top: Place = { items: doc.items, hidden: false, path: [], opacity: 1, masks: [], level: depth }
  if (!flatten) await addAll(psd.children || [], top)
  if (!doc.items.length && psd.canvas) await add({ canvas: psd.canvas, name: doc.name }, top)
  if (!doc.items.length) throw Error('No raster layers found. Save the PSD with compatibility enabled.')
  if (!docSchema.safeParse(doc).success)
    throw Error('One or more layers are out of bounds. Import the flattened PSD preview.')
  return { doc, skipped, type, masks, effects, skippedEffects, smart, adjusts, groups, lost: [...lost] }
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
