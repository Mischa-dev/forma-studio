import { type Doc, type Item, type Smart, type Source, allItems, blank, clamp, docSchema, fit, item, nano, smartDepth } from '../suite/model'
import { freshGroups, pathOf, sharedPath, withPath } from '../suite/groups'
import { drawnBounds, enclose, move, rotate } from '../suite/geometry'
import { sourceItem } from '../suite/media'

const depth = (i: Item): number => (i.smart ? 1 + Math.max(0, ...i.smart.items.map(depth)) : 0)
export const canWrap = (items: Item[]) => !!items.length && !items.some((i) => i.type === 'adjust' || i.locked)

/** Put layers inside one smart object that looks the same and takes their place. */
export function wrapItems(d: Doc, chosen: string[]) {
  const ids = new Set(chosen),
    list = d.items.filter((i) => ids.has(i.id))
  if (!canWrap(list)) throw Error('Select one or more unlocked layers. Adjustment layers stay outside.')
  if (Math.max(...list.map(depth)) >= smartDepth)
    throw Error('These smart objects are already nested as deep as they can go. Rasterize one first.')
  const one = list.length === 1 ? list[0] : undefined
  const b = enclose(list.map(drawnBounds))
  let x = Math.floor(b.x),
    y = Math.floor(b.y),
    w = Math.max(1, Math.ceil(b.x + b.w) - x),
    h = Math.max(1, Math.ceil(b.y + b.h) - y)
  // Contents have the same size limits as any image. Larger ones are kept smaller and scaled up.
  const k = Math.min(1, 16384 / Math.max(w, h), Math.sqrt((64 * 1024 * 1024) / (w * h)))
  if (k < 1) {
    w = Math.floor(w * k)
    h = Math.floor(h * k)
  }
  // The lowest layers may be clipped to something that stays outside.
  const clipped = list.every((i) => i.clipBelow)
  let based = false
  // Groups that hold all of these layers stay outside, around the object.
  const shared = sharedPath(list)
  const items = list.map((i): Item => {
    const next = withPath(move(i, -x, -y), pathOf(i).slice(shared.length))
    based ||= !i.clipBelow
    return {
      ...next,
      x: next.x * k,
      y: next.y * k,
      scale: clamp(next.scale * k, 0.001, 100),
      clipBelow: based && i.clipBelow,
      ...(one ? { blend: 'source-over', opacity: 1, hidden: false } : {}),
    }
  })
  const top = list.at(-1)!
  const layer = item('smart', (one ? one.name : 'Smart object').slice(0, 256), {
    x: x + w / k / 2,
    y: y + h / k / 2,
    w,
    h,
    scale: 1 / k,
    clipBelow: clipped || undefined,
    ...withPath({}, shared),
    ...(one ? { blend: one.blend, opacity: one.opacity, hidden: one.hidden } : {}),
    smart: { id: nano(), width: w, height: h, items },
  })
  const rows = d.items.flatMap((i) => (i === top ? [layer] : ids.has(i.id) ? [] : [i]))
  // Artboards place layers by id. The object goes where its top layer was.
  const artboards = d.artboards?.map((a) => {
    if (!a.stack) return a
    const at = a.stack.findLastIndex((s) => ids.has(s.id))
    return at < 0
      ? a
      : { ...a, stack: a.stack.flatMap((s, n) => (n === at ? [{ ...s, id: layer.id }] : ids.has(s.id) ? [] : [s])) }
  })
  const doc = { ...d, items: rows, ...(artboards ? { artboards } : {}) }
  if (!docSchema.safeParse(doc).success) throw Error('These layers are too large for one smart object.')
  return { doc, layer }
}

