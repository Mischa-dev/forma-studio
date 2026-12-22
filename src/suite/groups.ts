import { type Item, nano } from './model'

// A layer's outermost group is in `group`, as it always was. Groups inside it
// are listed in `nest`, so a click still selects everything that belongs together.
export type Folder = { id: string; name: string }
export const nestLimit = 17
/** The groups that hold a layer, from the outermost in. */
export const pathOf = (i: Pick<Item, 'group' | 'groupName' | 'nest'>): Folder[] =>
  i.group ? [{ id: i.group, name: i.groupName || 'Group' }, ...(i.nest || [])] : []
export function withPath<T extends Pick<Item, 'group' | 'groupName' | 'nest'>>(i: T, path: Folder[]): T {
  const [first, ...rest] = path.slice(0, nestLimit)
  return { ...i, group: first?.id, groupName: first?.name, nest: rest.length ? rest : undefined }
}
export const inGroup = (i: Item, id: string) => i.group === id || !!i.nest?.some((g) => g.id === id)
/** The groups that every one of these layers is in. */
export function sharedPath(items: Item[]): Folder[] {
  if (!items.length) return []
  const [first, ...rest] = items.map(pathOf)
  let n = first.length
  for (const p of rest) {
    let k = 0
    while (k < n && p[k]?.id === first[k].id) k++
    n = k
  }
  return first.slice(0, n)
}
/** Put layers in a new group, inside the group they already share. */
export function groupItems(items: Item[], ids: Set<string>, folder: Folder): Item[] {
  const chosen = items.filter((i) => ids.has(i.id))
  const shared = sharedPath(chosen)
  // All of a group is grouped again from the outside, part of it on the inside.
  let depth = shared.length
  while (depth && items.every((i) => ids.has(i.id) || !inGroup(i, shared[depth - 1].id))) depth--
  if (chosen.some((i) => pathOf(i).length >= nestLimit)) return items
  return items.map((i) => {
    if (!ids.has(i.id)) return i
    const path = pathOf(i)
    return withPath(i, [...path.slice(0, depth), folder, ...path.slice(depth)])
  })
}
/** Take apart the groups that these layers make up. Groups inside them stay. */
export function ungroupItems(items: Item[], ids: Set<string>): Item[] {
  const chosen = items.filter((i) => ids.has(i.id) && i.group)
  const shared = sharedPath(chosen)
  // With a whole group selected, its outermost wrapper goes first.
  const whole = shared.find((g) => items.every((i) => ids.has(i.id) || !inGroup(i, g.id)))
  const gone = new Set(whole ? [whole.id] : shared.length ? [shared.at(-1)!.id] : chosen.map((i) => i.group!))
  return items.map((i) =>
    i.group && pathOf(i).some((g) => gone.has(g.id))
      ? withPath(
          i,
          pathOf(i).filter((g) => !gone.has(g.id)),
        )
      : i,
  )
}
/** Copies belong to groups of their own. */
export function freshGroups() {
  const ids = new Map<string, string>()
  return (g: Folder): Folder => {
    if (!ids.has(g.id)) ids.set(g.id, nano())
    return { ...g, id: ids.get(g.id)! }
  }
}
/** Give a group another name wherever it appears. */
export const renameGroup = (i: Item, id: string, name: string): Item =>
  inGroup(i, id)
    ? withPath(
        i,
        pathOf(i).map((g) => (g.id === id ? { id, name } : g)),
      )
    : i
/** Rows of a layer panel, top layer first, with a heading above each group. */
export type Row = { item: Item; depth: number; headings: (Folder & { depth: number })[]; hidden: boolean }
export function layerRows(items: Item[], closed: string[]): Row[] {
  const seen = new Set<string>()
  return [...items].reverse().map((item) => {
    const path = pathOf(item),
      headings: Row['headings'] = []
    let hidden = false
    for (const [depth, g] of path.entries()) {
      if (!hidden && !seen.has(g.id)) headings.push({ ...g, depth })
      seen.add(g.id)
      hidden ||= closed.includes(g.id)
    }
    return { item, depth: path.length, headings, hidden }
  })
}
