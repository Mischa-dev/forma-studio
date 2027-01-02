import { ArrowRightLeft, FileDown, UserRoundPlus } from 'lucide-react'
import { demo } from './demo/flag'
import './saveWays.css'

/** The other things people mean by "save or share", beside making a finished file. */
export function SaveWays({
  send,
  share,
  keep,
}: {
  send?: () => void
  share?: () => void
  keep?: () => void
}) {
  return (
    <div className="save-ways" role="group" aria-label="Other ways to save or share">
      {share && !demo && (
        <button type="button" onClick={share}>
          <UserRoundPlus size={16} /> Share with people
        </button>
      )}
      {send && (
        <button type="button" onClick={send}>
          <ArrowRightLeft size={16} /> Send to workspace
        </button>
      )}
      {keep && (
        <button type="button" title="One .forma file with everything in it, to open and edit later" onClick={keep}>
          <FileDown size={16} /> Editable copy
        </button>
      )}
    </div>
  )
}
