import { type Doc, type Item, item, round, songSectionSchema } from '../suite/model'
import { bounds } from '../suite/geometry'
import { table } from '../suite/table'

export type Section = NonNullable<Item['section']> & { id: string }
export type SongMap = { id: string; sections: Section[] }
// A section lives on its header, rather than in a second collection. Both
// deleting the final card and undoing the first insert now remove its map.
// Swapping two slot keys touches just those cards, not another writer's order.
export function songMaps(d: Doc) {
  const groups = new Map<string, SongMap>()
  for (const { id, section, type } of d.items)
    if (section && type === 'note') {
      let group = groups.get(section.map)
      if (!group) {
        group = { id: section.map, sections: [] }
        groups.set(section.map, group)
      }
      group.sections.push({ ...section, id })
    }
  return Array.from(groups.values(), (m) => ({
    ...m,
    sections: m.sections.sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0)),
  }))
}
export type Timing = Pick<Section, 'bars' | 'numerator' | 'denominator' | 'bpm'>
export const duration = (s: Timing) => (s.bars * s.numerator * 240) / (s.denominator * s.bpm)

// Keep annotations and artwork as normal cards. Derive clocks for painting,
// review and export, never cache offsets that can drift after a remote edit.
export function arrangement(d: Doc, map: SongMap) {
  const byId = new Map(d.items.map((i) => [i.id, i]))
  let start = 0,
    bar = 1
  return map.sections.flatMap((section) => {
    const head = byId.get(section.id),
      detail = byId.get(section.detail)
    if (head?.type !== 'note' || head.hidden) return []
    const end = start + duration(section)
    const row = {
      section,
      head,
      detail: detail?.type === 'note' && !detail.hidden ? detail : undefined,
      start,
      end,
      bar,
    }
    start = end
    bar += section.bars
    return [row]
  })
}
export function songStamps(d: Doc) {
  const stamps = new Map<string, string>()
  for (const m of songMaps(d))
    for (const { head, section: s, start } of arrangement(d, m))
      stamps.set(
        head.id,
        round(start, 2) +
          's · ' +
          s.bars +
          ' bars\n' +
          s.numerator +
          '/' +
          s.denominator +
          ' · ' +
          round(s.bpm, 2) +
          ' bpm',
      )
  return stamps
}

export function arrangementCSV(d: Doc, map: SongMap) {
  return table([
    [
      'Section',
      'Start bar',
      'Bars',
      'Meter',
      'Quarter BPM',
      'Start (s)',
      'End (s)',
      'Duration (s)',
      'Notes',
      'Details',
    ],
    ...arrangement(d, map).map(({ head, detail, section: s, start, end, bar }) => [
      head.name,
      bar,
      s.bars,
      s.numerator + '/' + s.denominator,
      round(s.bpm, 5),
      round(start, 5),
      round(end, 5),
      round(end - start, 5),
      head.text,
      detail?.text,
    ]),
  ])
}

export function mapCSV(d: Doc) {
  const byId = new Map(d.items.filter((i) => !i.hidden && !i.from).map((i) => [i.id, i]))
  const sources = new Map(d.sources.map((s) => [s.id, s]))
  const targets = new Map<string, string[]>()
  for (const row of d.items)
    if (!row.hidden && row.from && row.to) {
      const target = byId.get(row.to)
      if (target) targets.set(row.from, [...(targets.get(row.from) || []), target.name])
    }
  return table([
    ['Card', 'Type', 'Text', 'Linked copy', 'Connects to'],
    ...Array.from(byId.values()).map((i) => [
      i.name,
      i.type,
      i.text,
      (i.source && sources.get(i.source)?.project?.kind) || '',
      targets.get(i.id)?.join(' / '),
    ]),
  ])
}

type Command =
  | { type: 'add' }
  | { type: 'set'; id: string; name?: string; patch: Partial<Timing> }
  | { type: 'move'; id: string; by: -1 | 1 }
  | { type: 'detach'; id: string }
export function reviseMap(d: Doc, map: SongMap, c: Command): Doc {
  if (
    d.kind !== 'board' ||
    JSON.stringify(songMaps(d).find((m) => m.id === map.id)?.sections) !== JSON.stringify(map.sections)
  )
    throw Error('The map changed. Reopen the arrangement.')
  const rows = arrangement(d, map)

  const changed = new Map<string, Item>()
  const additions: Item[] = []
  function patch(card: Item, p: Partial<Item>) {
    if (card.locked) throw Error('Unlock ' + card.name + ' before moving or changing it.')
    changed.set(card.id, { ...(changed.get(card.id) ?? card), ...p })
  }
  if (c.type === 'add') {
    if (map.sections.length >= 128 || d.items.length > 2998) throw Error('This arrangement or board is full.')
    const last = rows.at(-1)
    const x =
      Math.max(
        d.width / 2,
        ...d.items
          .filter((i) => !i.from)
          .map((i) => {
            const b = bounds(i)
            return b.x + b.w
          }),
      ) + 118
    const y = last?.head.y ?? d.height / 2 - 72
    const head = item('note', 'New section', {
      x,
      y,
      w: 204,
      h: 204,
      size: 22,
      color: last?.head.color || '#d4fc64',
    })
    const detail = item('note', 'Section notes', {
      x,
      y: y + 265,
      w: 204,
      h: 260,
      size: 22,
      color: '#e5e2d9',
    })
    additions.push(head, detail)
    const s = last?.section
    head.section = {
      map: map.id,
      slot: String(Number(map.sections.at(-1)?.slot.slice(0, 8) ?? 0) + 1).padStart(8, '0') + ':' + head.id,
      detail: detail.id,
      bars: s?.bars ?? 4,
      numerator: s?.numerator ?? 4,
      denominator: s?.denominator ?? 4,
      bpm: s?.bpm ?? d.bpm,
    }
  } else {
    const i = rows.findIndex((r) => r.section.id === c.id),
      current = rows[i]
    if (!current) throw Error('That section is no longer visible.')
    if (current.head.locked) throw Error('Unlock ' + current.head.name + ' before changing it.')

    if (c.type === 'move') {
      const next = rows[i + c.by]
      if (!next) return d

      const dx = next.head.x - current.head.x,
        dy = next.head.y - current.head.y
      for (const { head, section } of [current, next]) {
        const detail = d.items.find((i) => i.id === section.detail && i.type === 'note')
        patch(head, {
          section: {
            ...head.section!,
            slot: head === current.head ? next.section.slot : current.section.slot,
          },
        })
        const sign = head === current.head ? 1 : -1
        for (const card of [head, detail])
          if (card) patch(card, { x: card.x + sign * dx, y: card.y + sign * dy })
      }
    } else if (c.type === 'set') {
      const check = songSectionSchema.safeParse({ ...current.section, ...c.patch })
      if (!check.success)
        throw Error('Use 1–512 bars, 1–32 beats per bar and 20–400 quarter notes per minute.')
      patch(current.head, { section: check.data })
      if (c.name !== undefined) {
        if (!c.name.trim() || c.name.length > 120)
          throw Error('Give the section a name of at most 120 characters.')
        patch(current.head, { name: c.name.trim() })
      }
    } else patch(current.head, { section: undefined })
  }
  return {
    ...d,
    items: [...d.items.map((i) => changed.get(i.id) || i), ...additions],
  }
}
