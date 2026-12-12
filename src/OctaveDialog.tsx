import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import { Modal } from './suite/widgets'
import { audition } from './midiPreview'
import { noteName, type Clip, type Note } from './model'
import { octaveDraft, roomForLayer, samePhrase, type LayerOptions } from './octave'
import type { S } from './ui'
import './suite/workspace.css'
import './octave.css'

type Props = S & {
  clip: Clip
  selected: Note[]
  step: number
  division: string
  close: (applied?: Note[]) => void
}

function plot(before: Note[], after: Note[], added: Note[], duration: number) {
  const all = [...before, ...after, ...added]
  let first = duration,
    end = 0,
    low = 127,
    high = 0
  for (const n of all) {
    first = Math.min(first, n.start)
    end = Math.max(end, Math.min(duration, n.start + n.duration))
    low = Math.min(low, n.pitch)
    high = Math.max(high, n.pitch)
  }
  const span = Math.max(0.01, end - first)
  const height = 90 / (high - low + 1)
  const path = (notes: Note[]) =>
    notes
      .map((n) => {
        const x = ((n.start - first) / span) * 1000
        const width = Math.min(1000 - x, Math.max(2, (n.duration / span) * 1000))
        return (
          'M' + x.toFixed(1) + ' ' + (5 + (high - n.pitch + 0.5) * height).toFixed(1) + 'h' + width.toFixed(1)
        )
      })
      .join('')
  return {
    first,
    end,
    span,
    height: Math.min(8, Math.max(1, height * 0.8)),
    notes: path(after),
    layer: path(added),
  }
}

