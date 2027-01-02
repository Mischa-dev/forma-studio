import { useSyncExternalStore } from 'react'

/** Which of the connected inputs a take keeps. */
export type Channels = 'auto' | '1' | '2' | 'stereo'
export type InputSettings = {
  /** Empty for the one the computer uses. */
  device: string
  label: string
  channels: Channels
  punch: boolean
  /** Seconds from playing a sound to getting it back, measured or typed for each input. */
  delays: Record<string, number>
}
const key = 'forma-recording-input'
const initial: InputSettings = { device: '', label: '', channels: 'auto', punch: false, delays: {} }
/** No real round trip is longer, even over Bluetooth. */
export const longest = 0.6

export function cleanInput(raw: unknown): InputSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<InputSettings>
  return {
    device: typeof v.device === 'string' ? v.device : '',
    label: typeof v.label === 'string' ? v.label : '',
    channels: ['auto', '1', '2', 'stereo'].includes(v.channels!) ? v.channels! : 'auto',
    punch: v.punch === true,
    delays: Object.fromEntries(
      Object.entries(v.delays && typeof v.delays === 'object' ? v.delays : {})
        .filter(([, n]) => typeof n === 'number' && n >= 0 && n <= longest)
        .slice(-20),
    ),
  }
}
let now: InputSettings | undefined
const watchers = new Set<() => void>()
export function inputSettings() {
  if (now) return now
  try {
    now = cleanInput(JSON.parse(localStorage.getItem(key) || '{}'))
  } catch {
    now = initial
  }
  return now
}
export function setInput(next: Partial<InputSettings>) {
  now = { ...inputSettings(), ...next }
  try {
    localStorage.setItem(key, JSON.stringify(now))
  } catch {
    // Private windows keep it until they close.
  }
  watchers.forEach((w) => w())
}
/** Delays are kept for each input by name, since browsers change the ids. */
export function setDelay(label: string, seconds: number | undefined) {
  const { [label]: _, ...rest } = inputSettings().delays
  setInput({ delays: seconds === undefined ? rest : { ...rest, [label]: seconds } })
}
export const useInput = () =>
  useSyncExternalStore((w) => {
    watchers.add(w)
    return () => watchers.delete(w)
  }, inputSettings)

/** What the browser says about the way out to the ears and back in from the microphone. */
export function estimatedDelay(ctx: AudioContext, stream?: MediaStream) {
  const track = stream?.getAudioTracks()[0]
  const input = Number((track?.getSettings() as { latency?: number } | undefined)?.latency) || 0
  const total = (ctx.baseLatency || 0) + (ctx.outputLatency || 0) + input
  return Math.min(longest, Math.max(0, total))
}
