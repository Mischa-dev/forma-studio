import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Mic,
  Play,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react'
import { meter, timing } from '../conductor'
import { sourceClock, stillCurrent } from '../drumHits'
import { errorText } from '../explain'
import { catalog } from '../instruments'
import { themed } from '../look/look'
import { importAudio, startMic } from '../media'
import { audition } from '../midiPreview'
import { clamp, noteName, uid, type Clip, type Project, type Track } from '../model'
import { makeTrack } from '../music'
import { regionSound } from '../parts/split'
import { loopCore } from '../regionLoops'
import { songLimits } from '../songLimits'
import { playhead } from '../studio'
import { inputSettings } from '../recorder/input'
import { IconButton, Modal } from '../suite/widgets'
import { css, type S } from '../ui'
import { drag } from '../utils'
import type { Voiced } from './follow'
import type { FromHum, ToHum } from './hum.worker'
import { speedOf } from './timing'
import {
  approve,
  besideNotes,
  draft,
  halve,
  isBare,
  join,
  nextUnsure,
  octave,
  reasons,
  remove,
  repitch,
  toClip,
  unsureOf,
  type Draft,
} from './tune'
import '../parts/parts.css'
import './hum.css'

/** Sounds that suit one tune on its own, by their place in the instrument list. */
const voices: [string, () => Partial<Track>][] = [
  ['Piano', () => patch(0)],
  ['Flute', () => patch(73)],
  ['Violin', () => patch(40)],
  ['Guitar', () => patch(24)],
  ['Bass', () => patch(33)],
  ['Synth lead', () => ({ ...makeTrack('lead'), name: 'Synth lead' })],
]
const patch = (program: number): Partial<Track> => {
  const { instrument, name } = catalog.find((c) => c.program === program)!
  return { ...makeTrack(instrument), name, program }
}
const longestHum = 5 * 60

/** A recording that was closed before its notes were added, with any notes changed by hand, so a stray
 * Escape doesn't lose it. */
let unfinished: { clip: Clip; notes?: Draft[] } | undefined

export default function HumDialog({ s }: S) {
  const [source] = useState(() => (s.dialog === 'voiceNotes' ? s.clip : undefined))
  const [take, setTake] = useState(() => (source ? undefined : unfinished?.clip))
  const keep = (clip: Clip) => {
    unfinished = { clip }
    setTake(clip)
  }
  // Ends a recording that is still running and keeps it.
  const leave = useRef<() => Promise<Clip>>(null)
  const clip = source ?? take
  const fresh = !source
  return (
    <Modal
      title={fresh ? 'Hum a tune' : 'Turn into notes'}
      subtitle={clip && source ? 'Audio  /  ' + source.name : 'New track'}
      width={clip ? 920 : 560}
      cls="parts hum"
      close={() => {
        const kept = 'Your humming is kept until you leave Music. Choose Hum a tune to go back to it.'
        const running = leave.current?.()
        s.show('')
        if (running)
          running.then(
            (clip) => {
              unfinished = { clip }
              s.tell(kept)
            },
            (e) => s.tell(errorText(e)),
          )
        else if (fresh && unfinished) s.tell(kept)
      }}
    >
      {s.dialog === 'voiceNotes' && !source?.audio ? (
        <p>Select an audio region first.</p>
      ) : clip ? (
        <Reader key={clip.id} s={s} clip={clip} fresh={fresh} again={() => setTake(undefined)} />
      ) : (
        <Recorder s={s} done={keep} leave={leave} back={unfinished && (() => setTake(unfinished?.clip))} />
      )}
    </Modal>
  )
}

