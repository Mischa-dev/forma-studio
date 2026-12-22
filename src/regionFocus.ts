import type { KeyboardEvent } from 'react'
import { announce } from './look/announce'
import { meter } from './conductor'
import type { Clip, Project, Track } from './model'
import { keyOf } from './regions'
import type { Studio } from './studio'

const spoken = (p: Project, beat: number) => {
  const [bar, count] = meter(p).position(beat).split('.').map(Number)
  return 'bar ' + bar + (count > 1 ? ' beat ' + count : '')
}
/** Where a clip sits, in words. */
export const placeOf = (p: Project, c: Clip) =>
  'From ' + spoken(p, c.start) + ' to ' + spoken(p, c.start + c.duration)
/** Say where a clip is after a key moved it or changed its length. */
export const sayPlace = (p: Project, rows: { track: string; clip: string }[]) => {
  const first = rows[0]
  const clip = p.tracks.find((t) => t.id === first?.track)?.clips.find((c) => c.id === first.clip)
  if (clip) announce((rows.length > 1 ? rows.length + ' clips. ' : '') + placeOf(p, clip))
}

/** Move the keyboard to a clip, scrolling the song there when that part isn't drawn yet. */
export function focusRegion(t: Track, c: Clip) {
  const box = document.querySelector<HTMLElement>('.arrange-scroll')
  const find = () => document.querySelector<HTMLElement>('[data-region="' + CSS.escape(keyOf(t.id, c.id)) + '"]')
  const lane = document.querySelector<HTMLElement>('[data-lane="' + CSS.escape(t.id) + '"]')
  const total = Number(lane?.dataset.beats)
  if (!find() && lane && box && total) {
    lane.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    box.scrollLeft = Math.max(0, (c.start / total) * lane.offsetWidth - 40)
  }
  let left = 20
  const go = () => {
    const el = find()
    if (el) el.focus()
    else if (left--) requestAnimationFrame(go)
  }
  go()
}

/** Arrows go from clip to clip, along a track and between tracks. */
export function regionKeys(e: KeyboardEvent, s: Studio, t: Track, c: Clip) {
  if (e.altKey || e.ctrlKey || e.metaKey || s.recording) return
  const rows = [...t.clips].sort((a, b) => a.start - b.start)
  const at = rows.findIndex((x) => x.id === c.id)
  let track: Track | undefined = t,
    next: Clip | undefined
  if (e.key === 'ArrowLeft') next = rows[at - 1]
  else if (e.key === 'ArrowRight') next = rows[at + 1]
  else if (e.key === 'Home') next = rows[0]
  else if (e.key === 'End') next = rows.at(-1)
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    // Tracks inside a closed folder have no lane to go to.
    const lanes = Array.from(document.querySelectorAll<HTMLElement>('[data-lane]'), (el) => el.dataset.lane)
    const step = e.key === 'ArrowUp' ? -1 : 1
    for (let i = lanes.indexOf(t.id) + step; i >= 0 && i < lanes.length && !next; i += step) {
      track = s.project.tracks.find((x) => x.id === lanes[i])
      const gap = (x: Clip) => Math.max(x.start - c.start, c.start - x.start - x.duration + 0.001, 0)
      next = track?.clips.reduce<Clip | undefined>((a, b) => (!a || gap(b) < gap(a) ? b : a), undefined)
    }
  } else return
  e.preventDefault()
  if (!next || !track || next.id === c.id) return
  if (e.shiftKey) {
    if (!s.selectedKeys.has(keyOf(track.id, next.id))) s.toggleRegion(track, next)
  } else s.choose(track, next)
  focusRegion(track, next)
}
