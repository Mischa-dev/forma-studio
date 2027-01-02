import { useEffect, useMemo, useRef, useState, type KeyboardEvent as KeyPress, type PointerEvent as Press } from 'react'
import {
  ArrowRight,
  Check,
  Ear as EarIcon,
  FolderInput,
  Music,
  Pause,
  Play,
  Redo2,
  RefreshCw,
  Undo2,
  Upload,
  Clapperboard,
  Hand,
} from 'lucide-react'
import type { Desk } from '../video/Desk'
import { type DeskProps } from '../video/TimelineView'
import { usePlayer } from '../video/Player'
import { addCues, captionStyle, applyCaptionStyle, cueTracks, onTrack } from '../video/cues'
import { end, hasAudio, unlocked } from '../video/timeline'
import { syncText, wordTimes, words } from '../suite/karaoke'
import { replaceItems } from '../suite/geometry'
import { type Doc, type Item, clamp, errorText, nano, timecode } from '../suite/model'
import { Help, IconButton, Modal, Tabs, trackPointer } from '../suite/widgets'
import { Ear, soundKey, soundLength } from './listen'
import { hasListener } from './model'
import { hasRepeats, lyricLines, makeLines, moveWord, pinsOf, placeKey, rewordLine, setLine, voiceEnds, wordsOf } from './timing'
import {
  filmIn,
  filmNotes,
  filmStyles,
  filmTitle,
  followTiming,
  makeFilm,
  rewordFilm,
  withoutFilm,
  type FilmStyle,
} from './film'
import { Preview, typeReady } from './Preview'
import { measure } from './measure'
import { Wave } from './Wave'
import './lyrics.css'

const pages = ['Song', 'Timing', 'Look'] as const
type Page = (typeof pages)[number]
/** What was heard and what still needs checking, kept while the project is open. */
type Memory = { ear?: Ear; unsure: Set<string>; fixed: Set<string>; lyrics?: string }
const memories = new WeakMap<Desk, Memory>()
const timingName = 'Lyric timing'

const shapes = { Wide: [1920, 1080], Tall: [1080, 1920], Square: [1080, 1080] } as const
type Shape = keyof typeof shapes

/** The words of a song, timed to the singing and set in motion. */
export default function LyricFilm({ desk }: DeskProps) {
  const { s, d, player: p } = desk
  const [memory] = useState(() => {
    if (!memories.has(desk)) memories.set(desk, { unsure: new Set(), fixed: new Set() })
    return memories.get(desk)!
  })
  const [, redraw] = useState(0)
  const remember = (next: Partial<Memory>) => {
    Object.assign(memory, next)
    redraw((n) => n + 1)
  }
  const track = cueTracks(d).find((l) => l.name === timingName) || undefined
  const list = useMemo(() => (track ? onTrack(d, track.id) : []), [d, track?.id])
  const [page, turn] = useState<Page>(list.length ? 'Timing' : 'Song')
  const [error, warn] = useState('')
  const [current, pick] = useState('')
  const close = () => {
    p.pause()
    desk.set({ sheet: undefined })
  }
  const go = (next: Page) => {
    warn('')
    p.pause()
    turn(next)
  }
  const shown = list.length ? page : 'Song'
  /** Change some lines, and the film made from them with it. */
  const save = (next: Item[], label: string, group = '') => {
    if (track?.locked || next.some((i) => !unlocked(d, i))) return warn('Unlock the “' + timingName + '” track first.')
    const after = list.map((i) => next.find((n) => n.id === i.id) || i)
    s.edit(followTiming(replaceItems(d, next), list, after), label, group)
    warn('')
  }
  const tools = { desk, memory, remember, list, track: track?.id, save, warn, go, current, pick }
  return (
    <Modal title="Lyric film" subtitle="FORMA  /  VIDEO" width={1080} close={close} cls="lf-modal">
      <div className="lf">
        <div className="lf-steps s-strip">
          {pages.map((name, k) => (
            <button
              key={name}
              type="button"
              aria-current={shown === name ? 'step' : undefined}
              disabled={k > 0 && !list.length}
              onClick={() => go(name)}
            >
              <b>{k + 1}</b> {name}
            </button>
          ))}
          <div className="grow" />
          <IconButton icon={Undo2} label="Undo" disabled={!s.snapshot().undo} run={s.undo} />
          <IconButton icon={Redo2} label="Redo" disabled={!s.snapshot().redo} run={s.redo} />
        </div>
        {error && (
          <div role="alert" className="lf-alert">
            {error}
          </div>
        )}
        {shown === 'Song' && <SongStep {...tools} />}
        {shown === 'Timing' && <TimingStep {...tools} />}
        {shown === 'Look' && <LookStep {...tools} close={close} />}
      </div>
    </Modal>
  )
}
type Tools = DeskProps & {
  memory: Memory
  remember: (next: Partial<Memory>) => void
  list: Item[]
  track?: string
  save: (next: Item[], label: string, group?: string) => void
  warn: (message: string) => void
  go: (page: Page) => void
  current: string
  pick: (id: string) => void
}

