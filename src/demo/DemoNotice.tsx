import { Download, HardDrive } from 'lucide-react'
import { understood, useReminder } from './kept'
import './demo.css'

/** Says where the open project lives, and offers the one thing that protects it. */
export default function DemoNotice({ name, download }: { name: string; download: () => void }) {
  if (!useReminder()) return null
  return (
    <div className="demo-notice" role="region" aria-label="Where this project is saved">
      <HardDrive size={15} />
      <span>
        <b>“{name}” is saved only in this browser.</b> Clearing your browsing data or closing a private window deletes
        it, so download a copy of anything you want to keep.
      </span>
      <button type="button" className="demo-main" onClick={download}>
        <Download size={14} /> Download a copy
      </button>
      <button type="button" onClick={understood}>
        Got it
      </button>
    </div>
  )
}
