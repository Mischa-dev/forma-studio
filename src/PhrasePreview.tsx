import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Play, Square } from 'lucide-react'
import { audition, type PreviewGuide } from './midiPreview'
import type { Clip, Note } from './model'
import type { S } from './ui'
import './octave.css'

type Props = S & {
  clip: Clip
  before: Note[]
  after: Note[]
  first: number
  end: number
  unavailable: boolean
  comparison: string
  legend: [string, string]
  report: (message: string) => void
  guide?: PreviewGuide
  children: ReactNode
}

// Private A/B playback for draft phrase edits. The cursor covers the
// same interval on both sides, including the release of the last note.
export function PhrasePreview({
  s,
  clip,
  before,
  after,
  first,
  end,
  unavailable,
  comparison,
  legend,
  report,
  children,
  guide,
}: Props) {
  const [playing, play] = useState('')
  const cancel = useRef<(() => void) | null>(null)
  const cursor = useRef<HTMLDivElement>(null)
  function stop() {
    cancel.current?.()
    cancel.current = null
    play('')
    if (cursor.current) cursor.current.style.left = '0%'
  }
  useLayoutEffect(() => () => cancel.current?.(), [])
  useLayoutEffect(() => {
    if (s.playing || unavailable) stop()
  }, [s.playing, unavailable])
  useLayoutEffect(() => {
    stop()
  }, [before, after, guide])
  function listen(side: string) {
    stop()
    report('')
    if (playing === side) return
    if (s.playing) s.stop(false, false)
    play(side)
    try {
      cancel.current = audition(
        s.project,
        s.track,
        { ...clip, duration: end },
        side === 'Original' ? before : after,
        first,
        (beat) => {
          if (cursor.current)
            cursor.current.style.left = (100 * (beat - first)) / Math.max(0.01, end - first) + '%'
        },
        (error) => {
          stop()
          if (error) report('Could not play this preview. Check your audio output.')
        },
        guide,
      )
    } catch {
      stop()
      report('Could not play this preview. Check your audio output.')
    }
  }
  return (
    <div className="oct-preview">
      <div className="oct-legend">
        <span>{legend[0]}</span>
        <span>{legend[1]}</span>
      </div>
      <div className="oct-graph">
        {children}
        <div ref={cursor} hidden={!playing} />
      </div>
      <div className="oct-listen">
        {['Original', comparison].map((side) => (
          <button
            className="s-secondary"
            type="button"
            key={side}
            aria-pressed={playing === side}
            disabled={unavailable || !(side === 'Original' ? before : after).length}
            onClick={() => listen(side)}
          >
            {playing === side ? (
              <Square size={12} fill="currentColor" />
            ) : (
              <Play size={12} fill="currentColor" />
            )}
            {side}
          </button>
        ))}
      </div>
    </div>
  )
}
