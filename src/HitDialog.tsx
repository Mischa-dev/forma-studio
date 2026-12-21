import { loopCore } from './regionLoops'
import { useRef, useState, useMemo, useLayoutEffect } from 'react'
import { Play, Square } from 'lucide-react'
import { Modal } from './suite/widgets'
import { audition } from './midiPreview'
import { useRhythm } from './useRhythm'
import { drumHits, sourceClock, stillCurrent } from './drumHits'
import { editSizeError } from './songLimits'
import { drums, home } from './rhythm'
import { css, type S } from './ui'
import type { Clip } from './model'
import './octave.css'

export default function HitDialog({ s }: S) {
  const [clip] = useState(s.clip && loopCore(s.clip))
  return (
    <Modal
      title="Hits to MIDI"
      subtitle="Audio  /  New drum track"
      cls="oct-modal"
      width={462}
      close={() => s.show('')}
    >
      {clip?.audio ? <Hits s={s} clip={clip} /> : <p>Select an audio region first.</p>}
    </Modal>
  )
}
function Hits({ s, clip }: S & { clip: Clip }) {
  const [base] = useState(() => ({ p: s.project, id: s.track.id }))
  const { info, error } = useRhythm(clip, sourceClock(base.p, clip).seconds(clip.duration))
  const [pitch, pad] = useState(39),
    [gate, filter] = useState(20)
  const [message, tell] = useState(''),
    [playing, play] = useState(false)
  const cancel = useRef<(() => void) | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const draft = useMemo(() => {
    if (!info) return
    return drumHits(base.p, clip, info, pitch, gate)
  }, [base, clip, info, pitch, gate])
  const count = draft?.pattern.notes.length || 0
  const stale = 'The source or tempo changed. Reopen Hits to MIDI.'
  const warning =
    error ||
    (!stillCurrent(s.project, base.p, base.id, clip)
      ? stale
      : info?.short && clip.reverse
        ? 'Trim the reversed clip to its audio first.'
        : info?.clipped
          ? 'More than 512 hits. Split the clip into shorter regions.'
          : s.recording
            ? 'Finish recording first.'
            : !info
              ? 'Listening for hits…'
              : !draft?.hits.length
                ? 'No clear hits. Try a recording of distinct taps.'
                : !count
                  ? 'Lower the threshold to include softer hits.'
                  : '')
  const full = draft && editSizeError(s.project.tracks, [...s.project.tracks, draft.track])
  function stop() {
    cancel.current?.()
    cancel.current = null
    play(false)
    if (cursor.current) cursor.current.style.left = '0%'
  }
  useLayoutEffect(() => () => cancel.current?.(), [])
  useLayoutEffect(() => {
    stop()
    tell('')
  }, [draft, warning])
  useLayoutEffect(() => {
    if (s.playing) stop()
  }, [s.playing])
  function listen() {
    if (playing) return stop()
    if (!draft || warning) return
    if (s.playing) {
      s.stop(false, false)
    }
    play(true)
    tell('')
    try {
      const { track, pattern } = draft
      cancel.current = audition(
        base.p,
        track,
        pattern,
        pattern.notes,
        0,
        (beat) => {
          if (cursor.current) cursor.current.style.left = (100 * beat) / pattern.duration + '%'
        },
        (e) => {
          stop()
          if (e) tell('Could not play the preview. Check the audio output.')
        },
      )
    } catch {
      stop()
      tell('Could not play the preview. Check the audio output.')
    }
  }
  function add() {
    if (!draft || warning || full) return
    const p = s.current.current
    if (!stillCurrent(p, base.p, base.id, clip)) return tell(stale)
    const { track, pattern } = draft
    if (!s.patch({ tracks: [...p.tracks, track] }))
      return tell('Unable to add the drum track. Check the song limits.')
    s.choose(track, pattern)
    s.setArm('')
    s.openPanel('Piano Roll')
    s.scrollTrack(track.id)
    s.show('')
    s.tell('Added ' + pattern.name + '. Undo removes only the new track.')
  }
  return (
    <>
      <div className="oct-preview" style={css({ '--color': '#ADB2C2' })}>
        <div className="oct-legend">
          <span>{draft?.hits.length ?? 0} detected</span>
          <span>{count} kept</span>
        </div>
        <div className="oct-graph">
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            role="img"
            aria-label="Detected hit levels across the region"
          >
            {draft?.hits.map(({ start, level }) => {
              const x = 9 + (982 * start) / clip.duration
              return (
                <line
                  key={start}
                  x1={x}
                  x2={x}
                  y1={96}
                  y2={96 - 90 * level}
                  stroke={level * 100 >= gate ? 'var(--lime)' : 'var(--color)'}
                  strokeWidth={7}
                />
              )
            })}
            <line
              x1="0"
              x2="1000"
              y1={96 - 0.9 * gate}
              y2={96 - 0.9 * gate}
              stroke="var(--lighter)"
              strokeDasharray="8 8"
            />
          </svg>
          <div ref={cursor} hidden={!playing} />
        </div>
        <button
          type="button"
          className="s-secondary"
          disabled={!!warning}
          onClick={listen}
          aria-pressed={playing}
        >
          {playing ? <Square size={13} /> : <Play size={13} />}
          {playing ? 'Stop preview' : 'Audition drums'}
        </button>
      </div>
      <div className="oct-fields s-form">
        <label>
          Drum pad
          <select value={pitch} onChange={(e) => pad(+e.target.value)}>
            {home.map((n) => (
              <option key={n} value={n}>
                {drums[n]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Threshold
          <div className="oct-level">
            <input
              aria-label="Threshold"
              type="range"
              min={0}
              max={100}
              value={gate}
              onChange={(e) => filter(+e.target.value)}
            />
            <output>{gate}%</output>
          </div>
        </label>
      </div>
      <div className="oct-note" role="status">
        {warning ||
          full ||
          message ||
          'Add one note per hit on the chosen pad. Softer taps play more quietly. Timing comes from the source audio, before effects. Your recording stays intact.'}
      </div>
      <div className="oct-actions">
        <button type="button" className="s-secondary" onClick={() => s.show('')}>
          Cancel
        </button>
        <button type="button" className="s-action" onClick={add} disabled={!!warning || !!full}>
          Add drum track
        </button>
      </div>
    </>
  )
}
