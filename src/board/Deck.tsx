import { useState, useRef, useEffect } from 'react'
import {
  Play,
  Pause,
  Repeat,
  Headphones,
  AudioLines,
  Camera,
  Film,
  Images,
  LoaderCircle,
  SkipBack,
  Clapperboard,
} from 'lucide-react'
import { type Item, type Source, timecode, clamp, round, errorText, item, fit } from '../suite/model'
import { type WorkProps, type Workbench } from '../suite/workbench'
import { IconButton, Modal, Num, Slider, Help, trackPointer } from '../suite/widgets'
import { openVideo, releaseMedia, encode, sourceItem, safeFilename } from '../suite/media'
import { story } from '../suite/shotPlan'
import { enclose, bounds } from '../suite/geometry'
import { videoPicture, isClip, cue, cardTrim } from './media'
import { Wave } from './Wave'
import './deck.css'

type Props = WorkProps & {
  id: string
  focus: (q: Item) => void
  open: (id: string) => void
  close: () => void
  timing: () => void
}
export default function Deck(props: Props) {
  const i = props.w.d.items.find((q) => q.id === props.id && isClip(q))
  const src = props.w.d.sources.find((s) => s.id === i?.source)
  if (!i || !src)
    return (
      <Modal title="Reference player" close={props.close}>
        <Help>Reference unavailable. Choose another card.</Help>
      </Modal>
    )
  return <DeckItem key={i.id + ':' + src.id} {...props} i={i} src={src} />
}
// Keep each extracted frame as an ordinary image on the board. Animatic
// export, shot lists, cover art and the layer copier can all reuse it.
async function extractFrames(
  w: Workbench,
  i: Item,
  s: Source,
  times: number[],
  sequence: boolean,
  duration: number,
  signal: AbortSignal,
  set: (n: number) => void,
) {
  const name = safeFilename(i.name.replace(/\.[a-z0-9]{2,6}$/i, '')).slice(0, 112)
  const video = openVideo(await w.media.files.url(s))
  const frames = story(w.d)
  const order = Math.max(0, ...frames.map((f) => f.order || 0))
  const layers: Item[] = [],
    sources: Source[] = []
  const area = enclose(w.d.items.filter((q) => !q.from).map(bounds))
  const dim = fit(s.width, s.height, 760, 520)
  const cols = Math.ceil(Math.sqrt(((times.length * dim.h) / dim.w) * 1.52))
  if (times.length + w.d.sources.length > 500 || w.d.items.length + times.length * (sequence ? 2 : 1) > 3000)
    throw Error('Choose fewer shots to stay within the board limits.')
  try {
    for (const [j, t] of times.entries()) {
      signal.throwIfAborted()
      set(j + 1)
      const c = await videoPicture(video, t, Math.min(2560, Math.max(s.width, s.height)))
      const blob = await encode(c, 'image/png')
      const title = (name || 'Frame') + ' ' + timecode(t, w.d.fps).replace(/:/g, '-')
      const src = await w.media.add(new File([blob], title + '.png', { type: blob.type }))
      sources.push(src)
      const pos = sequence
        ? {
            x: area.x + dim.w / 2 + (j % cols) * (dim.w + 50),
            y: area.y + area.h + dim.h / 2 + 115 + Math.floor(j / cols) * (dim.h + 91),
          }
        : { x: i.x + (i.w * i.scale) / 2 + dim.w / 2 + 40, y: i.y }
      if (sequence)
        layers.push(
          item('frame', name + ' · ' + String(j + 1).padStart(2, '0'), {
            ...dim,
            ...pos,
            duration: clamp(duration, 0.04, 3600),
            order: order + j + 1,
          }),
        )
      layers.push(sourceItem(src, w.d, { ...dim, ...pos }))
    }
    signal.throwIfAborted()
    w.add(layers, sequence ? 'Build storyboard from video' : 'Pin still', {
      sources: [...w.d.sources, ...sources],
    })
    return layers.filter((q) => !sequence || q.type === 'frame')
  } catch (e) {
    for (const s of sources) if (!w.d.sources.some((q) => q.id === s.id)) w.media.discard(s.id)
    throw e
  } finally {
    releaseMedia(video)
  }
}
function DeckItem({ w, id, close, focus, open, timing, i, src }: Props & { i: Item; src: Source }) {
  const { d, s } = w,
    all = d.items.filter(isClip),
    score = d.score?.item === i.id,
    audio = i.type === 'audio'
  const [source, url] = useState(''),
    [t, time] = useState(i.offset),
    [playing, state] = useState(false),
    [loop, repeat] = useState(true),
    [error, warn] = useState('')
  const [count, number] = useState('6'),
    [busy, wait] = useState(0)
  const [ready, loaded] = useState(false)
  const job = useRef<AbortController>(undefined)
  const el = useRef<HTMLMediaElement | null>(null),
    live = useRef(true)
  const a = clamp(i.offset, 0, Math.max(0, src.duration - 0.001)),
    b = Math.min(a + i.duration, src.duration),
    fps = d.fps
  const tc = (t: number) => timecode(t, fps)
  const marker = useRef({ a, b, loop })
  marker.current = { a, b, loop }
  const set = (v: Partial<Item>, key = '') => {
    if (!i.locked) s.patch(i.id, v, 'Edit reference', key && i.id + key)
  }
  function bed(v: Partial<NonNullable<typeof d.score>> = {}) {
    const before = score ? d.score : undefined
    s.update(
      { score: { repeat: false, fade: 0.2, ...before, item: i.id, ...v } },
      'Set soundtrack',
      Object.keys(v).length ? 'bed' : '',
    )
  }
  useEffect(() => {
    live.current = true
    void w.media.files
      .url(src)
      .then((value) => {
        if (live.current) url(value)
      })
      .catch((e) => warn(errorText(e)))
    return () => {
      live.current = false
      job.current?.abort()
    }
  }, [w, src.id])
  useEffect(() => {
    if (!source) return
    const element = el.current!
    const init = () => {
      loaded(true)
      element.currentTime = a
    }
    const fail = () => warn('This browser can’t play the file. Try MP4, WebM, WAV or MP3.')
    element.src = source
    element.volume = clamp(i.volume, 0, 1)
    if (element.readyState > 0) init()
    else element.onloadedmetadata = init
    element.onerror = fail
    element.onplay = () => state(true)
    element.onpause = () => state(false)
    element.onended = () => {
      if (marker.current.loop) {
        element.currentTime = marker.current.a
        void element.play().catch(fail)
      }
    }
    element.onseeked = () => time(element.currentTime)
    return () => {
      element.onerror =
        element.onloadedmetadata =
        element.onplay =
        element.onpause =
        element.onended =
        element.onseeked =
          null
      releaseMedia(element)
    }
  }, [source])
  useEffect(() => {
    if (el.current) el.current.volume = clamp(i.volume, 0, 1)
  }, [i.volume])
  useEffect(() => {
    if (!playing) return
    const element = el.current!
    let id = 0
    const tick = () => {
      if (!element.seeking && element.currentTime >= marker.current.b - 0.005) {
        if (marker.current.loop) element.currentTime = marker.current.a
        else {
          element.pause()
          time(marker.current.b)
          return
        }
      }
      time(element.currentTime)
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [playing])
  function seek(v: number) {
    if (el.current) el.current.currentTime = clamp(v, 0, src.duration)
    time(v)
  }
  function toggle() {
    const target = el.current
    if (!target || busy) return
    if (!target.paused) target.pause()
    else {
      if (target.currentTime < a || target.currentTime >= b - 0.01) seek(a)
      void target.play().catch((e) => warn(errorText(e)))
    }
  }
  function trim(x: number, y: number, key = '') {
    if (i.locked) return
    const q = cardTrim(i, src, x, y)
    set(q, key)
    if (t < x || t > y) seek(q.offset)
  }
  function handle(e: React.PointerEvent, side: 'in' | 'out') {
    const r = e.currentTarget.parentElement!.getBoundingClientRect()
    trackPointer(e, (ev) => {
      const at = clamp((ev.clientX - r.x) / r.width, 0, 1) * src.duration
      if (side === 'in') {
        const x = Math.min(b - 0.05, at)
        trim(x, b, side)
        seek(Math.max(0, x))
      } else {
        const y = Math.max(at, a + 0.05)
        trim(a, y, side)
        seek(Math.min(src.duration, y))
      }
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        busy
      )
        return
      if (e.key === ' ') {
        e.preventDefault()
        toggle()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        seek(clamp(t + (e.key === 'ArrowLeft' ? -1 : 1) / fps, 0, src.duration))
      }
      if (e.key === 'i') trim(Math.min(t, b - 0.05), b)
      if (e.key === 'o') trim(a, Math.max(t, a + 0.05))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function extract(sequence: boolean) {
    const n = sequence ? +count : 1
    const times = sequence ? Array.from({ length: n }, (_, j) => a + ((b - a) * (j + 0.5)) / n) : [t]
    el.current?.pause()
    const controller = (job.current = new AbortController())
    warn('')
    wait(1)
    try {
      const added = await extractFrames(w, i, src, times, sequence, (b - a) / n, controller.signal, wait)
      focus(added[0])
      if (sequence) s.select(added.map((q) => q.id))
      close()
    } catch (e) {
      if (!controller.signal.aborted) warn(errorText(e))
    } finally {
      wait(0)
    }
  }
  const scoreValid = !!cue(d)
  return (
    <Modal title="Reference player" subtitle="FORMA / BOARDS" width={790} close={close} cls="br-player">
      <div className="s-strip br-select">
        {audio ? <Headphones size={17} /> : <Film size={17} />}
        <select aria-label="Choose reference" value={id} onChange={(e) => open(e.target.value)}>
          {all.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
        <small>{audio ? 'AUDIO' : src.width + ' × ' + src.height}</small>
      </div>
      {audio ? (
        <audio
          ref={(e) => {
            el.current = e
          }}
          preload="metadata"
        />
      ) : (
        <video
          ref={(e) => {
            el.current = e
          }}
          preload="auto"
          playsInline
          aria-label="Reference video"
          onClick={toggle}
        />
      )}
      <Wave src={src} url={audio ? undefined : source} a={a} b={b} time={t} seek={seek}>
        <i
          className="br-range"
          style={{ left: (100 * a) / src.duration + '%', width: (100 * (b - a)) / src.duration + '%' }}
        />
        {!i.locked &&
          (['in', 'out'] as const).map((key) => (
            <button
              key={key}
              type="button"
              title={'Trim ' + key}
              aria-label={'Trim ' + key}
              className={'br-handle ' + key}
              style={{ left: (100 * (key === 'in' ? a : b)) / src.duration + '%' }}
              onPointerDown={(e) => handle(e, key)}
            />
          ))}
      </Wave>
      <div className="s-strip br-transport">
        <IconButton label="Back to in point" icon={SkipBack} run={() => seek(a)} />
        <IconButton
          label={playing ? 'Pause reference' : 'Play reference'}
          disabled={!ready || !!busy}
          active={playing}
          icon={playing ? Pause : Play}
          run={toggle}
        />
        <IconButton label="Loop reference" active={loop} icon={Repeat} run={() => repeat(!loop)} />
        <b>{tc(t)}</b>
        <small> / {tc(src.duration)}</small>
        <div className="grow" />
        {!i.locked && (
          <>
            <button className="s-chip" title="Mark in (I)" onClick={() => trim(Math.min(t, b - 0.05), b)}>
              Set in
            </button>
            <button className="s-chip" title="Mark out (O)" onClick={() => trim(a, Math.max(t, a + 0.05))}>
              Set out
            </button>
          </>
        )}
      </div>
      {!i.locked && (
        <div className="br-in">
          <Num
            label="In"
            value={a}
            min={0}
            max={Math.max(0, b - 0.05)}
            set={(at) => trim(at, b, 'in')}
            unit="s"
            step={0.001}
          />
          <Num
            label="Out"
            value={b}
            min={Math.min(src.duration, a + 0.05)}
            max={src.duration}
            set={(at) => trim(a, at, 'out')}
            unit="s"
            step={0.001}
          />
          <Slider
            min={0}
            max={100}
            label="Level"
            unit="%"
            value={i.volume * 100}
            set={(n) => set({ volume: n / 100 }, 'volume')}
          />
          <button className="s-chip" onClick={() => trim(0, src.duration)}>
            Full length
          </button>
        </div>
      )}
      {audio && (
        <div className="br-sound">
          <div className="s-strip">
            <button
              className="s-secondary"
              aria-pressed={score}
              disabled={i.locked}
              onClick={() => (score ? s.update({ score: undefined }, 'Remove soundtrack') : bed())}
            >
              <Headphones size={14} />
              {score ? 'Remove soundtrack' : 'Use as soundtrack'}
            </button>
            {score && scoreValid && (
              <button className="s-action" disabled={!story(d).length} onClick={timing}>
                <AudioLines size={15} />
                Time shots to music
              </button>
            )}
          </div>
          {score && !i.locked && (
            <div className="br-in">
              <label className="bd-option">
                <input
                  type="checkbox"
                  checked={d.score!.repeat}
                  onChange={(e) => bed({ repeat: e.target.checked })}
                />
                Repeat to end
              </label>
              <Num
                label="Fade out"
                value={d.score!.fade}
                min={0}
                max={30}
                step={0.05}
                set={(fade) => bed({ fade })}
                unit="s"
              />
            </div>
          )}
          <Help>
            {score
              ? 'Your excerpt plays during the storyboard. The soundtrack goes to Video as an editable audio track.'
              : 'Pin a mix to the storyboard to hear it during playback.'}
          </Help>
        </div>
      )}
      {!audio && (
        <div className="br-film">
          <button
            disabled={!ready || i.locked || !!busy}
            className="s-secondary"
            onClick={() => set({ poster: t })}
          >
            <Camera size={14} /> Set poster
          </button>
          <button disabled={!ready || !!busy} className="s-secondary" onClick={() => void extract(false)}>
            <Images size={14} />
            Pin still
          </button>
          <select aria-label="Shot count" value={count} onChange={(e) => number(e.target.value)}>
            {[2, 3, 4, 6, 8, 9, 12, 16].map((n) => (
              <option value={n} key={n}>
                {n} shots
              </option>
            ))}
          </select>
          <button className="s-action" disabled={!ready || !!busy} onClick={() => void extract(true)}>
            {busy ? (
              <>
                <LoaderCircle size={15} />
                {busy} / {count}
              </>
            ) : (
              <>
                <Clapperboard size={15} />
                Create storyboard
              </>
            )}
          </button>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      <Help>
        {round(b - a, 3)} s selected · Space plays the selection. Use I and O to trim.{' '}
        {audio ? 'The source stays intact.' : 'Create a storyboard from evenly spaced frames in this range.'}
      </Help>
    </Modal>
  )
}
