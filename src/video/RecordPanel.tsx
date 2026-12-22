import { useEffect, useRef, useState } from 'react'
import { AppWindow, Camera, Circle, Mic, Pause, PictureInPicture2, Play, Square, Trash2 } from 'lucide-react'
import { errorText, timecode } from '../suite/model'
import { Modal, Help, Select, cx } from '../suite/widgets'
import {
  type Piece,
  type Setup,
  type Streams,
  Recording,
  canRecord,
  canShareScreen,
  openDevices,
  openScreen,
  releaseAll,
  unfinished,
} from './capture'
import { type Taken, placeRecording } from './recorded'
import type { Desk } from './Desk'
import './record.css'

const choices = [
  { name: 'Screen', icon: AppWindow, screen: true, camera: false },
  { name: 'Camera', icon: Camera, screen: false, camera: true },
  {
    name: 'Screen and camera',
    icon: PictureInPicture2,
    screen: true,
    camera: true,
  },
] as const
type Choice = (typeof choices)[number]['name']
type Left = Awaited<ReturnType<typeof unfinished>>
const count = 3

function Level({ stream }: { stream?: MediaStream }) {
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!stream?.getAudioTracks().length) return
    const c = new AudioContext(),
      meter = c.createAnalyser()
    meter.fftSize = 1024
    c.createMediaStreamSource(stream).connect(meter)
    const data = new Float32Array(1024)
    let frame = 0
    const draw = () => {
      meter.getFloatTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v))
      if (bar.current) bar.current.style.transform = 'scaleX(' + Math.min(1, Math.sqrt(peak)) + ')'
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => {
      cancelAnimationFrame(frame)
      void c.close()
    }
  }, [stream])
  return (
    <div className="vr-level" role="img" aria-label="Microphone level">
      <i ref={bar} />
    </div>
  )
}
function Picture({ stream, label, small }: { stream?: MediaStream; label: string; small?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream || null
  }, [stream])
  return <video ref={ref} aria-label={label} className={cx(small && 'small')} autoPlay muted playsInline />
}