/** Put the layers inside a smart object back on the canvas. */
export function releaseItems(d: Doc, i: Item) {
  const smart = i.smart!
  const kx = i.w / smart.width,
    ky = i.h / smart.height
  if (Math.abs(kx / ky - 1) > 0.01)
    throw Error('This smart object is stretched. Give it back its proportions, or rasterize it.')
  const k = i.scale * kx,
    turn = i.flipX !== i.flipY && (i.flipX || i.flipY) ? -1 : 1
  // The layers stay together, with any groups of their own inside. Copies
  // share their contents, so those groups need new names.
  const around = pathOf(i),
    regroup = freshGroups(),
    // Older projects also keep the outer group on the layers inside.
    outer = new Set(around.map((g) => g.id))
  const folder = { id: nano(), name: i.name }
  const loose = smart.items.some((q) => !q.group)
  if (!around.length && smart.items.length > 1 && loose) around.push(folder)
  const items = smart.items.map((q): Item => {
    const p = rotate(
      (q.x - smart.width / 2) * k * (i.flipX ? -1 : 1),
      (q.y - smart.height / 2) * k * (i.flipY ? -1 : 1),
      i.rotation,
    )
    return {
      ...withPath(q, [...around, ...pathOf(q).filter((g) => !outer.has(g.id)).map(regroup)]),
      id: nano(),
      x: i.x + p.x,
      y: i.y + p.y,
      scale: clamp(q.scale * k, 0.001, 100),
      rotation: (q.rotation * turn + i.rotation) % 360,
      flipX: i.flipX ? !q.flipX : q.flipX,
      flipY: i.flipY ? !q.flipY : q.flipY,
      opacity: q.opacity * i.opacity,
      hidden: q.hidden || i.hidden,
      blend: smart.items.length === 1 && i.blend !== 'source-over' ? i.blend : q.blend,
    }
  })
  const artboards = d.artboards?.map((a) =>
    a.stack
      ? { ...a, stack: a.stack.flatMap((s) => (s.id === i.id ? items.map((q) => ({ ...s, id: q.id })) : [s])) }
      : a,
  )
  const doc = {
    ...d,
    items: d.items.flatMap((q) => (q === i ? items : [q])),
    ...(artboards ? { artboards } : {}),
  }
  if (!docSchema.safeParse(doc).success) throw Error('These layers don’t fit in this project.')
  return { doc, items }
}

export const sharing = (d: Doc, i: Item) => allItems(d.items).filter((q) => q.smart && q.smart.id === i.smart?.id).length

/** Give every copy of a smart object new contents, keeping each one's scale. */
export function setContents(items: Item[], id: string, next: Smart, refit = false): Item[] {
  let changed = false
  const rows = items.map((i) => {
    if (!i.smart) return i
    if (i.smart.id !== id) {
      const inner = setContents(i.smart.items, id, next, refit)
      if (inner === i.smart.items) return i
      changed = true
      return { ...i, smart: { ...i.smart, items: inner } }
    }
    changed = true
    const { width, height } = i.smart
    if (width === next.width && height === next.height) return { ...i, smart: next }
    // A new picture fits the old frame. A resized canvas grows or shrinks it instead.
    const size = refit
      ? fit(next.width, next.height, i.w, i.h)
      : { w: (i.w * next.width) / width, h: (i.h * next.height) / height }
    return { ...i, ...size, smart: next }
  })
  return changed ? rows : items
}
export function replaceContents(d: Doc, i: Item, source: Source): Doc {
  const doc = { ...blank('photo', source.width, source.height) }
  const next: Smart = {
    id: i.smart!.id,
    width: source.width,
    height: source.height,
    items: [sourceItem(source, doc)],
  }
  return { ...d, sources: [...d.sources, source], items: setContents(d.items, next.id, next, true) }
}
/** The contents as a document that can be drawn, exported or edited. */
export function contentsOf(d: Doc, i: Pick<Item, 'name' | 'smart'>): Doc {
  const { width, height, items, background } = i.smart!
  return {
    ...blank('photo', width, height),
    depth: d.depth,
    gamut: d.gamut,
    print: d.print,
    name: i.name || 'Smart object',
    background: background ?? 'transparent',
    items,
    sources: d.sources,
    ...(d.fonts ? { fonts: d.fonts } : {}),
    ...(d.style ? { style: d.style } : {}),
  }
}
