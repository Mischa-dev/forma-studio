import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, UsersRound } from 'lucide-react'
import { errorText } from '../explain'
import { chordName, type Chord, type Symbol } from '../chords'
import { meter } from '../conductor'
import { stillCurrent } from '../drumHits'
import { addPart } from '../harmony'
import { audition } from '../midiPreview'
import { uid, type Clip, type Project } from '../model'
import { loopCore } from '../regionLoops'
import { IconButton, Modal, Num } from '../suite/widgets'
import type { S } from '../ui'
import { hearingOf, wasSplit } from '../parts/heard'
import { regionSound } from '../parts/split'
import type { Ask, Heard, Listening } from './listen'
import type { FromListener, ToListener } from './listen.worker'
import { canLead, followRecording, placeChords, songGrid } from './place'
import '../parts/parts.css'

export default function FindChords({ s }: S) {
  const [clip] = useState(s.clip)
  return (
    <Modal
      title="Find chords"
      subtitle={
        'Audio  /  ' +
        (clip ? (wasSplit(clip) ? clip.name.split(' · ').slice(1).join(' · ') : clip.name) : '')
      }
      width={680}
      cls="parts"
      close={() => s.show('')}
    >
      {clip?.audio ? <Finder s={s} clip={clip} /> : <p>Select an audio region first.</p>}
    </Modal>
  )
}

