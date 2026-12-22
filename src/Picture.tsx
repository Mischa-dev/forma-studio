import { useEffect, useRef, useState } from 'react'
import { readable } from './look/look'
import {
  Film,
  PanelRightClose,
  Volume2,
  VolumeX,
  Maximize,
  SkipBack,
  Play,
  Pause,
  StepBack,
  StepForward,
  Flag,
  HardDrive,
  ArrowRightLeft,
  Unlink,
  Link2,
  AlignStartVertical,
} from 'lucide-react'
import { type S, Btn } from './ui'
import { useBeat } from './studio'
import { clamp, type PictureLink } from './model'
import { timecode, errorText } from './suite/model'
import { linkedPicture, shelfFile } from './suite/storage'
import { engine } from './audio'
import { meter, timing } from './conductor'
import './picture.css'

function Preview({ s, picture }: { picture: PictureLink } & S) {
  const ref = useRef<HTMLVideoElement>(null)
  const [url, set] = useState(''),
    [failure, fail] = useState(''),
    [name, title] = useState('')
  const [hear, sound] = useState(false)
  const beat = useBeat(),
    { start, duration, fps } = picture
  const map = timing(s.project)
  const t = map.seconds(beat) - start
  const active = t >= 0 && t < duration
  const frame = clamp(t, 0, duration - 1 / fps)
  useEffect(() => {
    let alive = true,
      src = ''
    set('')
    fail('')
    title('')
    sound(false)
    void linkedPicture(picture.id)
      .then((id) => {
        if (!id) throw Error('Link your copy of the reference on this device.')
        return shelfFile(id)
      })
      .then((file) => {
        if (!alive) return
        if (!file.type.startsWith('video/')) throw Error('Choose a movie from the media shelf.')
        src = URL.createObjectURL(file)
        set(src)
        title(file.name)
      })
      .catch((e) => fail(errorText(e)))
    return () => {
      alive = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [picture.id, s.relink])
  useEffect(() => {
    const el = ref.current
    if (!el || !url) return
    let timer = 0,
      pending = false,
      dead = false
    const sync = () => {
      if (dead) return
      const time = map.seconds(s.playing ? engine.position() : s.beat()) - start
      const play = s.playing && !s.grid && time >= 0 && time < duration && engine.leadTime() <= 0.012
      if (!play && !el.paused) el.pause()
      if (el.readyState >= 1 && !el.seeking) {
        const next = clamp(time, 0, Math.max(0, Math.min(el.duration, duration) - 0.001))
        if (Math.abs(el.currentTime - next) > (play ? 0.075 : 0.45 / fps)) el.currentTime = next
      }
      if (play && el.paused && !pending && !el.error) {
        pending = true
        el.play()
          .catch((e) => {
            if (e.name !== 'AbortError' && !dead) {
              sound(false)
              s.tell('Press play to enable the picture monitor.')
            }
          })
          .finally(() => {
            pending = false
          })
      }
    }
    const tick = () => {
      sync()
      if (!dead && s.playing) timer = requestAnimationFrame(tick)
    }
    const refresh = () => {
      if (!s.playing) sync()
    }
    el.addEventListener('loadedmetadata', sync)
    el.addEventListener('seeked', refresh)
    tick()
    return () => {
      dead = true
      cancelAnimationFrame(timer)
      el.removeEventListener('loadedmetadata', sync)
      el.removeEventListener('seeked', refresh)
    }
  }, [s.playing, s.grid, url, map, start, duration, fps, s.playing ? 0 : beat])
  function seek(n: number) {
    if (s.recording || s.grid) return
    s.seek(map.beat(start + clamp(n, 0, duration)))
  }
  function step(by: number) {
    if (s.playing) s.stop()
    seek((Math.round(frame * fps) + by) / fps)
  }
  function align(at: number) {
    s.patch({ picture: { ...picture, start: clamp(at, -duration, 86400) } }, 'picture-shift')
  }
  const locked = s.recording || s.grid
  return (
    <>
      <div className="pic-view">
        {url && !failure ? (
          <video
            ref={ref}
            src={url}
            muted={!hear}
            playsInline
            preload="auto"
            aria-label="Scoring reference"
            onError={() => fail('Unable to play this reference. Try MP4 or WebM.')}
            onClick={() => !locked && s.togglePlay()}
            onDoubleClick={() => void ref.current?.requestFullscreen().catch(() => {})}
          />
        ) : (
          <div>{failure || 'Opening reference…'}</div>
        )}
        {url && !active && !failure && <span>{t < 0 ? 'Before picture' : 'End of picture'}</span>}
      </div>
      <div className="pic-data">
        <div className="pic-info">
          <b>{timecode(frame, fps)}</b>
          <span>/ {timecode(duration, fps)}</span>
          <span className="grow" />
          <span>{fps} FPS</span>
        </div>
        <input
          type="range"
          aria-label="Movie position"
          min={0}
          max={duration}
          step={1 / fps}
          value={frame}
          onChange={(e) => seek(+e.target.value)}
          disabled={locked}
        />
        <div className="pic-buttons">
          <Btn icon={SkipBack} label="Seek to picture start" onClick={() => seek(0)} disabled={locked} />
          <Btn icon={StepBack} label="Previous picture frame" onClick={() => step(-1)} disabled={locked} />
          <Btn
            icon={s.playing ? Pause : Play}
            label={s.playing ? 'Pause score' : 'Play score'}
            cls="pic-play"
            onClick={s.togglePlay}
            disabled={locked}
          />
          <Btn icon={StepForward} label="Next picture frame" onClick={() => step(1)} disabled={locked} />
          <div className="grow" />
          <Btn
            icon={hear ? Volume2 : VolumeX}
            label="Monitor reference sound"
            onClick={() => sound(!hear)}
            active={hear}
            disabled={!url}
          />
          <Btn
            icon={Maximize}
            label="Full screen picture"
            onClick={() => void ref.current?.requestFullscreen().catch(() => {})}
            disabled={!url}
          />
        </div>
        {name && <strong title={name}>{name}</strong>}
        {locked ? (
          <p>Close Live grid or finish recording to seek.</p>
        ) : (
          <p>
            Picture and its original sound are for monitoring only. Your exported mix contains the music
            tracks.
          </p>
        )}
      </div>
      <div className="pic-data">
        <div className="pic-info">
          <b>Sync</b>
          <span className="grow" />
          <span>{(start > 0 ? '+' : '') + Number(start.toFixed(3))} s</span>
        </div>
        <div className="pic-buttons">
          <Btn
            label="Move picture earlier"
            icon={StepBack}
            size={15}
            onClick={() => align(start - 1 / fps)}
          />
          <button onClick={() => align(map.seconds(s.beat()))}>
            <AlignStartVertical size={13} />
            Start here
          </button>
          <button onClick={() => align(0)}>Reset</button>
          <Btn
            label="Move picture later"
            icon={StepForward}
            size={15}
            onClick={() => align(start + 1 / fps)}
          />
        </div>
        <div className="pic-buttons">
          <button onClick={() => s.show('shelf')}>
            <Link2 size={14} />
            Link on device
          </button>
          <button
            onClick={() => {
              s.patch({ picture: undefined })
              s.showPicture(false)
            }}
          >
            <Unlink size={13} />
            Unlink
          </button>
        </div>
        <button onClick={() => s.show('linkVideo')}>
          <Film size={14} />
          {picture.video ? 'Linked Video project' : 'Link a Video project'}
        </button>
        <p>
          {picture.video
            ? 'Anyone with access to the linked Video project can build a monitor copy on their own device.'
            : 'The movie stays on this device. Collaborators can link their own copy with the same timing.'}
        </p>
      </div>
      <div className="pic-data">
        <div className="pic-info">
          <b>Cue markers</b>
          <div className="grow" />
          <button onClick={() => s.marker()}>
            <Flag size={13} />
            Add cue
          </button>
        </div>
        {(s.project.markers || []).map((m) => (
          <button
            className="pic-cue"
            key={m.id}
            onClick={() => s.seek(m.beat)}
            title={meter(s.project).position(m.beat) + ' · Double-click to rename'}
            onDoubleClick={() => s.marker(m.id)}
          >
            <Flag size={13} color={readable(m.color)} fill={readable(m.color)} />
            <span>{m.name}</span>
            <small>
              {map.seconds(m.beat) < start ? '−' : ''}
              {timecode(Math.abs(map.seconds(m.beat) - start), fps)}
            </small>
          </button>
        ))}
      </div>
      <div className="pic-data">
        <button onClick={() => s.show('send')}>
          <ArrowRightLeft size={14} />
          Send score to Video
        </button>
      </div>
    </>
  )
}
export default function Picture({ s }: S) {
  const p = s.project.picture
  return (
    <aside className="assistant pic-panel">
      <div className="assist-head">
        <Film size={16} />
        <b>Picture</b>
        <div className="grow" />
        <Btn icon={PanelRightClose} label="Hide picture" onClick={() => s.showPicture(false)} />
      </div>
      <div className="pic-body">
        {p ? (
          <Preview s={s} picture={p} />
        ) : (
          <div className="pic-data">
            <strong>Score to picture</strong>
            <p>
              Open a movie from the media shelf, or send a sequence from Video. The reference follows the
              studio playhead.
            </p>
            <button onClick={() => s.show('linkVideo')}>
              <Film size={15} />
              Link a Video project
            </button>
            <button onClick={() => s.show('shelf')}>
              <HardDrive size={15} />
              Open media shelf
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
