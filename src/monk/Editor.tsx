import { useLayoutEffect, useRef, useState } from 'react'
import { X, ChevronLeft, ChevronRight, Play, Square, Undo2, Redo2, MicVocal } from 'lucide-react'
import type { S } from '../ui'
import { IconButton, Num } from '../suite/widgets'
import { Dial, EnvelopePanel } from '../orbit/controls'
import { Keybed } from '../orbit/Performance'
import { singing, voicePreset, voiceSchema, vowelAt, type Monk, type VoicePreset } from './schema'
import { voices } from './presets'
import { SingingPad } from './Pad'
import '../suite/workspace.css'
import '../orbit/orbit.css'
import './monk.css'

const same = (a: VoicePreset, b: VoicePreset) =>
  JSON.stringify(voiceSchema.parse(a)) === JSON.stringify(voiceSchema.parse(b))
const groups = [...new Set(voices.map((v) => v.group))]

function MonkPanel({ s }: S) {
  const t = s.track,
    p = t.monk!
  const [status, say] = useState('')
  const timeout = useRef(0)
  function notify(text: string) {
    clearTimeout(timeout.current)
    say(text)
    timeout.current = window.setTimeout(() => say(''), 3800)
  }
  // Read the live track on each edit, so another person's changes survive.
  const latest = () => {
    const track = s.current.current.tracks.find((row) => row.id === t.id)
    return track && singing(track) ? track : undefined
  }
  function set(v: Partial<Monk>) {
    const n = latest()
    if (n) s.modTrack(n, { monk: { ...n.monk!, ...v } }, 'monk:' + Object.keys(v)[0])
  }
  function load(q: VoicePreset) {
    const n = latest()
    if (!n) return
    s.modTrack(n, { ...structuredClone(q), ...(n.name === n.monk!.name ? { name: q.monk.name } : {}) })
  }
  const selected = voices.findIndex((v) => v.preset.monk.name === p.name)
  const modified = selected < 0 || !same(voices[selected].preset, voicePreset(t))
  const next = (by: number) =>
    load(voices[(voices.length + Math.max(selected, by > 0 ? -1 : 0) + by) % voices.length].preset)
  const solo = p.voices === 1
  return (
    <>
      <div className="or-header">
        <div className="or-brand">
          <MicVocal size={26} aria-hidden />
          <h2>MonkSynth</h2>
        </div>
        <div className="or-choose">
          <IconButton icon={ChevronLeft} label="Previous voice" run={() => next(-1)} />
          <select value={selected} onChange={(e) => load(voices[+e.target.value].preset)} aria-label="Voice">
            {selected < 0 && <option value={-1}>{p.name} · Song</option>}
            {groups.map((g) => (
              <optgroup label={g} key={g}>
                {voices.map(
                  (v, i) =>
                    v.group === g && (
                      <option key={i} value={i}>
                        {v.preset.monk.name}
                      </option>
                    ),
                )}
              </optgroup>
            ))}
          </select>
          {modified && <i title="Custom settings" aria-label="Custom settings" />}
          <IconButton icon={ChevronRight} label="Next voice" run={() => next(1)} />
        </div>
        <span className="grow" />
        <IconButton icon={Undo2} label="Undo" run={() => s.undo()} disabled={!s.history.past.length} />
        <IconButton icon={Redo2} label="Redo" run={() => s.undo(true)} disabled={!s.history.next.length} />
        <IconButton
          icon={s.playing ? Square : Play}
          label={s.playing ? 'Stop song' : 'Play song'}
          active={s.playing}
          run={() => s.togglePlay()}
          cls="or-transport"
        />
        <IconButton icon={X} label="Close" run={() => s.show('')} />
      </div>
      {status && (
        <span className="or-feedback" role="status">
          {status}
        </span>
      )}
      <div className="mk-body">
        <SingingPad s={s} notify={notify} />
        <div className="mk-units">
          <section className="or-unit">
            <div className="or-row">
              <h3>Singer</h3>
              <Num
                label="Octave"
                caption="Octave"
                min={-1}
                max={2}
                value={p.octave}
                set={(v) => set({ octave: Math.round(v) })}
              />
            </div>
            <div className="or-dials">
              <Dial
                name="Vowel"
                value={t.macroX ?? 0}
                reset={0.5}
                display={vowelAt}
                set={(macroX) => s.modTrack(t, { macroX }, 'macroX')}
              />
              <Dial
                name="Voice"
                value={p.size}
                reset={0.5}
                display={(v) =>
                  v < 0.2 ? 'Deep' : v < 0.45 ? 'Low' : v < 0.6 ? 'Middle' : v < 0.85 ? 'High' : 'Tiny'
                }
                set={(size) => set({ size })}
              />
              <Dial name="Breath" value={p.breath} reset={0.5} set={(breath) => set({ breath })} />
              <Dial name="Slide" value={p.glide} reset={0.5} set={(glide) => set({ glide })} />
            </div>
          </section>
          <section className="or-unit">
            <div className="or-row">
              <h3>Choir</h3>
              <Num
                label="Singers"
                caption={solo ? 'Singer' : 'Singers'}
                min={1}
                max={10}
                value={p.voices}
                set={(v) => {
                  const count = Math.round(v)
                  // Identical voices only get louder. Give a new choir some spread.
                  set({
                    voices: count,
                    ...(solo && count > 1 && !p.detune ? { detune: 14, variety: 0.25, width: 0.7 } : {}),
                  })
                }}
              />
            </div>
            <div className="or-dials" data-idle={solo}>
              <Dial
                name="Detune"
                max={50}
                step={0.1}
                unit=" ct"
                value={p.detune}
                reset={14}
                set={(detune) => set({ detune })}
              />
              <Dial name="Variety" value={p.variety} reset={0.25} set={(variety) => set({ variety })} />
              <Dial name="Width" value={p.width} reset={0.7} set={(width) => set({ width })} />
            </div>
          </section>
          <section className="or-unit">
            <div className="or-row">
              <h3>Vibrato and echo</h3>
            </div>
            <div className="or-dials">
              <Dial
                name="Vibrato"
                value={t.macroY ?? 0}
                set={(macroY) => s.modTrack(t, { macroY }, 'macroY')}
              />
              <Dial
                name="Vibrato speed"
                label="Speed"
                value={p.vibratoRate}
                reset={0.5}
                set={(vibratoRate) => set({ vibratoRate })}
              />
              <Dial name="Echo" value={p.echo} set={(echo) => set({ echo })} />
              <Dial
                name="Echo time"
                label="Time"
                value={p.echoTime}
                reset={0.5}
                display={(v) => Math.round(398 * (0.1 + v * 1.9)) + ' ms'}
                set={(echoTime) => set({ echoTime })}
              />
            </div>
          </section>
          <EnvelopePanel
            filter={false}
            v={t}
            set={(value) => s.modTrack(t, value, 'monkAmp' + Object.keys(value)[0])}
          />
        </div>
        <p className="mk-credit">
          Sings one note at a time. Notes that touch slide together. Based on{' '}
          <a href="https://github.com/JonET/monksynth" target="_blank" rel="noreferrer">
            MonkSynth
          </a>{' '}
          by Jonathan Taylor, MIT license.
        </p>
      </div>
      <Keybed s={s} />
    </>
  )
}

export default function MonkEditor({ s }: S) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="s-modal orbit monk"
      ref={dialog}
      aria-label="MonkSynth"
      onCancel={(e) => {
        e.preventDefault()
        s.show('')
      }}
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === 'z' &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault()
          s.undo(e.shiftKey)
        }
      }}
    >
      {singing(s.track) ? (
        <MonkPanel s={s} />
      ) : (
        <div className="s-modal-body">
          <h2>MonkSynth</h2>
          <p>The current track is using a different instrument.</p>
          <button className="s-action" onClick={() => s.monk()}>
            Use MonkSynth
          </button>
          <button className="s-secondary" onClick={() => s.show('')}>
            Close
          </button>
        </div>
      )}
    </dialog>
  )
}
