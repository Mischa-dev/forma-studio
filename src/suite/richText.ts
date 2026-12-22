import type { Item, TextStyle } from './model'

// A text layer has one look of its own. `styles` lists the letters that differ
// from it, by their position in the text. Everything here is plain data, so
// the same rules apply on screen, in exports and in tests.
export type Look = Omit<TextStyle, 'from' | 'to'>
export const lookKeys = ['font', 'size', 'weight', 'italic', 'underline', 'tracking', 'color'] as const
const defaults = {
  font: 'Inter Variable',
  size: 48,
  weight: 400,
  italic: false,
  underline: false,
  tracking: 0,
  color: '',
}
/** What a layer uses where nothing else was chosen. */
export const lookOf = (i: Item): Required<Look> => {
  const look: Required<Look> = { ...defaults, color: i.color }
  for (const key of lookKeys) if (i[key] !== undefined) Object.assign(look, { [key]: i[key] })
  return look
}
const same = (a: Look, b: Look) => lookKeys.every((key) => a[key] === b[key])
const pick = (s: Look): Look =>
  Object.fromEntries(lookKeys.filter((key) => s[key] !== undefined).map((key) => [key, s[key]]))

/** The styles of a layer in order, inside its text and without overlaps. */
export function stylesOf(i: Pick<Item, 'text' | 'styles'>): TextStyle[] {
  if (!i.styles?.length) return []
  const length = i.text?.length || 0
  let at = 0
  return [...i.styles]
    .sort((a, b) => a.from - b.from)
    .flatMap((s) => {
      const from = Math.max(at, s.from),
        to = Math.min(length, s.to)
      if (to <= from) return []
      at = to
      return [{ ...s, from, to }]
    })
}
function tidy(i: Item, rows: TextStyle[]) {
  const base = lookOf(i),
    out: TextStyle[] = []
  for (const { from, to, ...look } of rows) {
    const kept = pick(look)
    for (const key of lookKeys) if (kept[key] === base[key]) delete kept[key]
    if (to <= from || !Object.keys(kept).length) continue
    const last = out.at(-1)
    if (last && last.to === from && same(last, kept)) last.to = to
    else out.push({ from, to, ...kept })
  }
  return out.length ? out : undefined
}
/** Every stretch of a range, styled or not. */
export function stretches(i: Item, from = 0, to = i.text?.length || 0): TextStyle[] {
  const out: TextStyle[] = []
  let at = from
  for (const s of stylesOf(i)) {
    if (s.to <= at) continue
    if (s.from >= to) break
    if (s.from > at) out.push({ from: at, to: s.from })
    out.push({ ...s, from: Math.max(at, s.from), to: Math.min(to, s.to) })
    at = Math.min(to, s.to)
  }
  if (at < to) out.push({ from: at, to })
  return out
}
/** Change the look of some letters. */
export function restyle(i: Item, from: number, to: number, look: Look): TextStyle[] | undefined {
  const end = i.text?.length || 0
  return tidy(i, [
    ...stretches(i, 0, from),
    ...stretches(i, from, to).map((s) => ({ ...s, ...look })),
    ...stretches(i, to, end),
  ])
}
/** Change the look of the whole layer, including letters that had their own. */
export function restyleAll(i: Item, look: Partial<Item>): Partial<Item> {
  if (!i.styles) return look
  const next = { ...i, ...look }
  const styles = tidy(
    next,
    stylesOf(i).map((s) => ({
      ...s,
      ...Object.fromEntries(Object.keys(look).map((key) => [key, undefined])),
    })),
  )
  return { ...look, styles }
}
/** Carry styles over to an edited text. New letters look like the ones they replace, or the one before them. */
export function retext(i: Item, text: string): TextStyle[] | undefined {
  if (!i.styles) return
  const old = i.text || '',
    shorter = Math.min(old.length, text.length)
  let head = 0,
    tail = 0
  while (head < shorter && old[head] === text[head]) head++
  while (tail < shorter - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++
  const cut = old.length - tail,
    end = text.length - tail,
    like = cut > head ? head : Math.max(0, head - 1)
  return tidy(i, [
    ...stretches(i, 0, head),
    ...stretches(i, like, like + 1).map((s) => ({ ...s, from: head, to: end })),
    ...stretches(i, cut, old.length).map((s) => ({ ...s, from: s.from - cut + end, to: s.to - cut + end })),
  ])
}
/** How one letter looks. */
export function lookAt(i: Item, at: number): Required<Look> {
  const s = stylesOf(i).find((s) => s.from <= at && s.to > at)
  return { ...lookOf(i), ...(s && pick(s)) }
}
/** The layer as it would be if all of it looked like one stretch. */
export function dressed(i: Item, s: Look): Item {
  const look = pick(s)
  if (!Object.keys(look).length) return i
  // A chosen color stands out against the gradient of the rest.
  return { ...i, ...look, ...(look.color ? { ink: undefined } : {}) }
}
/** One layer for each look in use. Whatever loads or lists fonts needs them all. */
export const looksOf = (i: Item): Item[] =>
  i.styles?.length ? [i, ...i.styles.map((s) => dressed(i, s))] : [i]
export const isRich = (i: Item) => i.type === 'text' && !!(i.styles?.length || (i.inside && i.contours))