function Recorder({
  s,
  done,
  leave,
  back,
}: S & {
  done: (clip: Clip) => void
  leave: RefObject<(() => Promise<Clip>) | null>
  /** Return to the last take, which stays until a new one replaces it. */
  back?: () => void
}) {
  const [stage, go] = useState<'ready' | 'asking' | 'on' | 'reading'>('ready')
  const [message, tell] = useState('')
  const [seconds, count] = useState(0)
  const mic = useRef<Awaited<ReturnType<typeof startMic>>>(null)
  const bar = useRef<HTMLDivElement>(null)
  const closed = useRef(false)
  const meterOff = useRef(() => {})
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
      meterOff.current()
      mic.current?.cancel()
      mic.current = null
    }
  }, [])
  useEffect(() => {
    if (stage === 'on' && seconds >= longestHum) void finish()
  }, [seconds, stage])
  async function begin() {
    tell('')
    if (s.playing) s.stop(false, false)
    go('asking')
    try {
      const m = await startMic(undefined, inputSettings().device)
      if (closed.current) return m.cancel()
      mic.current = m
      m.start()
      leave.current = () => {
        mic.current = null
        leave.current = null
        return open(m)
      }
      const ctx = new AudioContext(),
        ear = ctx.createAnalyser(),
        data = new Float32Array(1024),
        since = performance.now()
      ear.fftSize = 1024
      ctx.createMediaStreamSource(m.stream).connect(ear)
      let frame = 0
      const draw = () => {
        ear.getFloatTimeDomainData(data)
        const level = 20 * Math.log10(Math.hypot(...data) / 32 + 1e-6)
        if (bar.current) bar.current.style.transform = 'scaleX(' + clamp((level + 60) / 50, 0, 1) + ')'
        count(Math.floor((performance.now() - since) / 1000))
        frame = requestAnimationFrame(draw)
      }
      draw()
      meterOff.current = () => {
        cancelAnimationFrame(frame)
        void ctx.close()
        meterOff.current = () => {}
      }
      go('on')
    } catch (e) {
      if (closed.current) return
      go('ready')
      tell(errorText(e))
    }
  }
  const open = async (m: NonNullable<typeof mic.current>) =>
    importAudio(await m.stop(), 'Your humming', s.current.current, 0)
  async function finish() {
    const m = mic.current
    if (!m) return
    mic.current = null
    // Closing while it opens keeps it too.
    const opening = open(m)
    leave.current = () => opening
    meterOff.current()
    go('reading')
    try {
      const clip = await opening
      leave.current = null
      if (!closed.current) done(clip)
    } catch (e) {
      leave.current = null
      if (closed.current) return
      go('ready')
      count(0)
      tell(errorText(e))
    }
  }
  const on = stage === 'on'
  return (
    <>
      <div className="hum-record">
        <button
          type="button"
          className={'hum-mic' + (on ? ' on' : '')}
          aria-label={on ? 'Stop and read the notes' : 'Start humming'}
          disabled={stage === 'asking' || stage === 'reading' || !!s.recording}
          onClick={on ? finish : begin}
        >
          {on ? <Square size={26} fill="currentColor" /> : <Mic size={32} />}
        </button>
        <strong role="status">
          {stage === 'asking'
            ? 'Waiting for the microphone…'
            : stage === 'reading'
              ? 'Opening your recording…'
              : on
                ? 'Listening. Press stop when the tune ends.'
                : 'Press the button, then hum, sing or whistle'}
        </strong>
        <div className="hum-level" aria-hidden="true">
          <div ref={bar} />
        </div>
        <time>{Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')}</time>
      </div>
      <ul className="hum-tips">
        <li>One voice and one tune at a time, with no music playing.</li>
        <li>“Da da da” reads better than “mmm”, because each note gets a clear start.</li>
        <li>It doesn’t have to be perfect. You can fix any note before adding it.</li>
      </ul>
      <p className="parts-note" role={message ? 'alert' : undefined}>
        {message || 'Your recording is read on this device and isn’t sent anywhere to be read.'}
      </p>
      {back && stage === 'ready' && (
        <div className="parts-end">
          <button type="button" className="s-secondary" onClick={back}>
            Back to your last take
          </button>
        </div>
      )}
    </>
  )
}

