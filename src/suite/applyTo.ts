import type { Workbench } from './workbench'

/** Colors what is selected. Missing when nothing selected can take a color. */
export function colorSelection(w: Workbench, label: string) {
  const ids = new Set(
    w.movable
      .filter((i) => !['image', 'video', 'audio', 'smart', 'adjust', 'frame'].includes(i.type) && !i.opens)
      .map((i) => i.id),
  )
  if (!ids.size) return
  return (color: string) =>
    w.s.update({ items: w.d.items.map((i) => (ids.has(i.id) ? { ...i, color } : i)) }, label)
}
/** Sets the font of the selected text. Missing when no text is selected. */
export function fontSelection(w: Workbench, label: string) {
  const ids = new Set(
    w.movable.filter((i) => i.type === 'text' || i.type === 'caption' || i.specimen).map((i) => i.id),
  )
  if (!ids.size) return
  return (font: string, weight?: number) =>
    w.s.update(
      { items: w.d.items.map((i) => (ids.has(i.id) ? { ...i, font, weight: weight ?? i.weight } : i)) },
      label,
    )
}
