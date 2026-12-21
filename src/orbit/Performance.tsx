import { errorText } from '../explain'
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { Circle, SlidersHorizontal, KeyboardMusic, Minus, Plus } from 'lucide-react'
import { engine } from '../audio'
import { clamp, noteName } from '../model'
import { keyboardNotes } from '../studio'
import { type S, css } from '../ui'
import { Num, IconButton, trackPointer } from '../suite/widgets'
import { capture, recorded, standard, type Performance } from '../controller'
import { points, valueAt, orderedPoints } from '../automation'
import type { Patch } from './schema'
import { Dial, seconds } from './controls'

export function MacroPad({
  s,
  set,
  notify,
}: { set: (p: Partial<Patch>, key?: string) => void; notify: (text: string) => void } & S) {
  const t = s.track,
    p = t.orbit!
  const [write, arm] = useState(false)
  const [pressed, press] = useState<{ x: number; y: number }>()
  const [midi, show] = useState(false)
  const [name, edit] = useState(false)
  const { feedback, listen } = useSyncExternalStore(s.controller.subscribe, s.controller.snapshot)
  const latest = useRef(s)
  latest.current = s
  const label = (axis: 'X' | 'Y') => (axis === 'X' ? p.xName || axis : p.yName || axis)
  const live = useRef<HTMLDivElement>(null)
  const x = t.macroX ?? 0,
    y = t.macroY ?? 0
  const writing = write && s.playing && !s.grid && !s.recording
  const pad = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = pad.current!
    const curves = (['macroX', 'macroY'] as const).map((k) => orderedPoints(points(t, k)))
    let frame = 0
    const update = () => {
      const beat = s.beat()
      const a = pressed?.x ?? (s.playing && !s.grid ? valueAt(curves[0], beat, x) : x)
      const b = pressed?.y ?? (s.playing && !s.grid ? valueAt(curves[1], beat, y) : y)
      node.style.setProperty('--x', 100 * a + '%')
      node.style.setProperty('--y', 100 * (1 - b) + '%')
      if (live.current) live.current.textContent = (a * 100).toFixed(0) + ' / ' + (b * 100).toFixed(0)
      if (!pressed && s.playing) frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [t, s.playing, s.grid, pressed])
  useEffect(
    () => () => {
      engine.resetOrbit(t.id)
      const k = s.controller.snapshot().listen?.target
      if (k === 'macroX' || k === 'macroY') s.controller.learn()
    },
    [t.id],
  )
  function draw(e: PointerEvent) {
    if (write && !writing) {
      notify('Play the arrangement first to record a pad move.')
      return
    }
    const b = e.currentTarget.getBoundingClientRect()
    const start = s.beat()
    const moves: Performance = new Map()
    let end = start,
      done = false
    function finish() {
      if (done) return
      done = true
      press(undefined)
      if (!writing) return
      engine.resetOrbit(t.id)
      const current = latest.current
      if (current.track.id !== t.id) return
      try {
        const after = recorded(current.track, moves, start, Math.min(32768, end + 0.015))
        if (after !== current.track) current.modTrack(current.track, { curves: after.curves })
        notify('Recorded Orbit X and Y · ' + (end - start).toFixed(2) + ' beats')
      } catch (e) {
        notify(errorText(e, 'Could not record the gesture.'))
      }
    }
    function move(evt: { clientX: number; clientY: number }) {
      if (done) return
      const x = Math.round(clamp((evt.clientX - b.left) / b.width, 0, 1) * 1000) / 1000,
        y = Math.round(clamp(1 - (evt.clientY - b.top) / b.height, 0, 1) * 1000) / 1000
      press({ x, y })
      if (writing) {
        const now = s.beat()
        if (now < end - 0.001 || !latest.current.playing) {
          finish()
          return
        }
        capture(moves, 'macroX', now, x)
        capture(moves, 'macroY', now, y)
        engine.moveOrbit(t.id, x, y)
        end = now
      } else s.modTrack(t, { macroX: x, macroY: y }, 'orbit-xy')
    }
    move(e)
    trackPointer(e, move, finish)
  }
  async function bind(k: 'macroX' | 'macroY') {
    if (listen?.target === k) {
      s.controller.learn()
      return
    }
    if (!s.midi) {
      const error = await s.toggleMidi()
      if (error) {
        notify(error)
        return
      }
    }
    s.controller.learn(standard(k))
  }
  return (
    <section className="or-unit or-macro">
      <div className="or-row">
        <h3>Performance</h3>
        <small ref={live} />
        <span className="grow" />
        <IconButton label="Name macros" icon={SlidersHorizontal} active={name} run={() => edit(!name)} />
      </div>
      <div
        className="or-pad"
        ref={pad}
        role="group"
        aria-label="XY pad"
        onPointerDown={draw}
        data-write={writing}
      >
        <div className="or-guide-x" />
        <div className="or-guide-y" />
        <i />
        <span className="or-label-x">X · {label('X')}</span>
        <span className="or-label-y">Y · {label('Y')}</span>
      </div>
      {name ? (
        <div className="or-row">
          <input
            aria-label="Macro X name"
            value={p.xName}
            maxLength={24}
            placeholder="X name"
            onChange={(e) => set({ xName: e.target.value }, 'xName')}
          />
          <input
            aria-label="Macro Y name"
            value={p.yName}
            maxLength={24}
            placeholder="Y name"
            onChange={(e) => set({ yName: e.target.value }, 'yName')}
          />
        </div>
      ) : (
        <div className="or-row">
          <Num
            label="Macro X"
            caption="X"
            min={0}
            max={100}
            step={0.1}
            unit="%"
            value={(pressed?.x ?? x) * 100}
            set={(n) => s.modTrack(t, { macroX: n / 100 }, 'macroX')}
          />
          <Num
            label="Macro Y"
            caption="Y"
            min={0}
            max={100}
            step={0.1}
            unit="%"
            value={(pressed?.y ?? y) * 100}
            set={(n) => s.modTrack(t, { macroY: n / 100 }, 'macroY')}
          />
        </div>
      )}
      <div className="or-row or-macro-actions">
        <button
          className="s-chip"
          aria-pressed={write}
          disabled={s.grid || s.recording}
          onClick={() => arm(!write)}
        >
          <Circle size={10} fill={write ? 'currentColor' : 'none'} />
          Write XY
        </button>
        <button
          className="s-chip"
          aria-pressed={midi}
          onClick={() => {
            show(!midi)
            if (midi) s.controller.learn()
          }}
        >
          <KeyboardMusic size={14} />
          Learn
        </button>
      </div>
      {midi ? (
        <>
          <div className="or-row or-macro-actions">
            <button
              className="s-chip"
              aria-pressed={listen?.target === 'macroX'}
              onClick={() => void bind('macroX')}
            >
              Learn X
            </button>
            <button
              className="s-chip"
              aria-pressed={listen?.target === 'macroY'}
              onClick={() => void bind('macroY')}
            >
              Learn Y
            </button>
          </div>
          <p>{feedback || 'Pick an axis, then turn a MIDI knob.'}</p>
        </>
      ) : (
        <p>
          {write
            ? writing
              ? 'Drag to write both automation lanes. Lift to finish.'
              : 'Press Play, then drag across the pad to record a move.'
            : 'Drag to play the macros. Set their targets in Modulation.'}
        </p>
      )}
    </section>
  )
}

