import { demo } from '../demo/flag'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Eye, MessageSquareQuote, Plus, ScanSearch, X } from 'lucide-react'
import { type Source, errorText, timecode } from '../suite/model'
import type { Moment } from '../search/footage'
import { Help, IconButton } from '../suite/widgets'
import { FootageSearch, type Kinds } from './footageSearch'
import type { Desk } from './Desk'
import './footage.css'

function Still({ blob, name }: { blob?: Blob; name: string }) {
  const [url, set] = useState('')
  useEffect(() => {
    if (!blob) return set('')
    const next = URL.createObjectURL(blob)
    set(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return (
    <span className="vf-still">{url ? <img src={url} alt="" draggable={false} /> : name.slice(0, 1)}</span>
  )
}
/** Moments inside the footage that match a search, below the files that match by name. */
export function FootagePanel({
  desk,
  query,
  open,
}: {
  desk: Desk
  query: string
  open: (s: Source, span: { a: number; b: number }) => void
}) {
  const { d } = desk
  const search = desk.footage
  const state = useSyncExternalStore(search.subscribe, search.snapshot)
  const [kinds, choose] = useState<Kinds>({ shown: true, said: true })
  const [size, weigh] = useState<number>(),
    [list, show] = useState<{ query: string; moments: Moment[] }>(),
    [error, warn] = useState(''),
    [asked, ask] = useState(false),
    [searching, seek] = useState(false)
  const sources = d.sources
  const missing = useMemo(() => search.missing(sources, kinds), [sources, kinds, state.serial])
  const useful = missing.length > 0 || search.ready(kinds)
  useEffect(() => void search.recall(sources), [sources])
  useEffect(() => {
    let live = true
    FootageSearch.download(kinds)
      .then((n) => live && weigh(n))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [kinds, state.progress === undefined])
  useEffect(() => {
    if (!query.trim() || !search.ready(kinds)) return show(undefined)
    let live = true
    seek(true)
    const wait = setTimeout(
      () =>
        search
          .find(query, sources, kinds)
          .then((moments) => {
            if (!live) return
            warn('')
            show({ query, moments })
          })
          .catch((e) => live && warn(errorText(e)))
          .finally(() => live && seek(false)),
      250,
    )
    return () => {
      live = false
      seek(false)
      clearTimeout(wait)
    }
  }, [query, sources, kinds, state.serial])
  // What it looks with comes from another site.
  if (!useful || demo) return null
  const { progress } = state
  if (!asked && !query.trim() && !progress && !state.error)
    return missing.length ? (
      <div className="vf-panel">
        <button className="s-chip" onClick={() => ask(true)}>
          <ScanSearch size={13} /> Search inside footage
        </button>
      </div>
    ) : null
  const span = (m: Moment, s: Source) => {
    // A little room before and after, so words and actions aren't cut off.
    const a = Math.max(0, m.from - 0.25),
      b = Math.min(s.duration, Math.max(m.to + 0.25, a + 1))
    return { a, b }
  }
  return (
    <section className="vf-panel" aria-label="Inside your footage">
      <div className="s-strip">
        <b className="grow">In your footage</b>
        <button
          className="s-chip"
          aria-pressed={kinds.shown}
          disabled={!!progress}
          onClick={() => choose((k) => (k.said ? { ...k, shown: !k.shown } : k))}
        >
          <Eye size={12} /> Shown
        </button>
        <button
          className="s-chip"
          aria-pressed={kinds.said}
          disabled={!!progress}
          onClick={() => choose((k) => (k.shown ? { ...k, said: !k.said } : k))}
        >
          <MessageSquareQuote size={12} /> Said
        </button>
      </div>
      {progress ? (
        <div className="vf-progress" role="status">
          <span>{progress.message}</span>
          <progress max={1} value={progress.n} aria-label="Looking through footage" />
          <IconButton icon={X} size={13} label="Stop looking" run={() => search.stop()} />
        </div>
      ) : (
        missing.length > 0 && (
          <>
            <button className="s-secondary" onClick={() => void search.study(sources, kinds)}>
              <ScanSearch size={14} />
              {search.ready(kinds) ? 'Look through ' + missing.length + ' more' : 'Look through footage'}
            </button>
            <Help>
              Then search for {kinds.shown ? 'things you can see' : ''}
              {kinds.shown && kinds.said ? ' or ' : ''}
              {kinds.said ? 'words people say' : ''}. This happens on your computer and your footage isn’t
              uploaded.
              {!!size && ' The first time, it downloads ' + size + ' MB.'}
            </Help>
          </>
        )
      )}
      {(error || state.error) && <p role="alert">{error || state.error}</p>}
      {search.ready(kinds) && !query.trim() && !progress && (
        <Help>Type above to find a moment, such as “sunset”, “dog running” or something that was said.</Help>
      )}
      {list && (
        <ul className="vf-list">
          {list.moments.map((m, k) => {
            const s = sources.find((q) => q.id === m.source)
            if (!s) return
            const time = s.duration ? timecode(m.from, d.fps, false) : 'Still'
            return (
              <li key={k}>
                <button
                  onClick={() => open(s, span(m, s))}
                  aria-label={'Preview ' + s.name + ' at ' + time}
                  title="Preview this moment"
                >
                  <Still blob={m.still} name={s.name} />
                  <span className="vf-text">
                    <span>{m.text ? '“' + m.text + '”' : s.name}</span>
                    <small>
                      {time}
                      {m.text ? ' · ' + s.name : ''}
                    </small>
                  </span>
                </button>
                <IconButton
                  icon={Plus}
                  size={13}
                  label={'Add moment at ' + time}
                  run={() => desk.place(s, desk.time, undefined, false, s.duration ? span(m, s) : undefined)}
                />
              </li>
            )
          })}
        </ul>
      )}
      {searching && !list && <Help>Searching…</Help>}
      {list && !list.moments.length && <Help>Nothing in your footage matches “{list.query}”.</Help>}
    </section>
  )
}
