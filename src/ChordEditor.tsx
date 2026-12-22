import { errorText } from './explain'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Piano,
  Plus,
  Minus,
  ArrowLeft,
  ArrowRight,
  Play,
  Music4,
  Trash2,
  Copy,
  Undo2,
  Redo2,
  ScanLine,
  Square,
} from 'lucide-react'
import { type S } from './ui'
import { uid, type Project, type Track } from './model'
import {
  type Chord,
  type Symbol,
  type Style,
  styles,
  shapes,
  songChords,
  shiftChord,
  spell,
  chordName,
  chordDegrees,
  chordEnd,
  atChord,
  progression,
  replaceChords,
  recognizeClip,
  recognize,
  conform,
  tones,
} from './chords'
import { asChordText, addPart, writeHarmony } from './harmony'
import { meter } from './conductor'
import { audition } from './midiPreview'
import { Modal, Help, IconButton, Num, Select } from './suite/widgets'
import './suite/workspace.css'
import './harmony.css'

type Snapshot = { key: string; chords: Chord[]; beat: number }
const take = (p: Project, beat: number): Snapshot => ({ key: p.key, chords: songChords(p), beat })
const round = (x: number) => +x.toFixed(4)
function Keys({ c, held, names }: { c?: Symbol; held: number[]; names: string[] }) {
  const pressed = c ? tones(c) : []
  const root = c?.root
  const white = [0, 2, 4, 5, 7, 9, 11]
  return (
    <div className="hm-keys" aria-hidden>
      {Array.from({ length: 24 }, (_, i) => {
        const pc = i % 12,
          black = !white.includes(pc)
        const left = (i >= 12 ? 7 : 0) + white.filter((n) => n < pc).length
        return (
          <i
            key={i}
            data-black={black}
            data-tone={
              held.some((k) => k % 12 === pc)
                ? 'input'
                : pc === root
                  ? 'root'
                  : pressed.includes(pc)
                    ? 'note'
                    : ''
            }
            style={{ left: ((left - (black ? 0.33 : 0)) / 14) * 100 + '%' }}
          >
            {pressed.includes(pc) ? names[pc] : ''}
          </i>
        )
      })}
    </div>
  )
}
const patterns = ['Hook', 'Indie', 'Late night', 'Resolve', 'Lift', 'Falling']
export default function Harmony({ s }: S) {
  const p = s.project
  const grid = meter(p)
  const [base, reset] = useState(() => take(p, grid.floor(s.beat())))
  const [draft, set] = useState<Chord[]>(() =>
    base.chords.length
      ? base.chords
      : progression(
          asChordText(p.key, 'Hook'),
          p,
          Math.min(base.beat, grid.start(Math.max(0, grid.bar(32768) - 5))),
        ),
  )
  const [selected, select] = useState(() => atChord(draft, s.beat())?.id || draft[0]?.id || '')
  const [past, stash] = useState<Chord[][]>([]),
    [future, later] = useState<Chord[][]>([])
  const [swing, groove] = useState(0),
    [velocity, accent] = useState(82),
    [octave, shift] = useState(0)
  const [style, instrument] = useState<Style>('Keys')
  const [voicing, shape] = useState<'Close' | 'Smooth' | 'Open'>('Smooth')
  const [bar, place] = useState(() => grid.bar(base.beat) + 1)
  const [unit, size] = useState('1')
  const [text, write] = useState(() =>
    draft
      .slice(0, 256)
      .map((c) => chordName(c, p.key))
      .join(' '),
  )
  const [preset, choose] = useState('')
  const [warning, warn] = useState('')
  const [playing, cue] = useState<string>('')
  const stop = useRef<() => void>(() => {})
  const active = draft.find((c) => c.id === selected) || draft[0]
  const count = draft.length,
    idx = active ? draft.indexOf(active) : -1
  const [detectBy, precision] = useState('1')
  const midi =
    s.clip && !s.clip.audio && s.track.instrument !== 'drums' && s.clip.notes.length ? s.clip : undefined
  const held = useMemo(
    () =>
      recognize(
        s.held.map((pitch) => ({ pitch, weight: 1 })),
        p.key,
      ),
    [s.held, p.key],
  )
  const choices = chordDegrees(p.key),
    names = spell(p.key)
  const refreshed = base.key !== p.key || JSON.stringify(base.chords) !== JSON.stringify(songChords(p))
  const barAt = (beat: number) => 1 + grid.barsAt(beat)
  const options = { swing: swing / 100, velocity: velocity / 100, octave, voicing }
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => () => stop.current(), [])
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>(
      playing ? '[data-playing=true]' : '[aria-pressed=true]',
    )
    if (el && strip.current) {
      const v = strip.current
      if (el.offsetLeft < v.scrollLeft || el.offsetLeft + el.offsetWidth > v.scrollLeft + v.clientWidth)
        v.scrollLeft = el.offsetLeft - v.clientWidth / 2 + el.offsetWidth / 2
    }
  }, [playing, selected])
  const silence = () => {
    stop.current()
    cue('')
  }
  function close() {
    silence()
    s.show('')
  }
  function edit(next: Chord[], id?: string) {
    silence()
    warn('')
    stash((list) => [...list.slice(-48), draft])
    later([])
    set(next)
    select(id || next[0]?.id || '')
  }
  function attempt(fn: () => void) {
    warn('')
    try {
      fn()
    } catch (e) {
      warn(errorText(e, 'Could not edit that progression.'))
    }
  }
  function hear(list = draft, single = false) {
    silence()
    if (!list.length) return
    attempt(() => {
      const part = addPart(p, list, single ? 'Keys' : style, options)
      const c = part.clips[0]
      let last = ''
      cue(list[0].id)
      stop.current = audition(
        { ...p, master: 0.82 },
        part,
        c,
        c.notes,
        0,
        (beat) => {
          const id = atChord(list, c.start + beat)?.id || '@gap'
          if (id !== last) {
            last = id
            cue(id)
          }
        },
        (error) => {
          cue('')
          if (error) warn(error)
        },
      )
    })
  }
  function writeList(source = text) {
    attempt(() => {
      const rows = progression(source, p, grid.start(bar - 1), +unit)
      edit(replaceChords(draft, rows), rows[0].id)
    })
  }
  function append(symbol?: Symbol) {
    attempt(() => {
      const prev = draft.at(-1)
      const at = prev ? chordEnd(prev) : grid.start(bar - 1)
      const c = {
        ...(symbol || choices[0].chord),
        id: uid(),
        beat: at,
        duration: grid.beatAt(grid.barsAt(at) + Number(unit)) - at,
      }
      edit(replaceChords(draft, [c]), c.id)
      hear([c], true)
    })
  }
  function update(patch: Partial<Chord>, sound = true) {
    if (!active) return
    const c = { ...active, ...patch }
    if (c.beat < 0 || !Number.isFinite(c.beat) || c.duration < 0.001 || chordEnd(c) > 32768) {
      warn('Keep the chord inside the song.')
      return
    }
    attempt(() => {
      edit(
        replaceChords(
          draft.filter((x) => x !== active),
          [c],
        ),
        c.id,
      )
      if (sound) hear([c], true)
    })
  }
  function swap(direction: number) {
    if (!active) return
    const other = draft[idx + direction]
    if (!other) return
    const next = draft.map((c) =>
      c === active
        ? { ...other, beat: c.beat, duration: c.duration }
        : c === other
          ? { ...active, beat: c.beat, duration: c.duration }
          : c,
    )
    edit(next, active.id)
  }
  function reload() {
    const next = take(p, s.beat())
    silence()
    reset(next)
    set(next.chords)
    stash([])
    later([])
    select(next.chords[0]?.id || '')
    warn('')
    write(
      next.chords
        .slice(0, 256)
        .map((c) => chordName(c, p.key))
        .join(' '),
    )
  }
  function commit(action: 'apply' | 'write' | 'fit') {
    if (refreshed) return
    attempt(() => {
      const base = s.current.current
      let next: Project = { ...base, chords: draft.length ? draft : undefined }
      let part: Track | undefined
      if (action === 'write') {
        const result = writeHarmony(next, s.sel, draft, style, options)
        next = result.project
        part = next.tracks.at(-1)
      } else if (action === 'fit') {
        if (!midi) throw Error('Select a pitched MIDI clip.')
        const clip = conform(midi, draft, s.track.instrument === 'bass')
        next = {
          ...next,
          tracks: next.tracks.map((t) =>
            t.id === s.track.id ? { ...t, clips: t.clips.map((i) => (i.id === clip.id ? clip : i)) } : t,
          ),
        }
      }
      if (!s.edit(next)) return
      close()
      if (part) {
        s.choose(part, part.clips[0])
        s.openPanel('Piano Roll')
        s.scrollTrack(part.id)
      } else if (action === 'fit') s.openPanel('Piano Roll')
      s.tell(
        action === 'write'
          ? 'Made a new MIDI part · ' + style
          : action === 'fit'
            ? 'Fit pitches to the chord track'
            : 'Chord track updated',
      )
    })
  }
  return (
    <Modal title="Chord track" subtitle={'Music  /  ' + p.key} width={868} cls="hm-editor" close={close}>
      <div className="hm-top">
        <button className="s-action" disabled={!count} onClick={() => (playing ? silence() : hear())}>
          {playing ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
          {playing ? 'Stop preview' : 'Preview part'}
        </button>
        <span>
          {count} {count === 1 ? 'chord' : 'chords'}{' '}
          {count
            ? ' · ' + round(grid.barsAt(chordEnd(draft.at(-1)!)) - grid.barsAt(draft[0].beat)) + ' bars'
            : ''}
        </span>
        <span className="grow" />
        <IconButton
          icon={Minus}
          label="Transpose chords down"
          disabled={!count}
          run={() =>
            edit(
              draft.map((c) => shiftChord(c, -1)),
              selected,
            )
          }
        />
        <IconButton
          icon={Plus}
          label="Transpose chords up"
          disabled={!count}
          run={() =>
            edit(
              draft.map((c) => shiftChord(c, 1)),
              selected,
            )
          }
        />
        <i />
        <IconButton
          icon={Undo2}
          label="Undo chord edit"
          disabled={!past.length}
          run={() => {
            silence()
            set(past.at(-1)!)
            stash(past.slice(0, -1))
            later([...future, draft])
            warn('')
          }}
        />
        <IconButton
          icon={Redo2}
          label="Redo chord edit"
          disabled={!future.length}
          run={() => {
            silence()
            set(future.at(-1)!)
            later(future.slice(0, -1))
            stash([...past, draft])
            warn('')
          }}
        />
      </div>
      <div className="hm-strip" ref={strip}>
        {draft.map((c, k) => (
          <button
            key={c.id}
            aria-label={'Chord ' + (k + 1) + ' ' + chordName(c, p.key)}
            aria-pressed={active === c}
            data-playing={playing === c.id}
            style={{ flexGrow: c.duration }}
            onClick={() => {
              select(c.id)
              hear([c], true)
            }}
          >
            <small>{grid.position(c.beat)}</small>
            <strong>{chordName(c, p.key)}</strong>
            <span>
              {tones(c)
                .map((n) => names[n])
                .join(' ')}
            </span>
          </button>
        ))}
        {!count && <span>Add a chord below to start.</span>}
        <IconButton icon={Plus} label="Append a chord" run={() => append()} />
      </div>
      <div className="hm-work">
        <div className="hm-block">
          <div className="hm-row">
            <b>{active ? 'Chord ' + String(idx + 1).padStart(2, '0') : 'Chord'}</b>
            <span className="grow" />
            <IconButton
              icon={ArrowLeft}
              disabled={idx <= 0}
              label="Move chord earlier"
              run={() => swap(-1)}
            />
            <IconButton
              icon={ArrowRight}
              disabled={idx < 0 || idx >= count - 1}
              label="Move chord later"
              run={() => swap(1)}
            />
            <IconButton
              icon={Copy}
              disabled={!active}
              label="Copy chord to end"
              run={() => active && append(active)}
            />
            <IconButton
              icon={Trash2}
              disabled={!active}
              label="Delete chord"
              run={() =>
                edit(
                  draft.filter((c) => c !== active),
                  draft[idx + 1]?.id || draft[idx - 1]?.id,
                )
              }
            />
          </div>
          <Keys c={active} names={names} held={s.held} />
          {active ? (
            <div className="hm-fields">
              <Select
                label="Root"
                values={names}
                value={names[active.root]}
                set={(n) => update({ root: names.indexOf(n) })}
              />
              <Select
                label="Quality"
                values={shapes}
                value={active.quality}
                format={(q) => (q === '' ? 'Major' : q === 'm' ? 'Minor' : q)}
                set={(quality) => update({ quality })}
              />
              <Select
                label="Bass"
                values={['Root', ...names]}
                value={active.bass == null ? 'Root' : names[active.bass]}
                set={(n) => update({ bass: n === 'Root' ? undefined : names.indexOf(n) })}
              />
              <Num
                label="Chord bar"
                caption="Bar"
                min={1}
                max={grid.bar(32768) + 1}
                value={barAt(active.beat)}
                step={0.25}
                set={(n) => update({ beat: grid.beatAt(n - 1) }, false)}
              />
              <Num
                label="Chord beats"
                caption="Length"
                min={0.0625}
                step={0.25}
                max={32768}
                unit="bt"
                value={active.duration}
                set={(duration) => update({ duration }, false)}
              />
            </div>
          ) : (
            <Help>Choose a root and harmony or play a chord on your MIDI keyboard.</Help>
          )}
          <button className="s-chip hm-input" disabled={!held} onClick={() => held && append(held)}>
            <Piano size={15} />
            {held ? 'Capture ' + chordName(held, p.key) : 'Hold a chord on your MIDI keyboard'}
          </button>
        </div>
        <div className="hm-block">
          <div className="hm-row">
            <b>Write a progression</b>
            <span className="grow" />
            <Select
              label="Progression preset"
              hide
              values={['', ...patterns]}
              value={preset}
              format={(n) => n || 'Presets'}
              set={(v) => {
                choose(v)
                if (v) write(asChordText(p.key, v))
              }}
            />
          </div>
          <div className="hm-pads">
            {choices.map(({ chord, label }, k) => (
              <button
                key={k}
                aria-label={'Append ' + chordName(chord, p.key)}
                title="Append to the progression"
                onClick={() => append(chord)}
              >
                <small>{label}</small>
                <strong>{chordName(chord, p.key)}</strong>
              </button>
            ))}
          </div>
          <input
            aria-label="Chord symbols"
            spellCheck={false}
            value={text}
            maxLength={3000}
            placeholder="Am7 F C G/B   or   vi IV I V"
            onChange={(e) => {
              write(e.target.value)
              choose('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') writeList()
            }}
          />
          <div className="hm-insert">
            <Num
              label="Starting bar"
              caption="Bar"
              value={bar}
              min={1}
              max={grid.bar(32768) + 1}
              set={(n) => place(Math.floor(n))}
            />
            <Select
              label="Bars per chord"
              hide
              values={['0.25', '0.5', '1', '2', '4']}
              value={unit}
              set={size}
              format={(v) =>
                v === '0.25' ? '¼ bar' : v === '0.5' ? '½ bar' : v === '1' ? '1 bar' : v + ' bars'
              }
            />
            <button className="s-chip" onClick={() => writeList()}>
              Place chords
            </button>
          </div>
          <Help>Place one symbol per slot. Existing chords in those slots are replaced.</Help>
          <div className="hm-row hm-scan">
            <button
              className="s-chip"
              title={midi?.name || s.clip?.name || 'Select a region first'}
              disabled={!midi && !s.clip?.audio}
              onClick={() =>
                attempt(() => {
                  if (s.clip?.audio) {
                    silence()
                    s.show('chords')
                  }
                  if (!midi) return
                  const found = recognizeClip(midi, p, +detectBy)
                  edit(replaceChords(draft, found, midi.start, midi.start + midi.duration), found[0].id)
                  write(found.map((c) => chordName(c, p.key)).join(' '))
                  place(grid.bar(midi.start) + 1)
                })
              }
            >
              <ScanLine size={14} /> Detect from clip
            </button>
            <Select
              label="Detection window"
              hide
              value={detectBy}
              values={['1', '.5', '.25']}
              format={(n) => (n === '1' ? 'Each bar' : n === '.5' ? 'Half bar' : 'Quarter bar')}
              set={precision}
            />
          </div>
        </div>
      </div>
      <div className="hm-band">
        <b>Accompaniment</b>
        <Select
          label="Part style"
          hide
          values={styles}
          value={style}
          set={(v) => {
            instrument(v)
            silence()
          }}
        />
        <Select
          label="Voicing"
          hide
          values={['Smooth', 'Close', 'Open'] as const}
          value={voicing}
          set={(v) => {
            shape(v)
            silence()
          }}
        />
        <Num label="Octave" min={-2} max={2} value={octave} set={(n) => shift(Math.round(n))} />
        <Num label="Swing" min={0} max={85} value={swing} unit="%" set={groove} />
        <Num label="Velocity" min={1} max={100} value={velocity} unit="%" set={accent} />
      </div>
      {refreshed ? (
        <p role="alert">
          The chord track or key changed elsewhere. <button onClick={reload}>Load latest</button>
        </p>
      ) : warning ? (
        <p role="alert">{warning}</p>
      ) : (
        <Help>
          {!p.chords?.length ? 'A suggested progression is ready to audition. ' : ''}Apply keeps a guide above
          your tracks. Write MIDI creates an editable performance on a new track.
        </Help>
      )}
      <div className="hm-actions">
        <button className="s-chip" onClick={() => edit([])} disabled={!count}>
          Clear
        </button>
        <span className="grow" />
        <button
          className="s-secondary"
          disabled={refreshed || !midi || !count}
          onClick={() => commit('fit')}
          title="Fit selected MIDI pitches to these chords"
        >
          Fit clip
        </button>
        <button className="s-secondary" disabled={refreshed} onClick={() => commit('apply')}>
          Apply chords
        </button>
        <button className="s-action" disabled={refreshed || !count} onClick={() => commit('write')}>
          <Music4 size={15} /> Write MIDI
        </button>
      </div>
    </Modal>
  )
}