export default function OctaveDialog({ s, clip, selected, step, division, close }: Props) {
  const { track, project } = s
  const [base] = useState(() => ({
    clip,
    trackId: track.id,
    subset: selected.length > 0,
    ids: new Set((selected.length ? selected : clip.notes).map((n) => n.id)),
  }))
  const [q, set] = useState<LayerOptions>({ interval: -12, velocity: 70, step, strength: 0 })
  const draft = useMemo(() => octaveDraft(base.clip, base.ids, q), [base, q])
  const { before, phrase, layer, duplicates, outside } = draft
  const graph = useMemo(() => plot(before, phrase, layer, base.clip.duration), [draft, base])
  const changed =
    base.trackId !== track.id ||
    !samePhrase(base.clip, clip) ||
    track.instrument === 'drums' ||
    track.mapping?.mode === 'slice'
  const full = !roomForLayer(project, clip, layer.length)
  const [playing, play] = useState<'' | 'Original' | 'Layered'>('')
  const [message, report] = useState('')
  const cancel = useRef<(() => void) | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const unavailable = changed || s.recording || !!s.busy
  const none = !layer.length || draft.collision
  function stop() {
    cancel.current?.()
    cancel.current = null
    play('')
    if (cursor.current) cursor.current.style.left = '0%'
  }
  useEffect(() => () => cancel.current?.(), [])
  useEffect(() => {
    if (s.playing || unavailable) stop()
  }, [s.playing, unavailable])
  function update(patch: Partial<LayerOptions>) {
    stop()
    report('')
    set({ ...q, ...patch })
  }
  function listen(side: 'Original' | 'Layered') {
    stop()
    report('')
    if (playing === side) return
    if (s.playing) s.stop(false, false)
    play(side)
    try {
      cancel.current = audition(
        project,
        track,
        { ...base.clip, duration: graph.end },
        side === 'Original' ? before : [...phrase, ...layer],
        graph.first,
        (beat) => {
          if (cursor.current) cursor.current.style.left = (100 * (beat - graph.first)) / graph.span + '%'
        },
        (error) => {
          stop()
          if (error) report('Could not play this preview. Check your audio output.')
        },
      )
    } catch {
      stop()
      report('Could not play this preview. Check your audio output.')
    }
  }
  const stale = 'This phrase changed. Reopen Octave layer to hear the latest notes.'
  function apply() {
    stop()
    const p = s.current.current
    const t = p.tracks.find((x) => x.id === base.trackId)
    const live = t?.clips.find((x) => x.id === base.clip.id)
    if (
      !t ||
      !live ||
      !samePhrase(base.clip, live) ||
      t.instrument === 'audio' ||
      t.instrument === 'drums' ||
      t.mapping?.mode === 'slice'
    )
      return report(stale)
    if (!roomForLayer(p, live, layer.length))
      return report('Choose fewer notes to stay within the project limit.')
    if (unavailable || none) return
    s.modClip(t, live, { notes: draft.notes })
    close([...phrase, ...layer])
    s.tell(
      'Added ' + layer.length + (layer.length === 1 ? ' note.' : ' notes.') + ' Undo restores the phrase.',
    )
  }
  const skipped = [
    outside ? outside + ' out of MIDI range' : '',
    duplicates ? duplicates + ' already present' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Modal
      title="Octave layer"
      subtitle={base.subset ? 'PIANO ROLL  /  SELECTION' : 'PIANO ROLL  /  WHOLE CLIP'}
      width={428}
      cls="oct-modal"
      close={() => close()}
    >
      <div className="oct-preview">
        <div className="oct-legend">
          <span>{before.length === 1 ? noteName(before[0].pitch) : before.length + ' notes'}</span>
          <span>{layer.length === 1 ? noteName(layer[0].pitch) : layer.length + ' copies'}</span>
        </div>
        <div className="oct-graph">
          <svg
            viewBox="0 0 1000 100"
            role="img"
            aria-label="Original pitches and proposed octave layer"
            preserveAspectRatio="none"
          >
            <path strokeWidth={graph.height} d={graph.notes} stroke="var(--color)" />
            <path strokeWidth={graph.height} d={graph.layer} stroke="var(--lime)" />
          </svg>
          <div ref={cursor} hidden={!playing} />
        </div>
        <div className="oct-listen">
          {(['Original', 'Layered'] as const).map((side) => (
            <button
              className="s-secondary"
              type="button"
              key={side}
              aria-pressed={playing === side}
              disabled={unavailable || !before.length || (side === 'Layered' && none)}
              onClick={() => listen(side)}
            >
              {playing === side ? (
                <Square size={12} fill="currentColor" />
              ) : (
                <Play size={12} fill="currentColor" />
              )}
              {side}
            </button>
          ))}
        </div>
      </div>
      <div className="oct-fields s-form">
        <label>
          Octave
          <select
            aria-label="Octave direction"
            value={q.interval}
            onChange={(e) => update({ interval: e.target.value === '12' ? 12 : -12 })}
          >
            <option value="-12">Below (−12)</option>
            <option value="12">Above (+12)</option>
          </select>
        </label>
        <label>
          Timing
          <select
            aria-label="Phrase timing"
            value={q.strength}
            onChange={(e) => update({ strength: Number(e.target.value) as LayerOptions['strength'] })}
          >
            <option value="0">As played</option>
            {division !== 'Free' && (
              <>
                <option value="0.5">{division} · 50%</option>
                <option value="1">{division} · 100%</option>
              </>
            )}
          </select>
        </label>
      </div>
      <label className="oct-level">
        Layer velocity
        <input
          type="range"
          aria-label="Layer velocity"
          aria-valuetext={q.velocity + '% of original velocity'}
          min={10}
          max={100}
          step={5}
          value={q.velocity}
          onChange={(e) => update({ velocity: Number(e.target.value) })}
        />
        <output>{q.velocity}%</output>
      </label>
      <div className="oct-note" role="status">
        {changed
          ? stale
          : draft.collision
            ? 'That timing would merge repeated notes. Try As played or a finer grid.'
            : full
              ? 'Choose fewer notes to stay within the project limit.'
              : message ||
                (!before.length ? (
                  'No audible notes in this phrase.'
                ) : (
                  <>
                    {skipped && <div>Skipped: {skipped}.</div>}
                    {!none &&
                      (q.strength ? 'Moves both parts toward the grid. ' : 'Keeps your original timing. ')}
                    Preview is private until you apply.
                  </>
                ))}
      </div>
      <div className="oct-actions">
        <button className="s-secondary" onClick={() => close()}>
          Cancel
        </button>
        <button className="s-action" disabled={unavailable || none || full} onClick={apply}>
          Apply layer
        </button>
      </div>
    </Modal>
  )
}
