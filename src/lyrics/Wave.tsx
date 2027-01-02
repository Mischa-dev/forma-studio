import { useMemo } from 'react'
import { type DeskProps } from '../video/TimelineView'
import { Signal } from '../video/CaptionMonitor'

const columns = 600
/** The separated voice, so that the start of every word can be seen. Without it, the song itself. */
export function Wave({ desk, voice, from, to }: DeskProps & { voice?: Float32Array; from: number; to: number }) {
  const path = useMemo(() => {
    if (!voice) return
    const rate = 16000,
      step = ((to - from) * rate) / columns
    const peaks = Array.from({ length: columns }, (_, k) => {
      const a = Math.max(0, Math.floor(from * rate + k * step)),
        b = Math.min(voice.length, Math.ceil(from * rate + (k + 1) * step))
      let peak = 0
      for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(voice[i]))
      return peak
    })
    const top = Math.max(0.02, ...peaks)
    return peaks
      .map((v, k) => {
        const h = Math.max(0.4, (v / top) * 47)
        return 'M' + k + ' ' + (50 - h).toFixed(1) + 'v' + (2 * h).toFixed(1)
      })
      .join('')
  }, [voice, from, to])
  if (!path) return <Signal desk={desk} from={from} to={to} />
  return (
    <svg viewBox={'0 0 ' + columns + ' 100'} preserveAspectRatio="none" aria-hidden>
      <path d={path} stroke="currentColor" strokeWidth="1" fill="none" />
    </svg>
  )
}
