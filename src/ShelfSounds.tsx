import { useEffect, useMemo, useRef, useState } from 'react'
import { factory } from './orbit/presets'
import { localPatches } from './orbit/Library'
import {
  type Entry,
  hush,
  listen,
  loopEntries,
  presetEntries,
  instrumentEntries,
  searchEntries,
  sampleEntry,
  buildTrack,
} from './browse'
import { getSounds } from './soundSources'
import { errorText } from './suite/model'
import type { Studio } from './studio'
import { meter } from './conductor'
import './suite/creative.css'

export default function ShelfSounds({ s, query, close }: { s: Studio; query: string; close: () => void }) {
  const [bank, load] = useState<Entry[]>([]),
    [id, choose] = useState(''),
    [page, turn] = useState(0)
  const [busy, wait] = useState(false),
    [error, warn] = useState(''),
    [playing, play] = useState('')
  const current = useRef(0)
  const session = useRef(0)
  useEffect(() => {
    let alive = true
    getSounds()
      .then((rows) => {
        if (alive) load(rows.map(sampleEntry))
      })
      .catch((e) => {
        if (alive) warn(errorText(e))
      })
    return () => {
      alive = false
      session.current++
      current.current++
      hush()
    }
  }, [])
  const native = useMemo(
    () => [
      ...localPatches().map((q, i): Entry => ({
        name: q.orbit.name,
        category: 'Patch',
        kind: 'Instruments',
        id: 'mine-' + i,
        pack: 'My Orbit patches',
        tags: ['local', 'synth'],
        voice: q,
      })),
      ...factory.map(({ preset: q, tags, category }, i): Entry => ({
        name: q.orbit.name,
        category,
        kind: 'Instruments',
        id: 'orbit-' + i,
        pack: 'Orbit',
        tags: [...tags, 'synth', 'patch'],
        voice: q,
      })),
      ...loopEntries,
      ...presetEntries,
      ...instrumentEntries,
      ...bank,
    ],
    [bank],
  )
  const entries = useMemo(() => searchEntries(native, query), [native, query])
  const at = Math.min(page, Math.max(0, Math.ceil(entries.length / 16) - 1))
  const shown = entries.slice(at * 16, at * 16 + 16)
  const active = shown.find((e) => e.id === id) || shown[0]
  function stop() {
    current.current++
    hush()
    play('')
  }
  useEffect(() => {
    turn(0)
    choose('')
    stop()
  }, [query])
  useEffect(() => stop(), [active?.id])
  async function audition(e: Entry) {
    if (playing) {
      stop()
      return
    }
    const token = ++current.current
    play(e.id)
    warn('')
    try {
      await listen(e, s.current.current, true, () => {
        if (token === current.current) play('')
      })
    } catch (err) {
      if (token === current.current) {
        stop()
        warn(errorText(err))
      }
    }
  }
  async function add(e: Entry) {
    if (busy) return
    stop()
    wait(true)
    warn('')
    const token = session.current
    try {
      if (s.recording || s.grid) throw Error('Finish recording and return to the arrangement first.')
      const project = s.current.current
      const track = await buildTrack(e, project, meter(project).floor(s.beat()), true)
      if (token !== session.current) return
      if (s.current.current !== project)
        throw Error('Your arrangement changed. Review and add the sound again.')
      s.adopt(track, e.kind === 'Instruments' ? 'Instrument' : track.clips[0]?.audio ? 'Audio' : 'Piano Roll')
      close()
    } catch (err) {
      if (token === session.current) warn(errorText(err))
    } finally {
      if (token === session.current) wait(false)
    }
  }
  return (
    <div className="cr-pane">
      <div className="s-strip">
        <small className="grow">{entries.length} sounds · adds a new track, never replaces a take</small>
        <button className="s-chip" disabled={!at || busy} onClick={() => turn(at - 1)}>
          Previous sounds
        </button>
        <button
          className="s-chip"
          disabled={(at + 1) * 16 >= entries.length || busy}
          onClick={() => turn(at + 1)}
        >
          Next sounds
        </button>
      </div>
      <div className="cr-list" style={{ maxHeight: 170 }}>
        {shown.map((e) => (
          <button
            key={e.id}
            type="button"
            disabled={busy}
            aria-pressed={active === e}
            onClick={() => choose(e.id)}
          >
            {e.name}
            <small>
              {e.pack} · {e.category}
              {e.bpm ? ' · ' + e.bpm + ' BPM' : ''}
            </small>
          </button>
        ))}
      </div>
      {active && (
        <>
          <div className="s-strip" style={{ flexWrap: 'wrap' }}>
            <b className="grow">{active.name}</b>
            <button type="button" className="s-chip" disabled={busy} onClick={() => audition(active)}>
              {playing ? 'Stop audition' : 'Audition sound'}
            </button>
            <button type="button" className="s-action" disabled={busy} onClick={() => add(active)}>
              Add new track
            </button>
          </div>
          {active.sample && (
            <small>
              {active.sample.credit} · {active.sample.license}
            </small>
          )}
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
