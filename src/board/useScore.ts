import { useRef, useState, useEffect } from 'react'
import type { Workbench } from '../suite/workbench'
import { errorText } from '../suite/model'
import { releaseMedia } from '../suite/media'
import { cue, soundtrackLevel } from './media'

/** Screening uses the same in, out, repeat and fade settings as Video.
 * Use range playback so a board can present a long song without decoding it. */
export function useScore(w: Workbench, playing: boolean, time: number, total: number) {
  const value = cue(w.d)
  const [muted, mute] = useState(false),
    [error, warn] = useState('')
  const [media, set] = useState<HTMLAudioElement>()
  const busy = useRef(false)
  const enabled = !!value && !muted
  useEffect(() => {
    if (!value) return
    let live = true
    const el = new Audio()
    el.preload = 'auto'
    el.onerror = () => {
      if (live) warn('Could not play ' + value.item.name)
    }
    warn('')
    void w.media.files
      .url(value.src)
      .then((url) => {
        if (live) {
          el.src = url
          set(el)
        }
      })
      .catch((e) => live && warn(errorText(e)))
    return () => {
      live = false
      el.onerror = null
      releaseMedia(el)
      busy.current = false
    }
  }, [value?.src.id, w])
  useEffect(() => {
    if (!media) return
    if (!playing || !enabled || !value || error) {
      if (!media.paused) media.pause()
      return
    }
    const { at, volume, active } = soundtrackLevel(value.sound, time, total)
    if (!active) {
      if (!media.paused) media.pause()
      return
    }
    media.volume = volume
    if (
      !media.seeking &&
      (Math.abs(at - media.currentTime) > 0.082 ||
        (media.paused && !busy.current && Math.abs(at - media.currentTime) > 0.015))
    )
      media.currentTime = at
    if (media.paused && !busy.current) {
      busy.current = true
      media
        .play()
        .catch((e) => {
          if (e.name !== 'AbortError') warn('Enable sound to play the soundtrack.')
        })
        .finally(() => (busy.current = false))
    }
  }, [time, media, enabled, playing, value?.item, error, total])
  return {
    available: !!value,
    muted: !enabled || !!error,
    error,
    toggle: () => {
      if (error) {
        warn('')
        mute(false)
        if (media && playing) void media.play().catch(() => {})
      } else mute(!muted)
    },
  }
}
