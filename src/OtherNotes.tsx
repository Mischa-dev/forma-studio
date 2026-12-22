import { memo, useMemo, useState } from 'react'
import { ChevronDown, Ghost } from 'lucide-react'
import type { Clip, Project, Track } from './model'
import { unroll } from './regionLoops'
import { lastBeat } from './regions'
import { folderView } from './folders'
import { Menu, type S } from './ui'
import type { Drawn } from './visible'

/** Whose notes to show behind the ones being edited. */
export type Others = { show: 'off' | 'all' | 'folder' | 'picked'; ids: string[] }
const store = 'forma:music:other-notes'
export function useOthers(): [Others, (next: Others) => void] {
  const [others, set] = useState<Others>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(store) || '')
      if (['off', 'all', 'folder', 'picked'].includes(v.show) && Array.isArray(v.ids)) return v
    } catch {}
    return { show: 'off', ids: [] }
  })
  return [
    others,
    (next) => {
      set(next)
      try {
        localStorage.setItem(store, JSON.stringify(next))
      } catch {}
    },
  ]
}
/** Drum hits only line up with other drum hits: their rows are sounds, not pitches. */
const comparable = (a: Track, b: Track) =>
  a.id !== b.id && b.instrument !== 'audio' && (a.instrument === 'drums') === (b.instrument === 'drums')
export const otherTracks = (p: Project, t: Track, { show, ids }: Others) =>
  p.tracks.filter(
    (x) =>
      comparable(t, x) &&
      (show === 'all' ||
        (show === 'folder' ? !!t.folder && x.folder === t.folder : show === 'picked' && ids.includes(x.id))),
  )

export function OthersMenu({ s, others, set }: S & { others: Others; set: (next: Others) => void }) {
  const { project: p, track } = s
  const rows = p.tracks.filter((t) => comparable(track, t))
  const on = new Set(otherTracks(p, track, others).map((t) => t.id))
  const folder = p.folders?.find((f) => f.id === track.folder)
  const pick = (id: string) => {
    const ids = [...on]
    const next = on.has(id) ? ids.filter((x) => x !== id) : [...ids, id]
    set({ show: next.length ? 'picked' : 'off', ids: next })
  }
  return (
    <Menu
      cls={'pr-others' + (on.size ? ' enabled' : '')}
      label="Show other tracks"
      button={
        <>
          <Ghost size={14} />
          {on.size || ''}
          <ChevronDown size={12} />
        </>
      }
    >
      <label>Faint notes from</label>
      <button className={others.show === 'off' ? 'picked' : ''} onClick={() => set({ show: 'off', ids: [] })}>
        No other tracks
      </button>
      <button
        className={others.show === 'all' ? 'picked' : ''}
        disabled={!rows.length}
        onClick={() => set({ show: 'all', ids: [] })}
      >
        All {track.instrument === 'drums' ? 'drum ' : ''}tracks
      </button>
      {folder && (
        <button
          className={others.show === 'folder' ? 'picked' : ''}
          onClick={() => set({ show: 'folder', ids: [] })}
        >
          {folderView(p, folder).name}
        </button>
      )}
      {rows.length > 0 && <hr />}
      {rows.map((t) => (
        <button
          key={t.id}
          role="menuitemcheckbox"
          aria-checked={on.has(t.id)}
          // The menu stays open to pick several.
          onClick={(e) => {
            e.stopPropagation()
            pick(t.id)
          }}
        >
          <span className="pr-other-dot" style={{ background: t.color, opacity: on.has(t.id) ? 1 : 0.25 }} />
          {t.name}
        </button>
      ))}
    </Menu>
  )
}

type Lane = { t: Track; clip: Clip; bpm: number; drawn: Drawn; row: number }
const OtherTrack = memo(({ t, clip, bpm, drawn, row }: Lane) => {
  const from = clip.start + drawn.from * clip.duration,
    to = clip.start + drawn.to * clip.duration
  const px = drawn.width / clip.duration
  const d = useMemo(() => {
    let d = ''
    for (const c of t.clips) {
      if (c.audio || c.muted || c.start > to || lastBeat(c) < from) continue
      for (const part of unroll(c, bpm)) {
        const end = lastBeat(part)
        if (part.start > to || end < from) continue
        for (const n of part.notes) {
          const line = 127 - n.pitch
          if (line < drawn.first || line >= drawn.last || n.start >= part.duration) continue
          const a = Math.max(from, part.start + n.start),
            b = Math.min(to, end, part.start + n.start + n.duration)
          if (b <= a) continue
          const x = (a - from) * px,
            w = Math.max(3, (b - a) * px - 1)
          d +=
            'M' +
            x.toFixed(1) +
            ' ' +
            (line - drawn.first) * row +
            'h' +
            w.toFixed(1) +
            'v' +
            (row - 1) +
            'h-' +
            w.toFixed(1) +
            'z'
        }
      }
    }
    return d
  }, [t.clips, bpm, from, to, px, drawn.first, drawn.last, row])
  return d ? <path d={d} fill={t.color} data-other={t.id} /> : null
})
/** The same bars on other tracks. They can be seen through and clicked through. */
export function OtherNotes({
  s,
  others,
  clip,
  drawn,
  row,
}: S & { others: Others; clip: Clip; drawn: Drawn; row: number }) {
  if (others.show === 'off' || !drawn.width) return null
  const tracks = otherTracks(s.project, s.track, others)
  if (!tracks.length) return null
  return (
    <svg
      className="pr-other-notes"
      aria-hidden
      style={{
        left: drawn.from * 100 + '%',
        top: drawn.first * row,
        width: (drawn.to - drawn.from) * drawn.width,
        height: Math.max(0, Math.min(128, drawn.last) - drawn.first) * row,
      }}
    >
      {tracks.map((t) => (
        <OtherTrack key={t.id} t={t} clip={clip} bpm={s.project.bpm} drawn={drawn} row={row} />
      ))}
    </svg>
  )
}
