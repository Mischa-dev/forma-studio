import { type Item, type Doc, type Artboard, nano, docSchema } from '../suite/model'
import { move, copyItems, sized } from '../suite/geometry'
import { cropDoc } from './operations'

export type Slot = NonNullable<Artboard['stack']>[number]
export function slotList(doc: Doc, board: Artboard): Slot[] {
  const ids = new Set(doc.items.map((i) => i.id))
  return board.stack?.filter((x) => ids.has(x.id)) ?? doc.items.map(({ id }) => ({ id }))
}
// A board is an ordered set of placements. It never deletes, flattens or
// unhides a source layer. A missing layer stays missing, even if the list empties.
export function artDocument(doc: Doc, a: Artboard) {
  const all = new Map(doc.items.map((i) => [i.id, i]))
  // A custom stack may have dropped the original clipping base. Never
  // expose the unclipped pixels of those layers in a preview or an export.
  let base: Item | undefined
  const items = slotList(doc, a).flatMap((slot) => {
    const layer = all.get(slot.id)!
    if (!layer.clipBelow) base = layer
    else if (a.stack && (!base || base.hidden || base.type === 'adjust')) return []
    return slot.dx || slot.dy ? move(layer, slot.dx || 0, slot.dy || 0) : layer
  })
  return cropDoc({ ...doc, items, background: a.background ?? doc.background }, a)
}
export function canLink(layer: Item) {
  return ['shape', 'text', 'path', 'image'].includes(layer.type)
}
function check(d: Doc) {
  if (!docSchema.safeParse(d).success)
    throw Error('This change exceeds a layer or project limit. Try a smaller component.')
  return d
}
function validSource(d: Doc, layer: Item) {
  if (d.kind !== 'photo' || !d.items.includes(layer) || layer.locked || !canLink(layer))
    throw Error('Select an unlocked text, shape, vector or image layer.')
}
export function instance(doc: Doc, layer: Item) {
  validSource(doc, layer)
  if (layer.clipBelow)
    throw Error(
      'A new copy would lose its clipping base. Unclip it first, or include both layers in another artboard.',
    )
  const component = layer.component || nano()
  const copy = copyItems([layer])[0]
  const items = doc.items.map((i) => (i === layer ? { ...layer, component } : i))
  return check({
    ...doc,
    items: [
      ...items,
      { ...copy, component, group: undefined, groupName: undefined, nest: undefined, clipBelow: false },
    ],
  })
}
export function detach(doc: Doc, layer: Item) {
  validSource(doc, layer)
  return { ...doc, items: doc.items.map((i) => (i === layer ? { ...i, component: undefined } : i)) }
}
const style: (keyof Item)[] = [
  'font',
  'size',
  'weight',
  'italic',
  'align',
  'tracking',
  'leading',
  'underline',
  'textBox',
  'color',
  'strokeColor',
  'fill',
  'outline',
  'radius',
  'shadow',
  'shadowColor',
  'shadowOpacity',
  'shadowX',
  'shadowY',
  'effects',
  'gradientAngle',
  'colors',
  'ink',
  'strokeInk',
  'fillAlpha',
  'strokeAlpha',
  'join',
  'cap',
  'dash',
  'dashOffset',
]
const content: (keyof Item)[] = [
  'text',
  'styles',
  'inside',
  'shape',
  'path',
  'closed',
  'smooth',
  'arrow',
  'contours',
  'rule',
  'lettering',
  'source',
  'develop',
]
export function syncComponent(
  doc: Doc,
  source: Item,
  ids: string[],
  copyStyle: boolean,
  copyContent: boolean,
) {
  validSource(doc, source)
  const targets = new Set(ids)
  if (!targets.size || !source.component || (!copyStyle && !copyContent) || targets.has(source.id))
    throw Error('Choose another instance and at least one property group.')
  const fields = [...(copyStyle ? style : []), ...(copyContent ? content : [])]
  const items = doc.items.map((i) => {
    if (!targets.delete(i.id)) return i
    if (i.locked || i.type !== source.type || i.component !== source.component)
      throw Error('One instance is locked or no longer linked.')
    // Use the target's local bounds for paths; never copy the position,
    // layer mask, grade, crop, warp, clipping, opacity or placement.
    const fitting = sized(source, i.w, i.h, false)
    const patch = Object.fromEntries(fields.map((key) => [key, fitting[key]]))
    return { ...i, ...patch }
  })
  if (targets.size) throw Error('A selected instance no longer exists.')
  return check({ ...doc, items })
}
