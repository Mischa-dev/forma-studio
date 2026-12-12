import { useState, useRef, useMemo, useEffect } from 'react'
import {
  Upload,
  LoaderCircle,
  ArrowUpRight,
  Undo2,
  RotateCcw,
  AudioLines,
  ChevronRight,
  Play,
  Pause,
  Check,
} from 'lucide-react'
import {
  type Item,
  type Lane,
  type Lyrics,
  lyricModes,
  fonts,
  nano,
  timecode,
  clamp,
  errorText,
  round,
} from '../suite/model'
import { words, wordTimes } from '../suite/karaoke'
import { Help, Color, Select, Slider, Tabs, IconButton, Num } from '../suite/widgets'
import { usePlayer } from './Player'
import { captions } from './timedText'
import { end, unlocked, hasAudio, frame } from './timeline'
import {
  type CaptionPreset,
  type Mode,
  captionStyle,
  applyCaptionStyle,
  presets,
  addCues,
  alignAudio,
  distribute,
  parseLines,
  tapList,
  perform,
} from './cues'
import { replaceItems } from '../suite/geometry'
import type { Desk } from './Desk'
type Tools = {
  desk: Desk
  list: Item[]
  target?: Lane
  current?: Item
  go: (i: Item) => void
  warn: (message: string) => void
}
const clean = (font: string) => font.replace(' Variable', '')
const patterns = ['As timed', 'Phrasing', 'Even', 'Beats', 'Pauses'] as const
type Pattern = (typeof patterns)[number]
export function InputPanel({
  desk,
  list,
  target,
  go,
  warn,
  value,
  set,
}: Tools & { value: string; set: (v: string) => void }) {
  const { d, s, player: p } = desk
  const [pattern, layout] = useState<Pattern>('Phrasing')
  const [track, choose] = useState('')
  const [preset, select] = useState<CaptionPreset>(d.style ? 'Studio' : 'Subtitles')
  const [dest, place] = useState<'New track' | 'Append' | 'Replace'>('New track')
  const [name, rename] = useState('Lyrics')
  const [every, beat] = useState(4)
  const [gate, threshold] = useState(0)
  const [busy, loading] = useState(false)
  const [useIn, range] = useState<'Sequence' | 'In / out' | 'From playhead'>(
    p.snapshot().from || p.snapshot().to ? 'In / out' : 'Sequence',
  )
  const abort = useRef<AbortController | null>(null)
  const tracks = d.lanes.filter((l) => d.items.some((i) => i.lane === l.id && hasAudio(d, i)))
  const timed = value.includes('-->') || /\[\d+:\d{1,2}(?:\.\d+)?\]/.test(value)
  const mode = timed ? 'As timed' : pattern
  const lines = useMemo(() => value.split(/\r?\n/).filter((s) => s.trim()).length, [value])
  const a =
    dest === 'Append' && list.length
      ? Math.max(...list.map(end))
      : useIn === 'In / out'
        ? p.range[0]
        : useIn === 'From playhead'
          ? p.time
          : 0
  const b = useIn === 'In / out' ? p.range[1] : p.duration
  const stop = b > a ? b : a + Math.max(1, lines) * 2.5
  const multiple = !!target && !!list.length
  const file = async (incoming?: File) => {
    if (!incoming) return
    if (incoming.size > 4 * 1024 * 1024) {
      warn('Choose a lyric file below 4 MB.')
      return
    }
    set(await incoming.text())
    warn('')
  }
  useEffect(() => () => abort.current?.abort(), [])
  async function importLines() {
    warn('')
    p.pause()
    const ctrl = new AbortController()
    abort.current = ctrl
    try {
      if (dest !== 'New track' && !target) throw Error('Choose an existing track.')
      if (
        dest === 'Replace' &&
        !window.confirm('Replace the ' + list.length + ' caption clips on “' + target?.name + '”?')
      )
        return
      const id = target?.id || nano()
      let clips: Item[]
      if (mode === 'As timed') clips = captions(value, d, id, a)
      else {
        const lines = parseLines(value)
        let sections
        if (mode === 'Pauses') {
          loading(true)
          sections = await alignAudio(d, desk.w.media, a, b, track, lines, ctrl.signal, gate)
          ctrl.signal.throwIfAborted()
          if (d !== desk.d) throw Error('The movie changed while matching. Review it and try again.')
        }
        clips = distribute(d, id, lines, a, stop, mode, every, sections)
      }
      if (!clips.length) throw Error('No valid time cues found. Try one phrase per line.')
      const style = captionStyle(d, preset)
      const { doc } = addCues(
        d,
        clips.map((c) => applyCaptionStyle(c, style)),
        dest === 'New track' ? undefined : target,
        name,
        dest === 'Replace',
      )
      s.edit(doc, 'Place ' + clips.length + ' captions')
      set('')
      go(doc.items[doc.items.length - clips.length])
    } catch (e) {
      if (!ctrl.signal.aborted) warn(errorText(e))
    } finally {
      loading(false)
      abort.current = null
    }
  }
  return (
    <div className="sub-fields">
      <div className="s-strip">
        <b className="grow">Lyrics or subtitles</b>
        <label className="sub-load s-chip">
          <Upload size={13} />
          Import file
          <input
            aria-label="Import lyric file"
            type="file"
            accept=".txt,.srt,.vtt,.lrc"
            onChange={(e) => {
              void file(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      </div>
      <textarea
        aria-label="Paste lyrics"
        value={value}
        maxLength={600000}
        onChange={(e) => set(e.target.value)}
        placeholder={'One phrase per line\nor paste SRT, WebVTT or LRC here.'}
        rows={5}
      />
      {multiple && (
        <Tabs
          options={['New track', 'Append', 'Replace'] as const}
          value={dest}
          set={place}
          label="Place captions"
        />
      )}
      {dest === 'New track' && (
        <label className="s-property">
          <span>Track name</span>
          <input
            aria-label="Caption track name"
            value={name}
            maxLength={70}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
      )}
      {dest !== 'Append' && (
        <Select
          label="Start from"
          values={['Sequence', 'In / out', 'From playhead'] as const}
          value={useIn}
          set={range}
        />
      )}
      <div className="s-strip sub-meta">
        <span>Start {timecode(a, d.fps)}</span>
        <span className="grow" />
        {timed
          ? 'Timecodes detected'
          : lines +
            ' lines  ·  ' +
            (mode === 'Beats' ? round(((every * 60) / d.bpm) * lines, 1) : round(stop - a, 1)) +
            ' s'}
      </div>
      {!timed && (
        <Select
          label="Time lines by"
          value={pattern}
          values={['Phrasing', 'Even', 'Beats', 'Pauses'] as const}
          set={layout}
        />
      )}
      {mode === 'Beats' && (
        <Num label="Beats per line" value={every} step={0.5} min={0.5} max={128} set={beat} />
      )}
      {mode === 'Pauses' && (
        <>
          <label className="s-property">
            <span>Listen to</span>
            <select aria-label="Detect pauses on" value={track} onChange={(e) => choose(e.target.value)}>
              <option value="">Audible mix</option>
              {tracks.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <Slider label="Gate" value={gate} unit={gate ? 'dB' : 'auto'} min={-72} max={0} set={threshold} />
        </>
      )}
      <Help>
        {mode === 'Pauses'
          ? 'Use a solo voice track for the closest match. This estimates line breaks from pauses on this device. Review and refine the timing by ear.'
          : mode === 'As timed'
            ? 'Keep the timecodes in the file and offset them by the selected start time.'
            : mode === 'Phrasing'
              ? 'Give longer lines more time. You can also tap each word to the music in Timing.'
              : mode === 'Beats'
                ? 'Place one line every ' + every + ' beats at ' + d.bpm + ' BPM.'
                : 'Give each line equal time over the chosen range.'}
      </Help>
      <Select label="Appearance" value={preset} values={presets} set={select} />
      {busy ? (
        <button className="s-secondary" onClick={() => abort.current?.abort()}>
          <LoaderCircle size={15} />
          Matching audio · Cancel
        </button>
      ) : (
        <button className="s-action" disabled={!value.trim()} onClick={() => void importLines()}>
          Place captions <ArrowUpRight size={15} />
        </button>
      )}
    </div>
  )
}

export function StylePanel({ desk, list, target, current, go, warn }: Tools) {
  const { d, s } = desk
  const [all, scope] = useState(true)
  if (!current) return <Help>Add a line to start styling.</Help>
  const edit = (props: Partial<Item>, group = '') => {
    const entries = (all ? list : [current]).filter((i) => unlocked(d, i))
    if (!entries.length) {
      warn('Unlock the track or line to edit its style.')
      return
    }
    const next = entries.map((i) => applyCaptionStyle(i, props))
    s.edit(replaceItems(d, next), 'Style captions', group && 'lyrics-' + target?.id + '-' + group)
  }
  const l = current.lyrics || { mode: 'Plain' as const, color: d.style?.accent || '#c1fc74' }
  const preset = (name: CaptionPreset) => edit(captionStyle(d, name))
  const labels = {
    Plain: 'No highlight',
    Word: 'Current word',
    Sweep: 'Color sweep',
    Trail: 'Highlight through word',
    Reveal: 'Reveal by word',
  }
  return (
    <div className="sub-fields">
      <Tabs
        label="Style scope"
        options={['Whole track', 'One line'] as const}
        value={all ? 'Whole track' : 'One line'}
        set={(n) => scope(n === 'Whole track')}
      />
      <div className="sub-looks">
        {presets.map((k) => {
          const style = captionStyle(d, k)
          return (
            <button
              type="button"
              key={k}
              style={{
                fontFamily: style.font,
                fontWeight: style.weight,
                color: style.lyrics?.mode === 'Plain' ? style.color : style.lyrics?.color,
              }}
              onClick={() => preset(k)}
            >
              {k}
            </button>
          )
        })}
      </div>
      <Select
        label="Follow lyrics"
        values={lyricModes}
        format={(k) => labels[k]}
        value={l.mode}
        set={(mode) => edit({ lyrics: { mode, color: l.color } })}
      />
      {l.mode !== 'Plain' && (
        <Color
          label="Highlight"
          value={l.color}
          set={(color) => edit({ lyrics: { mode: l.mode, color } }, 'highlight')}
        />
      )}
      <Color label="Letters" value={current.color} set={(color) => edit({ color }, 'color')} />
      <Select
        label="Font"
        values={fonts}
        format={clean}
        value={current.font || 'Inter Variable'}
        set={(font) => edit({ font })}
      />
      <Slider
        label="Weight"
        min={100}
        max={1000}
        value={current.weight || 400}
        step={10}
        set={(weight) => edit({ weight }, 'weight')}
      />
      <Slider
        label="Type size"
        unit="px"
        min={1}
        max={Math.max(20, Math.min(500, d.height * 0.3))}
        value={current.size || 48}
        set={(size) => edit({ size, h: Math.max(current.h, size * 3) }, 'size')}
      />
      <Slider
        label="Vertical"
        unit="%"
        min={0}
        max={100}
        value={round((current.y / d.height) * 100, 2)}
        set={(v) => edit({ y: (d.height * v) / 100 }, 'y')}
      />
      <Slider
        label="Line width"
        unit="%"
        min={10}
        max={100}
        value={round((current.w / d.width) * 100, 2)}
        set={(v) => edit({ w: (d.width * v) / 100 }, 'w')}
      />
      <Slider
        label="Stroke"
        min={0}
        max={20}
        value={current.outline || 0}
        step={0.5}
        set={(outline) => edit({ outline }, 'stroke')}
      />
      <label className="s-strip">
        <input
          type="checkbox"
          checked={!!current.textBox}
          onChange={(e) => edit({ textBox: e.target.checked ? '#15161b' : undefined })}
        />{' '}
        Solid background
      </label>
      {current.textBox && (
        <Color label="Background" value={current.textBox} set={(textBox) => edit({ textBox }, 'box')} />
      )}
      <Help>
        Highlight timing follows word taps or timed lyrics. Untimed words use estimated durations. Locked
        lines are skipped.
      </Help>
    </div>
  )
}
type SetList = { mode: Mode; source: Item[]; taps: number[]; end?: number }
export function TapPanel({ desk, list, target, current, go, warn, open }: Tools & { open: boolean }) {
  const { d, s, player: p } = desk
  const info = usePlayer(p)
  const [run, set] = useState<SetList>(() => ({ mode: 'Lines', source: list, taps: [] }))
  const [lead, compensate] = useState(0)
  const [single, scope] = useState(false)
  const source = run.taps.length ? run.source : single && current ? [current] : list
  const marks = useMemo(() => tapList(source, run.mode), [source, run.mode])
  const position = run.taps.length
  const point = marks[position]
  const finished = !point && position > 0
  const finish = run.end ?? (single && current ? end(current) : p.range[1])
  const ready = finished && finish >= run.taps.at(-1)! + 0.5 / d.fps
  const base = marks[position]?.cue ?? source.length - 1
  const now = source[base]
  const reset = (mode = run.mode) => {
    warn('')
    set({ mode, taps: [], source: list })
  }
  const back = () => {
    warn('')
    set({ ...run, end: undefined, taps: run.taps.slice(0, -1) })
  }
  function tap() {
    const at = frame(clamp(p.current() - lead / 1000, 0, p.duration), d.fps)
    if (!marks.length) return
    const prev = run.taps.at(-1)
    if (prev !== undefined && at <= prev) {
      warn('Move ahead of the last tap, or undo it.')
      return
    }
    warn('')
    if (finished) {
      set({ ...run, end: at })
      p.pause()
      return
    }
    set({ ...run, source, taps: [...run.taps, at] })
  }
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (e.key === 'Enter') {
        e.preventDefault()
        tap()
      } else if (e.key === 'Backspace' && position) {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function apply() {
    try {
      if (source.some((i) => !unlocked(d, i))) throw Error('Unlock the selected captions first.')
      if (
        !target ||
        source.some(
          (i) =>
            !list.some(
              (q) => q.id === i.id && q.text === i.text && q.start === i.start && q.duration === i.duration,
            ),
        )
      )
        throw Error('Timing or words changed. Start a new pass to keep both edits.')
      const changes = perform(source, run.taps, run.mode, finish, d.fps)
      const next = changes.map((v, k) => {
        const live = list.find((i) => i.id === v.id)!
        if (live === source[k]) return v
        return {
          ...live,
          start: v.start,
          duration: v.duration,
          lyrics: v.lyrics ? { ...v.lyrics, color: live.lyrics?.color || v.lyrics.color } : live.lyrics,
        }
      })
      p.pause()
      s.edit(replaceItems(d, next), 'Tap ' + run.mode.toLowerCase())
      go(next[0])
    } catch (e) {
      warn(errorText(e))
    }
  }
  if (!current) return <Help>Place a set of lines first.</Help>
  return (
    <section className="sub-fields">
      <div className="s-strip">
        <Tabs
          label="Tap sync"
          options={['Lines', 'Words'] as const}
          value={run.mode}
          set={(mode) => reset(mode)}
        />
        <label className="s-strip grow sub-unit">
          <input
            type="checkbox"
            checked={single}
            disabled={!!position}
            onChange={(e) => {
              scope(e.target.checked)
              reset()
            }}
          />{' '}
          Just this line
        </label>
      </div>
      <div className="sub-prompt">
        <div className="s-strip">
          <span className="grow">
            {finished ? 'LAST END' : run.mode === 'Lines' ? 'NEXT LINE' : 'NEXT WORD'}
          </span>
          <span>
            {position} / {marks.length}
          </span>
        </div>
        <strong>
          {finished ? (
            'Tap to mark the end'
          ) : run.mode === 'Words' && now ? (
            <WordPrompt i={now} next={point?.word} />
          ) : (
            point?.text
          )}
        </strong>
        <p>{finished ? 'Default end · ' + timecode(finish, d.fps) : source[base + 1]?.text || 'Last line'}</p>
        <div>
          <span style={{ width: (100 * position) / Math.max(1, marks.length) + '%' }} />
        </div>
      </div>
      <div className="s-strip sub-record">
        <IconButton
          cls="s-secondary"
          icon={info.running ? Pause : Play}
          label={info.running ? 'Pause timing' : 'Start timing playback'}
          run={p.toggle}
        />
        <button type="button" className="s-action grow" disabled={!marks.length || !p.duration} onClick={tap}>
          <AudioLines size={17} />
          {finished ? 'End here' : run.mode === 'Words' ? 'Tap word' : 'Tap line'}{' '}
          <kbd aria-hidden>Enter</kbd>
        </button>
        <IconButton icon={Undo2} label="Undo tap" disabled={!position} run={back} />
        <IconButton icon={RotateCcw} label="Reset taps" disabled={!position} run={() => reset()} />
      </div>
      <Help>
        Play the mix, then tap Enter as each {run.mode === 'Words' ? 'word' : 'line'} starts. Backspace
        removes your last tap. Apply the pass to keep your changes.
      </Help>
      <Slider label="Tap correction" value={lead} min={-250} max={350} step={5} unit="ms" set={compensate} />
      <Help>
        Positive correction moves future taps earlier. Use the waveform to rehearse, or step through a frame
        at a time.
      </Help>
      <button type="button" className="s-action" disabled={!ready} onClick={apply}>
        <Check size={14} /> Apply timing
      </button>
      {current.text && words(current.text).length > 1 && <WordEditor desk={desk} cue={current} warn={warn} />}
    </section>
  )
}
function WordPrompt({ i, next }: { i: Item; next: number }) {
  const token = words(i.text || '')[next]
  if (!token || !i.text) return null
  return (
    <>
      {i.text.slice(0, token.from)}
      <b>{token.text}</b>
      {i.text.slice(token.to)}
    </>
  )
}
function WordEditor({ desk, cue, warn }: { desk: Desk; cue: Item; warn: (s: string) => void }) {
  const { s, d, player: p } = desk
  const tokens = words(cue.text || '')
  const times = wordTimes(cue, tokens)
  function put(t: number, k: number) {
    if (!unlocked(d, cue)) return warn('Unlock the caption first.')
    const first = times[k - 1] ?? cue.start,
      last = times[k + 1] ?? end(cue)
    const at = clamp(t, first, last)
    const times2 = times.map((a, n) => round(clamp(((n === k ? at : a) - cue.start) / cue.duration, 0, 1), 7))
    const mode = cue.lyrics?.mode
    const lyrics: Lyrics = {
      mode: !mode || mode === 'Plain' ? 'Word' : mode,
      color: cue.lyrics?.color || d.style?.accent || '#ccff61',
      times: times2,
    }
    s.patch(cue.id, { lyrics }, 'Adjust word', 'caption-word-' + k)
    p.seek(at)
  }
  return (
    <details className="sub-word-timing">
      <summary>Fine-tune individual words</summary>
      {tokens.map((token, k) => (
        <div className="s-strip" key={k}>
          <button className="s-chip grow" type="button" title={token.text} onClick={() => p.seek(times[k])}>
            {token.text}
          </button>
          <Num
            label={'Time for word ' + (k + 1)}
            caption=""
            value={times[k]}
            step={0.001}
            unit="s"
            set={(v) => put(v, k)}
          />
          <IconButton
            icon={ChevronRight}
            label={'Set word ' + (k + 1) + ' at playhead'}
            run={() => put(p.time, k)}
          />
        </div>
      ))}
    </details>
  )
}