export function Keybed({ s }: S) {
  const start = (s.octave + 1) * 12
  const pitches = Array.from({ length: 36 }, (_, i) => start + i)
  const white = [0, 2, 4, 5, 7, 9, 11]
  const [hold, latch] = useState(false)
  const latched = useRef(new Set<number>()),
    pointers = useRef(new Map<number, number>()),
    keys = useRef(new Map<string, number>()),
    latest = useRef(s)
  latest.current = s
  const active = () => [...latched.current, ...pointers.current.values(), ...keys.current.values()]
  function silence() {
    for (const n of new Set(active())) latest.current.note(n, 0)
    latched.current.clear()
    pointers.current.clear()
    keys.current.clear()
  }
  function strike(n: number) {
    if (hold && latched.current.has(n)) {
      latched.current.delete(n)
      s.note(n, 0)
      return
    }
    if (hold) latched.current.add(n)
    s.note(n, 0.85)
  }
  function release(n: number) {
    if (!active().includes(n)) latest.current.note(n, 0)
  }
  function move(id: number, n?: number) {
    const prev = pointers.current.get(id)
    if (n === prev) return
    if (prev !== undefined) {
      pointers.current.delete(id)
      release(prev)
    }
    if (n !== undefined) {
      pointers.current.set(id, n)
      strike(n)
    }
  }
  useEffect(() => {
    const blur = () => silence()
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('blur', blur)
      silence()
    }
  }, [s.track.id])
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.isComposing
      )
        return
      const key = e.key.toLowerCase()
      if (key === ' ') {
        e.preventDefault()
        if (!e.repeat) s.togglePlay()
        return
      }
      if (e.repeat) return
      if (key === 'z' || key === 'x') {
        s.setOct(clamp(s.octave + (key === 'z' ? -1 : 1), 1, 6))
        return
      }
      if (key.length !== 1 || !keyboardNotes.includes(key) || keys.current.has(e.code)) return
      e.preventDefault()
      const n = start + keyboardNotes.indexOf(key)
      keys.current.set(e.code, n)
      strike(n)
    }
    function up(e: KeyboardEvent) {
      const n = keys.current.get(e.code)
      if (n !== undefined) {
        keys.current.delete(e.code)
        release(n)
      }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })
  return (
    <div className="or-keyboard">
      <div className="or-octave">
        <div className="or-row">
          <IconButton
            label="Orbit octave down"
            icon={Minus}
            run={() => s.setOct(Math.max(1, s.octave - 1))}
            size={13}
          />
          <span>{s.octave}</span>
          <IconButton
            label="Orbit octave up"
            icon={Plus}
            run={() => s.setOct(Math.min(6, s.octave + 1))}
            size={13}
          />
        </div>
        <button
          className="s-chip"
          aria-pressed={hold}
          onClick={() => {
            silence()
            latch(!hold)
          }}
        >
          {hold ? 'Release' : 'Hold'}
        </button>
      </div>
      <div className="or-keys">
        {pitches.map((n, i) => {
          const sharp = !white.includes(n % 12),
            at = pitches.slice(0, i).filter((q) => white.includes(q % 12)).length
          return (
            <button
              key={i}
              data-midi={n}
              data-sharp={sharp}
              title={noteName(n)}
              aria-label={'Play ' + noteName(n)}
              aria-pressed={s.held.includes(n)}
              style={css({ '--at': at })}
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                move(e.pointerId, n)
              }}
              onPointerMove={(e) => {
                if (!pointers.current.has(e.pointerId) || !e.currentTarget.hasPointerCapture(e.pointerId))
                  return
                const el = document
                  .elementFromPoint(e.clientX, e.clientY)
                  ?.closest<HTMLElement>('[data-midi]')
                if (el?.dataset.midi) move(e.pointerId, +el.dataset.midi)
              }}
              onLostPointerCapture={(e) => move(e.pointerId)}
              onPointerCancel={(e) => move(e.pointerId)}
              onClick={(e) => {
                if (!e.detail) {
                  strike(n)
                  if (!hold) window.setTimeout(() => release(n), 200)
                }
              }}
            >
              {keyboardNotes[i]?.toUpperCase() || (!(n % 12) ? noteName(n) : null)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
