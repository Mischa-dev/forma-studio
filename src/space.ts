import { useSyncExternalStore } from 'react'
import { home } from './home'
import { demo } from './demo/flag'

// Browser storage is "best effort" until a site asks to keep it: when a disk
// fills up, the browser may clear every project here at once.
export type Space = { used: number; left?: number; protected?: boolean; low: boolean; full: boolean }
const lowSpace = 500 * 1024 * 1024
const asked = 'forma:protect-storage:v1'
let state: Space = { used: 0, low: false, full: false }
const listeners = new Set<() => void>()
function set(next: Partial<Space>) {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export const useSpace = () => useSyncExternalStore(subscribe, () => state)

// Recent Chrome always reports about 10 GB left, whatever the disk holds. A
// studio running on this computer knows better. Elsewhere, a refused write is
// the only real sign in Chrome. See spaceError.
async function diskSpace() {
  if (demo || home.hosted || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return Infinity
  try {
    const response = await fetch('/api/space', { cache: 'no-store' })
    const { free } = await response.json()
    return response.ok && Number.isFinite(free) ? (free as number) : Infinity
  } catch {
    return Infinity
  }
}

export async function checkSpace() {
  try {
    const [estimate, kept, disk] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted(),
      diskSpace(),
    ])
    const allowed = estimate.quota === undefined ? Infinity : estimate.quota - (estimate.usage ?? 0)
    const left = Number.isFinite(Math.min(allowed, disk)) ? Math.min(allowed, disk) : undefined
    set({
      used: estimate.usage ?? 0,
      left,
      protected: kept,
      low: left !== undefined && left < lowSpace,
    })
  } catch {
    // Older browsers and plain HTTP addresses offer no storage information.
  }
}

export async function protectStorage() {
  try {
    const kept = await navigator.storage.persist()
    set({ protected: kept })
    return kept
  } catch {
    return false
  }
}

let checked = 0
let requested = false
// Called after each successful device save. Ask only once there is something to
// protect and the person has done something here, since Firefox shows a prompt.
export function savedToDevice() {
  if (state.full) set({ full: false })
  if (Date.now() - checked > 60000) {
    checked = Date.now()
    void checkSpace()
  }
  if (requested || navigator.userActivation?.hasBeenActive === false) return
  requested = true
  try {
    // Chrome decides silently and may agree later, so ask again another day.
    const last = Number(localStorage.getItem(asked)) || 0
    if (Date.now() - last < 24 * 3600000) return
    localStorage.setItem(asked, String(Date.now()))
  } catch {}
  void protectStorage()
}

export const outOfSpace = (e: unknown) => (e as DOMException | null)?.name === 'QuotaExceededError'
export function spaceError(e: DOMException | null) {
  if (!outOfSpace(e)) return e || new Error('Storage unavailable. Check your browser space.')
  set({ full: true })
  return Error('This device is out of space. Free some up, then retry, or download a copy.')
}

export const size = (bytes: number) =>
  bytes < 1e6
    ? 'Under 1 MB'
    : bytes < 1e9
      ? Math.round(bytes / 1e6) + ' MB'
      : (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0) + ' GB'
