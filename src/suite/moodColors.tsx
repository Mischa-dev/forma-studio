import { useSyncExternalStore } from 'react'

// Colors from a moodboard that every color picker on this device offers first.
export type ColorSource = { id: string; name: string; colors: string[] }
const key = 'forma-mood-colors'
let saved: string | null = null,
  value: ColorSource | undefined
export function colorSource() {
  let text: string | null = null
  try {
    text = localStorage.getItem(key)
  } catch {}
  if (text === saved) return value
  saved = text
  value = undefined
  try {
    const v = JSON.parse(text || 'null') as ColorSource | null
    if (v && typeof v.id === 'string' && Array.isArray(v.colors))
      value = {
        id: v.id,
        name: String(v.name),
        colors: v.colors.filter((c) => /^#[\da-f]{6}$/i.test(c)).slice(0, 24),
      }
  } catch {}
  return value
}
const listeners = new Set<() => void>()
export function showColors(next?: ColorSource) {
  try {
    if (next) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
  } catch {}
  listeners.forEach((fn) => fn())
}
export const useColorSource = () =>
  useSyncExternalStore((fn) => {
    listeners.add(fn)
    window.addEventListener('storage', fn)
    return () => {
      listeners.delete(fn)
      window.removeEventListener('storage', fn)
    }
  }, colorSource)
/** The browser's own color pickers read their suggestions from here. */
export function MoodColors() {
  const source = useColorSource()
  return (
    <datalist id="forma-mood-colors">
      {source?.colors.map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  )
}
