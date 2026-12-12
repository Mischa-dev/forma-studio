import { useMemo, useState } from 'react'
import type { Clip, Note, Project } from './model'
import { guides, grooveDraft, asGuide, conflicts, monitorWindow } from './groove'
import { samePhrase } from './octave'
import { PhrasePreview } from './PhrasePreview'
import { Modal } from './suite/widgets'
import type { S } from './ui'

type Props = S & { clip: Clip; selected: Note[]; close: () => void }

function part(p: Project, id: string, base: Clip, guide = false) {
  const track = p.tracks.find((t) => t.id === id)
  const clip = track?.clips.find((c) => c.id === base.id)
  if (
    track &&
    track.instrument !== 'audio' &&
    clip &&
    !clip.audio &&
    samePhrase(guide ? asGuide(track, clip) : clip, base)
  )
    return { track, clip }
}

// One tick per pixel column, independent of the number of notes in a chord.
function attacks(notes: Note[], first: number, end: number, y: number) {
  const ticks = new Set<number>()
  for (const n of notes)
    if (n.start >= first && n.start < end)
      ticks.add(4 + Math.round((992 * (n.start - first)) / (end - first)))
  return Array.from(ticks, (x) => 'M' + x + ' ' + y + 'v27').join('')
}

export default function GrooveDialog({ s, clip, selected, close }: Props) {
  const [base] = useState(() => ({
    clip,
    track: s.track.id,
    choices: guides(s.project, s.track.id, clip),
    ids: new Set(selected.map((n) => n.id)),
  }))
  const [all, setAll] = useState(false)
  const [index, choose] = useState(0)
  const [strength, setStrength] = useState(1)
  const [message, report] = useState('')
  const choice = base.choices[index]
  const draft = useMemo(() => {
    const ids = all ? new Set(base.clip.notes.map((n) => n.id)) : base.ids
    const result = grooveDraft(base.clip, ids, choice?.clip, strength)
    let first = base.clip.duration,
      end = 0
    for (const notes of [result.before, result.after])
      for (const n of notes) {
        first = Math.min(first, n.start)
        end = Math.max(end, n.start + n.duration)
      }
    if (!result.before.length) first = 0
    first = Math.max(0, first - 0.25)
    end = Math.min(base.clip.duration, end + 0.25)
    const monitor = choice
      ? {
          track: choice.track,
          notes: monitorWindow(result.guide, first, end),
          gain: choice.clip.gain ?? 1,
        }
      : undefined
    return { ...result, monitor, first, end }
  }, [base, choice, strength, all])
  const { before, after, changes, monitor, first, end, reason } = draft
  const guideOK = (p: Project) => !choice || !!part(p, choice.track.id, choice.clip, true)
  const stale = 'The phrase or guide changed. Reopen Groove to compare the latest notes.'
  const changed = s.track.id !== base.track || !samePhrase(clip, base.clip) || !guideOK(s.project)
  const collision = 'That timing doubles a note in another region. Try another strength.'
  const overlap = useMemo(() => conflicts(s.track, base.clip, changes), [s.track, base, changes])
  const unavailable = changed || overlap || s.recording || !!s.busy
  function apply() {
    const p = s.current.current
    const target = part(p, base.track, base.clip)
    if (!target || !guideOK(p)) return report(stale)
    if (conflicts(target.track, target.clip, changes)) return report(collision)
    if (unavailable || !changes.size) return
    const notes = target.clip.notes.map((n) => (changes.has(n.id) ? { ...n, start: changes.get(n.id)! } : n))
    if (!s.modClip(target.track, target.clip, { notes })) return
    close()
    s.tell('Followed ' + choice.clip.name + '. Undo restores your timing.')
  }
  return (
    <Modal
      title="Follow groove"
      subtitle={all ? 'PIANO ROLL  /  WHOLE CLIP' : 'PIANO ROLL  /  SELECTION'}
      width={472}
      cls="oct-modal"
      close={close}
    >
      <PhrasePreview
        s={s}
        clip={base.clip}
        before={before}
        after={after}
        first={first}
        end={end}
        guide={monitor}
        unavailable={unavailable}
        comparison="Matched"
        report={report}
        legend={['Played · ' + before.length, changes.size + ' moved']}
      >
        <svg
          role="img"
          aria-label="Original timing, guide hits and matched timing"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <path d={attacks(before, first, end, 4)} stroke="var(--color)" strokeWidth="7" />
          <path d={attacks(monitor?.notes ?? [], first, end, 36)} stroke="var(--lighter)" strokeWidth="4" />
          <path d={attacks(after, first, end, 69)} stroke="var(--lime)" strokeWidth="7" />
        </svg>
      </PhrasePreview>
      <div className="oct-fields s-form">
        <label>
          Guide
          <select
            aria-label="Groove guide"
            disabled={!choice}
            value={index}
            onChange={(e) => {
              choose(+e.target.value)
              report('')
            }}
          >
            {!choice && <option value="0">No overlap</option>}
            {base.choices.map(({ track, clip }, i) => (
              <option key={i} value={i}>
                {i + 1}. {clip.name} · {track.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Strength
          <select
            aria-label="Groove strength"
            value={strength}
            onChange={(e) => {
              setStrength(+e.target.value)
              report('')
            }}
          >
            <option value={0.5}>50% · Halfway</option>
            <option value={1}>100% · On hit</option>
          </select>
        </label>
      </div>
      <div className="oct-note" role="status">
        {changed
          ? stale
          : overlap
            ? collision
            : message ||
              reason ||
              (!changes.size
                ? 'Already on the guide hits.'
                : 'Hear both takes with the guide in the middle row. Only the note starts will change.')}
      </div>
      <div className="oct-actions">
        <button type="button" className="s-secondary" onClick={close}>
          Cancel
        </button>
        {!all && !before.some((n) => n.start !== before[0].start) ? (
          <button
            type="button"
            className="s-action"
            disabled={unavailable || !choice}
            onClick={() => setAll(true)}
          >
            Use whole clip
          </button>
        ) : (
          <button type="button" className="s-action" disabled={unavailable || !changes.size} onClick={apply}>
            Apply timing
          </button>
        )}
      </div>
    </Modal>
  )
}
