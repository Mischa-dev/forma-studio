import { useEffect, useState } from 'react'
import { HardDrive, ShieldCheck } from 'lucide-react'
import { checkSpace, protectStorage, size, useSpace } from './space'
import './space.css'

export default function SpaceNotice() {
  const { low, left } = useSpace()
  const [hidden, hide] = useState(false)
  useEffect(() => void checkSpace(), [])
  if (!low || hidden) return null
  return (
    <div className="space-notice" role="status">
      <span>
        Space is running low. {size(left!)} left for projects on this device. Delete old projects from the
        home page, and download a copy of anything important.
      </span>
      <button type="button" onClick={() => hide(true)}>
        Dismiss
      </button>
    </div>
  )
}

export function SpaceStatus() {
  const space = useSpace()
  const [declined, decline] = useState(false)
  useEffect(() => void checkSpace(), [])
  if (space.protected === undefined) return null
  return (
    <div className="space-status">
      {space.protected ? <ShieldCheck size={15} /> : <HardDrive size={15} />}
      <span role="status">
        {size(space.used)} used ·{' '}
        {space.protected
          ? "Protected. Your browser won't clear these projects to free up space."
          : declined
            ? "Your browser hasn't agreed yet. Bookmark Forma or install it as an app, then try again."
            : 'Your browser may clear these projects if this device runs out of space.'}
      </span>
      {!space.protected && (
        <button type="button" onClick={async () => decline(!(await protectStorage()))}>
          Protect projects
        </button>
      )}
    </div>
  )
}
