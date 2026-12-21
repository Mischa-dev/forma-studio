import { type Item, type Source, type Point, type Doc, nano, fit, docSchema } from '../../suite/model'
import { sourceItem } from '../../suite/media'
import type { Workbench } from '../../suite/workbench'
import type { DevelopInput, Report, Settings } from './profile'

export type OpenSource = { layer?: Item; file?: File; position?: Point }
export function usedBy(d: Doc, layer?: Item) {
  return d.sources.find((s) => s.id === (layer?.develop?.negative || layer?.source))
}
export async function openSource(w: Workbench, origin: OpenSource, small: boolean): Promise<DevelopInput> {
  if (origin.file) return { file: origin.file, kind: 'camera', small }
  const source = usedBy(w.d, origin.layer)
  if (!source) throw Error('The original RAW photo is missing. Open it again from your computer.')
  return { file: await w.s.files.blob(source), kind: origin.layer?.develop?.linear ? 'negative' : 'image' }
}
export function fresh(d: Doc, layer: Item) {
  const current = d.items.find((i) => i.id === layer.id)
  if (
    !current ||
    current.locked ||
    current.source !== layer.source ||
    current.develop?.negative !== layer.develop?.negative
  )
    throw Error(
      'This image changed while you were working. Keep the new print as a separate layer or reopen Develop.',
    )
  return current
}

type Ready = Extract<Report, { type: 'loaded' }>
type Print = Extract<Report, { type: 'print' }>
export async function place(
  w: Workbench,
  origin: OpenSource,
  name: string,
  info: Ready,
  result: Print,
  settings: Settings,
  copy: boolean,
  resize: boolean,
  valid: () => boolean,
) {
  const { width, height } = info
  const { file, layer, position } = origin
  const short = name.replace(/\.[^.]+$/, '').slice(0, 180)
  const asset = await w.media.add(new File([result.print], short + ' · developed.png', { type: 'image/png' }))
  if (!valid()) {
    w.s.files.discard(asset.id)
    return
  }
  const additions: Source[] = [asset]
  let negative = usedBy(w.d, layer)
  if (result.negative && file) {
    negative = {
      id: nano(),
      name: short + ' · linear.png',
      mime: 'image/png',
      width,
      height,
      duration: 0,
      bytes: result.negative.size,
    }
    additions.push(negative)
    w.s.files.add(negative, result.negative)
  }
  const develop = negative
    ? { negative: negative.id, linear: !!file || !!layer?.develop?.linear, settings }
    : undefined
  const d = w.d
  const original = layer && !copy ? fresh(d, layer) : undefined
  let items = d.items,
    sources = d.sources
  let selected: Item
  if (original) {
    // Keep canvas edits independent of the source. Reprocessing a negative
    // never flattens masks, adjustments, brush marks or transformations.
    selected = { ...original, develop, source: asset.id }
    items = d.items.map((i) => (i === original ? selected : i))
    if (
      original.develop &&
      !items.some((i) => [i.source, i.maskSource, i.develop?.negative].includes(original.source))
    ) {
      sources = d.sources.filter((s) => s.id !== original.source)
    }
  } else if (layer) {
    const live = d.items.find((i) => i.id === layer.id) || layer
    selected = {
      ...live,
      id: nano(),
      name: short + ' · print',
      locked: false,
      hidden: false,
      develop,
      source: asset.id,
    }
    items = items.slice()
    items.splice(
      live === layer && !d.items.includes(layer) ? items.length : d.items.indexOf(live) + 1,
      0,
      selected,
    )
  } else {
    if (resize && d.items.length)
      throw Error('There are new layers here. Turn off “Match canvas” to place this image.')
    const p = fit(width, height, d.width, d.height)
    const ratio = resize ? 1 : Math.min(1, p.w / width)
    selected = sourceItem(asset, d, {
      name: short,
      develop,
      x: resize ? width / 2 : (position?.x ?? d.width / 2),
      y: resize ? height / 2 : (position?.y ?? d.height / 2),
      w: width * ratio,
      h: height * ratio,
    })
    items = [...items, selected]
  }
  const next = {
    ...d,
    items,
    sources: [...sources, ...additions],
    ...(resize && !layer ? { width, height } : {}),
  }
  if (!docSchema.safeParse(next).success)
    throw Error('This project has reached a layer, file or image size limit. Download a print instead.')
  w.s.edit(next, original ? 'Develop image' : 'Add developed print')
  w.s.select(selected.id)
}