/** Listen in the background. Each new question replaces the last. */
function useListening(p: Project, clip: Clip, ask: Ask) {
  const [heard, hear] = useState<Listening>()
  const [error, fail] = useState('')
  const worker = useRef<Worker>(null)
  const waiting = useRef(0)
  const [ready, loaded] = useState(false)
  useEffect(() => {
    let closed = false
    waiting.current = 0
    const w = (worker.current = new Worker(new URL('./listen.worker.ts', import.meta.url), {
      type: 'module',
    }))
    const broken = () => !closed && fail('This recording couldn’t be read. Try a shorter section.')
    w.onerror = broken
    w.onmessage = ({ data }: MessageEvent<FromListener>) => {
      // Answers come in order, so only the last one still fits the question.
      waiting.current--
      if ('error' in data) broken()
      else if (!waiting.current) hear(data.heard)
    }
    const load = async (): Promise<ToListener> => {
      let sound: Extract<ToListener, { whole: Float32Array }> | undefined = hearingOf(p, clip)
      if (!sound) {
        const { left, right, rate } = await regionSound(p, clip)
        sound = { rate, whole: left.map((v, i) => (v + right[i]) / 2) }
      }
      // Listen in the order it is played.
      if (clip.reverse) for (const x of [sound.whole, sound.chords, sound.bass]) x?.reverse()
      return sound
    }
    load()
      .then((message) => {
        if (closed) return
        w.postMessage(message)
        loaded(true)
      })
      .catch((e) => !closed && fail(errorText(e)))
    return () => {
      closed = true
      w.terminate()
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    hear(undefined)
    waiting.current++
    worker.current?.postMessage(ask satisfies ToListener)
  }, [ready, ask])
  return { heard, error }
}

function Finder({ s, clip }: S & { clip: Clip }) {
  const [base] = useState(() => ({ p: s.project, id: s.track.id }))
  const p = base.p
  const free = canLead(p, clip)
  const [match, lead] = useState(free)
  const [near, correct] = useState<number>()
  const [pickup, shift] = useState<number>()
  const [useKey, setKey] = useState(true)
  const [message, tell] = useState('')
  const [playing, cue] = useState<number>()
  const stop = useRef<() => void>(() => {})
  const bar = meter(p).at(clip.start).size
  const ask = useMemo<Ask>(
    () => (match ? { bar, near, pickup } : songGrid(p, clip)),
    [match, near, pickup, bar, p, clip],
  )
  const { heard, error } = useListening(p, clip, ask)
  const semitones = clip.pitch ?? 0
  const key = heard && useKey ? transposeKey(heard.key, semitones) : p.key
  const bars = useMemo(() => (heard ? layOut(heard, bar) : []), [heard, bar])
  useEffect(() => () => stop.current(), [])
  useEffect(() => stop.current(), [heard])
  const moved = (c: Heard): Symbol => ({
    root: (((c.root + semitones) % 12) + 12) % 12,
    quality: c.quality,
    ...(c.bass === undefined ? {} : { bass: (((c.bass + semitones) % 12) + 12) % 12 }),
  })
  function play(index: number) {
    stop.current()
    if (playing === index) return cue(undefined)
    let beat = 0
    const list: Chord[] = bars[index].chords.map((c) => {
      const duration = Math.max(1, bars[index].length / bars[index].chords.length)
      const chord = { ...moved(c), id: uid(), beat, duration }
      beat += duration
      return chord
    })
    if (!list.length) return
    if (s.playing) s.stop(false, false)
    cue(index)
    const part = addPart(p, list, 'Keys'),
      c = part.clips[0]
    const end = audition(
      { ...p, master: 0.82 },
      part,
      c,
      c.notes,
      0,
      () => {},
      () => cue(undefined),
    )
    stop.current = () => {
      stop.current = () => {}
      end()
      cue(undefined)
    }
  }
  function add(band: boolean) {
    if (!heard) return
    stop.current()
    try {
      const now = s.current.current
      if (!stillCurrent(now, p, base.id, loopCore(clip)))
        throw Error('The recording or the speed changed. Close this and open it again.')
      if (match && !canLead(now, clip))
        throw Error('The song has other parts now. Turn off matching the speed, then try again.')
      const next = match ? followRecording(now, clip, heard) : placeChords(now, clip, heard)
      if (!s.edit({ ...next, key })) return tell('The chords couldn’t be added.')
      s.show(band ? 'players' : '')
      s.tell('Added ' + heard.chords.length + ' chords above your tracks. Click one to change it.')
    } catch (e) {
      tell(errorText(e))
    }
  }
  if (error)
    return (
      <p className="parts-note" role="alert">
        {error}
      </p>
    )
  const count = heard?.chords.length
  return (
    <>
      <div className="fc-speed">
        {match && heard ? (
          <>
            <Num
              label="Recording speed"
              caption="Speed"
              unit="BPM"
              min={30}
              max={300}
              step={0.1}
              value={+heard.bpm.toFixed(1)}
              set={(bpm) => {
                shift(undefined)
                correct(bpm)
              }}
            />
            <button
              type="button"
              className="s-chip"
              disabled={heard.bpm < 60}
              onClick={() => correct(heard.bpm / 2)}
            >
              Half
            </button>
            <button
              type="button"
              className="s-chip"
              disabled={heard.bpm > 150}
              onClick={() => correct(heard.bpm * 2)}
            >
              Double
            </button>
            <span className="grow" />
            Bars start
            <IconButton
              icon={ChevronLeft}
              label="Start bars a beat earlier"
              run={() => shift((heard.pickup - 1 + bar) % bar)}
              disabled={bar % 1 > 0}
            />
            <IconButton
              icon={ChevronRight}
              label="Start bars a beat later"
              run={() => shift((heard.pickup + 1) % bar)}
              disabled={bar % 1 > 0}
            />
          </>
        ) : (
          <span>{heard ? 'Using the song’s own bars, at ' + +p.bpm.toFixed(1) + ' BPM.' : 'Listening…'}</span>
        )}
      </div>
      {!heard ? (
        <div className="fc-wait" role="status">
          Listening for the beat and the chords…
        </div>
      ) : !count ? (
        <div className="fc-wait">No clear chords found. Try a part with a piano, guitar or full band.</div>
      ) : (
        <div className="fc-bars" role="group" aria-label="Chords by bar">
          {bars.map((b, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={playing === i}
              aria-label={
                'Hear ' +
                (b.name || 'the start') +
                ', ' +
                b.chords.map((c) => chordName(moved(c), key)).join(', ')
              }
              data-held={b.held}
              disabled={!b.chords.length}
              onClick={() => play(i)}
            >
              <small>{b.name}</small>
              <strong>{b.chords.map((c) => chordName(moved(c), key)).join('  ')}</strong>
            </button>
          ))}
        </div>
      )}
      {free && (
        <label className="parts-check">
          <input
            type="checkbox"
            checked={match}
            onChange={(e) => {
              lead(e.target.checked)
              shift(undefined)
              correct(undefined)
            }}
          />
          <span>
            Match the song to this recording, so the bars and the band line up with it
            {match && heard && !heard.steady && (
              <small> It speeds up and slows down, and the song will too.</small>
            )}
          </span>
        </label>
      )}
      {heard && transposeKey(heard.key, semitones) !== p.key && (
        <label className="parts-check">
          <input type="checkbox" checked={useKey} onChange={(e) => setKey(e.target.checked)} />
          Set the song’s key to {transposeKey(heard.key, semitones)}
        </label>
      )}
      <p className="parts-note" role={message ? 'alert' : undefined}>
        {message ||
          'Click a bar to hear its chords. Listening by ear isn’t perfect, so check them against the song. You can change any chord afterwards.'}
      </p>
      <div className="parts-end">
        <button type="button" className="s-secondary" onClick={() => s.show('')}>
          Cancel
        </button>
        <button
          type="button"
          className="s-secondary"
          disabled={!count || !!s.recording}
          onClick={() => add(true)}
        >
          <UsersRound size={15} /> Add chords and a band
        </button>
        <button
          type="button"
          className="s-action"
          disabled={!count || !!s.recording}
          onClick={() => add(false)}
        >
          Add chords
        </button>
      </div>
    </>
  )
}

function transposeKey(key: string, semitones: number) {
  const [root, mode] = key.split(' ')
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  return names[(((names.indexOf(root) + semitones) % 12) + 12) % 12] + ' ' + mode
}
type Row = { name: string; chords: Heard[]; held: boolean; length: number }
function layOut({ beats, chords, pickup }: Listening, size: number): Row[] {
  const rows: Row[] = []
  const row = (from: number, to: number, name: string) => {
    const inside = chords.filter((c) => c.from < to && c.to > from)
    rows.push({ name, chords: inside, held: inside.length === 1 && inside[0].from < from, length: to - from })
  }
  if (pickup > 0) row(0, pickup, '')
  for (let from = pickup, n = 1; from < beats.length - 1 - 1e-6; from += size, n++)
    row(from, from + size, 'Bar ' + n)
  return rows
}
