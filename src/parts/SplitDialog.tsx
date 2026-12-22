import { useEffect, useRef, useState } from 'react'
import { AudioLines, Drum, Guitar, MicVocal, Music2 } from 'lucide-react'
import { errorText } from '../explain'
import { sourceClock, stillCurrent } from '../drumHits'
import { loopCore } from '../regionLoops'
import { Modal } from '../suite/widgets'
import type { S } from '../ui'
import type { Clip } from '../model'
import { partNames, type Part } from './separate'
import { addParts, audible, longest, partLabels, regionSound, split } from './split'
import { heardParts } from './heard'
import './parts.css'

const icons = { vocals: MicVocal, drums: Drum, bass: Guitar, rest: Music2 }
const clock = (seconds: number) =>
  seconds < 50 ? 'less than a minute left' : 'about ' + Math.max(1, Math.round(seconds / 60)) + ' min left'

export default function SplitDialog({ s }: S) {
  const [clip] = useState(s.clip)
  const job = useRef<AbortController>(null)
  const close = () => {
    job.current?.abort()
    s.show('')
  }
  useEffect(() => () => job.current?.abort(), [])
  return (
    <Modal
      title="Split into parts"
      subtitle={'Audio  /  ' + (clip?.name || '')}
      width={480}
      cls="parts"
      close={close}
    >
      {clip?.audio ? (
        <Parts s={s} clip={clip} job={job} close={close} />
      ) : (
        <p>Select an audio region first.</p>
      )}
    </Modal>
  )
}
function Parts({
  s,
  clip,
  job,
  close,
}: S & { clip: Clip; job: React.RefObject<AbortController | null>; close: () => void }) {
  const [base] = useState(() => ({ p: s.project, id: s.track.id }))
  const [wanted, want] = useState<Part[]>([...partNames])
  const [chords, listen] = useState(true)
  const [progress, step] = useState<number>()
  const [left, remain] = useState('')
  const [error, fail] = useState('')
  const core = loopCore(clip)
  const tooLong = sourceClock(base.p, core).seconds(core.duration) > longest
  const busy = progress !== undefined
  async function start() {
    const run = (job.current = new AbortController())
    s.stop(false, false)
    fail('')
    remain('')
    step(0)
    try {
      const sound = await regionSound(base.p, clip)
      run.signal.throwIfAborted()
      let began = 0
      const result = await split(
        sound,
        (done) => {
          if (!done) began = performance.now()
          else remain(clock(((performance.now() - began) / 1000) * (1 / done - 1)))
          step(done)
        },
        run.signal,
      )
      const now = s.current.current
      if (!stillCurrent(now, base.p, base.id, core))
        throw Error('The recording changed while it was being split. Try again.')
      const added = await addParts(now, base.id, clip.id, result, wanted)
      run.signal.throwIfAborted()
      // Reading the files takes a moment. Never write over an edit made meanwhile.
      if (s.current.current !== now)
        throw Error('The song changed while the parts were being added. Try again.')
      if (!s.edit(added.project))
        throw Error('The song has no room for these parts. Remove some recordings, then try again.')
      // The chord finder listens to all of the parts, whichever is chosen.
      const first = added.tracks.at(-1)!
      for (const t of added.tracks) heardParts.set(t.clips[0].id, result.heard)
      s.choose(first, first.clips[0])
      s.scrollTrack(first.id)
      const silent = wanted.filter((n) => !audible(result.files[n]))
      s.tell(
        'Added ' +
          added.tracks.map((t) => t.name.toLowerCase()).join(', ') +
          '. The original is muted.' +
          (silent.length
            ? ' No ' + silent.map((n) => partLabels[n].toLowerCase()).join(' or ') + ' found.'
            : ''),
      )
      s.show(chords ? 'chords' : '')
    } catch (e) {
      if (run.signal.aborted) return
      step(undefined)
      fail(errorText(e))
    }
  }
  return (
    <>
      <div className="parts-pick" role="group" aria-label="Parts">
        {partNames.map((name) => {
          const Icon = icons[name]
          return (
            <button
              key={name}
              type="button"
              aria-pressed={wanted.includes(name)}
              disabled={busy}
              onClick={() =>
                want(partNames.filter((n) => (n === name ? !wanted.includes(n) : wanted.includes(n))))
              }
            >
              <Icon size={18} />
              {partLabels[name]}
            </button>
          )
        })}
      </div>
      <label className="parts-check">
        <input type="checkbox" checked={chords} disabled={busy} onChange={(e) => listen(e.target.checked)} />
        Then find the chords, so session players can play along
      </label>
      {busy && (
        <div className="parts-progress">
          <progress aria-label="Splitting" value={progress || undefined} max={1} />
          <span role="status">{progress ? Math.round(progress * 100) + '%, ' + left : 'Getting ready…'}</span>
        </div>
      )}
      <p className="parts-note" role={error || tooLong ? 'alert' : undefined}>
        {error ||
          (tooLong
            ? 'Choose a section under 8 minutes. Use Split to shorten this one.'
            : s.recording
              ? 'Finish recording first.'
              : 'Each part gets its own track. Your original stays in place, muted. Everything happens on this computer, and nothing is uploaded.')}
      </p>
      <div className="parts-end">
        <button type="button" className="s-secondary" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="s-action"
          disabled={busy || tooLong || !wanted.length || !!s.recording}
          onClick={() => void start()}
        >
          <AudioLines size={15} />
          {busy ? 'Splitting…' : 'Split'}
        </button>
      </div>
    </>
  )
}
