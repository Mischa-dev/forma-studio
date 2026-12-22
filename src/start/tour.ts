import { useSyncExternalStore } from 'react'
import type { Workspace } from '../suite/model'

// The hands-on guide runs in one workspace at a time. Whether it has been
// seen is kept on this device, so it is only ever offered once.
let active: Workspace | '' = ''
const listeners = new Set<() => void>()
const key = 'forma-guided'
const seen = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
function change(next: Workspace | '') {
  active = next
  listeners.forEach((f) => f())
}
export const guided = (app: Workspace) => seen().includes(app)
export const startTour = (app: Workspace) => change(app)
export function endTour() {
  if (active)
    try {
      localStorage.setItem(key, JSON.stringify([...new Set([...seen(), active])]))
    } catch {}
  change('')
}
export const useTour = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    () => active,
  )
