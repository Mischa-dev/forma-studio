import { useEffect, useRef, type ReactNode, type CSSProperties, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  AudioLines,
  AudioWaveform,
  Drum,
  Guitar,
  Layers,
  Mic,
  Music4,
  Piano,
  Waves,
  Wind,
  KeyboardMusic,
  type LucideIcon,
} from 'lucide-react'
import type { Track, Instrument } from './model'
import type { Studio } from './studio'
import { engine } from './audio'
import { onScreen } from './visible'
import { useButtonPanel } from './suite/useButtonPanel'
export type S = { s: Studio }
export const instruments: Record<Instrument, [string, LucideIcon, string]> = {
  lead: ['Synth Lead', KeyboardMusic, 'Bright, wide electronic melodies'],
  piano: ['Electric Piano', Piano, 'FluidR3 · sampled electric keys'],
  drums: ['Drum Kit', Drum, 'Big Studio · 22 recorded pads'],
  bass: ['Sub Bass', Waves, 'Deep bass lines and 808s'],
  pad: ['Atmospheric Pad', Layers, 'Slow, layered synth textures'],
  guitar: ['Acoustic Guitar', Guitar, 'Recorded steel strings, soft to loud'],
  pluck: ['Pluck', AudioLines, 'Short, percussive synth tones'],
  audio: ['Audio', Mic, 'Record a mic or import audio'],
}
/** Recorded instruments offered beside the basic track types. */
export const studioStarters: [program: number, label: string, icon: LucideIcon, info: string][] = [
  [128, 'Grand Piano', Piano, 'Concert grand, recorded soft to loud'],
  [130, 'String Section', Music4, 'Violins, violas, cellos and bass'],
  [147, 'Brass Section', Wind, 'Trumpet, horn, trombone and tuba'],
  [144, 'Finger Bass', Guitar, 'Electric bass played with the fingers'],
]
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
  onContextMenu,
  active,
  disabled,
  cls = '',
  size = 17,
  toggles,
  children,
}: {
  icon?: LucideIcon
  label: string
  onClick?: (e: MouseEvent) => void
  onContextMenu?: (e: MouseEvent) => void
  disabled?: boolean
  active?: boolean
  cls?: string
  size?: number
  /** A track switch that can be swiped across several tracks. */
  toggles?: 'mute' | 'solo'
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      className={'btn ' + cls + (active ? ' active' : '')}
      data-hint={label}
      data-switch={toggles}
      onClick={onClick}
      onContextMenu={onContextMenu}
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
  const { open, close, button: target, triggerProps, panelProps } = useButtonPanel(label)
  const rect = target.current?.getBoundingClientRect()
  return (
    <>
      <button className={cls + ' menu-opener'} data-hint={label} {...triggerProps}>
        {button}
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            {...panelProps}
            className="menu"
            onClick={(e) => {
              if ((e.target as Element).closest('button')) close()
            }}
            style={{
              ...(align === 'right'
                ? {
                    right: Math.max(6, Math.min(window.innerWidth - rect.right, window.innerWidth - 226)),
                  }
                : {
                    left: Math.max(5, Math.min(rect.left, window.innerWidth - 226)),
                  }),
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
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = box.current!.firstElementChild as HTMLElement
    let shown = -1
    return onScreen(box.current!, () => {
      const n = Math.max(0, Math.min(1, engine.level(id)))
      if (n !== shown) bar.style.transform = 'scaleY(' + n + ')'
      shown = n
    })
  }, [id])
  return (
    <div className="meter" title="Level" ref={box}>
      <div />
    </div>
  )
}