function SongStep({ desk, memory, remember, list, track, warn, go, pick }: Tools) {
  const { d, s } = desk
  const [text, write] = useState(() => memory.lyrics ?? list.map((i) => i.text).join('\n'))
  const [source, choose] = useState('')
  const [alone, only] = useState(false)
  const [ready, has] = useState(false)
  const [busy, work] = useState<{ message: string; done: number }>()
  const job = useRef<AbortController>(null)
  useEffect(() => {
    void hasListener().then(has, () => {})
    return () => job.current?.abort()
  }, [])
  const tracks = d.lanes.filter((l) => d.items.some((i) => i.lane === l.id && hasAudio(d, i)))
  const lines = useMemo(() => lyricLines(text), [text])
  const songs = soundLength(d) > 0
  const same = memory.ear?.key === soundKey(d, source)
  async function start() {
    const run = (job.current = new AbortController())
    warn('')
    desk.player.pause()
    try {
      if (lines.length > 600) throw Error('Use up to 600 lines at a time.')
      const before = desk.d
      let { ear } = memory
      if (!ear || !same) {
        work({ message: 'Getting ready…', done: 0 })
        ear?.leave()
        memory.ear = undefined
        ear = await Ear.listen(before, desk.w.media, {
          track: source,
          alone,
          signal: run.signal,
          status: (message, done) => work({ message, done }),
        })
      }
      const { words: heard, unsure } = await ear.place(lines.map((l) => wordsOf(l)))
      run.signal.throwIfAborted()
      const now = desk.d
      if (soundKey(now, source) !== ear.key) throw Error('The song changed while Forma was listening. Try again.')
      const id = track || nano()
      const made = makeLines(now, id, lines, heard, voiceEnds(ear.voice))
      const style = captionStyle(now, 'Subtitles')
      const clips = made.map((i) => ({ ...applyCaptionStyle(i, style), lyrics: { ...i.lyrics!, mode: 'Word' as const } }))
      const old = now.lanes.find((l) => l.id === track)
      const { doc } = addCues(withoutFilm(now), clips, old, timingName, true)
      const target = old?.id ?? doc.lanes[0].id
      s.edit({ ...doc, lanes: doc.lanes.map((l) => (l.id === target ? { ...l, name: timingName } : l)) }, 'Time the lyrics')
      const placed = onTrack(desk.d, target)
      remember({
        ear,
        lyrics: text,
        fixed: new Set(),
        unsure: new Set(placed.filter((_, k) => unsure[k]).map((i) => i.id)),
      })
      pick(placed.find((_, k) => unsure[k])?.id || placed[0].id)
      go('Timing')
    } catch (e) {
      if (!run.signal.aborted)
        warn(
          e instanceof TypeError && /fetch/i.test(e.message)
            ? 'Forma couldn’t download what it needs to hear words. Check your connection, then try again.'
            : errorText(e),
        )
    } finally {
      work(undefined)
      if (!run.signal.aborted) void hasListener().then(has, () => {})
    }
  }
  if (busy)
    return (
      <div className="lf-wait">
        <EarIcon size={30} />
        <b role="status">{busy.message}</b>
        <progress value={busy.done} max={1} />
        <p>This runs on your computer and nothing is uploaded. A three-minute song can take a few minutes.</p>
        <button type="button" className="s-secondary" onClick={() => job.current?.abort()}>
          Cancel
        </button>
      </div>
    )
  const foreign = lines.length > 0 && lines.filter((l) => !/[\p{Script=Latin}\p{N}]/u.test(l)).length > lines.length / 2
  return (
    <div className="lf-song">
      <div className="lf-words">
        <div className="s-strip">
          <b className="grow">Lyrics</b>
          <small>{lines.length ? lines.length + (lines.length === 1 ? ' line' : ' lines') : ''}</small>
          <label className="lf-load s-chip">
            <Upload size={13} /> Open a text file
            <input
              type="file"
              aria-label="Open lyrics file"
              accept=".txt,.lrc"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                if (file.size > 1e6) return warn('That file is too long to be lyrics.')
                write(await file.text())
              }}
            />
          </label>
        </div>
        <textarea
          aria-label="Lyrics"
          value={text}
          maxLength={60000}
          placeholder={'Paste the words of the song.\nPut each line you want to see on its own line.\n\nWrite out every chorus, in the order it is sung.'}
          onChange={(e) => {
            write(e.target.value)
            memory.lyrics = e.target.value
          }}
        />
      </div>
      <div className="lf-side">
        <b>Song</b>
        {songs ? (
          <>
            <label className="s-property">
              <span>Listen to</span>
              <select aria-label="Listen to" value={source} onChange={(e) => choose(e.target.value)}>
                <option value="">Everything you hear</option>
                {tracks.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="s-strip lf-check">
              <input type="checkbox" checked={alone} onChange={(e) => only(e.target.checked)} />
              This is only a voice, without music
            </label>
            <Help>
              Forma separates the voice from the music, then finds where each word is sung. It all happens on this
              computer.{ready ? '' : ' The first time, it downloads 95\u00a0MB.'}
            </Help>
            {hasRepeats(text) && (
              <div className="lf-note">
                Forma doesn’t repeat lines marked with “x2”. Write them out as often as they are sung.
              </div>
            )}
            {foreign && (
              <div className="lf-note">
                Forma can’t hear words in this alphabet yet. You can still tap them in time under Lyrics & captions.
              </div>
            )}
            <div className="grow" />
            <button type="button" className="s-action" disabled={!lines.length || foreign} onClick={() => void start()}>
              {list.length ? 'Time the lyrics again' : 'Time the lyrics'} <ArrowRight size={15} />
            </button>
            {list.length > 0 && <Help>This replaces the timing and the film you have now. You can undo it.</Help>}
          </>
        ) : (
          <div className="lf-empty">
            <Music size={26} />
            <p>Add the finished song first. An MP3, a WAV or a video with the song in it all work.</p>
            <button type="button" className="s-action" onClick={desk.w.import}>
              <FolderInput size={15} /> Choose a song
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function TimingStep({ desk, memory, remember, list, save, warn, go, current, pick }: Tools) {
  const { d, s, player: p } = desk
  const { t, running } = usePlayer(p)
  const k = Math.max(
    0,
    list.findIndex((i) => i.id === current),
  )
  const line = list[k]
  const times = wordTimes(line),
    tokens = words(line.text || '')
  const stop = useRef<number>(undefined)
  const [taps, tap] = useState<number[]>()
  const [busy, work] = useState(false)
  const rows = useRef<HTMLDivElement>(null)
  const ear = memory.ear
  const left = list.filter((i) => memory.unsure.has(i.id))
  const from = Math.max(0, line.start - 0.9),
    to = Math.min(Math.max(p.duration, end(line)), end(line) + 0.9)
  const live = times.findLastIndex((at) => t >= at - 0.005)
  const on = t >= line.start - 0.02 && t < end(line) + 0.02 ? live : -1

  useEffect(() => {
    if (running && stop.current !== undefined && t >= stop.current) {
      p.pause()
      stop.current = undefined
    }
    if (!running && stop.current !== undefined && t >= stop.current) stop.current = undefined
  }, [t, running, p])
  useEffect(() => {
    rows.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [line.id])
  useEffect(() => () => p.pause(), [p])

  const show = (n: number) => {
    const next = list[clamp(n, 0, list.length - 1)]
    p.pause()
    stop.current = undefined
    tap(undefined)
    warn('')
    pick(next.id)
    p.seek(next.start, true)
  }
  const play = (at = line.start - 0.35, until = end(line) + 0.25) => {
    if (p.running) return p.pause()
    p.seek(Math.max(0, at), true)
    stop.current = until
    void p.play()
  }
  const good = () => {
    const unsure = new Set(memory.unsure)
    unsure.delete(line.id)
    remember({ unsure })
    const next = [...list.slice(k + 1), ...list.slice(0, k)].find((i) => unsure.has(i.id))
    if (next) show(list.indexOf(next))
    else show(k + 1)
  }
  const fix = (ids: string[]) => remember({ fixed: new Set([...memory.fixed, ...ids]) })
  const nudge = (word: number, at: number, group: string) => {
    save([moveWord(list, k, word, at, d.fps, p.duration)], word < tokens.length ? 'Move a word' : 'Move the end of a line', group)
  }
  async function refit(lines = list, fixed: ReadonlySet<string> = memory.fixed) {
    if (!ear) return
    work(true)
    try {
      const { words: heard, unsure } = await ear.place(
        lines.map((i) => wordsOf(i.text)),
        pinsOf(lines, fixed),
      )
      const made = makeLines(
        d,
        line.lane!,
        lines.map((i) => i.text || ''),
        heard,
        voiceEnds(ear.voice),
        lines,
        fixed,
      )
      save(made, 'Fit the words again')
      // Lines that were checked by hand stay checked unless they moved.
      remember({
        unsure: new Set(
          made
            .filter((i, n) => unsure[n] && (memory.unsure.has(i.id) || Math.abs(i.start - lines[n].start) > 0.1))
            .map((i) => i.id),
        ),
      })
    } catch (e) {
      warn(errorText(e))
    } finally {
      work(false)
    }
  }
  /** The whole line begins at the playhead, and the rest is fitted around that. */
  function startHere() {
    const at = p.time
    const fixed = new Set([...memory.fixed].filter((id) => !id.startsWith(line.id + ':')))
    fixed.add(line.id + ':0')
    const moved = setLine(
      line,
      times.map((v) => v - line.start + at),
      end(line) - line.start + at,
      d.fps,
    )
    const before = list[k - 1],
      after = list[k + 1]
    if ((before && at <= before.start + 0.05) || (after && at >= after.start - 0.05))
      return warn('That is past the line next to it. Move that one first.')
    memory.fixed = fixed
    if (ear) void refit(list.map((i) => (i === line ? moved : i)))
    else save([moved], 'Move a line')
  }
  function beat() {
    if (!taps) return
    const at = p.current()
    if (taps.length && at <= taps.at(-1)! + 0.02) return
    const next = [...taps, at]
    if (next.length < tokens.length) return tap(next)
    tap(undefined)
    stop.current = undefined
    p.pause()
    const after = list[k + 1]?.start ?? p.duration
    const last = Math.max(next.at(-1)! + 0.15, Math.min(end(line), after))
    save([setLine(line, next, last, d.fps)], 'Tap the words')
    fix(tokens.map((_, n) => line.id + ':' + n))
    const unsure = new Set(memory.unsure)
    unsure.delete(line.id)
    remember({ unsure })
  }
  function startTaps() {
    warn('')
    p.pause()
    tap([])
    p.seek(Math.max(0, line.start - 2), true)
    stop.current = undefined
    void p.play()
  }
  // While somebody types, every version is made from the line as it was before,
  // so a word that is half written, or deleted and typed again, costs nothing.
  const typing = useRef<{ line: Item; clips: Doc; unsure: boolean; fixed: ReadonlySet<string>; last: string }>(undefined)
  function reword(text: string) {
    if (!text.trim()) return warn('A line needs at least one word. To remove it, take it out of the lyrics in step 1.')
    if (!unlocked(d, line)) return warn('Unlock the “' + timingName + '” track first.')
    if (typing.current?.line.id !== line.id || typing.current.last !== JSON.stringify(line))
      typing.current = { line, clips: d, unsure: memory.unsure.has(line.id), fixed: memory.fixed, last: '' }
    const was = typing.current
    const next = rewordLine(was.line, text, d.fps)
    was.last = JSON.stringify(next)
    const doc = rewordFilm(replaceItems(was.clips, [next]), was.line, next, filmOptions(d, d.items), measure)
    s.edit(doc, 'Change lyrics', 'lyric-text-' + line.id)
    const count = wordsOf(text).length,
      changed = count !== wordsOf(was.line.text).length
    const unsure = new Set(memory.unsure)
    // New words have guessed times, which are worth a look.
    if (changed || was.unsure) unsure.add(line.id)
    else unsure.delete(line.id)
    remember({ unsure, fixed: new Set([...was.fixed].filter((id) => !changed || id === line.id + ':end' || !id.startsWith(line.id + ':'))) })
    warn('')
  }
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const at = e.target
      if (e.defaultPrevented || at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
        return
      }
      if (mod || e.altKey) return
      if (taps && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        if (!e.repeat) beat()
        return
      }
      if (e.key === ' ') {
        e.preventDefault()
        if (!e.repeat) play()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        show(k + (e.key === 'ArrowDown' ? 1 : -1))
      } else if (e.key === 'Enter' && !(at instanceof HTMLButtonElement)) {
        e.preventDefault()
        good()
      }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })
  const mine = tokens.filter((_, n) => memory.fixed.has(line.id + ':' + n)).length
  return (
    <div className="lf-timing">
      <div className="lf-list">
        <div className="lf-count" role="status">
          {left.length ? (
            <>
              <b>{left.length === 1 ? '1 line' : left.length + ' lines'}</b> to check
            </>
          ) : ear ? (
            'Every line looks right'
          ) : (
            // Doubts last only while the project is open, so make no promise after that.
            list.length + (list.length === 1 ? ' line' : ' lines')
          )}
        </div>
        <div className="lf-rows" ref={rows}>
          {list.map((row, n) => (
            <button
              type="button"
              key={row.id}
              aria-pressed={row === line}
              data-unsure={memory.unsure.has(row.id)}
              data-live={running && t >= row.start && t < end(row)}
              title={memory.unsure.has(row.id) ? 'Forma isn’t sure about this line' : row.text}
              onClick={() => show(n)}
            >
              <small>{timecode(row.start, d.fps, false)}</small>
              <span>{row.text}</span>
              {memory.unsure.has(row.id) && <i aria-label="Check this line" />}
            </button>
          ))}
        </div>
      </div>
      <div className="lf-fix">
        {memory.unsure.has(line.id) && (
          <div className="lf-note">
            Forma isn’t sure about this line. Play it, and drag any word that lights up at the wrong moment.
          </div>
        )}
        <p className="lf-big" aria-label="Words of this line">
          {tokens.map((w, n) => (
            <button
              type="button"
              key={n}
              data-on={taps ? n === taps.length - 1 : n === on}
              data-past={taps ? n < taps.length : t >= end(line) ? false : n < on}
              onClick={() => {
                p.pause()
                play(times[n] - 0.02, (times[n + 1] ?? end(line)) + 0.05)
              }}
              title="Hear this word"
            >
              {w.text}
            </button>
          ))}
        </p>
        <LineWave
          key={line.id}
          desk={desk}
          line={line}
          from={from}
          to={to}
          voice={ear?.voice}
          fixed={memory.fixed}
          time={t}
          move={(n, at, group) => nudge(n, at, group)}
          moved={(n) => fix([placeKey(line, n)])}
          seek={(at) => {
            p.pause()
            p.seek(at, true)
          }}
        />
        <div className="s-strip lf-tools">
          <button type="button" className="s-secondary" onClick={() => play()} disabled={!!taps}>
            {running ? <Pause size={15} /> : <Play size={15} />} {running ? 'Stop' : 'Play line'} <kbd>Space</kbd>
          </button>
          {taps ? (
            <>
              <button type="button" className="s-action" onPointerDown={beat}>
                <Hand size={15} /> Tap “{tokens[taps.length]?.text}” <kbd>Space</kbd>
              </button>
              <button
                type="button"
                className="s-chip"
                onClick={() => {
                  p.pause()
                  tap(undefined)
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" className="s-secondary" onClick={startTaps} title="Play the line and press Space on every word">
                <Hand size={15} /> Tap the words
              </button>
              <button
                type="button"
                className="s-secondary"
                onClick={startHere}
                disabled={busy}
                title="Move the whole line to the playhead"
              >
                Line starts here
              </button>
              {ear && (memory.fixed.size > 0 || memory.unsure.has(line.id)) && (
                <button
                  type="button"
                  className="s-secondary"
                  disabled={busy}
                  onClick={() => void refit()}
                  title="Keep the words you placed and listen again for the others"
                >
                  <RefreshCw size={14} /> Refit the rest
                </button>
              )}
            </>
          )}
          <div className="grow" />
          <button type="button" className="s-secondary" onClick={good} disabled={!!taps}>
            <Check size={15} /> Sounds right
          </button>
        </div>
        <label className="lf-text">
          <span>Words</span>
          <input aria-label="Words of the line" value={line.text || ''} maxLength={2000} onFocus={() => (typing.current = undefined)} onChange={(e) => reword(e.target.value)} />
        </label>
        <Help>
          {mine ? (mine === 1 ? '1 word here is where you put it. ' : mine + ' words here are where you put them. ') : ''}
          Click a word to hear it. Drag its edge in the picture of the voice to move it.
        </Help>
        <div className="grow" />
        <div className="s-strip">
          <Help>The timing is saved in the project as you go.</Help>
          <div className="grow" />
          <button type="button" className="s-action" onClick={() => go('Look')}>
            Choose a look <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
/** Captions that somebody made, and not the lyric timing or a film. */
const ownCaptions = (d: Doc) => {
  const hidden = new Set(d.lanes.filter((l) => l.mute || l.name === timingName).map((l) => l.id))
  return withoutFilm(d).items.some((i) => i.type === 'caption' && !i.hidden && !hidden.has(i.lane!))
}
const pictures = (d: Doc) =>
  withoutFilm(d).items.some((i) => i.type !== 'audio' && i.type !== 'caption' && !i.hidden)
const songName = (d: Doc) => {
  const title = filmTitle(d)
  const song = d.items.find((i) => i.type === 'audio')?.name.replace(/\.[a-z0-9]{2,4}$/i, '')
  return title || (/^untitled/i.test(d.name) ? song : d.name) || song || 'Untitled'
}
const filmOptions = (d: Doc, items: Item[]) => ({
  title: songName({ ...d, items }),
  length: Math.max(soundLength(d), ...d.items.filter((i) => i.type === 'caption').map(end)),
  over: pictures(d),
})

function LineWave({
  desk,
  line,
  from,
  to,
  voice,
  fixed,
  time,
  move,
  moved,
  seek,
}: DeskProps & {
  line: Item
  from: number
  to: number
  voice?: Float32Array
  fixed: ReadonlySet<string>
  time: number
  move: (word: number, at: number, group: string) => void
  moved: (word: number) => void
  seek: (at: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // The view stays still while a word is dragged, even at the ends of the line.
  const [held, hold] = useState<[number, number]>()
  const [a, b] = held || [from, to]
  const span = b - a
  const pos = (t: number) => ((t - a) / span) * 100 + '%'
  const times = wordTimes(line),
    tokens = words(line.text || '')
  /** Move a word, or the end of the line, by keyboard or by dragging. */
  const grip = (n: number, start: number) => ({
    onKeyDown: (e: KeyPress) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      move(n, start + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.02), 'lyric-key-' + line.id + n)
      moved(n)
    },
    onPointerDown: (e: Press) => {
      e.stopPropagation()
      const width = box.current!.getBoundingClientRect().width
      const group = nano()
      let far = false
      hold([a, b])
      trackPointer(
        e,
        (_, dx) => {
          if (!far && Math.abs(dx) < 3) return
          far = true
          move(n, start + (dx / width) * span, group)
        },
        () => {
          hold(undefined)
          if (far) moved(n)
          else seek(start)
        },
      )
    },
  })
  return (
    <div
      className="lf-wave"
      ref={box}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const at = (x: number) => a + clamp((x - r.left) / r.width, 0, 1) * span
        seek(at(e.clientX))
        trackPointer(e, (m) => seek(at(m.clientX)))
      }}
    >
      <Wave desk={desk} voice={voice} from={a} to={b} />
      {tokens.map((w, n) => {
        const start = times[n],
          stop = times[n + 1] ?? end(line)
        return (
          <div
            key={n}
            role="slider"
            tabIndex={0}
            aria-label={'Start of “' + w.text + '”'}
            aria-valuemin={Math.round(a * 1000) / 1000}
            aria-valuemax={Math.round(b * 1000) / 1000}
            aria-valuenow={Math.round(start * 1000) / 1000}
            aria-valuetext={start.toFixed(2) + ' seconds'}
            className="lf-word"
            data-mine={fixed.has(line.id + ':' + n)}
            data-row={n % 2}
            style={{ left: pos(start), width: ((stop - start) / span) * 100 + '%' }}
            {...grip(n, start)}
          >
            <span>{w.text}</span>
          </div>
        )
      })}
      <div
        role="slider"
        tabIndex={0}
        aria-label="End of the line"
        aria-valuemin={Math.round(a * 1000) / 1000}
        aria-valuemax={Math.round(b * 1000) / 1000}
        aria-valuenow={Math.round(end(line) * 1000) / 1000}
        aria-valuetext={end(line).toFixed(2) + ' seconds'}
        className="lf-end"
        title="Drag to where the line ends"
        style={{ left: pos(end(line)) }}
        {...grip(tokens.length, end(line))}
      />
      {time >= a && time <= b && <div className="lf-now" style={{ left: pos(time) }} />}
    </div>
  )
}

function LookStep({ desk, list, track, warn, close }: Tools & { close: () => void }) {
  const { d, s, player: p } = desk
  const already = filmIn(d)
  const [style, choose] = useState<FilmStyle>(already || 'Poster')
  const [title, name] = useState(() => songName(d))
  const pictured = pictures(d),
    captioned = ownCaptions(d)
  const behind = pictured || captioned
  const [over, keep] = useState(pictured)
  const [shape, form] = useState<Shape>(d.height > d.width ? 'Tall' : d.height === d.width ? 'Square' : 'Wide')
  const [ready, set] = useState(false)
  useEffect(() => {
    let open = true
    void typeReady().then(() => open && set(true))
    return () => {
      open = false
    }
  }, [])
  // The size can only change freely while the words are the only picture.
  const sized = useMemo(() => {
    const [width, height] = shapes[shape]
    const now = d.height > d.width ? 'Tall' : d.height === d.width ? 'Square' : 'Wide'
    return pictured || shape === now ? d : { ...d, width, height }
  }, [d, shape, pictured])
  const options = { ...filmOptions(d, d.items), title: title.trim() || 'Untitled', over: behind && over }
  const docs = useMemo(() => {
    if (!ready || !track) return
    return Object.fromEntries(
      filmStyles.map((k) => {
        try {
          return [k, makeFilm(sized, track, k, options, measure)]
        } catch {
          return [k, undefined]
        }
      }),
    ) as Record<FilmStyle, Doc | undefined>
  }, [ready, sized, track, options.title, options.over, options.length])
  function make() {
    try {
      const doc = makeFilm(sized, track!, style, options, measure)
      s.edit(doc, 'Make a lyric film')
      p.seek(0, true)
      s.tell('Your film is on the timeline. Every word is a clip you can move, restyle or replace.')
      close()
    } catch (e) {
      warn(errorText(e))
    }
  }
  // Show a moment with most of a line on screen.
  const middle = list[Math.min(list.length - 1, Math.floor(list.length * 0.4))]
  return (
    <div className="lf-look">
      <div className="lf-cards" role="radiogroup" aria-label="Look" data-shape={shape}>
        {filmStyles.map((k) => (
          <button
            type="button"
            role="radio"
            aria-checked={style === k}
            key={k}
            onClick={() => choose(k)}
            onDoubleClick={make}
          >
            <Preview desk={desk} doc={docs?.[k]} from={middle.start} playing={style === k} />
            <b>{k}</b>
            <span>{filmNotes[k]}</span>
          </button>
        ))}
      </div>
      <div className="s-strip lf-options">
        <label className="lf-text">
          <span>Song name</span>
          <input aria-label="Song name" value={title} maxLength={80} onChange={(e) => name(e.target.value)} />
        </label>
        {!pictured && <Tabs label="Shape" value={shape} options={['Wide', 'Tall', 'Square'] as const} set={form} />}
        {behind && (
          <label className="s-strip lf-check">
            <input type="checkbox" checked={over} onChange={(e) => keep(e.target.checked)} />
            {pictured ? 'Keep my pictures behind the words' : 'Let my own captions show through'}
          </label>
        )}
      </div>
      {captioned && (
        <div className="lf-note">
          {over
            ? 'This project has captions of its own. They will show together with the film’s words. Hide their track if you don’t want both.'
            : 'This project has captions of its own. The film will cover them.'}
        </div>
      )}
      {pictured && !over && <div className="lf-note">The film has its own background, which will cover your pictures.</div>}
      <div className="grow" />
      <div className="s-strip">
        <Help>
          {already
            ? 'This replaces the ' + already + ' film, with any changes you made to it. You can undo it.'
            : 'The film is made of normal clips on tracks of its own. The timing stays, hidden, on its own track.'}
        </Help>
        <div className="grow" />
        <button type="button" className="s-action" disabled={!docs?.[style]} onClick={make}>
          <Clapperboard size={15} /> {already ? 'Make it again' : 'Make the film'}
        </button>
      </div>
    </div>
  )
}
