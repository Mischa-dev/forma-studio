import { useState, useMemo, useRef, useEffect } from 'react'
import { readable } from './look/look'
import { CornerDownLeft, Play, LoaderCircle } from 'lucide-react'
import { type S } from './ui'
import { type Project, clamp } from './model'
import { liveProject, barCount, type SetList } from './scenes'
import { meter, timing } from './conductor'
import { Modal, Help, Num } from './suite/widgets'
import { round, errorText } from './suite/model'
import { engine } from './audio'
import { loopProject } from './range'
import './suite/workspace.css'
import './sceneTools.css'

function Preview({ p, list, from, to }: { p: Project; list: SetList; from: number; to: number }) {
  const [src, set] = useState(''),
    [busy, wait] = useState(false),
    [warning, warn] = useState('')
  const current = useRef<AbortController>(undefined)
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    return () => {
      if (src) {
        el?.pause()
        URL.revokeObjectURL(src)
      }
    }
  }, [src])
  useEffect(() => {
    set('')
    wait(false)
    warn('')
    return () => current.current?.abort()
  }, [p, list, from, to])
  async function listen() {
    if (busy) {
      current.current?.abort()
      wait(false)
      return
    }
    const c = (current.current = new AbortController())
    wait(true)
    warn('')
    try {
      const project = loopProject({ ...liveProject(p, list), loopStart: from, loopEnd: to })
      const wav = await engine.render(project, { signal: c.signal, fixed: true, bits: 16, rate: 44100 })
      c.signal.throwIfAborted()
      set(URL.createObjectURL(wav))
    } catch (e) {
      if (!c.signal.aborted) warn(errorText(e))
    } finally {
      if (!c.signal.aborted) wait(false)
    }
  }
  return (
    <div className="set-listen">
      {src ? (
        <audio ref={ref} aria-label="Take preview" controls autoPlay loop src={src} />
      ) : (
        <button className="s-secondary" onClick={() => void listen()}>
          {busy ? (
            <>
              <LoaderCircle size={14} /> Cancel preview
            </>
          ) : (
            <>
              <Play size={14} /> Listen to take
            </>
          )}
        </button>
      )}
      {warning && <span role="alert">{warning}</span>}
    </div>
  )
}
export default function KeepSet({ s, close }: S & { close: () => void }) {
  const p = s.project,
    grid = meter(p),
    map = timing(p)
  const end = clamp(Math.ceil(grid.barsAt(s.played)), 1, barCount)
  const [a, start] = useState(1),
    [b, stop] = useState(end),
    [mark, markers] = useState(true),
    [tempo, conduct] = useState(true)
  const [error, warn] = useState('')
  const from = grid.start(a - 1),
    to = grid.start(b)
  const rows = useMemo(
    () => liveProject(p, s.setList).tracks.filter((t) => t.clips.some((c) => c.start < grid.start(end))),
    [p, s.setList, grid, end],
  )
  const events = s.setList.filter((e) => e.at < grid.start(end))
  const length = grid.start(end),
    labels = Math.max(1, 2 ** Math.ceil(Math.log2(end / 10)))
  const span = map.span(from, to)
  return (
    <Modal
      title="Keep take"
      subtitle="FORMA / LIVE GRID"
      cls="set-modal take-modal"
      width={700}
      close={close}
    >
      <div className="s-strip take-info">
        <b>
          {b - a + 1} {b === a ? 'bar' : 'bars'} · {round(span, 2)} s
        </b>
        <div className="grow" />
        {events.length} {events.length === 1 ? 'launch' : 'launches'} · {rows.length} tracks
      </div>
      <div className="set-arrangement">
        <div className="take-bars">
          {Array.from({ length: end }, (_, i) => (
            <button
              key={i}
              aria-label={'From bar ' + (i + 1)}
              style={{ width: ((grid.start(i + 1) - grid.start(i)) / length) * 100 + '%' }}
              aria-pressed={i >= a - 1 && i < b}
              onClick={() => {
                start(i + 1)
                stop(Math.max(i + 1, b))
              }}
            >
              {i % labels === 0 ? i + 1 : ''}
            </button>
          ))}
        </div>
        {rows.map((t) => (
          <div key={t.id} style={{ color: readable(t.color) }}>
            {t.clips.map((c) =>
              c.start < length ? (
                <i
                  key={c.id}
                  title={t.name + ' · ' + c.name}
                  style={{
                    left: (c.start / length) * 100 + '%',
                    width: (Math.min(c.duration, length - c.start) / length) * 100 + '%',
                  }}
                />
              ) : null,
            )}
          </div>
        ))}
        <div
          className="take-window"
          style={{ left: (from / length) * 100 + '%', width: ((to - from) / length) * 100 + '%' }}
        />
      </div>
      <div className="set-follow">
        <Num label="First bar" min={1} max={b} value={a} set={(n) => start(Math.round(n))} />
        <Num label="Last bar" min={a} max={end} value={b} set={(n) => stop(Math.round(n))} />
      </div>
      <div className="take-cues">
        {events.map((c) => {
          const labels = Object.entries(c.changes).map(([id, cell]) => {
            const t = p.tracks.find((t) => t.id === id)
            const clip = t?.clips.find((q) => q.id === cell.clip)
            return clip ? clip.name : 'Stop ' + (t?.name || 'track')
          })
          return (
            <button
              key={c.at}
              onClick={() => {
                const n = grid.bar(c.at) + 1
                start(n)
                stop(Math.max(n, b))
              }}
              className={c.at >= from && c.at < to ? '' : 'off'}
            >
              <small>{grid.position(c.at)}</small>
              <span style={{ color: c.title?.color }}>{c.title?.name || labels.join(', ')}</span>
              <small>{c.auto ? 'Follow' : c.title ? 'Scene' : 'Cell'}</small>
            </button>
          )
        })}
      </div>
      <div className="take-options">
        <label>
          <input type="checkbox" checked={mark} onChange={(e) => markers(e.target.checked)} /> Scene markers
        </label>
        {(!!p.meters?.length || !!p.tempos?.length) && (
          <label>
            <input type="checkbox" checked={tempo} onChange={(e) => conduct(e.target.checked)} /> Copy tempo &
            meter
          </label>
        )}
      </div>
      <Help>
        The last bar is rounded up. Your local launches become new editable regions after the last part of the
        song. The current mix and region edits are used.
      </Help>
      {error && <span role="alert">{error}</span>}
      <div className="set-actions">
        <Preview p={p} list={s.setList} from={from} to={to} />
        <button
          className="s-action"
          onClick={() => {
            try {
              s.keepSet({ from, to, markers: mark, conductor: tempo })
            } catch (e) {
              warn(errorText(e))
            }
          }}
        >
          <CornerDownLeft size={15} />
          Add to arrangement
        </button>
      </div>
    </Modal>
  )
}
