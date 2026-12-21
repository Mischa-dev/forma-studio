import type { PointerEvent } from 'react'
import type { Studio } from './studio'
import type { Track } from './model'
import { uid } from './model'

/** Option-click on Solo, as in Logic: hear one track alone, or clear every solo. */
export function soloAlone(s: Studio, t: Track) {
  s.patch({
    tracks: s.current.current.tracks.map((x) => ({ ...x, solo: x.id === t.id && !t.solo })),
  })
}

type Switch = 'mute' | 'solo'
const kinds: Switch[] = ['mute', 'solo']
/** Press a Mute or Solo button and drag over other tracks to give them the same
 * state. The first button keeps its normal click when the pointer stays on it. */
export function swipeSwitches(e: PointerEvent<HTMLElement>, s: Studio, t: Track) {
  if (e.button || e.pointerType === 'touch' || e.altKey) return
  const from = (e.target as Element).closest<HTMLElement>('[data-switch]')
  const kind = kinds.find((k) => k === from?.dataset.switch)
  if (!from || !kind) return
  const value = !t[kind],
    group = uid(),
    done = new Set<string>()
  const set = (id: string) => {
    if (done.has(id)) return
    done.add(id)
    const track = s.current.current.tracks.find((x) => x.id === id)
    if (track && !!track[kind] !== value) s.modTrack(track, { [kind]: value }, group)
  }
  const move = (ev: globalThis.PointerEvent) => {
    const el = document
      .elementFromPoint(ev.clientX, ev.clientY)
      ?.closest<HTMLElement>('[data-switch="' + kind + '"]')
    const id = el?.closest<HTMLElement>('[data-switches]')?.dataset.switches
    if (!id || (id === t.id && !done.size)) return
    set(t.id)
    set(id)
  }
  const finish = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
    // A drag that comes back to the first button must not switch it again.
    if (done.size) {
      const stop = (ev: Event) => ev.stopPropagation()
      window.addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', stop, true))
    }
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
}
