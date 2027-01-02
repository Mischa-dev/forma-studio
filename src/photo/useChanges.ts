import { useState, useRef, useEffect } from 'react'

export function useChanges<T extends object>(initial: T, previous?: (current: T) => T | undefined) {
  const [settings, set] = useState(initial)
  const history = useRef({
    current: initial,
    back: [] as T[],
    forward: [] as T[],
    key: '',
    stamp: 0,
    pointer: undefined as number | undefined,
  })
  const h = history.current
  // One stroke or scrub is one undo step, even with pauses. Only keyboard
  // nudges use the short time window. The pointer can end outside the editor.
  function begin(e: React.PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return
    h.key = ''
    h.pointer = e.pointerId
  }
  useEffect(() => {
    function end(e: Event) {
      if (e instanceof PointerEvent && e.pointerId !== h.pointer) return
      h.pointer = undefined
      h.key = ''
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('blur', end)
    }
  }, [h])
  function modify(patch: Partial<T>, key = '') {
    // Pointer callbacks can live for many renders. Compare against the latest
    // edit, not the values captured at pointerdown.
    const keys = Object.keys(patch) as (keyof T)[]
    if (keys.every((k) => h.current[k] === patch[k])) return
    const now = performance.now()
    if (!key || key !== h.key || (h.pointer === undefined && now - h.stamp > 450)) {
      h.back.push(h.current)
      if (h.back.length > 60) h.back.shift()
    }
    h.forward = []
    h.key = key
    h.stamp = now
    h.current = { ...h.current, ...patch }
    set(h.current)
  }
  function travel(forward = false) {
    const a = forward ? h.forward : h.back,
      b = forward ? h.back : h.forward
    const step = a.pop() ?? (forward ? undefined : previous?.(h.current))
    if (step && step !== h.current) {
      b.push(h.current)
      h.key = ''
      h.current = step
      set(step)
    }
  }
  return { settings, modify, travel, begin, undo: !!h.back.length, redo: !!h.forward.length }
}
