import { useState } from 'react'
import type { WorkProps } from '../suite/workbench'
import { timecode, errorText } from '../suite/model'
import { topSpeed } from './speed'
import { sourceTime, end, hasAudio, unlocked } from './timeline'
import { audioSegment } from './mix'
import { cutQuiet, levels, quietRanges, type Level } from './quiet'
import '../suite/creative.css'

export default function Silence({ w }: WorkProps) {
  const [d] = useState(w.d)
  const clips = d.items.filter((i) => unlocked(d, i) && hasAudio(d, i))
  const [id, choose] = useState(clips.find((i) => w.s.ids.includes(i.id))?.id || clips[0]?.id)
  const i = clips.find((i) => i.id === id)
  const [threshold, db] = useState(-42),
    [minimum, duration] = useState(0.45),
    [pad, padding] = useState(0.08)
  const [result, set] = useState<Level[]>(),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const [mode, scope] = useState<'Lift' | 'Extract'>('Extract')
  const [skip, omit] = useState<number[]>([])
  const gaps = result ? quietRanges(result, d.fps, threshold, minimum, pad) : []
  const keep = gaps.filter((_, j) => !skip.includes(j))
  async function scan() {
    if (!i) return
    wait(true)
    warn('')
    omit([])
    try {
      const src = d.sources.find((s) => s.id === i.source)!
      const rows: Level[] = []
      for (let from = i.start; from < end(i) - 1e-6;) {
        const to = Math.min(end(i), from + Math.min(60, 60 / topSpeed(i)))
        const audio = await audioSegment(w.media, src, sourceTime(i, from), sourceTime(i, to))
        if (!audio) throw Error('This clip has no decodable audio.')
        rows.push(...levels(audio.buffer, audio.origin, i, from, to))
        from = to
        await new Promise((r) => setTimeout(r, 0))
      }
      set(rows)
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  function apply() {
    if (!i || d !== w.d) return
    try {
      const doc = cutQuiet(d, i, keep, mode)
      w.s.edit(doc, 'Remove silence')
      w.close()
      w.tools?.locate?.({ time: keep[0].start })
    } catch (e) {
      warn(errorText(e))
    }
  }
  if (!clips.length) return <p>Import or unlock a clip with audio to scan for silence.</p>
  return (
    <div className="cr-pane">
      <small>Detect pauses in the original clip audio. Review the cuts before applying.</small>
      <select
        aria-label="Audio to analyze"
        disabled={busy}
        value={id}
        onChange={(e) => {
          choose(e.target.value)
          set(undefined)
          warn('')
        }}
      >
        {clips.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} · {timecode(c.start, d.fps)}
          </option>
        ))}
      </select>
      <div className="cr-fields">
        {(
          [
            ['Threshold', threshold, db, -75, -12, 1, ' dB'],
            ['Minimum', minimum, duration, 0.1, 3, 0.05, ' s'],
            ['Padding', pad, padding, 0, 0.5, 0.01, ' s'],
          ] as const
        ).map(([label, value, change, min, max, step, unit]) => (
          <label key={label}>
            {label} · {value}
            {unit}
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={value}
              onChange={(e) => {
                change(+e.target.value)
                omit([])
              }}
            />
          </label>
        ))}
      </div>
      <select aria-label="Cut mode" value={mode} onChange={(e) => scope(e.target.value as typeof mode)}>
        <option value="Extract">Close gaps · All unlocked tracks and markers</option>
        <option value="Lift">Leave gaps · This clip only</option>
      </select>
      {result ? (
        <>
          {gaps.length ? (
            <>
              <div className="s-strip">
                <span className="grow">
                  {keep.length} cuts · {keep.reduce((v, g) => v + g.end - g.start, 0).toFixed(2)} seconds
                </span>
                <button
                  type="button"
                  className="s-secondary"
                  onClick={() => omit(keep.length ? gaps.map((_, j) => j) : [])}
                >
                  {keep.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <div className="cr-scroll">
                {gaps.map((gap, j) => (
                  <label key={j}>
                    <input
                      type="checkbox"
                      checked={!skip.includes(j)}
                      onChange={(e) => omit(e.target.checked ? skip.filter((k) => k !== j) : [...skip, j])}
                    />
                    {timecode(gap.start, d.fps)} → {timecode(gap.end, d.fps)} ·{' '}
                    {(gap.end - gap.start).toFixed(2)} s
                  </label>
                ))}
              </div>
            </>
          ) : (
            <small>No pauses found between audible content and silence. Adjust the detection settings.</small>
          )}
          {keep.length > 250 && <small>Choose up to 250 cuts per pass.</small>}
          <button
            type="button"
            className="s-action"
            disabled={!keep.length || keep.length > 250 || d !== w.d}
            onClick={apply}
          >
            Apply selected cuts
          </button>
        </>
      ) : (
        <button type="button" className="s-action" disabled={busy || w.d !== d} onClick={scan}>
          {busy ? 'Analyzing…' : 'Analyze clip'}
        </button>
      )}
      {(d !== w.d || error) && (
        <div role="alert">{d !== w.d ? 'Project changed. Reopen Remove silence.' : error}</div>
      )}
    </div>
  )
}
