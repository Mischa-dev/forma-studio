import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AudioLines, Bug, Camera, Check, Download, LoaderCircle, Mic, Minus, Send, Share2, Square, Trash2 } from 'lucide-react'
import { home } from '../home'
import { startMic } from '../microphone'
import { errorText } from '../suite/model'
import { download } from '../utils'
import { capturePicture, pictureFromFile, screenCapture } from './picture'
import {
  canSend,
  collectDetails,
  messageLimit,
  packReport,
  reportFiles,
  reportText,
  sendReport,
  type Details,
  type PartKind,
} from './report'
import { recordSound } from './sound'
import './report.css'

type Part = { blob: Blob; url: string; details?: Details }
type Draft = Partial<Record<PartKind, Part>>
type Live = 'voice' | 'sound'
const limits: Record<Live, number> = { voice: 180, sound: 60 }
const clock = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0')
const audible = () => /[?&]studio\b|[?&]video\b/.test(location.search) || /^#(?:room|video)=/.test(location.hash)

const newId = () => crypto.getRandomValues(new Uint8Array(16)).reduce((s, n) => s + n.toString(16).padStart(2, '0'), '')

export default function Panel({ calls }: { calls: number }) {
  const [open, setOpen] = useState(true)
  const [message, write] = useState('')
  const [parts, setParts] = useState<Draft>({})
  const [live, setLive] = useState<Live | ''>('')
  const [waiting, setWaiting] = useState(false)
  const [time, setTime] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, warn] = useState('')
  const [done, setDone] = useState<'sent' | 'saved' | ''>('')
  const [details, setDetails] = useState<Details>({})
  const [hidden, hide] = useState(false)
  const stopLive = useRef<(() => void) | undefined>(undefined)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const drafts = useRef(parts)
  drafts.current = parts
  // An edited draft is a new report. An unchanged one keeps its id for retries.
  const id = useRef('')
  useEffect(() => {
    id.current = newId()
  }, [message, parts])

  useEffect(() => {
    setOpen(true)
    setDone('')
    setDetails(collectDetails())
  }, [calls])
  useLayoutEffect(() => {
    if (open && !live && !hidden) field.current?.focus()
  }, [open, calls, live, hidden])
  useEffect(() => () => Object.values(drafts.current).forEach((p) => URL.revokeObjectURL(p.url)), [])
  useEffect(() => {
    if (!live || waiting) return
    const start = performance.now()
    setTime(0)
    const timer = setInterval(() => {
      const seconds = (performance.now() - start) / 1000
      setTime(seconds)
      if (seconds >= limits[live]) stopLive.current?.()
    }, 200)
    return () => clearInterval(timer)
  }, [live, waiting])

  function put(kind: PartKind, blob?: Blob, extra?: Details) {
    setParts((all) => {
      if (all[kind]) URL.revokeObjectURL(all[kind].url)
      const next = { ...all }
      delete next[kind]
      if (blob) next[kind] = { blob, url: URL.createObjectURL(blob), details: extra }
      return next
    })
  }
  function reset() {
    write('')
    for (const kind of Object.keys(parts) as PartKind[]) put(kind)
    warn('')
  }
  async function voice() {
    warn('')
    setBusy('Opening the microphone…')
    try {
      const mic = await startMic(64000)
      mic.start()
      setBusy('')
      setLive('voice')
      await new Promise<void>((resolve) => (stopLive.current = resolve))
      put('voice', await mic.stop())
    } catch (e) {
      warn(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'Forma cannot use the microphone. Allow it in the address bar, then try again.'
          : errorText(e),
      )
    } finally {
      setBusy('')
      setLive('')
    }
  }
  async function sound() {
    warn('')
    setLive('sound')
    setWaiting(true)
    // Hand the keyboard back to the workspace so Space plays the song.
    ;(document.activeElement as HTMLElement | null)?.blur()
    const take = recordSound(
      () => setWaiting(false),
      () => setLive(''),
    )
    stopLive.current = take.stop
    try {
      const result = await take.result
      if (result) put('sound', result.blob, result.details)
    } catch {
      warn('This browser could not record Forma’s sound. A voice note near your speakers works too.')
    } finally {
      setLive('')
      setWaiting(false)
    }
  }
  async function picture() {
    warn('')
    if (!screenCapture()) return picker.current?.click()
    hide(true)
    try {
      const shot = await capturePicture()
      if (shot) put('picture', shot)
    } catch (e) {
      warn(errorText(e))
    } finally {
      hide(false)
    }
  }
  const content = () => {
    const blobs = Object.fromEntries(Object.entries(parts).map(([kind, part]) => [kind, part.blob]))
    const all = { ...collectDetails(), ...parts.sound?.details }
    return { blobs, all, text: reportText(message.trim(), all, home.user) }
  }
  async function send() {
    warn('')
    setBusy('Sending…')
    try {
      const { blobs, all } = content()
      await sendReport(id.current, message.trim(), all, blobs)
      reset()
      setDone('sent')
    } catch (e) {
      const reason = e instanceof TypeError ? 'Forma could not reach the studio.' : errorText(e)
      warn(reason + ' Your report is still here. Try again, or save it as a file.')
    } finally {
      setBusy('')
    }
  }
  async function save() {
    warn('')
    setBusy('Saving…')
    try {
      const { blobs, text } = content()
      download(await packReport(text, blobs), 'forma-report-' + new Date().toISOString().slice(0, 10) + '.zip')
      setDone('saved')
    } catch (e) {
      warn(errorText(e))
    } finally {
      setBusy('')
    }
  }
  async function share() {
    warn('')
    const { blobs, text } = content()
    try {
      await navigator.share({ title: 'Forma problem report', files: reportFiles(text, blobs) })
      reset()
      setDone('sent')
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        warn('Sharing did not work here. Save the report as a file instead.')
    }
  }

  const online = canSend()
  const ready = !!message.trim() || !!Object.keys(parts).length
  const sharing =
    !online && !!navigator.canShare?.({ files: [new File([''], 'report.txt', { type: 'text/plain' })] })
  if (!open || hidden) return null
  if (live === 'sound')
    return (
      <section className="report-pill" role="region" aria-label="Recording Forma’s sound">
        <i className={waiting ? '' : 'on'} />
        <span role="status">
          {waiting ? 'Press play. Recording starts with the sound.' : 'Recording Forma’s sound'}
        </span>
        {!waiting && <time>{clock(time)}</time>}
        <button type="button" onClick={() => stopLive.current?.()}>
          {waiting ? 'Cancel' : 'Stop'}
        </button>
      </section>
    )
  return (
    <section
      className="report"
      role="dialog"
      aria-label="Report a problem"
      onKeyDown={(e) => {
        // Workspace shortcuts and note keys must not react to this panel.
        e.stopPropagation()
        if (e.key === 'Escape' && !live) setOpen(false)
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready && !busy && !live && !done)
          void (online ? send() : save())
      }}
    >
      <div className="report-head">
        <Bug size={17} />
        <h2>Report a problem</h2>
        <button
          type="button"
          aria-label="Hide report"
          title="Hide. Your draft stays here until you close Forma."
          disabled={!!live}
          onClick={() => setOpen(false)}
        >
          <Minus size={17} />
        </button>
      </div>
      {done ? (
        <div className="report-done" role="status">
          <Check size={26} />
          <b>{done === 'sent' ? 'Report sent. Thank you!' : 'Report saved'}</b>
          <p>
            {done === 'sent'
              ? 'You can keep working.'
              : 'Send the file in your downloads to whoever looks after Forma. Nothing has been sent yet.'}
          </p>
          <button
            type="button"
            className="report-main"
            onClick={() => {
              if (done === 'saved') reset()
              setDone('')
              setOpen(false)
            }}
          >
            Done
          </button>
        </div>
      ) : (
        <>
          <textarea
            ref={field}
            aria-label="What went wrong?"
            placeholder="What went wrong? A few words is enough."
            maxLength={messageLimit}
            rows={4}
            value={message}
            onChange={(e) => write(e.target.value)}
          />
          <div className="report-parts">
            {live === 'voice' ? (
              <button type="button" className="recording" onClick={() => stopLive.current?.()}>
                <Square size={15} fill="currentColor" />
                <span>
                  Stop recording <time>{clock(time)}</time>
                  <small>Say what happened and what you expected</small>
                </span>
              </button>
            ) : parts.voice ? (
              <Clip name="Voice note" part={parts.voice} remove={() => put('voice')} />
            ) : (
              <Add icon={<Mic size={17} />} name="Say it instead" hint="Record a voice note" run={voice} busy={!!busy} />
            )}
            {parts.sound ? (
              <Clip name="Forma’s sound" part={parts.sound} remove={() => put('sound')} />
            ) : (
              audible() && (
                <Add
                  icon={<AudioLines size={17} />}
                  name="Record Forma’s sound"
                  hint="Play the part that sounds wrong"
                  run={sound}
                  busy={!!busy || !!live}
                />
              )
            )}
            {parts.picture ? (
              <div className="report-clip">
                <img src={parts.picture.url} alt="Picture for this report" />
                <Remove name="picture" run={() => put('picture')} />
              </div>
            ) : (
              <Add
                icon={<Camera size={17} />}
                name="Add a picture"
                hint={screenCapture() ? 'Choose this tab when asked' : 'Choose a screenshot'}
                run={picture}
                busy={!!busy || !!live}
              />
            )}
          </div>
          <input
            ref={picker}
            hidden
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file)
                pictureFromFile(file)
                  .then((shot) => put('picture', shot))
                  .catch(() => warn('This picture could not be opened.'))
            }}
          />
          <details>
            <summary>Also included: project name, browser and sound settings</summary>
            <dl>
              {Object.entries(details).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </details>
          {error && <p role="alert">{error}</p>}
          <div className="report-actions">
            {online ? (
              <>
                {error && (
                  <button type="button" disabled={!ready || !!busy || !!live} onClick={save}>
                    <Download size={15} /> Save file
                  </button>
                )}
                <button
                  type="button"
                  className="report-main"
                  disabled={!ready || !!busy || !!live}
                  onClick={send}
                >
                  {busy ? <LoaderCircle size={15} className="report-spin" /> : <Send size={15} />}
                  {busy || 'Send report'}
                </button>
              </>
            ) : (
              <>
                {sharing && (
                  <button type="button" disabled={!ready || !!busy || !!live} onClick={share}>
                    <Share2 size={15} /> Share…
                  </button>
                )}
                <button
                  type="button"
                  className="report-main"
                  disabled={!ready || !!busy || !!live}
                  onClick={save}
                >
                  <Download size={15} />
                  {busy || 'Save report file'}
                </button>
              </>
            )}
          </div>
          <p className="report-note">
            {online
              ? 'Goes to the ' + home.reportProject + ' project in Agent Workspace. People in that project can open it.'
              : 'Forma saves one file for you to send. Nothing leaves this device by itself.'}
          </p>
        </>
      )}
    </section>
  )
}
function Add(p: { icon: ReactNode; name: string; hint: string; run: () => void; busy: boolean }) {
  return (
    <button type="button" onClick={p.run} disabled={p.busy}>
      {p.icon}
      <span>
        {p.name}
        <small>{p.hint}</small>
      </span>
    </button>
  )
}
function Remove({ name, run }: { name: string; run: () => void }) {
  return (
    <button type="button" aria-label={'Remove ' + name} title={'Remove ' + name} onClick={run}>
      <Trash2 size={15} />
    </button>
  )
}
function Clip({ name, part, remove }: { name: string; part: Part; remove: () => void }) {
  return (
    <div className="report-clip">
      <span>{name}</span>
      <audio controls src={part.url} aria-label={name} />
      <Remove name={name.toLowerCase()} run={remove} />
    </div>
  )
}
