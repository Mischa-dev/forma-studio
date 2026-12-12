import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Check, RefreshCcw, LoaderCircle } from 'lucide-react'
import { type Item, errorText } from '../suite/model'
import { type WorkProps } from '../suite/workbench'
import { Modal, Help } from '../suite/widgets'
import { startMic } from '../microphone'
import { addReferences } from './operations'
import './deck.css'

export default function Voice({
  w,
  close,
  focus,
}: WorkProps & { close: () => void; focus: (i: Item) => void }) {
  const [name, rename] = useState('Voice memo'),
    [take, save] = useState<File>(),
    [source, set] = useState('')
  const [recording, state] = useState(false),
    [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [time, clock] = useState(0)
  const mic = useRef<Awaited<ReturnType<typeof startMic>>>(undefined),
    active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      mic.current?.cancel()
    }
  }, [])
  useEffect(() => {
    if (!take) return
    const url = URL.createObjectURL(take)
    set(url)
    return () => URL.revokeObjectURL(url)
  }, [take])
  useEffect(() => {
    if (!recording) return
    const start = performance.now()
    const id = setInterval(() => {
      const t = (performance.now() - start) / 1000
      clock(t)
      if (t >= 300) void stop()
    }, 100)
    return () => clearInterval(id)
  }, [recording])
  async function record() {
    warn('')
    wait(true)
    try {
      const take = await startMic()
      if (!active.current) {
        take.cancel()
        return
      }
      mic.current = take
      take.start()
      clock(0)
      state(true)
      save(undefined)
      set('')
    } catch (e) {
      mic.current?.cancel()
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  async function stop() {
    const input = mic.current
    if (!input) return
    mic.current = undefined
    wait(true)
    state(false)
    try {
      const blob = await input.stop()
      const type = blob.type.split(';')[0],
        ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
      save(new File([blob], 'memo.' + ext, { type: type.replace('video/', 'audio/') }))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  async function pin() {
    if (!take || busy) return
    wait(true)
    try {
      const title = name.trim() || 'Voice memo'
      const file = new File([take], title + '.' + take.name.split('.').at(-1), { type: take.type })
      await addReferences(w, [file], w.tools?.center?.() || { x: 0, y: 0 })
      if (w.record) focus(w.record)
      close()
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Voice memo" subtitle="FORMA / BOARDS" close={close} cls="bd-voice">
      <input
        value={name}
        name="name"
        aria-label="Memo name"
        maxLength={145}
        onChange={(e) => rename(e.target.value)}
      />
      <div className={'bd-mic' + (recording ? ' active' : '')}>
        <Mic size={32} />
        <b>
          {String(Math.floor(time / 60)).padStart(2, '0')}:{String(Math.floor(time) % 60).padStart(2, '0')}.
          {Math.floor(time * 10) % 10}
        </b>
        <span>{recording ? 'Recording…' : take ? 'Ready to review' : 'Up to five minutes'}</span>
      </div>
      {source && <audio controls src={source} aria-label="Memo preview" />}
      <div className="s-strip">
        <button
          disabled={busy}
          className={take ? 's-secondary' : 's-action grow'}
          onClick={() => void (recording ? stop() : record())}
        >
          {busy ? (
            <LoaderCircle size={15} />
          ) : recording ? (
            <Square size={14} />
          ) : take ? (
            <RefreshCcw size={14} />
          ) : (
            <Mic size={14} />
          )}
          {recording ? 'Stop recording' : take ? 'Record again' : 'Start recording'}
        </button>
        {take && (
          <button disabled={busy} className="s-action grow" onClick={() => void pin()}>
            <Check size={15} />
            Pin memo
          </button>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
      <Help>Listen before adding. Pinning saves the recording for everyone who can open this board.</Help>
    </Modal>
  )
}
