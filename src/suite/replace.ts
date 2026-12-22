import { type Doc, type Source, type Item, allItems, mediaOf, nano } from './model'
import { sourceEnd, timeOf } from '../video/speed'
import { trim } from '../video/timeline'

const ratio = (s: { width: number; height: number }) => s.width / s.height
/** A picture whose canvas changed shape fits inside the old box instead of being squeezed into it. */
function keepShape(i: Item, old: Source, next: Source) {
  const undistorted = (!i.fit || i.fit === 'stretch') && !i.sourceRect && Math.abs(i.w / i.h / ratio(old) - 1) < 0.01
  if (!old.width || !next.width || !undistorted || Math.abs(ratio(next) / ratio(old) - 1) < 0.01) return
  const k = Math.min(i.w / next.width, i.h / next.height)
  return { w: next.width * k, h: next.height * k }
}

// Replacements get a new media ID. Previous versions, copies and undo states
// keep their original bytes even after a new mix or image has been published.
// A live link may also refresh a locked layer, as long as no timing changes: the
// lock is there to stop accidents, and this is the same picture, only newer.
export function replaceMedia(d: Doc, old: Source, next: Source, fit = false, only?: string[], live = false) {
  const exists = d.sources.some((q) => q.id === next.id)
  if (old.id === next.id || (exists && !d.sources.includes(next))) throw Error('Choose a different file.')
  if (!d.sources.some((x) => x.id === old.id)) throw Error('This source changed. Select it again.')
  if (old.mime.split('/')[0] !== next.mime.split('/')[0])
    throw Error('Choose a replacement with the same media type.')
  const filter = only && new Set(only)
  if (!filter && allItems(d.items).some((i) => i.develop?.negative === old.id))
    throw Error(
      'This is an editable image master. Replace its developed print or choose a single layer instead.',
    )
  let count = 0
  // Contents keep their box, so a smart object changes picture but not size.
  const swap = (rows: Item[]): Item[] => {
    if (!rows.some((i) => mediaOf(i).includes(old.id))) return rows
    return rows.map((i) => ({
      ...i,
      ...(i.source === old.id ? { source: next.id, develop: undefined } : {}),
      ...(i.maskSource === old.id ? { maskSource: next.id, cutout: undefined } : {}),
      ...(i.smart ? { smart: { ...i.smart, items: swap(i.smart.items) } } : {}),
    }))
  }
  const items = d.items.map((i) => {
    if (filter && !filter.has(i.id)) return i
    if (i.smart) {
      const items = swap(i.smart.items)
      if (items !== i.smart.items) {
        count++
        i = {
          ...i,
          // Copies that keep the old file no longer share these contents.
        smart: { ...i.smart, items, ...(filter ? { id: nano() } : {}) },
        }
      }
    }
    if (i.source !== old.id && i.maskSource !== old.id) return i
    if (
      !(live && Math.abs(next.duration - old.duration) < 0.001) &&
      (i.locked || d.lanes.some((l) => l.id === i.lane && l.locked))
    )
      throw Error('Unlock the affected layers or tracks before replacing this source.')
    count++
    const updated: Item = { ...i }
    if (i.maskSource === old.id) {
      updated.maskSource = next.id
      updated.cutout = undefined
    }
    if (i.source === old.id) {
      if (i.type === 'audio' && next.hasAudio === false)
        throw Error('The replacement needs audio for the detached clip.')
      updated.source = next.id
      updated.develop = undefined
      if (i.name === old.name) updated.name = next.name
      if (live) Object.assign(updated, keepShape(i, old, next))
      if (next.duration && d.kind === 'board') {
        const start = Math.min(i.offset, Math.max(0, next.duration - 0.01))
        const full = i.offset === 0 && Math.abs(i.duration - old.duration) < 0.001
        updated.offset = start
        updated.duration = full ? next.duration : Math.min(next.duration - start, i.duration)
        if (i.poster !== undefined) updated.poster = Math.min(i.poster, Math.max(0, next.duration - 0.001))
      }
      if (next.duration && d.kind === 'video') {
        const available = timeOf(i, next.duration) - i.start
        if (available < 0.001)
          throw Error('Part of the edit starts beyond the new media. Trim it in the timeline first.')
        const full = i.offset === 0 && Math.abs(sourceEnd(i) - old.duration) <= 0.001
        if (available + 0.001 < i.duration && !fit)
          throw Error('This version is shorter. Enable “Fit clip ends” or trim the edit before updating.')
        if (fit && (available < i.duration || full)) {
          updated.duration = Math.min(86400 - i.start, available)
          if (updated.duration < 0.001) throw Error('Shorten the timeline before updating.')
          if (updated.duration < i.duration) {
            const cut = trim(i, i.start, i.start + updated.duration, d.fps, next)
            if (cut.start !== i.start || cut.duration > available + 1e-6)
              throw Error('The replacement leaves less than a frame. Trim the edit before updating.')
            Object.assign(updated, {
              windows: cut.windows,
              keys: cut.keys,
              fadeIn: cut.fadeIn,
              fadeOut: cut.fadeOut,
              audioIn: cut.audioIn,
              audioOut: cut.audioOut,
            })
          }
        }
      }
    }
    return updated
  })
  if (filter && !count) throw Error('Your selection changed. Select the layer or clip again.')
  const keep =
    !!filter &&
    items.some((i) => mediaOf(i).includes(old.id))
  const sources = keep ? d.sources : d.sources.filter((q) => q.id !== old.id)
  if (sources.length >= 500 && !exists) throw Error('Remove an unused file before adding more media.')
  if (exists) return { ...d, items, sources }
  if (!keep) return { ...d, items, sources: d.sources.map((q) => (q.id === old.id ? next : q)) }
  return { ...d, items, sources: [...sources, next] }
}
