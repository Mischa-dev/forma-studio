import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Music2, Play, Square } from 'lucide-react'
import { errorText } from '../explain'
import type { Sorted } from '../fileKinds'
import { importMidi } from '../media'
import { cx, Modal, Num, Select, Tabs } from '../suite/widgets'
import type { S } from '../ui'
import { home } from '../home'
import { clickTrack, earRate } from './compare'
import { nameStems, soundsLikeMix } from './names'
import { StemReader, type Read, type Speed } from './read'
import { canShrink, fits, shrink } from './shrink'
import { addStems, pack, roomLeft, roundSpeed, stemSong, untouched, type Part } from './song'
import './stems.css'

const keys = ['major', 'minor'].flatMap((mode) =>
  ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((k) => k + ' ' + mode),
)
const clock = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
type Row = { id: number; source: Sorted; name: string; on: boolean; read?: Read; error?: string; mix?: boolean }
type Notes = Awaited<ReturnType<typeof importMidi>>

/** Outline of a stem, drawn against the longest one so that gaps line up. */
function Shape({ read, longest }: { read: Read; longest: number }) {
  const d = useMemo(() => {
    const bins = 140,
      used = Math.max(1, Math.round((bins * read.seconds) / longest)),
      step = read.peaks.length / used
    let line = ''
    for (let i = 0; i < used; i++) {
      let top = 0
      for (let k = Math.floor(i * step); k < (i + 1) * step; k++) top = Math.max(top, read.peaks[k] ?? 0)
      const h = Math.max(0.5, top * 10)
      line += 'M' + (i + 0.5) + ' ' + (11 - h) + 'V' + (11 + h)
    }
    return line
  }, [read, longest])
  return (
    <svg viewBox="0 0 140 22" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export default function StemDialog({ s }: S) {
  const [job] = useState(s.stems)
  const close = () => s.show('')
  // Opening the new song closes this window before the answer is known.
  const taking = useRef(false),
    gone = useRef(false)
  useEffect(
    () => () => {
      gone.current = true
      if (!taking.current) job?.done(false)
    },
    [],
  )
  if (!job) return null
  return (
    <Modal
      title="Bring in your stems"
      subtitle={'MUSIC  /  ' + job.files.length + (job.files.length === 1 ? ' file' : ' files')}
      width={660}
      cls="stems"
      close={close}
    >
      <Stems s={s} job={job} close={close} taking={taking} gone={gone} />
    </Modal>
  )
}

function Stems({
  s,
  job,
  close,
  taking,
  gone,
}: S & { job: NonNullable<S['s']['stems']>; close: () => void; taking: RefObject<boolean>; gone: RefObject<boolean> }) {
  // Someone else may be editing this song at the same time.
  const base = s.project
  const empty = untouched(base)
  const [named] = useState(() => {
    const sounds = job.files.filter((f) => f.kind !== 'midi')
    return nameStems(
      sounds.map((f) => f.file.name),
      job.files.find((f) => f.from)?.from,
    )
  })
  const [rows, setRows] = useState<Row[]>(() => {
    const sounds = job.files.filter((f) => f.kind !== 'midi')
    return named.order.map((i) => ({ id: i, source: sounds[i], name: named.names[i], on: true }))
  })
  const [notes, setNotes] = useState<Notes[]>([])
  const [problems, setProblems] = useState(job.problems)
  const [title, setTitle] = useState(named.song || (empty && base.name !== 'Untitled' ? base.name : 'My song'))
  const [target, aim] = useState<'new' | 'add'>('new')
  const [typed, type] = useState<number>()
  const [key, setKey] = useState<string>()
  const [speed, setSpeed] = useState<Speed>()
  const [song, setSong] = useState<Float32Array<ArrayBuffer>>()
  const [stage, setStage] = useState<'reading' | 'listening' | 'ready' | 'working'>('reading')
  const [status, say] = useState('')
  const [error, fail] = useState('')
  const [playing, play] = useState(false)
  const job2 = useRef<AbortController>(null)
  const change = (id: number, v: Partial<Row>) =>
    setRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...v } : r)))

  useEffect(() => {
    let live = true
    const reader = new StemReader()
    async function run() {
      const ears = new Map<number, Read['ear']>()
      await reader.readAll(rows, (id, result) => {
        if (!live) return
        if (result instanceof Error) return change(id, { error: errorText(result), on: false })
        change(id, { read: result, on: !result.silent })
        if (!result.silent) ears.set(id, result.ear)
      })
      if (!live) return
      const found: Notes[] = []
      for (const f of job.files.filter((f) => f.kind === 'midi'))
        try {
          found.push(await importMidi(f.file))
        } catch (e) {
          setProblems((p) => [...p, '“' + f.file.name + '”: ' + errorText(e)])
        }
      if (!live) return
      setNotes(found)
      setStage('listening')
      if (ears.size) {
        const ids = [...ears.keys()]
        const mixes = ids.map((id) => soundsLikeMix(rows.find((r) => r.id === id)!.name))
        const { mix, speed, song } = await reader.compare([...ears.values()], mixes)
        if (!live) return
        if (mix >= 0) change(ids[mix], { mix: true })
        setSpeed(speed)
        setSong(song)
      }
      setStage('ready')
    }
    run()
      .catch((e) => {
        if (!live) return
        fail(errorText(e))
        setStage('ready')
      })
      .finally(() => reader.close())
    return () => {
      live = false
      reader.close()
      job2.current?.abort()
    }
  }, [])

  const read = rows.filter((r) => r.read)
  const longest = Math.max(1, ...read.map((r) => r.read!.seconds))
  const midi = notes.find((n) => n.bpm)
  const heard = speed?.steady ? roundSpeed(speed.bpm, longest) : undefined
  const bpm = typed ?? midi?.bpm ?? named.bpm ?? heard
  const songKey = key ?? speed?.key ?? base.key
  const adding = !empty && !job.fresh && target === 'add'
  const shared = home.hosted || (adding || empty ? !!s.room : false)
  // The finished song goes last, so the real parts come first in the mixer.
  const parts: Part[] = [...read.filter((r) => r.on && !r.mix), ...read.filter((r) => r.on && r.mix)].map((r) => ({
    ...r.read!,
    name: r.name.trim() || 'Track',
    reference: r.mix,
  }))
  const room = roomLeft(adding ? base : undefined, shared)
  const small = fits(parts, room)
  const possible = small || canShrink(parts, room)
  const busy = stage !== 'ready'
  const tempo = adding ? base.bpm : bpm
  const count = parts.length + notes.reduce((n, m) => n + m.tracks.length, 0)

  // Hear the song with a click on every beat, to check the speed.
  useEffect(() => {
    if (!playing || !song || !bpm) return
    const ctx = new AudioContext()
    const buffer = ctx.createBuffer(1, song.length, earRate)
    const beats = midi?.beats ?? 4
    buffer.copyToChannel(clickTrack(song, bpm, beats), 0)
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.connect(ctx.destination)
    const first = song.findIndex((v) => Math.abs(v) > 0.01) / earRate,
      bar = (beats * 60) / bpm
    node.onended = () => play(false)
    node.start(0, Math.max(0, Math.floor(first / bar) * bar))
    return () => {
      node.onended = null
      void ctx.close()
    }
  }, [playing, song, bpm])

  async function make() {
    if (busy || !count || !tempo) return
    const abort = (job2.current = new AbortController())
    play(false)
    fail('')
    setStage('working')
    try {
      const ready = small ? parts : await shrink(parts, room, say, abort.signal)
      say('Putting the song together…')
      const tracks = notes.flatMap((n) => n.tracks)
      const packed = await pack(ready)
      abort.signal.throwIfAborted()
      // The song as it is now. Nothing below waits until it has been handed over.
      const now = s.current.current
      if (adding && !fits(ready, roomLeft(now, shared)))
        throw Error('Someone added to this song, and these stems no longer fit. Try again.')
      const project = adding
        ? addStems(now, packed, tracks)
        : stemSong(title.trim() || 'My song', packed, tracks, {
            key: songKey,
            bpm: tempo,
            // A tempo typed by hand replaces the changes in a MIDI file.
            ...(midi && typed === undefined
              ? { beats: midi.beats, beatUnit: midi.beatUnit, tempos: midi.tempos, meters: midi.meters }
              : {}),
          })
      // A blank song that is already open becomes this one. Files sent from another
      // workspace arrive before there is a song to fill.
      const sent = new URLSearchParams(location.search).has('transfer')
      const here = adding || (untouched(now) && !sent && (!home.hosted || !!s.room))
      taking.current = true
      let done = false
      try {
        done = await s.takeStems(project, now, here ? 'here' : 'new', tracks.length > 0)
      } finally {
        taking.current = false
        // While the window is still open, the person can try again.
        if (done || gone.current) job.done(done)
      }
      if (!done) throw Error('The stems couldn’t be added. Your files are unchanged. Try again.')
      close()
    } catch (e) {
      if (abort.signal.aborted) return
      fail(errorText(e))
      say('')
      setStage('ready')
    }
  }
  const done = rows.filter((r) => r.read || r.error).length
  const fresh = !adding
  const notice =
    !busy && !parts.length
      ? ''
      : !possible
        ? shared
          ? 'These are too long to fit in a song on this server. Choose fewer of them.'
          : 'These are too long to fit in one song. Choose fewer of them.'
        : !small && !busy
          ? (shared
              ? 'Songs on this server have less room for sound, so Forma keeps high-quality smaller copies. '
              : 'This is a lot of sound, so Forma keeps high-quality smaller copies. ') +
            'Your own files don’t change. Keep them too.'
          : ''
  return (
    <>
      {!empty && !job.fresh && (
        <Tabs
          label="Where they go"
          options={['New song', 'Add to “' + base.name.slice(0, 28) + '”']}
          value={target === 'new' ? 'New song' : 'Add to “' + base.name.slice(0, 28) + '”'}
          set={(v) => aim(v === 'New song' ? 'new' : 'add')}
        />
      )}
      {fresh && (
        <label className="stems-name">
          Song name
          <input name="name" value={title} maxLength={48} disabled={stage === 'working'} onChange={(e) => setTitle(e.target.value)} />
        </label>
      )}
      <ul className="stems-list" aria-label="Stems">
        {rows.map((r) => (
          <li key={r.id} className={cx(!r.on && 'off', r.error && 'bad')}>
            <input
              type="checkbox"
              aria-label={'Use ' + r.name}
              checked={r.on && !r.error}
              disabled={!r.read || stage === 'working'}
              onChange={(e) => change(r.id, { on: e.target.checked })}
            />
            <input
              className="stems-title"
              aria-label={'Name of ' + r.source.file.name}
              title={r.source.file.name}
              value={r.name}
              maxLength={128}
              disabled={stage === 'working'}
              onChange={(e) => change(r.id, { name: e.target.value })}
            />
            {r.read ? <Shape read={r.read} longest={longest} /> : <span className="stems-wait" />}
            <small>
              {r.error ||
                (!r.read
                  ? 'Reading…'
                  : r.mix
                    ? 'Full mix'
                    : r.read.silent
                      ? 'Silent'
                      : clock(r.read.seconds))}
            </small>
          </li>
        ))}
        {notes.flatMap((n, i) =>
          n.tracks.map((t, k) => (
            <li key={i + ':' + k} className="stems-notes">
              <Music2 size={15} />
              <span>{t.name}</span>
              <span />
              <small>{rows.length ? 'Notes, muted' : 'Notes'}</small>
            </li>
          )),
        )}
      </ul>
      {problems.map((p) => (
        <p key={p} className="stems-note" role="alert">
          {p}
        </p>
      ))}
      {rows.some((r) => r.mix && r.on) && (
        <p className="stems-note">
          “{rows.find((r) => r.mix)!.name}” sounds like all the others together. It comes in muted, so you can compare your mix with
          it.
        </p>
      )}
      {stage === 'reading' || stage === 'listening' ? (
        <p className="stems-note" role="status">
          {stage === 'reading' ? 'Reading ' + Math.min(rows.length, done + 1) + ' of ' + rows.length + '…' : 'Finding the speed…'}
        </p>
      ) : fresh ? (
        <div className="stems-speed">
          <Num label="Speed" unit="BPM" value={bpm ?? 0} min={bpm ? 20 : 0} max={400} set={(n) => type(Math.max(20, n))} />
          <button type="button" className="s-chip" disabled={!bpm || bpm < 40} onClick={() => type(bpm! / 2)}>
            Half
          </button>
          <button type="button" className="s-chip" disabled={!bpm || bpm > 200} onClick={() => type(bpm! * 2)}>
            Double
          </button>
          <button type="button" className="s-chip" disabled={!bpm || !song} aria-pressed={playing} onClick={() => play(!playing)}>
            {playing ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
            {playing ? 'Stop' : 'Hear it with a click'}
          </button>
          <Select label="Key" value={songKey} values={keys} set={setKey} format={(k) => k} />
          <p className="stems-note">
            {typed !== undefined
              ? 'The click should land on the beat.'
              : midi
                ? 'The speed comes from your MIDI file.'
                : named.bpm
                  ? 'The speed comes from the file names.'
                  : heard === undefined
                    ? 'Forma couldn’t hear a steady beat. Type the speed shown at the top of your BandLab project.'
                    : speed!.off > 0.07
                      ? 'This is what Forma heard, but the beat doesn’t start with the files. Check it with the click.'
                      : 'This is what Forma heard. If BandLab showed another number, type that one.'}
          </p>
        </div>
      ) : (
        <p className="stems-note">
          They start at bar 1 and play at their own speed.
          {heard && Math.abs(heard - base.bpm) > 1
            ? ' They sound like ' + heard + ' BPM, and this song is ' + +base.bpm.toFixed(2) + ' BPM, so the two may not line up.'
            : ''}
        </p>
      )}
      {(error || notice) && (
        <p className="stems-note" role={error || !possible ? 'alert' : undefined}>
          {error || notice}
        </p>
      )}
      <div className="stems-end">
        <span role="status">{stage === 'working' ? status : ''}</span>
        <button type="button" className="s-secondary" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="s-action"
          disabled={busy || !count || !possible || !tempo || !!s.recording}
          onClick={() => void make()}
        >
          {stage === 'working'
            ? 'Adding…'
            : (fresh ? 'Make the song' : 'Add to the song') +
              (!busy && count ? ' · ' + count + (count === 1 ? ' track' : ' tracks') : '')}
        </button>
      </div>
    </>
  )
}
