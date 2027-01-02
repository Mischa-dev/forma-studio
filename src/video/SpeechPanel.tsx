import { demo } from '../demo/flag'
import { useEffect, useState, useRef, useMemo } from 'react'
import { Mic2, Download, Play, Trash2, Check, HardDrive, LockKeyhole, RotateCcw } from 'lucide-react'
import type { Desk } from './Desk'
import { type Item, type Doc, timecode, round, errorText, nano } from '../suite/model'
import { words } from '../suite/karaoke'
import { Slider, Select, Help, Tabs, IconButton } from '../suite/widgets'
import { installed, uninstall, sizes, languages, type Size } from '../speech/models'
import { transcribe, refine } from '../speech/recognition'
import { speechPCM, addCues, presets, captionStyle, applyCaptionStyle, type CaptionPreset } from './cues'
import { caption, hasAudio } from './timeline'

const english = new Intl.DisplayNames(['en'], { type: 'language' })
const languageName = (code: string) => (code ? english.of(code) || code : 'Detect language')
const languagesByName = languages.slice().sort((a, b) => languageName(a).localeCompare(languageName(b)))
const sizeName = { tiny: 'Tiny · 42 MB', base: 'Base · 78 MB' }
type Review = { entries: ReturnType<typeof refine>; name: string; doc: Doc; offset: number }
export default function SpeechPanel({
  desk,
  go,
  warn,
}: {
  desk: Desk
  go: (i: Item) => void
  warn: (message: string) => void
}) {
  const { d, player: p } = desk
  const [choice, select] = useState<Size>('base')
  const [local, setLocal] = useState(true)
  const [language, speak] = useState('')
  const [track, target] = useState('')
  const [region, range] = useState<'In / out' | 'Sequence'>(
    p.snapshot().from || p.snapshot().to ? 'In / out' : 'Sequence',
  )
  const [preset, appearance] = useState<CaptionPreset>(d.style ? 'Studio' : 'Subtitles')
  const [width, reflow] = useState(d.height > d.width ? 28 : 44)
  const [method, choose] = useState<'Transcribe' | 'To English'>('Transcribe')
  const [files, ready] = useState(false)
  const [review, show] = useState<Review>()
  const [busy, loading] = useState<{ message: string; n: number }>()
  const abort = useRef<AbortController | null>(null)
  const [a, b] = region === 'Sequence' ? [0, p.duration] : p.range
  const rows = useMemo(
    () => d.lanes.filter((l) => d.items.some((q) => q.lane === l.id && hasAudio(d, q))),
    [d],
  )
  useEffect(() => {
    let open = true
    ready(false)
    installed(choice)
      .then((ok) => {
        if (open) ready(ok)
      })
      .catch(() => {})
    return () => {
      open = false
    }
  }, [choice])
  useEffect(() => () => abort.current?.abort(), [])
  async function start() {
    if (abort.current) return
    const ctrl = new AbortController()
    abort.current = ctrl
    const { signal } = ctrl
    warn('')
    p.pause()
    show(undefined)
    try {
      if (!rows.length) throw Error('Place audio or a movie with sound in the timeline first.')
      const pcm = await speechPCM(d, desk.w.media, a, b, track, signal, (n) =>
        loading({ message: 'Preparing audio on this device…', n: 0.12 * n }),
      )
      signal.throwIfAborted()
      loading({ message: 'Checking model…', n: 0.12 })
      const result = await transcribe(
        pcm,
        { size: choice, language, translate: method === 'To English' },
        local,
        signal,
        (message, n) => loading({ message, n: 0.12 + 0.88 * n }),
      )
      if (!result.segments.length)
        throw Error('No speech detected. Check the chosen range and track, or paste lyrics in Add text.')
      signal.throwIfAborted()
      const entries = refine(result.segments, pcm, width)
      show({
        entries,
        doc: d,
        offset: a,
        name: method === 'To English' ? 'English' : languageName(result.language),
      })
    } catch (e) {
      if (!signal.aborted)
        warn(
          e instanceof TypeError && /fetch/i.test(e.message)
            ? 'Model download unavailable. Check your connection or use a copy on this server.'
            : errorText(e).slice(0, 280),
        )
    } finally {
      abort.current = null
      loading(undefined)
      if (!signal.aborted) ready(await installed(choice).catch(() => false))
    }
  }
  function commit() {
    if (!review) return
    try {
      const frames = review.entries.filter((q) => q.text.trim())
      const style = captionStyle(d, preset)
      const rows = frames.map((q) => {
        const i = caption(d, nano(), q.text.trim(), q.start + review.offset, q.end - q.start)
        i.lyrics = {
          mode: 'Plain',
          color: '#ccff61',
          times: words(q.text).length === q.times.length ? q.times : undefined,
        }
        return applyCaptionStyle(i, style)
      })
      const { doc } = addCues(d, rows, undefined, review.name + ' captions')
      desk.s.edit(doc, 'Transcribe audio')
      show(undefined)
      go(doc.items[doc.items.length - rows.length])
    } catch (e) {
      warn(errorText(e))
    }
  }
  if (review)
    return (
      <div className="sub-fields">
        <div className="s-strip">
          <b className="grow">{review.name} · Review transcript</b>
          <button type="button" className="s-chip" onClick={() => show(undefined)}>
            <RotateCcw size={12} /> Start over
          </button>
        </div>
        <Help>
          Check the words and times against the recording. Blank lines will be skipped. Word times are
          estimated and can be refined in Timing.
        </Help>
        {d !== review.doc && (
          <div role="alert">The edit has changed. These times refer to the earlier mix.</div>
        )}
        <Select label="Appearance" values={presets} value={preset} set={appearance} />
        <button className="s-action" disabled={!review.entries.some((v) => v.text.trim())} onClick={commit}>
          <Check size={15} /> Add caption track
        </button>
        {review.entries.map(({ text, start, end }, k) => (
          <div key={k} className="sub-phrase">
            <button
              type="button"
              className="s-chip"
              onClick={() => {
                p.seek(review.offset + start)
                if (!p.running) void p.play()
              }}
            >
              <Play size={12} />
              {timecode(review.offset + start, d.fps)} · {round(end - start, 1)}s
            </button>
            <textarea
              aria-label={'Transcript line ' + (k + 1)}
              value={text}
              maxLength={2000}
              rows={2}
              onChange={(e) =>
                show({
                  ...review,
                  entries: review.entries.map((r, j) => (k === j ? { ...r, text: e.target.value } : r)),
                })
              }
            />
          </div>
        ))}
      </div>
    )
  if (demo)
    return (
      <div className="sub-fields">
        <Help>
          Turning speech into captions isn’t in the demo, because it downloads a model from another site. You can
          still type captions or import an SRT, VTT or LRC file.
        </Help>
      </div>
    )
  return (
    <div className="sub-fields">
      <div className="s-strip">
        <Mic2 size={16} />
        <b className="grow">Speech to text</b>
        <small>ON DEVICE</small>
      </div>
      {busy ? (
        <div className="sub-progress">
          <span role="status">{busy.message}</span>
          <progress value={busy.n} max={1} />
          <Help>Keep this tab open. Longer ranges can take several minutes.</Help>
          <button type="button" className="s-secondary" onClick={() => abort.current?.abort()}>
            Cancel transcription
          </button>
        </div>
      ) : (
        <>
          <Tabs
            label="Speech task"
            value={method}
            options={['Transcribe', 'To English'] as const}
            set={choose}
          />
          <label className="s-property">
            <span>Source audio</span>
            <select aria-label="Speech source" value={track} onChange={(e) => target(e.target.value)}>
              <option value="">Audible mix</option>
              {rows.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <Select
            label="Range"
            values={['Sequence', 'In / out'] as const}
            value={region}
            set={range}
            format={(v) =>
              v + ' · ' + timecode(v === 'Sequence' ? p.duration : p.range[1] - p.range[0], d.fps, false)
            }
          />
          <Select
            label="Spoken language"
            values={['', ...languagesByName]}
            value={language}
            set={speak}
            format={languageName}
          />
          <Slider
            label="Characters per line"
            value={width}
            set={(v) => reflow(Math.round(v))}
            min={12}
            max={90}
            reset={44}
          />
          <Select
            label="Whisper model"
            value={choice}
            values={sizes}
            set={select}
            format={(k) => sizeName[k]}
          />
          <div className="sub-model">
            <div className="s-strip">
              <HardDrive size={14} />
              <b className="grow">{files ? 'Saved in this browser' : 'Model source'}</b>
              {files && (
                <IconButton
                  label="Remove saved speech model"
                  icon={Trash2}
                  run={() =>
                    void uninstall(choice)
                      .then(() => ready(false))
                      .catch((e) => warn(errorText(e)))
                  }
                />
              )}
            </div>
            {!files && (
              <Select
                label="Load from"
                value={local ? 'This server only' : 'Hugging Face'}
                values={['This server only', 'Hugging Face'] as const}
                set={(v) => setLocal(v === 'This server only')}
              />
            )}
            <Help>
              {files
                ? 'The cached files are verified before each use.'
                : local
                  ? 'The host can install these files with the optional speech download. Switch to Hugging Face for a direct download.'
                  : 'Downloads verified model files from onnx-community on Hugging Face if absent here. This browser keeps them for next time when storage is available.'}
            </Help>
            <Help>
              <LockKeyhole size={12} /> Runs in this browser with a 15 MB speech engine. Transcription sends
              no audio to model providers. No API credit needed.
            </Help>
          </div>
          {b - a > 600 && <div role="alert">Set in and out points to select up to 10 minutes at a time.</div>}
          {!rows.length && <Help>Add a clip with audio first.</Help>}
          <button
            type="button"
            disabled={!rows.length || b <= a || b - a > 600}
            className="s-action"
            onClick={() => void start()}
          >
            {!files && !local ? (
              <>
                <Download size={15} />
                Download and transcribe
              </>
            ) : (
              <>
                <Mic2 size={15} />
                Transcribe on device
              </>
            )}
          </button>
          <Help>
            Best with a single speaking voice. Music, singing and background noise can cause mistakes. Review
            before applying.
          </Help>
        </>
      )}
    </div>
  )
}
