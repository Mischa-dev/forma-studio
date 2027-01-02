import { useEffect, useRef, useState } from 'react'
import { errorText } from '../explain'
import type { S } from '../ui'
import { estimatedDelay, setDelay, setInput, useInput, longest, type Channels } from './input'
import { closeInput, listen, openInput, standIn } from './mic'
import { measureDelay } from './measure'
import './recorder.css'

const choices: [Channels, string][] = [
  ['auto', 'Automatic'],
  ['1', 'Input 1 (left)'],
  ['2', 'Input 2 (right)'],
  ['stereo', 'Both, in stereo'],
]
const bar = (peak: number) => 'scaleX(' + Math.max(0, Math.min(1, 1 + (20 * Math.log10(peak + 1e-6)) / 54)).toFixed(3) + ')'

/** Choose, hear about and time the microphone before recording with it. */
export default function MicSetup({ s }: S) {
  const input = useInput()
  const [devices, list] = useState<MediaDeviceInfo[]>([])
  const [on, turn] = useState(false)
  const [busy, work] = useState(false)
  const [note, say] = useState('')
  const [loud, warn] = useState(false)
  const [guess, setGuess] = useState(0)
  const left = useRef<HTMLElement>(null),
    right = useRef<HTMLElement>(null)
  const measuring = useRef<AbortController>(null)

  // Opening this window never asks for the microphone by itself.
  useEffect(() => {
    let live = true
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((p) => live && p.state === 'granted' && turn(true))
      .catch(() => {})
    return () => {
      live = false
      measuring.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!on || busy) return
    let live = true,
      close = () => {}
    async function start() {
      const ctx = await s.soundClock()
      const stream = await openInput(input.device)
      if (!live) return closeInput(stream)
      const other = standIn(stream)
      if (other) say('The input you chose isn’t connected, so this is “' + other + '”.')
      close = () => closeInput(stream)
      const heard = await listen(ctx, stream, ({ left: l, right: r }) => {
        heard?.pieces.splice(0)
        const peaks = [l, r].map((x) => x.reduce((n, v) => Math.max(n, Math.abs(v)), 0))
        if (left.current) left.current.style.transform = bar(peaks[0])
        if (right.current) right.current.style.transform = bar(peaks[1])
        if (Math.max(...peaks) >= 0.99) warn(true)
      })
      close = () => {
        heard.close()
        closeInput(stream)
      }
      if (!live) return close()
      setGuess(estimatedDelay(ctx, stream))
      const all = await navigator.mediaDevices.enumerateDevices()
      if (live) list(all.filter((d) => d.kind === 'audioinput' && d.deviceId))
    }
    start().catch((e) => {
      close()
      if (!live) return
      say(errorText(e))
      turn(false)
    })
    return () => {
      live = false
      close()
    }
  }, [on, busy, input.device])

  async function measure() {
    const abort = (measuring.current = new AbortController())
    work(true)
    say('Listening for six short beeps…')
    try {
      const { delay, label } = await measureDelay(await s.soundClock(), abort.signal)
      setDelay(label, delay)
      say('Measured. Takes from this input now move ' + Math.round(delay * 1000) + ' ms earlier.')
    } catch (e) {
      if (!abort.signal.aborted) say(errorText(e))
    } finally {
      if (!abort.signal.aborted) work(false)
    }
  }
  const known = input.delays[input.label]
  const ms = Math.round((known ?? guess) * 1000)
  return (
    <fieldset className="mic-setup">
      <legend>Microphone or interface</legend>
      {!on ? (
        <button type="button" className="secondary" onClick={() => (say(''), turn(true))}>
          Choose and test an input
        </button>
      ) : (
        <>
          <div className="hbox">
            <label>
              Input
              <select
                value={devices.some((d) => d.deviceId === input.device) ? input.device : ''}
                disabled={busy}
                onChange={(e) => (warn(false), setInput({ device: e.target.value }))}
              >
                <option value="">Default</option>
                {devices
                  .filter((d) => d.deviceId !== 'default')
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || 'Input ' + (i + 1)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Keep
              <select value={input.channels} onChange={(e) => setInput({ channels: e.target.value as Channels })}>
                {choices.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mic-level" role="img" aria-label="Input level, left and right">
            <span>
              <i ref={left} />
            </span>
            <span>
              <i ref={right} />
            </span>
          </div>
          {loud && <p role="alert">That was too loud and would distort. Turn the input down on your microphone or interface.</p>}
          <div className="mic-delay">
            <label htmlFor="mic-delay">Delay</label>
            <input
                id="mic-delay"
                type="number"
                min={0}
                max={longest * 1000}
                value={ms}
                disabled={busy}
                onChange={(e) => setDelay(input.label, Math.max(0, Math.min(longest, +e.target.value / 1000)))}
              />
            <span>ms</span>
            <button type="button" className="secondary" disabled={busy} onClick={() => void measure()}>
              {busy ? 'Measuring…' : 'Measure'}
            </button>
            {known !== undefined && !busy && (
              <button type="button" className="inline" onClick={() => (setDelay(input.label, undefined), say(''))}>
                Use the estimate
              </button>
            )}
          </div>
          <p role="status">
            {note ||
              (known === undefined
                ? 'This is the browser’s estimate. Takes move this much earlier, so they land on the beat. To measure it, let your microphone hear your speakers.'
                : 'Takes from this input move this much earlier, so they land on the beat.')}
          </p>
        </>
      )}
      {!on && note && <p role="alert">{note}</p>}
    </fieldset>
  )
}
