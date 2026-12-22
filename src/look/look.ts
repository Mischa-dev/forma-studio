import { useSyncExternalStore } from 'react'
import { lightOf } from './light'
import { setSize } from './size'

export const themes = ['Dark', 'Light', 'Match device'] as const
export type Theme = (typeof themes)[number]
export const sizes = [80, 90, 100, 110, 125, 150, 175] as const
export const tones = { Lime: '#c0fa69', Sky: '#80d6ff', Iris: '#beacff', Rose: '#ffa1be', Mango: '#ffac6c' }
export type Tone = keyof typeof tones
export type Look = { theme: Theme; size: number; accent: Tone }

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private windows can refuse storage. The choice still holds until the page closes.
  }
}
const oneOf = <T,>(list: readonly T[], value: unknown, fallback: T) =>
  list.includes(value as T) ? (value as T) : fallback
const load = (): Look => ({
  theme: oneOf(themes, read('forma-theme'), 'Dark'),
  size: oneOf<number>(sizes, Number(read('forma-size')), 100),
  accent: oneOf(Object.keys(tones) as Tone[], read('forma-accent'), 'Lime'),
})
let look = load()
const device = matchMedia('(prefers-color-scheme: light)')
const listeners = new Set<() => void>()
let light = false

/** Both versions of a color, for an inline style or an SVG attribute. */
export const themed = (hex: string) => `light-dark(${lightOf(hex)}, ${hex})`
/** Someone's own color as text or an icon, deepened on white until it reads. */
export const readable = (color: string) => `light-dark(oklch(from ${color} min(l, 0.48) c h), ${color})`
/** The version for the current theme, for drawing on a canvas. */
export const tone = (hex: string) => (light ? lightOf(hex) : hex)
export const isLight = () => light

function paint() {
  light = look.theme === 'Light' || (look.theme === 'Match device' && device.matches)
  const root = document.documentElement
  root.dataset.theme = light ? 'light' : 'dark'
  root.style.setProperty('--lime', themed(tones[look.accent]))
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', light ? lightOf('#161719') : '#161719')
  setSize(look.size / 100)
  for (const tell of listeners) tell()
}
export function setLook(change: Partial<Look>) {
  look = { ...look, ...change }
  keep('forma-theme', look.theme)
  keep('forma-size', String(look.size))
  keep('forma-accent', look.accent)
  paint()
}
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
export const useLook = () => useSyncExternalStore(subscribe, () => look)
/** Redraw a canvas when the theme changes. */
export const useLight = () => useSyncExternalStore(subscribe, isLight)

paint()
device.addEventListener('change', paint)
// Another window of Forma changed it.
window.addEventListener('storage', (e) => {
  if (e.key && !/^forma-(theme|size|accent)$/.test(e.key)) return
  look = load()
  paint()
})
export const openLook = () => window.dispatchEvent(new Event('forma:look'))
