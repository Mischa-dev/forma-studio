import { useEffect, useRef } from 'react'
import { StepInput } from './stepInput'
import type { Clip } from './model'
import { loopCore } from './regionLoops'
import { meter } from './conductor'
import { useBeat } from './studio'
import type { S } from './ui'

/** Listens for notes while it is on screen, and says which keys do what. */
export function StepBar({ s, clip, step }: S & { clip: Clip; step: number }) {
  const latest = useRef({ s, clip, step })
  latest.current = { s, clip, step }
  useEffect(() => {
    /** The clip as it is now. Two notes of a chord can arrive before the next draw. */
    const live = () => {
      const { s, clip } = latest.current
      const track = s.current.current.tracks.find((t) => t.id === s.track.id)
      const region = track?.clips.find((c) => c.id === clip.id)
      return track && region ? { track, region, core: loopCore(region) } : undefined
    }
    const input = new StepInput({
      position: () => latest.current.s.beat() - latest.current.clip.start,
      seek(beat) {
        const { s, clip } = latest.current
        if (!s.playing && !s.recording) s.seek(clip.start + beat)
      },
      step: () => latest.current.step,
      edit(change, group) {
        const { s } = latest.current,
          now = live()
        return !!now && s.modClip(now.track, now.region, { notes: change(now.core.notes) }, group)
      },
      room(end, group) {
        const { s } = latest.current,
          now = live()
        if (!now) return false
        const { region, track, core } = now
        if (end <= core.duration + 1e-6) return true
        const last = region.start + end
        const wall = Math.min(
          32768,
          ...track.clips
            .filter((c) => c.id !== region.id && c.start >= region.start + region.duration - 1e-6)
            .map((c) => c.start),
        )
        if (region.loop || last > wall + 1e-6) {
          s.tell(
            region.loop
              ? 'This is the end of the loop.'
              : 'The next clip starts here. Move it to keep going.',
          )
          return false
        }
        const p = s.current.current
        const duration = Math.min(wall, Math.max(last, meter(p).ceil(last))) - region.start
        return s.modClip(track, region, { duration }, group)
      },
    })
    const { s } = latest.current
    s.stepNote.current = (pitch, velocity) =>
      velocity > 0 ? input.press(pitch, velocity) : input.release(pitch)
    const keys = (e: KeyboardEvent) => {
      const { s } = latest.current
      const el = e.target
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.isComposing ||
        s.playing ||
        s.recording ||
        s.busy ||
        s.dialog ||
        document.querySelector('dialog[open],.menu') ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLInputElement
      )
        return
      if (e.key === 'ArrowRight') input.forward()
      else if (e.key === 'ArrowLeft') input.back()
      else if (e.key === 'Backspace') input.erase()
      else if (e.key === 'Escape') s.setStepping(false)
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', keys, true)
    return () => {
      s.stepNote.current = null
      window.removeEventListener('keydown', keys, true)
    }
  }, [])
  // Start inside the clip and on the grid, also after playback stops between two steps.
  useEffect(() => {
    const { s, clip, step } = latest.current
    if (s.playing || s.recording) return
    const at = Math.round((s.beat() - clip.start) / step) * step
    s.seek(clip.start + (at < 0 || at > clip.duration ? 0 : at))
  }, [s.playing, s.recording])
  return (
    <div className="pr-step-bar" role="status">
      <b>Step recording</b>
      <span>Play a note or chord to add it at the playhead.</span>
      <span>
        <kbd>→</kbd> rest, or longer while you hold a note
      </span>
      <span>
        <kbd>←</kbd> back
      </span>
      <span>
        <kbd>⌫</kbd> remove the last
      </span>
      {!s.prefs.typing && !s.midi && s.keyFor('typing') && (
        <span>
          <kbd>{s.keyFor('typing')}</kbd> play from this keyboard
        </span>
      )}
      <button onClick={() => s.setStepping(false)}>Done</button>
    </div>
  )
}
/** Where the next note goes and how long it will be. */
export function StepCell({ clip, step }: { clip: Clip; step: number }) {
  const at = useBeat() - clip.start
  const cell = useRef<HTMLDivElement>(null)
  // Keep the next step in view.
  useEffect(() => {
    const el = cell.current,
      view = el?.closest('.pr-viewport')
    if (!el || !view) return
    const { left, width } = el.getBoundingClientRect(),
      box = view.getBoundingClientRect()
    const start = box.left + view.querySelector('.pr-corner')!.clientWidth
    if (left < start || left + width > box.right) view.scrollLeft += left - start - (box.right - start) / 4
  }, [at])
  if (at < -1e-6 || at >= clip.duration - 1e-6) return null
  return (
    <div
      ref={cell}
      className="pr-step-cell"
      style={{
        left: (at / clip.duration) * 100 + '%',
        width: (Math.min(step, clip.duration - at) / clip.duration) * 100 + '%',
      }}
    />
  )
}
