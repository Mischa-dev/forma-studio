import { noteDownload } from './demo/flag'
import { onPinch, wasTap } from './tap'
import { sliceEdits } from './players/model'
import { trimSource } from './tempoEdits'
import { clamp, type Clip } from './model'
import { fineSnap } from './zoom'

export function download(file: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  noteDownload(name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function drag(
  e: React.PointerEvent,
  move: (dx: number, dy: number, event: PointerEvent) => void,
  up?: (canceled?: boolean) => void,
) {
  if (e.button !== 0) return
  if (wasTap(e)) return up?.()
  e.preventDefault()
  const { pointerId, clientX, clientY } = e
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) move(ev.clientX - clientX, ev.clientY - clientY, ev)
  }
  const release = onPinch(e, () => {
    move(0, 0, e.nativeEvent)
    finish(undefined, true)
  })
  const finish = (ev?: Event, canceled?: boolean) => {
    // A second finger is not part of this drag.
    if (ev instanceof PointerEvent && ev.pointerId !== pointerId) return
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
    window.removeEventListener('blur', blur)
    release()
    up?.(canceled)
  }
  const blur = () => finish()
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
  window.addEventListener('blur', blur)
}
export function formatBeat(value: number, beats: number) {
  return [1 + Math.floor(value / beats), 1 + Math.floor(value % beats), 1 + Math.floor((value % 1) * 4)]
    .map((v) => String(v).padStart(2, '0'))
    .join('.')
}
export const vol = (v: number) => (v ? (20 * Math.log10(v)).toFixed(1) + ' dB' : '−∞ dB')
export function sliceClip(c: Clip, offset: number, duration: number, bpm: number): Clip {
  if (c.loop) {
    // A cut after the start can need two regions. See slices in regionLoops.
    if (offset > 1e-6) throw Error('Separate the loops before cutting this region.')
    const fadeOut = Math.min(duration, Math.max(0, (c.fadeOut || 0) - (c.duration - duration))) || undefined
    const kept = duration > c.loop + 1e-6
    return kept
      ? { ...c, duration, fadeOut }
      : { ...sliceClip({ ...c, duration: c.loop, loop: undefined }, 0, duration, bpm), fadeOut }
  }
  const notes = c.notes
    .filter((n) => n.start < offset + duration && n.start + n.duration > offset)
    .map((n) => {
      const start = Math.max(0, n.start - offset)
      return { ...n, start, duration: Math.min(n.start + n.duration - offset, duration) - start }
    })
  const source = Math.max(0, c.reverse ? c.duration - offset - duration : offset)
  const peaks = c.peaks?.slice(
    Math.floor((source / c.duration) * c.peaks.length),
    Math.ceil(((source + duration) / c.duration) * c.peaks.length),
  )
  return {
    ...c,
    start: c.start + offset,
    duration,
    peaks,
    notes,
    ...(c.player?.edits ? { player: sliceEdits(c.player, offset, duration) } : {}),
    // Notes hidden before the start belong to the piece that keeps that edge.
    ...(c.head && offset > 1e-6 ? { head: undefined } : {}),
    ...(c.fadeIn ? { fadeIn: Math.min(duration, Math.max(0, c.fadeIn - offset)) } : {}),
    ...(c.fadeOut
      ? { fadeOut: Math.min(duration, Math.max(0, c.fadeOut - (c.duration - offset - duration))) }
      : {}),
    ...(c.audio ? trimSource(c, source, duration, bpm) : {}),
  }
}
export function beatAt(e: { clientX: number }, el: Element, total: number, snap: number) {
  const r = el.getBoundingClientRect()
  snap = fineSnap(snap, total, r.width)
  return clamp(Math.round(((e.clientX - r.x) * total) / r.width / snap) * snap, 0, total)
}
export function persist<T>(id: string, data?: T): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('forma', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('sessions')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('sessions', data ? 'readwrite' : 'readonly')
      const sessions = tx.objectStore('sessions')
      const q = data ? sessions.put(data, id) : sessions.get(id)
      tx.oncomplete = () => {
        db.close()
        resolve(data || q.result)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
    request.onerror = () => reject(request.error)
  })
}
