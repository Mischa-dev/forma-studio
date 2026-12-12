import { useState, useMemo } from 'react'
import { ChevronLeft, Download } from 'lucide-react'
import { stemChoices, type StemMode, type StemOptions } from './stemPlan'
import { loopProject } from './range'
import type { S } from './ui'
import './stem-options.css'
const modes: Record<StemMode, [string, string]> = {
  tracks: [
    'Processed tracks',
    'One file per track, including track EQ, inserts, sidechain, level and pan. Excludes sends and groups. Ignores track mute and solo.',
  ],
  sources: [
    'Dry sources',
    'Instruments and audio edits before the mixer, with no channel effects, fader or automation. Ignores track mute and solo.',
  ],
  groups: [
    'Mix groups + returns',
    'Each group, ungrouped track and effects return gets its own file. Follows mixer mute and solo.',
  ],
}
export default function PrintStems({ s, bits, rate, fixed, back }: S & StemOptions & { back: () => void }) {
  const [mode, set] = useState<StemMode>('tracks')
  const [omit, exclude] = useState<string[]>([])
  const rows = useMemo(
    () => stemChoices(fixed ? loopProject(s.project) : s.project, mode),
    [s.project, mode, fixed],
  )
  const include = rows.map((r) => r.tap).filter((t) => !omit.includes(t))
  return (
    <>
      <div className="stem-head">
        <button type="button" onClick={back}>
          <ChevronLeft size={14} /> Format
        </button>
        <small>
          {fixed ? 'Loop' : 'Song + tails'} · {rate! / 1000} kHz · {bits}-bit{bits === 32 ? ' float' : ''}
        </small>
      </div>
      <label>
        Stem type
        <select
          value={mode}
          onChange={(e) => {
            set(e.target.value as StemMode)
            exclude([])
          }}
        >
          {Object.entries(modes).map(([key, m]) => (
            <option key={key} value={key}>
              {m[0]}
            </option>
          ))}
        </select>
      </label>
      <p>{modes[mode][1]}</p>
      <div className="stem-list">
        <div className="stem-head">
          <b>
            {include.length} of {rows.length} channels
          </b>
          <button type="button" onClick={() => exclude(include.length === rows.length ? include : [])}>
            {include.length === rows.length ? 'Clear all' : 'Select all'}
          </button>
        </div>
        {rows.map((r) => (
          <label key={r.tap} className="stem-row">
            <input
              type="checkbox"
              checked={include.includes(r.tap)}
              onChange={(e) =>
                exclude(e.target.checked ? omit.filter((id) => id !== r.tap) : [...omit, r.tap])
              }
            />
            <i style={{ background: r.color }} />
            <span>{r.name}</span>
            <small>{r.kind}</small>
          </label>
        ))}
        {!rows.length && <p>There are no channels to print. Check the range and mixer mutes.</p>}
      </div>
      <p>
        All files start together, before master effects and loudness normalization. Choose 32-bit float to
        preserve peaks above 0 dB.
      </p>
      <button
        type="button"
        className="primary"
        disabled={!include.length}
        onClick={() => s.saveFile('stems', { bits, rate, fixed, mode, include })}
      >
        <Download size={16} /> Export {include.length} stems · ZIP
      </button>
    </>
  )
}