/** Read the notes in the background, once. */
function useNotes(p: Project, clip: Clip) {
  const [found, show] = useState<{
    voice: Voiced
    notes: Draft[]
    sound: Float32Array
    rate: number
  }>()
  const [error, fail] = useState('')
  useEffect(() => {
    let closed = false
    const worker = new Worker(new URL('./hum.worker.ts', import.meta.url), {
      type: 'module',
    })
    const broken = () => !closed && fail('This recording couldn’t be read. Try a shorter section.')
    worker.onerror = broken
    regionSound(p, clip)
      .then(({ left, right, rate }) => {
        if (closed) return
        // Two channels can cancel out when added, so take the louder.
        const power = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0)
        const sound = power(right) > power(left) * 1.05 ? right : left
        if (clip.reverse) sound.reverse()
        worker.onmessage = ({ data }: MessageEvent<FromHum>) => {
          if (closed) return
          if ('error' in data) return broken()
          const move = Math.round(clip.pitch ?? 0)
          const notes = data.notes.map((n) => ({
            ...n,
            pitch: clamp(n.pitch + move, 0, 127),
            other: clamp(n.other + move, 0, 127),
            heard: n.heard + move,
          }))
          const pitch = data.voice.pitch.map((v) => (v ? v + move : 0))
          show({
            voice: { ...data.voice, pitch },
            notes: draft(notes),
            sound,
            rate,
          })
        }
        worker.postMessage({ sound, rate } satisfies ToHum)
      })
      .catch((e) => !closed && fail(errorText(e)))
    return () => {
      closed = true
      worker.terminate()
    }
  }, [])
  return { found, error }
}

function Reader({ s, clip: whole, fresh, again }: S & { clip: Clip; fresh: boolean; again: () => void }) {
  const [base] = useState(() => ({
    p: s.project,
    id: s.track.id,
    at: playhead(),
  }))
  const clip = useMemo(() => loopCore(whole), [whole])
  const { found, error } = useNotes(base.p, clip)
  if (error || !found?.notes.length)
    return (
      <>
        <div className="fc-wait" role={error ? 'alert' : 'status'}>
          {error ||
            (!found
              ? 'Writing down the notes…'
              : 'No clear tune found. Try again a little louder, closer to the microphone.')}
        </div>
        {fresh && (error || found) && (
          <div className="parts-end">
            <button type="button" className="s-action" onClick={again}>
              Try again
            </button>
          </div>
        )}
      </>
    )
  return <Notes s={s} clip={clip} found={found} base={base} fresh={fresh} again={again} />
}

