import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { themed } from '../look/look'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, X } from 'lucide-react'
import { accents, type Workspace } from '../suite/model'
import { endTour, useTour } from './tour'
import './tour.css'

/** One thing to try. It is done when the project shows that it happened. */
export type Step<T> = {
  id: string
  title: string
  how: string
  /** What to point at. The first of these that is on screen gets the ring. */
  at?: string[]
  done?: (before: T, now: T) => boolean
}

function visible(selectors: string[]) {
  for (const selector of selectors)
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const r = el.getBoundingClientRect()
      if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight)
        return r
    }
}
function Ring({ at }: { at: string[] }) {
  const [box, set] = useState<CSSProperties>()
  const key = at.join()
  useEffect(() => {
    function find() {
      const r = document.querySelector('dialog[open],.overlay') ? undefined : visible(at)
      const next = r && { left: r.x - 5, top: r.y - 5, width: r.width + 10, height: r.height + 10 }
      set((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
    }
    find()
    const timer = setInterval(find, 200)
    return () => clearInterval(timer)
  }, [key])
  return box ? createPortal(<div className="tour-ring" style={box} aria-hidden="true" />, document.body) : null
}

export default function Tour<T>({ app, steps, look }: { app: Workspace; steps: Step<T>[]; look: () => T }) {
  const running = useTour() === app
  return running ? <Running app={app} steps={steps} look={look} /> : null
}
function Running<T>({ app, steps: given, look }: { app: Workspace; steps: Step<T>[]; look: () => T }) {
  // The plan is made once, from the project as it was when the guide began.
  const [steps] = useState(given)
  const [index, go] = useState(0)
  const [done, finish] = useState(false)
  const latest = useRef(look)
  latest.current = look
  const step = steps[index],
    last = index === steps.length - 1
  useEffect(() => {
    if (!step.done) return
    const before = latest.current()
    let next = 0
    const timer = setInterval(() => {
      if (!step.done!(before, latest.current())) return
      clearInterval(timer)
      finish(true)
      // Long enough to see that it worked.
      next = window.setTimeout(() => {
        finish(false)
        go(index + 1)
      }, 1100)
    }, 200)
    return () => {
      clearInterval(timer)
      clearTimeout(next)
    }
  }, [index])
  return (
    <section className="tour" aria-label="Guide" style={{ '--tour': themed(accents[app]) } as CSSProperties}>
      <span className="tour-count" aria-hidden="true">
        {steps.map((s, k) => (
          <i key={s.id} className={k < index || (k === index && done) ? 'done' : k === index ? 'now' : ''} />
        ))}
      </span>
      <p role="status">
        <b>
          {done && <Check size={15} />}
          {done ? 'Nice!' : step.title}
        </b>{' '}
        {!done && <span>{step.how}</span>}
      </p>
      <div className="tour-actions">
        {last ? (
          <button type="button" className="tour-next" onClick={endTour}>
            Done
          </button>
        ) : (
          <button
            type="button"
            className="tour-next"
            disabled={done}
            onClick={() => go(index + 1)}
            aria-label="Next step"
          >
            Next <ArrowRight size={14} />
          </button>
        )}
        <button type="button" className="tour-close" onClick={endTour} aria-label="Close guide" title="Close guide">
          <X size={16} />
        </button>
      </div>
      {!done && step.at && <Ring at={step.at} />}
    </section>
  )
}
