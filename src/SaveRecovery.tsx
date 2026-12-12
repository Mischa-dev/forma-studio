import { useState } from 'react'
import type { S } from './ui'
import { writeProject } from './media'
import { download } from './utils'
import { errorText } from './suite/model'

export default function SaveRecovery({ s, disabled }: S & { disabled?: boolean }) {
  const [error, setError] = useState('')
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
      <span>Autosave failed. Keep this tab open until you save a copy.</span>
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