export default function RecordPanel({ desk }: { desk: Desk }) {
  const { s, w } = desk
  const [choice, choose] = useState<Choice>(canShareScreen() ? 'Screen' : 'Camera')
  const [voice, speak] = useState(true),
    [computerSound, hear] = useState(true),
    [cleanVoice, clean] = useState(true)
  const [cameraId, setCamera] = useState(''),
    [micId, setMic] = useState('')
  const [devices, list] = useState<MediaDeviceInfo[]>([])
  const [streams, show] = useState<Streams>({})
  const [state, enter] = useState<'ready' | 'counting' | 'recording' | 'saving'>('ready')
  const [left, tick] = useState(count),
    [seconds, elapse] = useState(0),
    [paused, rest] = useState(false)
  const [error, warn] = useState(''),
    [lost, recover] = useState<Left>([])
  const recording = useRef<Recording>(undefined),
    open = useRef<Streams>({}),
    alive = useRef(true),
    at = useRef(desk.time)
  const { screen, camera } = choices.find((c) => c.name === choice)!
  const setup: Setup = {
    screen,
    camera,
    voice,
    computerSound,
    cleanVoice,
    cameraId,
    micId,
  }
  const idle = state === 'ready'

  function use(next: Streams) {
    open.current = next
    show(next)
  }
  // Show the camera and the microphone level before anything is recorded.
  useEffect(() => {
    if (!idle || !canRecord()) return
    let live = true
    releaseAll(open.current)
    use({})
    if (!camera && !voice) return
    openDevices(setup)
      .then(async (next) => {
        if (!live) return releaseAll(next)
        use(next)
        warn('')
        const all = await navigator.mediaDevices.enumerateDevices()
        if (live) list(all)
      })
      .catch((e) => {
        if (live) warn(errorText(e))
      })
    return () => {
      live = false
    }
  }, [camera, voice, cleanVoice, cameraId, micId, idle])
  useEffect(() => {
    void unfinished()
      .then((v) => alive.current && recover(v))
      .catch(() => {})
    const stay = (e: BeforeUnloadEvent) => {
      if (!recording.current) return
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', stay)
    return () => {
      alive.current = false
      window.removeEventListener('beforeunload', stay)
      releaseAll(open.current)
      void recording.current?.leave()
    }
  }, [])
  useEffect(() => {
    if (state !== 'recording') return
    const title = document.title
    const timer = setInterval(() => {
      const n = recording.current?.seconds || 0
      elapse(n)
      document.title = '● ' + timecode(n, 30, false) + ' · Forma'
    }, 250)
    return () => {
      clearInterval(timer)
      document.title = title
    }
  }, [state])

  async function start() {
    if (!idle) return
    warn('')
    desk.player.pause()
    at.current = desk.time
    try {
      // Browsers only show their screen chooser straight after a click.
      const shared = screen ? await openScreen(computerSound) : undefined
      const next = { ...open.current, ...(shared && { screen: shared }) }
      if (!alive.current) return releaseAll(next)
      if (!Object.keys(next).length || (camera && !next.camera))
        throw Error('Allow the camera or microphone first, or choose what to record.')
      use(next)
      enter('counting')
      for (let n = count; n > 0; n--) {
        tick(n)
        await new Promise((done) => setTimeout(done, 1000))
        if (!alive.current) return
      }
      const r = new Recording(next, (reason) => {
        if (reason) warn(reason)
        void stop()
      })
      recording.current = r
      await r.start()
      if (!alive.current) return void r.forget()
      elapse(0)
      rest(false)
      enter('recording')
    } catch (e) {
      releaseAll(open.current)
      recording.current = undefined
      if (!alive.current) return
      enter('ready')
      // Closing the browser's chooser is not a mistake.
      if (!(screen && e instanceof DOMException && e.name === 'NotAllowedError')) warn(errorText(e))
    }
  }
  async function place(pieces: Piece[]) {
    const taken: Taken[] = []
    try {
      for (const p of pieces)
        taken.push({
          part: p.part,
          at: p.at,
          source: await w.media.add(p.file),
        })
      const { doc, placed } = placeRecording(desk.d, taken, at.current)
      s.edit(doc, 'Record')
      desk.set({ sheet: undefined, showBin: false })
      desk.select(placed[0])
      desk.player.seek(placed[0].start)
    } catch (e) {
      for (const t of taken) w.media.discard(t.source.id)
      throw e
    }
  }
  async function stop() {
    const r = recording.current
    if (!r) return
    enter('saving')
    try {
      const pieces = await r.finish()
      await place(pieces)
      // Only let go of the working files once the project is safely stored.
      await s.flush()
      recording.current = undefined
      await r.forget()
      s.tell('Recording added to the timeline')
    } catch (e) {
      if (alive.current) {
        warn(errorText(e))
        enter('ready')
      }
    }
  }
  function discard() {
    const r = recording.current
    recording.current = undefined
    void r?.forget()
    releaseAll(open.current)
    enter('ready')
  }
  async function restore(take: Left[number], keep: boolean) {
    enter('saving')
    try {
      if (keep) {
        const pieces = await take.pieces()
        if (!pieces.length) throw Error('That recording was empty.')
        await place(pieces)
        await s.flush()
      }
      await take.remove()
      recover((v) => v.filter((x) => x !== take))
    } catch (e) {
      warn(errorText(e))
    }
    if (alive.current) enter('ready')
  }
  function close() {
    if (state === 'recording' || state === 'saving')
      return s.tell(state === 'saving' ? 'Saving the recording…' : 'Stop the recording first.')
    desk.set({ sheet: undefined })
  }
  const pick = (kind: MediaDeviceKind) => devices.filter((v) => v.kind === kind && v.deviceId)
  const picker = (kind: MediaDeviceKind, label: string, value: string, set: (id: string) => void) => {
    const found = pick(kind)
    return (
      found.length > 1 && (
        <Select
          label={label}
          value={value}
          values={['', ...found.map((v) => v.deviceId)]}
          set={set}
          format={(id) =>
            found.find((v) => v.deviceId === id)?.label || (id ? label : 'Usual ' + label.toLowerCase())
          }
        />
      )
    )
  }
  const sound = streams.camera?.getAudioTracks().length ? streams.camera : streams.voice
  return (
    <Modal title="Record" subtitle="FORMA / VIDEO" close={close} width={620} cls="vr-sheet">
      {!canRecord() ? (
        <Help>
          This browser can’t record here. Open Forma over HTTPS or on this computer, in an up-to-date browser.
        </Help>
      ) : (
        <>
          {idle &&
            lost.map((take) => (
              <div className="vr-lost" key={+take.when} role="status">
                <span>A recording from {take.when.toLocaleString()} was not finished.</span>
                <button className="s-chip" onClick={() => void restore(take, true)}>
                  Add to timeline
                </button>
                <button className="s-chip" onClick={() => void restore(take, false)}>
                  Delete it
                </button>
              </div>
            ))}
          <div className="vr-choices" role="group" aria-label="What to record">
            {choices.map(({ name, icon: Icon, screen }) => (
              <button
                key={name}
                aria-pressed={name === choice}
                disabled={!idle || (screen && !canShareScreen())}
                onClick={() => choose(name)}
              >
                <Icon size={20} />
                {name}
              </button>
            ))}
          </div>
          <div className={cx('vr-view', state === 'recording' && 'live')}>
            {screen && streams.screen ? (
              <Picture stream={streams.screen} label="Screen preview" />
            ) : camera && !screen && streams.camera ? (
              <Picture stream={streams.camera} label="Camera preview" />
            ) : (
              <p>
                {screen
                  ? 'Your browser asks which screen or window to share when you start.'
                  : 'No camera yet'}
              </p>
            )}
            {screen && camera && streams.camera && (
              <Picture stream={streams.camera} label="Camera preview" small />
            )}
            {state === 'counting' && <strong className="vr-count">{left}</strong>}
            {state === 'recording' && (
              <span className="vr-time" role="timer">
                <Circle size={10} fill="currentColor" /> {timecode(seconds, 30, false)}
                {paused && ' · Paused'}
              </span>
            )}
          </div>
          {voice && <Level stream={sound} />}
          {idle && (
            <div className="vr-options">
              <label>
                <input type="checkbox" checked={voice} onChange={(e) => speak(e.target.checked)} />
                <Mic size={14} /> Microphone
              </label>
              {voice && (
                <label>
                  <input type="checkbox" checked={cleanVoice} onChange={(e) => clean(e.target.checked)} />
                  Reduce noise and echo
                </label>
              )}
              {screen && (
                <label>
                  <input type="checkbox" checked={computerSound} onChange={(e) => hear(e.target.checked)} />
                  Computer sound
                </label>
              )}
              {camera && picker('videoinput', 'Camera', cameraId, setCamera)}
              {voice && picker('audioinput', 'Microphone', micId, setMic)}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {idle && (
            <>
              <button className="s-action" onClick={() => void start()}>
                <Circle size={14} fill="currentColor" /> Start recording
              </button>
              <Help>
                The recording goes on the timeline at the playhead, {timecode(desk.time, desk.d.fps)}. Screen,
                camera and voice become separate clips, and nothing is uploaded while you record.
              </Help>
            </>
          )}
          {state === 'recording' && (
            <div className="s-strip">
              <button
                className="s-secondary"
                onClick={() => {
                  const r = recording.current!
                  if (r.paused) r.resume()
                  else r.pause()
                  rest(r.paused)
                  elapse(r.seconds)
                }}
              >
                {paused ? <Play size={14} /> : <Pause size={14} />} {paused ? 'Resume' : 'Pause'}
              </button>
              <button className="s-secondary" onClick={discard}>
                <Trash2 size={14} /> Discard
              </button>
              <button className="s-action grow" onClick={() => void stop()}>
                <Square size={14} fill="currentColor" /> Stop and add
              </button>
            </div>
          )}
          {state === 'saving' && <p role="status">Adding the recording…</p>}
        </>
      )}
    </Modal>
  )
}
