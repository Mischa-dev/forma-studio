import { useMemo, useState } from 'react'
import { Modal } from './suite/widgets'
import type { Clip, Note } from './model'
import { samePhrase } from './octave'
import { PhrasePreview } from './PhrasePreview'
import { velocityDraft, type Shape } from './velocity'
import type { S } from './ui'

type Props = S & { clip: Clip; selected: Note[]; close: () => void }

// One pair of bars per visible attack. For a very dense phrase or a
// chord, draw its peaks instead of thousands of overlapping SVG elements.
function bars(notes: Note[], first: number, end: number, x: number) {
  const bins = new Float32Array(50)
  for (const n of notes) {
    const i = Math.round((49 * (n.start - first)) / Math.max(0.01, end - first))
    bins[i] = Math.max(bins[i], n.velocity)
  }
  let path = ''
  bins.forEach((v, i) => {
    if (v) path += 'M' + (x + i * 20) + ' 98v-' + Math.max(2, v * 95).toFixed(1)
  })
  return path
}

const shapes = ['Build', 'Fade', 'Swell'] as const
export default function VelocityDialog({ s, clip, selected, close }: Props) {
  const [base] = useState(() => ({
    clip,
    track: s.track.id,
    ids: selected.length ? new Set(selected.map((n) => n.id)) : undefined,
  }))
  const [shape, setShape] = useState<Shape>('Build')
  const [soft, setSoft] = useState(50)
  const [message, report] = useState('')
  const { before, after, first, end, enough, changes } = useMemo(
    () => velocityDraft(base.clip, base.ids, shape, soft),
    [base, shape, soft],
  )
  const changed = s.track.id !== base.track || !samePhrase(clip, base.clip)
  const unavailable = changed || s.recording || !!s.busy
  const stale = 'The phrase changed. Reopen Shape to use the latest notes.'
  function apply() {
    const track = s.current.current.tracks.find((t) => t.id === base.track)
    const live = track?.clips.find((c) => c.id === base.clip.id)
    if (!track || !live || live.audio || !samePhrase(live, base.clip)) return report(stale)
    if (unavailable || !changes.size) return
    const notes = live.notes.map((n) => (changes.has(n.id) ? { ...n, velocity: changes.get(n.id)! } : n))
    if (!s.modClip(track, live, { notes })) return
    close()
    s.tell(
      'Shaped ' +
        changes.size +
        (changes.size === 1 ? ' note.' : ' notes.') +
        ' Undo restores the original velocities.',
    )
  }
  return (
    <Modal
      title="Shape velocities"
      subtitle={base.ids ? 'PIANO ROLL  /  SELECTION' : 'PIANO ROLL  /  WHOLE CLIP'}
      width={428}
      cls="oct-modal"
      close={close}
    >
      <PhrasePreview
        s={s}
        clip={base.clip}
        before={before}
        after={changes.size ? after : unmodified}
        first={first}
        end={end}
        unavailable={unavailable}
        comparison="Shaped"
        report={report}
        legend={['Played · ' + before.length, changes.size + ' changed']}
      >
        <svg
          viewBox="0 0 1000 100"
          role="img"
          aria-label="Original and proposed attack velocities"
          preserveAspectRatio="none"
        >
          <path d={bars(before, first, end, 5)} stroke="var(--color)" strokeWidth="8" />
          <path d={bars(after, first, end, 15)} stroke="var(--lime)" strokeWidth="8" />
        </svg>
      </PhrasePreview>
      <div className="pr-shapes" role="group" aria-label="Velocity contour">
        {shapes.map((name, i) => (
          <button
            type="button"
            className="s-secondary"
            key={name}
            aria-pressed={shape === name}
            onClick={() => {
              setShape(name)
              report('')
            }}
          >
            <svg width="18" height="12" viewBox="0 0 18 12" fill="none" aria-hidden="true">
              <path
                stroke="currentColor"
                strokeWidth="1.7"
                d={['M1 10L17 2', 'M1 2L17 10', 'M1 10L9 2L17 10'][i]}
              />
            </svg>
            {name}
          </button>
        ))}
      </div>
      <label className="oct-level">
        Softest level
        <input
          type="range"
          aria-label="Softest level"
          aria-valuetext={soft + '% of played velocity'}
          min={10}
          max={95}
          step={5}
          value={soft}
          onChange={(e) => {
            setSoft(Number(e.target.value))
            report('')
          }}
        />
        <output>{soft}%</output>
      </label>
      <div className="oct-note" role="status">
        {changed
          ? stale
          : message ||
            (!enough
              ? 'Select audible notes at ' +
                (shape === 'Swell' ? 'three' : 'two') +
                ' different times, or clear the selection to shape the whole clip.'
              : !changes.size
                ? 'These notes are already at minimum velocity.'
                : (shape === 'Build'
                    ? 'Starts softer and builds to your last hit.'
                    : shape === 'Fade'
                      ? 'Fades from your first hit to a softer ending.'
                      : 'Softens both ends and peaks in the middle.') +
                  ' Timing stays put. Preview is private.')}
      </div>
      <div className="oct-actions">
        <button type="button" className="s-secondary" onClick={close}>
          Cancel
        </button>
        <button type="button" className="s-action" disabled={unavailable || !changes.size} onClick={apply}>
          Apply shape
        </button>
      </div>
    </Modal>
  )
}
const unmodified: Note[] = []
