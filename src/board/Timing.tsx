import { useState, useEffect, useRef, useMemo } from 'react'
import { Play, Pause, SkipBack, Timer, AudioLines, Check, Undo2, LoaderCircle, Repeat } from 'lucide-react'
import { type WorkProps } from '../suite/workbench'
import { type Item, type Source, clamp, round, timecode, errorText } from '../suite/model'
import { Modal, IconButton, Tabs, Num, Help, trackPointer } from '../suite/widgets'
import { releaseMedia } from '../suite/media'
import { type Rhythm } from '../warp'
import { detectRhythm } from '../video/beats'
import { story, shotNo } from '../suite/shotPlan'
import { PreviewStill, Thumb } from './Storyboard'
import { Wave } from './Wave'
import { cue } from './media'
import { cutPoints, moveCut, tap, canFit, retime, type Bed } from './soundtrack'
import './deck.css'
type Props = WorkProps & { close: () => void; preview: () => void }
export default function Timing(props: Props) {
  const bed = cue(props.w.d)
  if (!bed)
    return (
      <Modal title="Time shots to music" close={props.close}>
        <Help>Choose an audio card as the soundtrack first.</Help>
      </Modal>
    )
  const count = story(props.w.d).length
  if (!canFit(count, bed.sound.duration, props.w.d.fps))
    return (
      <Modal title="Time shots to music" close={props.close}>
        <Help>
          Fit a single excerpt to the entire sequence. Select a longer part of your song or use fewer shots.
        </Help>
      </Modal>
    )
  return <Score key={bed.src.id + ':' + bed.item.offset + ':' + bed.item.duration} {...props} {...bed} />
}
function Score({ w, close, preview, item, src, sound }: Props & { item: Item; src: Source; sound: Bed }) {
  const [doc] = useState(w.d)
  const frames = useMemo(() => story(doc), [doc])
  const fps = doc.fps,
    n = frames.length,
    start = sound.offset,
    length = sound.duration
  const [marks, place] = useState(() => cutPoints(frames, length, fps, 'Even', doc.bpm, start))
  const [mode, choose] = useState<'Even' | 'Proportion' | 'Beat' | 'Accent'>('Even')
  const [bpm, tempo] = useState(doc.bpm)
  const [analysis, score] = useState<Rhythm>()
  const [tapAt, index] = useState(1)
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const [playing, state] = useState(false),
    [t, time] = useState(0),
    [ready, loaded] = useState(false)
  const [repeat, loop] = useState(false)
  const el = useRef<HTMLAudioElement>(null),
    ctrl = useRef<AbortController>(undefined)
  const history = useRef<{ marks: number[]; tapAt: number }[]>([])
  const j = clamp(
    marks.findLastIndex((m) => m <= t * fps + 1e-5),
    0,
    n - 1,
  )
  const percent = (i: number) => (i / marks[n]) * 100 + '%'
  function snapshot() {
    history.current = [...history.current.slice(-31), { marks, tapAt }]
  }
  function undo() {
    const p = history.current.pop()
    if (p) {
      place(p.marks)
      index(p.tapAt)
      warn('')
    }
  }
  function reset(v: typeof mode, speed = bpm, measured = analysis) {
    snapshot()
    choose(v)
    warn('')
    place(cutPoints(frames, length, fps, v, speed, start, measured))
    index(1)
  }
  function seek(at: number) {
    const next = clamp(at, 0, length)
    if (el.current) el.current.currentTime = next + start
    time(next)
  }
  function toggle() {
    const player = el.current
    if (!player) return
    if (!player.paused) player.pause()
    else {
      if (t >= length - 0.02) seek(0)
      void player.play().catch((e) => warn(errorText(e)))
    }
  }
  function next() {
    const pos = playing && el.current ? el.current.currentTime - start : t
    const pts = tap(marks, tapAt, pos, fps)
    if (tapAt >= n) return
    if (pts === marks) {
      warn('Leave room for a frame on each side of the cut.')
      return
    }
    snapshot()
    place(pts)
    index(tapAt + 1)
    warn('')
  }
  useEffect(() => {
    const audio = el.current!
    let valid = true
    void w.media.files
      .url(src)
      .then((u) => {
        if (!valid) return
        audio.onloadedmetadata = () => {
          audio.currentTime = start
          loaded(true)
        }
        audio.onplay = () => state(true)
        audio.onpause = () => state(false)
        audio.onerror = () => warn('This sound couldn’t be played. Try again, or replace the file.')
        audio.src = u
      })
      .catch((e) => warn(errorText(e)))
    return () => {
      valid = false
      audio.onerror = audio.onloadedmetadata = audio.onplay = audio.onpause = null
      releaseMedia(audio)
      ctrl.current?.abort()
    }
  }, [w, src.id, start])
  useEffect(() => {
    const audio = el.current!
    const end = () => {
      if (repeat) {
        seek(0)
        void audio.play().catch(() => {})
      } else {
        time(length)
        audio.pause()
      }
    }
    audio.onended = end
    if (!playing) return
    let raf = 0
    const step = () => {
      const at = audio.currentTime - start
      if (at >= length - 0.002 && !audio.seeking) end()
      else {
        audio.volume = clamp(sound.volume * (sound.fade ? (length - at) / sound.fade : 1), 0, 1)
        time(clamp(at, 0, length))
      }
      raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [playing, repeat, length, start, sound.fade, sound.volume])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
        return
      if (e.key === ' ') {
        e.preventDefault()
        if (!e.repeat) toggle()
      }
      if (e.key.toLowerCase() === 't' && !e.repeat) {
        e.preventDefault()
        next()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function analyze() {
    const job = (ctrl.current = new AbortController())
    warn('')
    wait(true)
    try {
      if (length > 240 || src.duration > 900)
        throw Error(
          'Analyze up to four minutes of a soundtrack under 15 minutes. Tempo and tapping are available for longer songs.',
        )
      const data = await w.media.audio(src)
      const sample = new AudioBuffer({
        length: Math.max(1, Math.round(length * data.sampleRate)),
        numberOfChannels: data.numberOfChannels,
        sampleRate: data.sampleRate,
      })
      for (let i = 0; i < data.numberOfChannels; i++)
        data.copyFromChannel(sample.getChannelData(i), i, Math.round(start * data.sampleRate))
      job.signal.throwIfAborted()
      const result = await detectRhythm(sample, bpm, job.signal)
      const info = { ...result, hits: result.hits.map((t) => start + t * length) }
      const speed = clamp(Math.round(info.bpm || bpm), 20, 400)
      tempo(speed)
      score(info)
      reset('Accent', speed, info)
      if (!info.hits.length) warn('No clear accents found. Using the tempo grid.')
    } catch (e) {
      if (!job.signal.aborted) warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  function apply() {
    try {
      const current = w.d
      if (cue(current)?.src.id !== src.id || cue(current)?.item.id !== item.id)
        throw Error('The soundtrack changed. Reopen timing.')
      if (story(current).some((shot, j) => shot.duration !== frames[j]?.duration))
        throw Error('Shot lengths changed. Reopen timing to include those changes.')
      const next = retime(
        current,
        marks,
        fps,
        frames.map((f) => f.id),
      )
      el.current?.pause()
      w.s.edit({ ...next, bpm }, 'Time shots to music')
      close()
    } catch (e) {
      warn(errorText(e))
    }
  }
  return (
    <Modal
      title="Time shots to music"
      subtitle="FORMA / BOARDS"
      width={854}
      close={close}
      cls="br-player br-timing"
    >
      <audio preload="auto" ref={el} />
      <div className="br-timing-top">
        <div className="br-still">
          <PreviewStill
            w={w}
            f={frames[j]}
            progress={clamp((t * fps - marks[j]) / (marks[j + 1] - marks[j]), 0, 1)}
          />
          <b>
            {shotNo(j)} · {frames[j].name}
          </b>
        </div>
        <div className="br-cuts">
          <strong>{src.name}</strong>
          <small>
            {n} shots · {round(length, 3)} s · {fps} fps
          </small>
          <Tabs
            options={['Even', 'Proportion', 'Beat', 'Accent']}
            label="Shot timing"
            value={mode}
            set={(v) => {
              if (v === 'Accent' && !analysis) void analyze()
              else reset(v)
            }}
          />
          <div className="s-strip">
            <Num
              label="Tempo"
              min={20}
              max={400}
              value={bpm}
              set={(v) => {
                tempo(v)
                if (mode === 'Beat' || mode === 'Accent') reset(mode, v)
              }}
              step={1}
            />
            <button className="s-secondary" onClick={() => void analyze()} disabled={busy}>
              {busy ? <LoaderCircle size={14} /> : <AudioLines size={14} />}Analyze
            </button>
          </div>
          <Help>
            {mode === 'Proportion'
              ? 'Scale existing shot lengths to the music.'
              : mode === 'Accent' && analysis
                ? analysis.hits.length +
                  ' accents · ' +
                  Math.round(analysis.confidence * 100) +
                  '% tempo confidence.'
                : mode === 'Beat'
                  ? 'Align picture changes to the closest beat.'
                  : 'Fit every shot to an equal part of the music.'}
          </Help>
        </div>
      </div>
      <Wave src={src} from={start} to={start + length} time={t + start} seek={(v) => seek(v - start)}>
        {analysis?.hits.slice(0, 120).map((hit, k) => (
          <i key={k} className="br-hit" style={{ left: ((hit - start) / length) * 100 + '%' }} />
        ))}
        {marks.slice(1, -1).map((point, j) => (
          <button
            key={j}
            className="br-cut"
            aria-label={'Adjust cut ' + (j + 1)}
            title={'Cut ' + (j + 1) + ' · ' + timecode(point / fps, fps)}
            style={{ left: percent(point) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                snapshot()
                place(moveCut(marks, j + 1, (point + (e.key === 'ArrowLeft' ? -1 : 1)) / fps, fps))
              }
            }}
            onPointerDown={(e) => {
              const rect = e.currentTarget.parentElement!.getBoundingClientRect()
              snapshot()
              trackPointer(e, (m) =>
                place(moveCut(marks, j + 1, ((m.clientX - rect.x) / rect.width) * length, fps)),
              )
            }}
          >
            <b>{j + 2}</b>
          </button>
        ))}
      </Wave>
      <div className="s-strip br-transport">
        <IconButton label="Rewind music" icon={SkipBack} run={() => seek(0)} />
        <IconButton
          label={playing ? 'Pause music' : 'Play music'}
          icon={playing ? Pause : Play}
          active={playing}
          disabled={!ready}
          run={toggle}
        />
        <IconButton label="Repeat music" icon={Repeat} active={repeat} run={() => loop(!repeat)} />
        <b>{timecode(t, fps)}</b>
        <div className="grow" />
        <IconButton label="Undo shot timing" icon={Undo2} disabled={!history.current.length} run={undo} />
        <button
          className="s-secondary"
          disabled={n < 2}
          title="T · Mark the start of the next shot"
          onClick={() => {
            if (tapAt === n) {
              index(1)
              seek(0)
            } else next()
          }}
        >
          <Timer size={15} />
          {tapAt >= n ? 'Tap again' : 'Tap cut ' + tapAt + ' / ' + (n - 1)}
        </button>
      </div>
      <div className="br-shots">
        {frames.map((f, k) => (
          <button
            key={f.id}
            aria-label={'Go to shot ' + (k + 1)}
            aria-pressed={k === j}
            onClick={() => seek(marks[k] / fps)}
          >
            <Thumb f={f} w={w} />
            <small>
              {shotNo(k)} · {round((marks[k + 1] - marks[k]) / fps, 2)} s
            </small>
          </button>
        ))}
      </div>
      {error && <span role="alert">{error}</span>}
      <div className="br-end">
        <Help>
          Drag a cut or press T to mark each shot as the music plays. Changes fit one pass of your excerpt.
        </Help>
        <button className="s-action" onClick={apply} disabled={busy}>
          <Check size={15} />
          Apply timing
        </button>
      </div>
    </Modal>
  )
}
