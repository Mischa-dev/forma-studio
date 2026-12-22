import { startPinch } from './tap'
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

// How fingers work on a timeline, the same in Music, the piano roll and Video:
//   one finger scrolls, a tap does what a click does, holding and then dragging selects several,
//   and two fingers zoom. Something already selected moves when dragged.
const slop = 9
const holdTime = 420
/** Fingers on the screen now, so a second one cancels what the first had started. */
const down = new Set<number>()
const track = (e: PointerEvent) => {
  if (e.pointerType !== 'touch') return
  if (e.type === 'pointerdown') down.add(e.pointerId)
  else down.delete(e.pointerId)
}
// The server and the tests read modules that lead here, and have no window.
const browser = typeof window !== 'undefined'
if (browser)
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
    window.addEventListener(type, track as EventListener, true)

/** A React event is emptied after its handler. This keeps the parts a later drag needs. */
function keep<T extends Element>(e: ReactPointerEvent<T>, change: Partial<ReactPointerEvent<T>> = {}) {
  const kept = Object.create(e) as ReactPointerEvent<T>
  const { currentTarget, target } = e
  for (const [name, value] of Object.entries({ currentTarget, target, ...change }))
    Object.defineProperty(kept, name, { value, configurable: true, writable: true })
  return kept
}
/**
 * Leave a finger free to scroll, and act only once it turns out to be a tap or a hold.
 * Returns false for a mouse or pen, which act at once as they always did.
 */
export function onFinger<T extends Element>(
  e: ReactPointerEvent<T>,
  tap: (e: ReactPointerEvent<T>) => void,
  hold?: (e: ReactPointerEvent<T>) => void,
  holding: Partial<ReactPointerEvent<T>> = {},
) {
  if (e.pointerType !== 'touch') return false
  if (down.size > 1) return true
  const { pointerId, clientX, clientY } = e
  const kept = keep(e, { tapped: true } as object),
    el = e.currentTarget
  let held = false
  // Once held, the finger draws a box and the timeline stays still.
  const still = (ev: TouchEvent) => {
    if (held && ev.cancelable) ev.preventDefault()
  }
  const finish = () => {
    clearTimeout(timer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    if (!held) el.removeEventListener('touchmove', still as EventListener)
  }
  const move = (ev: PointerEvent) => {
    if (down.size > 1 || (ev.pointerId === pointerId && Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > slop))
      finish()
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    finish()
    if (ev.type === 'pointerup' && down.size <= 1) tap(kept)
  }
  const timer = setTimeout(() => {
    if (!hold || down.size > 1) return finish()
    held = true
    finish()
    navigator.vibrate?.(8)
    const end = () => {
      el.removeEventListener('touchmove', still as EventListener)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    hold(keep(e, { currentTarget: el, target: kept.target, ...holding }))
  }, holdTime)
  el.addEventListener('touchmove', still as EventListener, { passive: false })
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  return true
}

/** Two fingers zoom around the point between them and move the view with it. */
export function usePinch(
  ref: RefObject<HTMLElement | null>,
  zoom: (factor: number, clientX: number) => void,
  key?: unknown,
) {
  const latest = useRef(zoom)
  latest.current = zoom
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let last: { gap: number; x: number; y: number } | undefined
    const read = ([a, b]: TouchList) => ({
      gap: Math.max(24, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    })
    const start = (e: TouchEvent) => {
      // A finger on a control elsewhere is not half of a pinch.
      const both = e.touches.length === 2 && Array.from(e.touches).every((t) => el.contains(t.target as Node))
      last = both ? read(e.touches) : undefined
      if (both && e.type === 'touchstart') startPinch(el)
    }
    const move = (e: TouchEvent) => {
      if (!last || e.touches.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const now = read(e.touches)
      el.scrollLeft -= now.x - last.x
      el.scrollTop -= now.y - last.y
      if (Math.abs(now.gap - last.gap) > 0.5) latest.current(now.gap / last.gap, now.x)
      last = now
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', start, { passive: true })
    el.addEventListener('touchcancel', start, { passive: true })
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', start)
      el.removeEventListener('touchcancel', start)
    }
  }, [ref, key])
}

// Safari on an iPhone or iPad never sends the event that opens a menu after a long press.
const apple =
  browser &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
if (apple) {
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !e.isPrimary || !(e.target instanceof Element)) return
    if (e.target.closest('input,textarea,select,[contenteditable]')) return
    const { target, clientX, clientY, pointerId } = e
    const stop = () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > slop) stop()
    }
    const timer = setTimeout(() => {
      stop()
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, button: 2 })
      Object.defineProperties(menu, { clientX: { value: clientX }, clientY: { value: clientY } })
      if (target.dispatchEvent(menu)) return
      // The finger lifting must not also press what is under it.
      const quiet = (ev: Event) => {
        ev.preventDefault()
        ev.stopPropagation()
      }
      window.addEventListener('click', quiet, { capture: true, once: true })
      window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', quiet, true), 60), {
        once: true,
      })
    }, 520)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  })
  // Typing in a small field would otherwise zoom the page in and leave it there.
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover')
}
