import { Check, Sparkles, Undo2, X } from 'lucide-react'
import './applied.css'

type Props = { steps: string[]; undo: () => void; more: () => void; close: () => void }
/** What the helper just did, over the canvas, with one button that takes all of it back. */
export function Applied({ steps, undo, more, close }: Props) {
  return (
    <div className="ask-applied" role="status">
      <Check size={16} aria-hidden="true" />
      <div>
        {steps.slice(0, 3).map((step, n) => (
          <span key={n}>{step}</span>
        ))}
        {steps.length > 3 && <span>and {steps.length - 3} more</span>}
      </div>
      <button onClick={undo}>
        <Undo2 size={14} aria-hidden="true" />
        Undo changes
      </button>
      <button onClick={more}>
        <Sparkles size={14} aria-hidden="true" />
        Change something else
      </button>
      <button aria-label="Hide what changed" title="Hide" onClick={close}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
}
