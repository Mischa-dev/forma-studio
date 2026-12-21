import { errorText } from '../explain'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Circle } from 'lucide-react'
import { engine } from '../audio'
import { clamp, noteName } from '../model'
import { type S, css } from '../ui'
import { trackPointer } from '../suite/widgets'
import { capture, recorded, type Performance } from '../controller'
import { points, valueAt, orderedPoints } from '../automation'
import { defaultTuning, inScale } from '../tuning'
import { singing, vowels, vowelAt } from './schema'
import { Face } from './Face'

// Room for the top and bottom vowel names. monk.css places them the same way.
const top = 16,
  bottom = 36

/** Sing with one finger. Across is the note, up and down is the vowel. */
export function SingingPad({ s, notify }: { notify: (text: string) => void } & S) {
  const t = s.track,
    p = t.monk!
  const [scale, inKey] = useState(true)
  const [draw, arm] = useState(false)
  const [pressed, press] = useState<{ pitch?: number; vowel: number }>()
  const latest = useRef(s)
  latest.current = s
  const now = useRef(pressed)
  const pad = useRef<HTMLDivElement>(null)
  const end = useRef<() => void>(undefined)
  const key = s.project.key
  const low = (s.octave + 1) * 12 - 12
  const pitches = useMemo(() => {
    const tuning = defaultTuning(key)
    return Array.from({ length: 25 }, (_, i) => low + i).filter(
      (n) => n <= 127 && (!scale || inScale(n, tuning)),
    )
  }, [key, low, scale])
  const curve = useMemo(() => orderedPoints(points(t, 'macroX')), [t.curves])
  const resting = t.macroX ?? 0
  const vowel = () =>
    now.current?.vowel ?? (s.playing && !s.grid && curve.length ? valueAt(curve, s.beat(), resting) : resting)
  const writing = draw && s.playing && !s.grid && !s.recording

  // Once a gesture has been saved, hand the live voice back to the track.
  useEffect(() => {
    if (!pressed) engine.resetOrbit(t.id)
  }, [pressed, t.id, resting])
  useEffect(
    () => () => {
      end.current?.()
      engine.resetOrbit(t.id)
    },
    [t.id],
  )
  useEffect(() => {
    let frame = 0
    const update = () => {
      pad.current?.style.setProperty('--y', String(1 - vowel()))
      if (s.playing && !pressed) frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  })

  function down(e: PointerEvent) {
    if (e.button || now.current) return
    if (draw && !writing) {
      notify('Press Play first, then drag to draw the vowels.')
      return
    }
    const box = e.currentTarget.getBoundingClientRect()
    const moves: Performance = new Map()
    const from = s.beat(),
      take = s.recording
    let until = from,
      pitch: number | undefined,
      done = false
    function finish() {
      if (done) return
      done = true
      end.current = undefined
      const value = now.current?.vowel
      now.current = undefined
      press(undefined)
      const current = latest.current
      if (pitch !== undefined) current.note(pitch, 0)
      const track = current.current.current.tracks.find((row) => row.id === t.id)
      if (!track || !singing(track) || value === undefined || take) return
      try {
        if (writing) {
          const after = recorded(track, moves, from, Math.min(32768, until + 0.015))
          if (after !== track) current.modTrack(track, { curves: after.curves })
          notify('Drew ' + (until - from).toFixed(1) + ' beats of vowels')
        } else if (value !== track.macroX) current.modTrack(track, { macroX: value })
      } catch (e) {
        notify(errorText(e, 'Could not keep that move.'))
      }
    }
    function move(evt: { clientX: number; clientY: number }) {
      if (done) return
      const vowel =
        Math.round(clamp(1 - (evt.clientY - box.top - top) / (box.height - top - bottom), 0, 1) * 1000) / 1000
      const x = clamp((evt.clientX - box.left) / box.width, 0, 0.9999)
      if (writing) {
        const beat = s.beat()
        if (beat < until - 0.001 || !latest.current.playing) return finish()
        capture(moves, 'macroX', beat, vowel)
        engine.moveOrbit(t.id, vowel, valueAt(orderedPoints(points(t, 'macroY')), beat, t.macroY ?? 0))
        until = beat
      } else {
        latest.current.express('macroX', vowel)
        const next = pitches[Math.floor(x * pitches.length)]
        if (next !== pitch) {
          // Overlap the two notes, so the voice slides between them.
          latest.current.note(next, 0.85)
          if (pitch !== undefined) latest.current.note(pitch, 0)
          pitch = next
        }
      }
      now.current = { pitch, vowel }
      press(now.current)
    }
    end.current = finish
    move(e)
    trackPointer(e, move, finish)
  }

  const sounding = pressed?.pitch ?? s.held.at(-1)
  return (
    <section className="or-unit mk-stage">
      <Face
        size={p.size}
        voices={p.voices}
        read={() => ({
          vowel: vowel(),
          level: engine.level(t.id),
          lift: sounding === undefined ? 0.3 : clamp((sounding - low) / 24, 0, 1),
        })}
      />
      <div className="mk-play">
        <div
          className="mk-pad"
          ref={pad}
          role="group"
          aria-label="Singing pad"
          data-write={writing}
          onPointerDown={down}
        >
          <div className="mk-notes">
            {pitches.map((n) => (
              <span key={n} data-on={n === sounding} data-root={n % 12 === defaultTuning(key).root}>
                {noteName(n)}
              </span>
            ))}
          </div>
          <div className="mk-vowels">
            {vowels.map((name, i) => (
              <span
                key={name}
                style={css({ '--at': 1 - i / 4 })}
                data-on={vowelAt(pressed?.vowel ?? resting) === name}
              >
                {name}
              </span>
            ))}
          </div>
          <i />
        </div>
        <div className="or-row mk-tools">
          <button
            className="s-chip"
            aria-pressed={scale}
            title={'Only offer notes from ' + key}
            onClick={() => inKey(!scale)}
          >
            {scale ? 'In key · ' + key : 'All notes'}
          </button>
          <button
            className="s-chip"
            aria-pressed={draw}
            disabled={s.grid || s.recording}
            onClick={() => arm(!draw)}
          >
            <Circle size={10} fill={draw ? 'currentColor' : 'none'} />
            Draw vowels
          </button>
          <p>
            {draw
              ? writing
                ? 'Drag up and down to shape the words over your notes.'
                : 'Press Play, then drag to shape the words over your notes.'
              : s.recording
                ? 'Recording. Notes and vowels are both kept.'
                : 'Drag to sing. Across changes the note, up and down the vowel.'}
          </p>
        </div>
      </div>
    </section>
  )
}
