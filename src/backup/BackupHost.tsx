import { useEffect, useState } from 'react'
import { openProject } from '../suite/projectFolders'
import { Copies } from './Copies'
import { start, useBackup } from './service'
import './backup.css'

/** Beside an open editor: says when a newer copy of this project is waiting. */
export default function BackupHost() {
  const { open } = useBackup()
  const [hidden, hide] = useState('')
  useEffect(() => void start(), [])
  const id = openProject()
  const here = open.find((w) => w.id === id)
  const key = here ? here.id + here.from + here.apart : ''
  return (
    <div className="backup-host">
      {here && hidden !== key && (
        <div className="backup-copies" role="status">
          <span>
            {here.apart
              ? 'This project was also changed on ' + here.from + '. Nothing is lost: Forma keeps both copies.'
              : 'A newer copy of this project arrived from ' + here.from + '.'}
          </span>
          <button type="button" onClick={() => location.reload()}>
            {here.apart ? 'Sort them out now' : 'Open the newer copy'}
          </button>
          <button type="button" onClick={() => hide(key)}>
            Later
          </button>
        </div>
      )}
      <Copies />
    </div>
  )
}
