import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  AudioLines,
  AudioWaveform,
  Drum,
  Guitar,
  Layers,
  Mic,
  Piano,
  Waves,
  KeyboardMusic,
  type LucideIcon,
} from 'lucide-react'
import type { Track, Instrument } from './model'
import type { Studio } from './studio'
import { engine } from './audio'
export type S = { s: Studio }
export const instruments: Record<Instrument, [string, LucideIcon, string]> = {
  lead: ['Synth Lead', KeyboardMusic, 'Bright, wide electronic melodies'],
  piano: ['Electric Piano', Piano, 'Warm keys and chord progressions'],
  drums: ['Drum Kit', Drum, 'Kick, snare, hats and percussion'],
  bass: ['Sub Bass', Waves, 'Deep bass lines and 808s'],
  pad: ['Atmospheric Pad', Layers, 'Slow, layered synth textures'],
  guitar: ['Acoustic Guitar', Guitar, 'Plucked strings and fingerpicking'],
  pluck: ['Pluck', AudioLines, 'Short, percussive synth tones'],
  audio: ['Audio', Mic, 'Record a mic or import audio'],
}
export function instrumentIcon(t: Track) {
  if (t.instrument === 'audio') {
    if (/vocal|voice|mic/i.test(t.name)) return Mic
    if (/drum|kit/i.test(t.name)) return Drum
    return AudioWaveform
  }
  return instruments[t.instrument][1]
}
export function css(obj: Record<string, string | number>) {
  return obj as CSSProperties
}
export function LogoIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.6">
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} d="M14 1v9" transform={'rotate(' + i * 30 + ' 14 14)'} />
      ))}
    </svg>
  )
}
export function Btn({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  cls = '',
  size = 17,
  children,
}: {
  icon?: LucideIcon
  label: string
  onClick?: () => void
  disabled?: boolean
  active?: boolean
  cls?: string
  size?: number
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      className={'btn ' + cls + (active ? ' active' : '')}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {Icon && <Icon size={size} />}
      {children}
    </button>
  )
}
export function Menu({
  button,
  children,
  label,
  cls = '',
  align = 'left',
}: {
  button: ReactNode
  children: ReactNode
  label: string
  cls?: string
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const target = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!pop.current?.contains(e.target as Node) && !target.current?.contains(e.target as Node))
        setOpen(false)
    }
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', close)
    }
  }, [open])
  const rect = target.current?.getBoundingClientRect()
  return (
    <>
      <button
        className={cls + ' menu-opener'}
        ref={target}
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={pop}
            className="menu"
            onClick={(e) => {
              if ((e.target as Element).closest('button')) setOpen(false)
            }}
            style={{
              ...(align === 'right'
                ? { right: Math.max(6, Math.min(window.innerWidth - rect.right, window.innerWidth - 226)) }
                : { left: Math.max(5, Math.min(rect.left, window.innerWidth - 226)) }),
              maxHeight: Math.max(80, Math.max(rect.top, window.innerHeight - rect.bottom) - 14),
              ...(rect.top > window.innerHeight - rect.bottom
                ? { bottom: window.innerHeight - rect.y + 6 }
                : { top: rect.bottom + 6 }),
            }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  )
}
export function Meter({ id }: { id?: string }) {
  const meter = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = 0
    const draw = () => {
      const n = engine.level(id)
      if (meter.current) meter.current.style.transform = 'scaleY(' + Math.max(0, Math.min(1, n)) + ')'
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [id])
  return (
    <div className="meter" title="Level">
      <div ref={meter} />
    </div>
  )
}
