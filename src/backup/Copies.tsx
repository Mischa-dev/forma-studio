import { Copy } from 'lucide-react'
import { dismissCopies, useBackup } from './service'

/** Says when a project changed on two devices and both copies were kept. */
export function Copies() {
  const { copies } = useBackup()
  if (!copies.length) return null
  const last = copies.at(-1)!
  return (
    <div className="backup-copies" role="status">
      <Copy size={16} />
      <span>
        {copies.length === 1
          ? '“' + last.name + '” was changed on two devices. Forma kept both: the newest one, and a second project named “from ' + last.from + '”.'
          : copies.length + ' projects were changed on two devices. Forma kept both copies of each. The second ones have a device name after theirs.'}
      </span>
      <button type="button" onClick={() => void dismissCopies()}>
        OK
      </button>
    </div>
  )
}
