import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { LoaderCircle, Pause, Play, X } from 'lucide-react'
import { type Item, accents, clamp, errorText, timecode } from '../suite/model'
import type { Workbench } from '../suite/workbench'
import type { View } from '../suite/geometry'
import { releaseMedia } from '../suite/media'
import { trackPointer } from '../suite/widgets'
import { barSize } from './media'
import { performance as perform, portion, projectOf } from './live'

/** Plays a song, sound or video on its card, without leaving the board. */
export default function LivePlayer({
  w,
  i,
  view,
  stop,
}: {
  w: Workbench
  i: Item
  view: View
  stop: () => void
}) {
  const src = w.d.sources.find((s) => s.id === i.source)
  const project = i.opens
  const video = i.type === 'video' || project?.kind === 'video'
  const from = project ? 0 : i.offset
  const [length, measure] = useState(project ? 0 : Math.min(i.duration, (src?.duration || 0) - i.offset))
  const [url, open] = useState(''),
    [t, time] = useState(from),
    [playing, state] = useState(false),
    [status, tell] = useState('Opening…'),
    [fault, warn] = useState('')
  const el = useRef<HTMLMediaElement>(null)
  const range = useRef({ from, to: from + length })
  range.current = { from, to: from + length }
  const version = projectOf(i)?.version
  const done = useRef(stop)
  done.current = stop
  useEffect(() => {
    const controller = new AbortController()
    let live = true,
      made = ''
    const address = project
      ? perform(i, controller.signal, (text) => live && tell(text)).then(({ file }) => {
          controller.signal.throwIfAborted()
          return (made = URL.createObjectURL(file))
        })
      : src
        ? w.media.files.url(src)
        : Promise.reject(
            Error('The file for this card is missing. Use File → Replace media to choose it again.'),
          )
    address
      .then((value) => {
        if (live) {
          open(value)
          tell('')
        }
      })
      .catch((e) => live && warn(errorText(e)))
    return () => {
      live = false
      controller.abort()
      if (made) URL.revokeObjectURL(made)
    }
  }, [project?.id, version, src?.id])
  useEffect(() => {
    const media = el.current
    if (!url || !media) return
    const begin = () => {
      if (project && Number.isFinite(media.duration)) {
        measure(media.duration)
        range.current.to = media.duration
      }
      media.currentTime = from
      // Rendering a song can outlast the click that started it.
      media.play().catch(() => state(false))
    }
    media.volume = project ? 1 : clamp(i.volume, 0, 1)
    media.onloadedmetadata = begin
    media.onplay = () => state(true)
    media.onpause = () => state(false)
    media.onended = () => done.current()
    media.onerror = () => warn('This browser can’t play the file. Try MP4, WebM, WAV or MP3.')
    media.src = url
    return () => {
      media.onloadedmetadata = media.onplay = media.onpause = media.onended = media.onerror = null
      releaseMedia(media)
    }
  }, [url])
  useEffect(() => {
    if (!playing) return
    let id = 0
    const tick = () => {
      const media = el.current
      if (!media) return
      time(media.currentTime)
      if (media.currentTime >= range.current.to - 0.01) {
        media.pause()
        done.current()
        return
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing])
  const toggle = () => {
    const media = el.current
    if (!media || !url) return
    if (media.paused) void media.play().catch((e) => warn(errorText(e)))
    else media.pause()
  }
  const { zoom } = view,
    k = i.scale * zoom,
    W = i.w * k,
    H = i.h * k
  const bar = Math.max(26, barSize(i).info * k),
    color = project ? accents[project.kind] : video ? '#b69ffc' : '#7be4c8'
  const at = portion(t, from, from + length),
    // The waveform on a sound card shows the whole file, not only the part in use.
    needle = project || !src?.duration ? undefined : (t / src.duration) * 100
  return (
    <div
      className="bd-live"
      role="group"
      aria-label={'Playing ' + (projectOf(i)?.name || i.name)}
      data-playing={playing}
      style={
        {
          left: view.x + i.x * zoom - W / 2,
          top: view.y + i.y * zoom - H / 2,
          width: W,
          height: H,
          transform: i.rotation ? 'rotate(' + i.rotation + 'deg)' : undefined,
          borderRadius: Math.min(i.radius ?? 14, i.h / 8, i.w / 8) * k,
          '--live': color,
          '--bar': bar + 'px',
        } as CSSProperties
      }
    >
      {video ? (
        <video
          ref={(e) => {
            el.current = e
          }}
          playsInline
          hidden={!url || !!fault}
          style={{ objectFit: project ? 'contain' : 'cover' }}
        />
      ) : (
        <audio
          ref={(e) => {
            el.current = e
          }}
        />
      )}
      {!video && needle !== undefined && <i className="bd-live-needle" style={{ left: needle + '%' }} />}
      <div className="bd-live-bar">
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={!url || !!fault}
          onClick={toggle}
        >
          {!url && !fault ? <LoaderCircle className="bd-live-wait" /> : playing ? <Pause /> : <Play />}
        </button>
        {fault || status ? (
          <span role="status">{fault || status}</span>
        ) : (
          <div
            className="bd-live-track"
            role="slider"
            tabIndex={0}
            aria-label="Position"
            aria-valuemin={0}
            aria-valuemax={Math.round(length)}
            aria-valuenow={Math.round(t - from)}
            aria-valuetext={timecode(t - from, 30, false)}
            onKeyDown={(e) => {
              const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key]
              if (!step || !el.current) return
              e.preventDefault()
              e.stopPropagation()
              time((el.current.currentTime = clamp(el.current.currentTime + step, from, from + length)))
            }}
            onPointerDown={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const seek = (x: number) => {
                if (el.current)
                  time((el.current.currentTime = from + clamp((x - box.left) / box.width, 0, 0.999) * length))
              }
              seek(e.clientX)
              trackPointer(e, (m) => seek(m.clientX))
            }}
          >
            <i style={{ width: at * 100 + '%' }} />
          </div>
        )}
        {url && !fault && W > 230 && <small>{timecode(t - from, 30, false)}</small>}
        <button type="button" aria-label="Stop" onClick={stop}>
          <X />
        </button>
      </div>
    </div>
  )
}
