import { useMemo, useState } from 'react'
import type { S } from './ui'
import { Modal, Help } from './suite/widgets'
import './suite/workspace.css'
import { writeProject } from './media'
import { download } from './utils'
import { errorText } from './suite/model'
import { useSpace } from './space'
import { unreadable } from './songMedia'

export function TakeRecovery({ s }: S) {
  const [requested, request] = useState(false)
  const [discarding, discard] = useState(false)
  const [error, setError] = useState('')
  const source = s.unplaced!
  const audio = 'audio' in source
  // The browser may block the download or the musician may cancel Save As.
  // Only an explicit decision can release the in-memory original.
  const close = () => discard(true)
  function save() {
    try {
      if ('audio' in source) {
        const format = source.audio.type.split(';')[0]
        const ext = format.includes('mp4')
          ? 'm4a'
          : format.includes('flac')
            ? 'flac'
          : format.includes('ogg')
            ? 'ogg'
            : format.includes('wav')
              ? 'wav'
              : format.includes('webm')
                ? 'webm'
                : 'audio'
        download(source.audio, 'Recording.' + ext)
      } else download(source.midi(), 'Take.mid')
      setError('')
      request(true)
      discard(false)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <Modal title="Save this take" subtitle="FORMA  /  MUSIC" close={close} cls="take-recovery">
      <div role="alert">This recording wasn't added to the song. {source.reason}</div>
      <Help>
        {audio
          ? 'Keep the original microphone recording, before trims or effects.'
          : 'The MIDI copy includes only recorded notes, pitch bends and expression.'}{' '}
        The copy is only available in this tab.
      </Help>
      <button className="s-action" type="button" onClick={save}>
        {audio ? 'Download original audio' : 'Download MIDI'}
      </button>
      {error && <span role="alert">{error}</span>}
      {requested && !discarding ? (
        <>
          <div role="status">Check the download before closing. You can retry above.</div>
          <button className="s-secondary" type="button" onClick={s.clearTake}>
            I saved this take
          </button>
        </>
      ) : discarding ? (
        <>
          <div role="alert">Discard this recording? This can't be undone.</div>
          <button className="s-secondary" type="button" onClick={() => discard(false)}>
            Keep this take
          </button>
          <button className="s-secondary" type="button" onClick={s.clearTake}>
            Discard permanently
          </button>
        </>
      ) : (
        <button className="s-secondary" type="button" onClick={close}>
          Discard take…
        </button>
      )}
    </Modal>
  )
}

export function MissingAudio({ s }: S) {
  const count = useMemo(() => unreadable(s.project), [s.project])
  if (!count) return null
  return (
    <div className="save-recovery" role="alert">
      <span>
        {count === 1
          ? "1 recording couldn't be read and is silent."
          : count + " recordings couldn't be read and are silent."}{' '}
        The rest of the song is here. Reload to try again, or look in Version history.
      </span>
    </div>
  )
}

export default function SaveRecovery({ s, disabled }: S & { disabled?: boolean }) {
  const [error, setError] = useState('')
  const { full } = useSpace()
  if (s.room || s.saved !== 'Save failed') return null
  // The normal export command closes any open dialog. Recovery must not
  // dismiss an incoming transfer or switch projects.
  function copy() {
    try {
      download(writeProject(s.project), s.project.name + '.forma')
      setError('')
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="save-recovery" role="alert">
      <span>
        {full ? 'This device is out of space, so autosave failed.' : 'Autosave failed.'} Keep this tab open
        until you save a copy.
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setError('')
          s.retrySave()
        }}
      >
        Retry save
      </button>
      <button type="button" disabled={disabled} onClick={copy}>
        Download .forma
      </button>
      {error && <span>{error}</span>}
    </div>
  )
}