type Found = NonNullable<ReturnType<typeof useNotes>['found']>
function Notes({
  s,
  clip,
  found,
  base,
  fresh,
  again,
}: S & {
  clip: Clip
  found: Found
  base: { p: Project; id: string; at: number }
  fresh: boolean
  again: () => void
}) {
  const { voice } = found
  const [history, record] = useState(() => {
    const before = fresh && unfinished?.notes
    return before ? [found.notes, before] : [found.notes]
  })
  const list = history[history.length - 1]
  const [picked, pick] = useState<string | undefined>(() => unsureOf(list)[0]?.id)
  const [ghost, setGhost] = useState<number>()
  const [sound, choose] = useState(0)
  const [message, tell] = useState('')
  // A song with nothing else in it can take its speed from the tune.
  const [bare] = useState(() => isBare(base.p, clip.id) && !clip.reverse && !whole(clip))
  const heardSpeed = useMemo(() => speedOf(found.notes.map((n) => n.start)), [found])
  const [speed, setSpeed] = useState(heardSpeed ?? Math.round(base.p.bpm))
  const [follow, lead] = useState(bare && !!heardSpeed)
  const [grid, snap] = useState(0)
  const [playing, play] = useState<'hum' | 'notes' | 'one'>()
  const stopper = useRef(() => {})
  const cursor = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const note = list.find((n) => n.id === picked)
  const unsure = unsureOf(list)
  const fixed = fresh || follow

  function change(next: Draft[]) {
    if (next === list) return
    tell('')
    record([...history.slice(-99), next])
  }
  function undo() {
    if (history.length > 1) record(history.slice(0, -1))
  }
  useEffect(() => {
    if (fresh && unfinished) unfinished.notes = history.length > 1 ? list : undefined
  }, [list])
  useEffect(() => () => stopper.current(), [])
  useEffect(() => {
    if (s.playing) stopper.current()
  }, [s.playing])

  const track = useMemo<Track>(() => {
    const t = {
      ...makeTrack('piano', base.p.tracks.length),
      ...voices[sound][1](),
    }
    return {
      ...t,
      id: uid(),
      color: makeTrack('piano', base.p.tracks.length).color,
      clips: [],
    } as Track
  }, [sound, base])
  const song = (p: Project): Project => (follow ? { ...p, bpm: speed } : p)
  const where = (p: Project) => (follow ? 0 : fresh ? meter(p).floor(base.at) : clip.start)
  const write = (p: Project, notes: Draft[], snapTo = grid) => {
    const clock = sourceClock(base.p, clip)
    const total = clock.seconds(clip.duration)
    return toClip(song(p), notes, {
      at: where(p),
      grid: snapTo || undefined,
      fresh: fixed,
      beat: clip.reverse ? (x) => clip.duration - clock.beat(Math.max(0, total - x)) : (x) => clock.beat(x),
    })
  }

  function cue(kind: 'hum' | 'notes' | 'one', only?: Draft) {
    const was = playing
    stopper.current()
    if (was === kind && kind !== 'one') return
    if (s.playing) s.stop(false, false)
    play(kind)
    const off: (() => void)[] = []
    stopper.current = () => {
      stopper.current = () => {}
      off.forEach((f) => f())
      play(undefined)
      if (cursor.current) cursor.current.style.opacity = '0'
    }
    const show = (seconds: number) => {
      if (!cursor.current) return
      cursor.current.style.opacity = '1'
      cursor.current.style.left = (100 * seconds) / voice.seconds + '%'
    }
    if (kind !== 'notes') {
      // Play the voice itself, from a little before the note when it is only one.
      const from = only ? Math.max(0, only.start - 0.05) : Math.max(0, (list[0]?.start ?? 0) - 0.3)
      const to = only ? only.end + 0.05 : voice.seconds
      const ctx = new AudioContext(),
        buffer = ctx.createBuffer(1, found.sound.length, found.rate),
        player = ctx.createBufferSource(),
        level = ctx.createGain()
      buffer.copyToChannel(found.sound as Float32Array<ArrayBuffer>, 0)
      player.buffer = buffer
      let most = 0.05
      for (let i = 0; i < found.sound.length; i += 7) most = Math.max(most, Math.abs(found.sound[i]))
      level.gain.value = Math.min(8, 0.6 / most)
      player.connect(level).connect(ctx.destination)
      let frame = 0
      const since = ctx.currentTime + 0.02
      const draw = () => {
        show(Math.min(to, from + Math.max(0, ctx.currentTime - since)))
        frame = requestAnimationFrame(draw)
      }
      player.onended = () => stopper.current()
      player.start(since, from, to - from)
      draw()
      off.push(() => {
        cancelAnimationFrame(frame)
        player.onended = null
        void ctx.close()
      })
      return
    }
    const now = song(base.p),
      part = write(base.p, list)
    const clock = timing(now)
    off.push(
      audition(
        { ...now, master: 0.82 },
        track,
        part,
        part.notes,
        0,
        // On the beat, notes move away from where they were hummed, so there is no line to follow.
        (beat) => !grid && show((fixed ? list[0].start : 0) + clock.span(part.start, part.start + beat)),
        (e) => {
          stopper.current()
          if (e) tell('The notes couldn’t be played. Check your sound output.')
        },
      ),
    )
  }

  function look(back = false) {
    const next = nextUnsure(list, picked, back)
    if (!next) return
    pick(next.id)
    show(next)
  }
  function show(n: Draft) {
    const el = scroller.current
    if (!el) return
    const x = (n.start / voice.seconds) * el.scrollWidth
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 80)
      el.scrollTo({ left: x - el.clientWidth / 2, behavior: 'smooth' })
  }
  /** Settle this note, then go to the next doubtful one. */
  function settle(next: Draft[], stay = false) {
    change(next)
    if (stay || !note?.doubt) return
    const to = nextUnsure(next, picked)
    if (to) {
      pick(to.id)
      show(to)
    }
  }

  const low = Math.min(...list.map((n) => n.pitch), Infinity),
    high = Math.max(...list.map((n) => n.pitch), -Infinity)
  const bottom = (Number.isFinite(low) ? low : 58) - 3,
    top = (Number.isFinite(high) ? high : 68) + 3,
    rows = top - bottom + 1
  const y = (pitch: number) => ((top - pitch + 0.5) / rows) * 100
  const line = useMemo(() => {
    const parts: string[] = []
    let was = 0
    voice.pitch.forEach((p, i) => {
      if (p && p > bottom - 1 && p < top + 1) {
        const x = (((i + 0.5) * voice.hop) / voice.seconds) * 10000
        parts.push((was && Math.abs(was - p) < 2 ? 'L' : 'M') + x.toFixed(1) + ' ' + (y(p) * 10).toFixed(1))
        was = p
      } else was = 0
    })
    return parts.join('')
  }, [voice, bottom, top])

  function add() {
    stopper.current()
    const now = s.current.current
    if (!fresh && !stillCurrent(now, base.p, base.id, clip))
      return tell('The recording or the speed changed. Close this and open it again.')
    if (fresh && now.bpm !== base.p.bpm && !follow)
      return tell('The song’s speed changed. Close this and try again.')
    if (follow && !isBare(now, fresh ? undefined : clip.id))
      return tell('The song has other parts now. Turn off “Set the song’s speed”, then try again.')
    const p = song(now),
      part = write(now, list)
    const named = {
      ...track,
      name: fresh ? 'Hummed tune' : (clip.name + ' notes').slice(0, 128),
    }
    const added: Track[] = [{ ...named, clips: [{ ...part, name: named.name }] }]
    let tracks = p.tracks
    if (fresh) {
      const mine = makeTrack('audio', tracks.length + 1)
      added.push({
        ...mine,
        name: 'Your humming',
        clips: [besideNotes(p, clip, list, part.start)],
      })
    } else if (follow)
      // The recording moves with its notes when the song takes its speed.
      tracks = tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => (c.id === clip.id ? { ...besideNotes(p, c, list, 0), muted: c.muted } : c)),
      }))
    // A new song starts with one empty track, which the tune can take the place of.
    if (fresh && tracks.length === 1 && !tracks[0].clips.length && isBare(now)) tracks = []
    if (tracks.length + added.length > songLimits.tracks)
      return tell('This song has no room for more tracks. Remove some, then try again.')
    const loopEnd =
      follow && now.loopStart === 0 ? Math.max(now.loopEnd, part.start + part.duration) : now.loopEnd
    if (!s.edit({ ...p, tracks: [...tracks, ...added], loopEnd })) return tell('The notes couldn’t be added.')
    if (fresh) unfinished = undefined
    s.choose(added[0], added[0].clips[0])
    s.openPanel('Piano Roll')
    s.scrollTrack(added[0].id)
    s.show('')
    s.tell(
      'Added ' +
        part.notes.length +
        (part.notes.length === 1 ? ' note.' : ' notes.') +
        (fresh ? ' Your humming is on its own track, muted.' : ''),
    )
  }

  function keys(e: KeyboardEvent) {
    const el = e.target as HTMLElement
    if (el.closest('input,select')) return
    const at = list.findIndex((n) => n.id === picked)
    const mod = e.ctrlKey || e.metaKey
    let used = true
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) undo()
    else if (mod || e.altKey) used = false
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const n = list[clamp(at + (e.key === 'ArrowLeft' ? -1 : 1), 0, list.length - 1)]
      if (n) {
        pick(n.id)
        show(n)
      }
    } else if (note && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
      change(repitch(list, note.id, note.pitch + (e.key === 'ArrowUp' ? 1 : -1)))
    else if (note && (e.key === 'Delete' || e.key === 'Backspace')) take()
    else used = false
    if (used) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  function take() {
    if (!note) return
    const at = list.indexOf(note),
      next = remove(list, note.id)
    change(next)
    pick((note.doubt && nextUnsure(list, note.id)?.id) || next[Math.min(at, next.length - 1)]?.id)
  }
  const step = Math.max(1, Math.ceil(rows / 22))
  return (
    <div className="hum-read" onKeyDown={keys}>
      <div className="hum-bar">
        <button
          type="button"
          className="s-secondary"
          aria-pressed={playing === 'hum'}
          onClick={() => cue('hum')}
        >
          {playing === 'hum' ? <Square size={13} /> : <Play size={13} />} Your voice
        </button>
        <button
          type="button"
          className="s-secondary"
          aria-pressed={playing === 'notes'}
          disabled={!list.length}
          onClick={() => cue('notes')}
        >
          {playing === 'notes' ? <Square size={13} /> : <Play size={13} />} The notes
        </button>
        <select aria-label="Sound" value={sound} onChange={(e) => choose(+e.target.value)}>
          {voices.map(([name], i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" className="s-chip" onClick={() => change(octave(list, -1))}>
          Octave down
        </button>
        <button type="button" className="s-chip" onClick={() => change(octave(list, 1))}>
          Octave up
        </button>
        <IconButton icon={Undo2} label="Undo" run={undo} disabled={history.length < 2} />
        <span className="grow" />
        <div className="hum-next">
          <strong className="hum-count" data-left={unsure.length > 0} role="status">
            {unsure.length
              ? unsure.length + ' to check'
              : found.notes.some((n) => n.doubt)
                ? 'All checked'
                : 'Nothing looks doubtful'}
          </strong>
          <IconButton
            icon={ChevronLeft}
            label="Previous note to check"
            run={() => look(true)}
            disabled={!unsure.length}
          />
          <IconButton
            icon={ChevronRight}
            label="Next note to check"
            run={() => look()}
            disabled={!unsure.length}
          />
        </div>
      </div>
      <div className="hum-stage">
        <div className="hum-keys" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) =>
            i % step ? null : (
              <span key={i} style={{ top: y(top - i) + '%' }}>
                {noteName(top - i)}
              </span>
            ),
          )}
        </div>
        <div className="hum-scroll" ref={scroller}>
          <div className="hum-grid" style={{ width: 'max(100%, ' + Math.round(voice.seconds * 52) + 'px)' }}>
            {Array.from({ length: rows }, (_, i) => (
              <div
                key={i}
                className={noteName(top - i).includes('#') ? 'hum-row sharp' : 'hum-row'}
                style={{
                  top: (i / rows) * 100 + '%',
                  height: 100 / rows + '%',
                }}
              />
            ))}
            {list.map((n) => {
              const on = n.id === picked,
                pitch = on && ghost !== undefined ? ghost : n.pitch
              return (
                <button
                  key={n.id}
                  type="button"
                  tabIndex={on || (!note && n === list[0]) ? 0 : -1}
                  className="hum-note"
                  data-doubt={!!n.doubt}
                  aria-pressed={on}
                  aria-label={
                    noteName(pitch) +
                    ' at ' +
                    n.start.toFixed(1) +
                    ' seconds' +
                    (n.doubt ? ', check this note' : '')
                  }
                  title={
                    noteName(pitch) +
                    (n.doubt ? ' · ' + reasons[n.doubt](n, noteName) : '') +
                    ' · Drag up or down to change'
                  }
                  style={css({
                    left: (n.start / voice.seconds) * 100 + '%',
                    width: ((n.end - n.start) / voice.seconds) * 100 + '%',
                    top: y(pitch) + '%',
                    height: 100 / rows + '%',
                  })}
                  onPointerDown={(e) => {
                    if (e.button) return
                    const tall = e.currentTarget.parentElement!.clientHeight / rows
                    let to = n.pitch
                    e.currentTarget.focus()
                    pick(n.id)
                    drag(
                      e,
                      (_, dy) => setGhost((to = clamp(n.pitch - Math.round(dy / tall), 0, 127))),
                      (canceled) => {
                        setGhost(undefined)
                        if (!canceled && to !== n.pitch) change(repitch(list, n.id, to))
                      },
                    )
                  }}
                >
                  {n.doubt ? '?' : ''}
                </button>
              )
            })}
            <svg viewBox="0 0 10000 1000" preserveAspectRatio="none" aria-hidden="true">
              <path
                d={line}
                fill="none"
                stroke={themed('#ffffffb8')}
                strokeWidth="1.6"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <div className="hum-cursor" ref={cursor} />
          </div>
        </div>
      </div>
      <div className="hum-fix" role="group" aria-label="Chosen note">
        {note ? (
          <>
            <p aria-live="polite">
              <strong>{noteName(ghost ?? note.pitch)}</strong>{' '}
              {note.doubt ? reasons[note.doubt](note, noteName) : 'Change it here, or drag it up or down.'}
            </p>
            <div>
              <button type="button" className="s-chip" onClick={() => cue('one', note)}>
                <Play size={12} /> Hear it
              </button>
              {note.doubt && (
                <button type="button" className="s-chip" onClick={() => settle(approve(list, note.id))}>
                  <Check size={13} /> It’s right
                </button>
              )}
              {note.doubt === 'between' && (
                <button
                  type="button"
                  className="s-chip"
                  onClick={() => settle(repitch(list, note.id, note.other))}
                >
                  Use {noteName(note.other)}
                </button>
              )}
              <IconButton
                icon={ArrowUp}
                label="Raise note"
                run={() => change(repitch(list, note.id, note.pitch + 1))}
              />
              <IconButton
                icon={ArrowDown}
                label="Lower note"
                run={() => change(repitch(list, note.id, note.pitch - 1))}
              />
              <button
                type="button"
                className="s-chip"
                disabled={note.end - note.start < 0.12}
                onClick={() => settle(halve(list, note.id, voice.level, voice.hop))}
              >
                Split in two
              </button>
              <button
                type="button"
                className="s-chip"
                disabled={list[0] === note}
                onClick={() => {
                  const before = list[list.indexOf(note) - 1]
                  const next = join(list, before.id)
                  change(next)
                  pick((note.doubt && nextUnsure(next, before.id)?.id) || before.id)
                }}
              >
                Join to the one before
              </button>
              <IconButton icon={Trash2} label="Delete note" run={take} />
            </div>
          </>
        ) : (
          <p>Click a note to change it. The thin line is your voice.</p>
        )}
      </div>
      <div className="hum-time">
        <label>
          Timing
          <select value={grid} onChange={(e) => snap(+e.target.value)}>
            <option value={0}>As you sang it</option>
            <option value={0.5}>On the beat · 1/8 notes</option>
            <option value={0.25}>On the beat · 1/16 notes</option>
          </select>
        </label>
        {bare && (
          <label className="parts-check">
            <input type="checkbox" checked={follow} onChange={(e) => lead(e.target.checked)} />
            Set the song’s speed to
            <input
              type="number"
              aria-label="Speed in beats per minute"
              min={30}
              max={300}
              value={speed}
              disabled={!follow}
              onChange={(e) => setSpeed(clamp(Math.round(+e.target.value) || 30, 30, 300))}
            />
            BPM
          </label>
        )}
        {bare && follow && (
          <>
            <button
              type="button"
              className="s-chip"
              disabled={speed < 60}
              onClick={() => setSpeed(Math.round(speed / 2))}
            >
              Half
            </button>
            <button
              type="button"
              className="s-chip"
              disabled={speed > 150}
              onClick={() => setSpeed(speed * 2)}
            >
              Double
            </button>
          </>
        )}
      </div>
      <p className="parts-note" role={message ? 'alert' : undefined}>
        {message ||
          (unsure.length
            ? 'Orange notes are the ones most likely to be wrong. Others can be wrong too, so listen once through.'
            : 'Listen once through before you add it. You can still change every note afterwards.')}
      </p>
      <div className="parts-end">
        {fresh && (
          <button type="button" className="s-secondary" onClick={again}>
            <Mic size={15} /> Hum it again
          </button>
        )}
        <button type="button" className="s-action" disabled={!list.length || !!s.recording} onClick={add}>
          Add {list.length === 1 ? '1 note' : list.length + ' notes'}
        </button>
      </div>
    </div>
  )
}
const whole = (c: Clip) => !!c.loop
