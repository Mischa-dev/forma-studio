import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import { errorText } from '../explain'
import type { S } from '../ui'
import { cx, Modal } from '../suite/widgets'
import {
  ceiling,
  mastered,
  mastering,
  strengthNames,
  strengths,
  styleNames,
  styles,
  targets,
  unmastered,
  usual,
  type Choice,
  type Target,
} from './chain'
import { Player } from './player'
import { listen, loudest, master, type Heard, type Master, type Mix } from './render'
import './master.css'

const loudness: Record<Target, string> = { [-14]: 'Streaming', [-11]: 'Loud', [-9]: 'Very loud' }
const clock = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
const db = (v: number) => v.toFixed(1).replace('-', '−')
const bars = 300

function Wave({ heard, level }: { heard: Heard; level: number }) {
  const d = useMemo(() => {
    const { tops } = heard
    let line = ''
    for (let i = 0; i < bars; i++) {
      let top = 0
      const end = Math.max(Math.floor(((i + 1) * tops.length) / bars), Math.floor((i * tops.length) / bars) + 1)
      for (let k = Math.floor((i * tops.length) / bars); k < end; k++) top = Math.max(top, tops[k] ?? 0)
      const h = Math.max(0.4, Math.min(1, top * level) * 30)
      line += 'M' + (i + 0.5) + ' ' + (31 - h).toFixed(1) + 'V' + (31 + h).toFixed(1)
    }
    return line
  }, [heard, level])
  return (
    <svg viewBox={'0 0 ' + bars + ' 62'} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export default function MasterDialog({ s }: S) {
  const close = () => s.show('')
  return (
    <Modal title="Master your song" subtitle="MUSIC  /  Finishing" width={640} cls="mastering" close={close}>
      <Mastering s={s} close={close} />
    </Modal>
  )
}

function Mastering({ s, close }: S & { close: () => void }) {
  const [project] = useState(s.project)
  const made = mastering(s.project)
  const [choice, choose] = useState<Choice>(() => {
    const { style, strength, target } = made ?? usual
    return { style, strength, target }
  })
  const [mix, setMix] = useState<Mix>()
  const [result, setResult] = useState<Master>()
  const [progress, step] = useState(0)
  const [working, work] = useState(false)
  const [error, fail] = useState('')
  const [after, hearAfter] = useState(true)
  const [even, match] = useState(true)
  const [playing, play] = useState(false)
  const [at, move] = useState(0)
  const [used, use] = useState(false)
  const player = useRef<Player>(null)

  useEffect(() => {
    const abort = new AbortController()
    s.stop(false, false)
    player.current = new Player(() => play(false))
    listen(project, abort.signal, step)
      .then((mix) => {
        setMix(mix)
        const first = loudest(mix.before.tops)
        player.current!.seek(first)
        move(first)
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(errorText(e))
      })
    return () => {
      abort.abort()
      player.current?.close()
    }
  }, [])
  useEffect(() => {
    if (!mix) return
    const abort = new AbortController()
    work(true)
    fail('')
    // Settle on a choice before doing the work.
    const timer = setTimeout(() => {
      master(mix, choice, abort.signal)
        .then((r) => {
          setResult(r)
          work(false)
        })
        .catch((e) => {
          if (abort.signal.aborted) return
          fail(errorText(e))
          setResult(undefined)
          work(false)
        })
    }, 120)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [mix, choice])

  // Louder nearly always sounds better, so compare the two equally loud.
  const levels = useMemo(() => {
    if (!mix || !result) return [0, 0]
    const quiet = Math.min(mix.before.lufs, result.heard.lufs)
    return [mix.before, result.heard].map((h) => h.scale * (even ? 10 ** ((quiet - h.lufs) / 20) : 1))
  }, [mix, result, even])
  const heardLevels = [after ? 0 : levels[0], after ? levels[1] : 0]
  useEffect(() => {
    if (playing && mix && result) player.current!.play([mix.before, result.heard], heardLevels, player.current!.at)
  }, [result])
  useEffect(() => player.current?.level(heardLevels), [after, even])
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function tick() {
      move(player.current!.at)
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])

  function toggle() {
    if (!mix || !result) return
    if (playing) player.current!.stop()
    else player.current!.play([mix.before, result.heard], heardLevels, at)
    play(!playing)
  }
  function seek(to: number) {
    move(to)
    if (playing && mix && result) player.current!.play([mix.before, result.heard], heardLevels, to)
    else player.current!.seek(to)
  }
  function apply() {
    if (!result) return
    try {
      // Someone else may have changed the song since. Only its Master settings are replaced.
      if (s.patch(mastered(s.current.current, choice, result.chain)) === false) return
      player.current!.stop()
      play(false)
      use(true)
    } catch (e) {
      fail(errorText(e))
    }
  }
  const set = (v: Partial<Choice>) => {
    use(false)
    choose({ ...choice, ...v })
  }
  const ready = !!mix && !!result && !working
  const seconds = mix ? mix.before.sound.length / mix.before.sound.sampleRate : 1
  const shown = after ? result?.heard : mix?.before

  return (
    <>
      <div className="mastering-styles" role="group" aria-label="Style">
        {styleNames.map((k) => (
          <button key={k} type="button" aria-pressed={choice.style === k} onClick={() => set({ style: k })}>
            <b>{styles[k].name}</b>
            <span>{styles[k].about}</span>
          </button>
        ))}
      </div>
      <div className="mastering-row">
        <div role="group" aria-label="Strength">
          <span>Strength</span>
          {strengthNames.map((k) => (
            <button key={k} type="button" className="s-chip" aria-pressed={choice.strength === k} onClick={() => set({ strength: k })}>
              {strengths[k].name}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Loudness">
          <span>Loudness</span>
          {targets.map((k) => (
            <button
              key={k}
              type="button"
              className="s-chip"
              title={db(k) + ' LUFS'}
              aria-pressed={choice.target === k}
              onClick={() => set({ target: k })}
            >
              {loudness[k]}
            </button>
          ))}
        </div>
      </div>
      <div className={cx('mastering-wave', !ready && 'busy')}>
        {shown ? <Wave heard={shown} level={shown.scale} /> : <svg viewBox="0 0 1 62" aria-hidden="true" />}
        {shown && <i style={{ left: (at / seconds) * 100 + '%' }} />}
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={clock(at)}
          min={0}
          max={seconds}
          step={0.1}
          value={at}
          disabled={!ready}
          onChange={(e) => seek(+e.target.value)}
        />
        {!ready && !error && (
          <p role="status">{mix ? 'Mastering…' : 'Listening to your mix… ' + Math.floor(progress * 100) + '%'}</p>
        )}
      </div>
      <div className="mastering-listen">
        <button type="button" className="s-secondary" disabled={!ready} onClick={toggle}>
          {playing ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
          {playing ? 'Stop' : 'Listen'}
        </button>
        <div className="s-tabs" role="group" aria-label="Version">
          <button type="button" aria-pressed={!after} onClick={() => hearAfter(false)}>
            Before
          </button>
          <button type="button" aria-pressed={after} onClick={() => hearAfter(true)}>
            Mastered
          </button>
        </div>
        <label>
          <input type="checkbox" checked={even} onChange={(e) => match(e.target.checked)} />
          Equally loud
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <td />
            <th scope="col">Before</th>
            <th scope="col">Mastered</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Loudness</th>
            <td>{mix ? db(mix.before.lufs) + ' LUFS' : '…'}</td>
            <td>{ready ? db(result.heard.lufs) + ' LUFS' : '…'}</td>
          </tr>
          <tr>
            <th scope="row">Highest peak</th>
            <td className={cx(!!mix && mix.before.peakDb > 0 && 'over')}>{mix ? db(mix.before.peakDb) + ' dB' : '…'}</td>
            <td>{ready ? db(result.heard.peakDb) + ' dB' : '…'}</td>
          </tr>
        </tbody>
      </table>
      <p className="mastering-note" role={error ? 'alert' : 'status'}>
        {error ||
          (used
            ? 'Done. Your song now plays and exports like this. Undo takes it back.'
            : ready && result.short === 'quiet'
              ? 'This mix is very quiet, so it stops short of the loudness you chose. Turn up its tracks, then master it again.'
            : ready && result.short
              ? 'This is as loud as it gets without flattening your drums and accents. ' +
                (choice.strength === 'strong' ? 'Turning down the loudest hits in the mix makes room for more.' : 'A higher strength often goes further.')
              : ready && mix.before.peakDb > 0
                ? 'Your mix goes over 0 dB, which distorts. The mastered version stays under ' + db(ceiling) + '.'
                : 'Most streaming services turn louder songs down, so “Streaming” loses little there.')}
      </p>
      <div className="mastering-end">
        {used ? (
          <>
            <button
              type="button"
              className="s-secondary"
              onClick={() => {
                close()
                s.targetMix('@master')
                s.openPanel('Effects')
              }}
            >
              Fine-tune in Effects
            </button>
            <button type="button" className="s-action" onClick={() => s.show('export')}>
              Export the song
            </button>
          </>
        ) : (
          <>
            {made && (
              <button
                type="button"
                className="s-secondary"
                disabled={!!s.recording}
                onClick={() => {
                  s.patch(unmastered(s.current.current))
                  s.tell('Mastering taken off')
                  close()
                }}
              >
                Take mastering off
              </button>
            )}
            <span />
            <button type="button" className="s-secondary" onClick={close}>
              Cancel
            </button>
            <button type="button" className="s-action" disabled={!ready || !!s.recording} onClick={apply}>
              Use this master
            </button>
          </>
        )}
      </div>
    </>
  )
}
