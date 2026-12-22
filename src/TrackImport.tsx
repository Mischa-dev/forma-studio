import { useEffect, useState, useRef, useMemo } from 'react'
import { readable } from './look/look'
import {
  Music2,
  Check,
  ChevronRight,
  LoaderCircle,
  Play,
  FileUp,
  AudioLines,
  Piano,
  Drum,
  Import,
  RefreshCw,
  Search,
} from 'lucide-react'
import { type Project, type Track, type Clip } from './model'
import { meter, timing } from './conductor'
import type { S } from './ui'
import { home } from './home'
import { engine } from './audio'
import { makePattern } from './music'
import { readProject } from './media'
import { validateProject, LOCAL_LIMIT } from './validate'
import { copyTracks, type TrackCopy, baseCopy, relativeRoot, regionRef } from './trackTransfer'
import { loopProject } from './range'
import { errorText, round, sizeText } from './suite/model'
import { projects, type Available } from './suite/links'
import { songSource } from './suite/storage'
import { Modal, Tabs, Num, IconButton, Help } from './suite/widgets'
import './suite/workspace.css'
import './trackImport.css'

type Result = ReturnType<typeof copyTracks>
type Source = { id: string; value: Project }
const withAudio = (t: Track) => t.instrument === 'audio' || t.clips.some((c) => c.audio)
function Option({
  name,
  checked,
  toggle,
  disabled = false,
}: {
  name: string
  checked: boolean
  toggle: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label>
      <input
        type="checkbox"
        aria-label={name}
        checked={checked}
        onChange={(e) => toggle(e.target.checked)}
        disabled={disabled}
      />
      {name}
    </label>
  )
}
function length(p: Project, c: Clip) {
  return meter(p).position(c.start) + ' · ' + round(timing(p).span(c.start, c.start + c.duration), 2) + ' s'
}
function auditionSong(result: Result, context: boolean) {
  const { song, tracks, buses, at, end } = result
  const included = new Set(tracks.map((t) => t.id))
  const p = {
    ...song,
    tracks: (context ? song.tracks : tracks).map((t) =>
      included.has(t.id)
        ? { ...t, solo: false, mute: false, clips: t.clips.map((c) => ({ ...c, muted: false })) }
        : { ...t, solo: false },
    ),
    buses: (context ? song.buses : buses)?.map((b) => ({
      ...b,
      solo: false,
      mute: buses.some((src) => src.id === b.id) ? false : b.mute,
    })),
  }
  if (at === end) {
    p.tracks = tracks.map((t) => (t.instrument === 'audio' ? t : { ...t, clips: [makePattern(t, p, 0, 2)] }))
    return { ...p, loopStart: 0, loopEnd: meter(p).start(2) }
  }
  const first = Math.min(...tracks.flatMap((t) => t.clips.map((c) => c.start)))
  const start = Math.max(at, meter(song).floor(first))
  const to = Math.min(end, timing(song).advance(start, 20))
  return loopProject({ ...p, loopStart: start, loopEnd: to })
}
function Listen({ result, mode }: { result: Result; mode: TrackCopy['scope'] }) {
  const [context, include] = useState(false),
    [source, url] = useState(''),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const ref = useRef<HTMLAudioElement>(null)
  const current = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const audio = ref.current
    return () => {
      audio?.pause()
      if (source) URL.revokeObjectURL(source)
    }
  }, [source])
  useEffect(() => {
    url('')
    wait(false)
    warn('')
    return () => {
      current.current?.abort()
    }
  }, [result, context])
  async function audition() {
    if (busy) {
      current.current?.abort()
      wait(false)
      return
    }
    const controller = (current.current = new AbortController())
    wait(true)
    warn('')
    try {
      const plan = auditionSong(result, context)
      const wav = await engine.render(plan, { fixed: true, bits: 16, signal: controller.signal, rate: 44100 })
      controller.signal.throwIfAborted()
      url(URL.createObjectURL(wav))
    } catch (e) {
      if (!controller.signal.aborted) warn(errorText(e))
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  return (
    <>
      <div className="tc-preview s-strip">
        {source ? (
          <audio ref={ref} src={source} controls autoPlay loop aria-label="Import preview" />
        ) : (
          <button
            className="s-secondary grow"
            type="button"
            aria-label={busy ? 'Cancel audition' : 'Preview import'}
            onClick={() => void audition()}
          >
            {busy ? (
              <>
                <LoaderCircle size={15} />
                Cancel
              </>
            ) : (
              <>
                <Play size={14} />
                {mode === 'Instruments' ? 'Play pattern' : 'Preview import'}
              </>
            )}
          </button>
        )}
        {mode !== 'Instruments' && (
          <Tabs
            options={['Solo', 'In context']}
            value={context ? 'In context' : 'Solo'}
            set={(q) => include(q === 'In context')}
          />
        )}
      </div>
      {error && <span role="alert">{error}</span>}
    </>
  )
}
function Transfer({ s, source }: S & { source: Source }) {
  const p = source.value,
    d = s.project,
    grid = meter(d)
  const [o, set] = useState<TrackCopy>(() => ({ ...baseCopy, at: s.beat() }))
  const [warning, warn] = useState(''),
    [query, find] = useState('')
  const apply = (next: Partial<TrackCopy>) => {
    set((o) => ({ ...o, ...next }))
    warn('')
  }
  const [expanded, fold] = useState<Record<string, boolean>>({})
  const showRegions = o.scope === 'Regions',
    strip = o.scope === 'Instruments'
  const regionKeys = o.regions || []
  function toggleIds(ids: string[], all = false) {
    const idsNow = showRegions ? regionKeys : o.ids
    const n = new Set(all ? [] : idsNow)
    const remove = ids.every((k) => n.has(k))
    for (const key of ids) {
      if (remove) n.delete(key)
      else n.add(key)
    }
    apply(showRegions ? { regions: [...n] } : { ids: [...n] })
  }
  const views = p.tracks.flatMap((t) => {
    const clips = showRegions
      ? t.clips.filter((c) => (c.name + ' ' + t.name).toLowerCase().includes(query.trim().toLowerCase()))
      : t.clips
    if (
      showRegions
        ? !clips.length
        : !(t.name + ' ' + t.instrument).toLowerCase().includes(query.trim().toLowerCase())
    )
      return []
    return [{ t, clips }]
  })
  const { result, error } = useMemo(() => {
    if (!(showRegions ? regionKeys : o.ids).length) return {}
    try {
      return { result: copyTracks(p, d, o) }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [o, p, d])
  const raw = useMemo(() => {
    if (!result) return 0
    const set = new Set(
      result.tracks.flatMap((t) => [
        t.sampler?.audio,
        ...(t.zones || []).map((z) => z.sample.audio),
        ...(t.pads || []).map((p) => p.sample?.audio),
        ...t.clips.map((c) => c.audio),
      ]),
    )
    let bytes = 0
    for (const v of set) if (v?.startsWith('data:')) bytes += v.length * 0.75
    return bytes
  }, [result])
  const root = relativeRoot(p.key, d.key)
  const options = (
    k: 'mix' | 'automation' | 'routing' | 'markers' | 'harmony' | 'chords' | 'pitchAudio',
    name: string,
    disabled = false,
  ) => (
    <Option
      key={k}
      name={name}
      checked={!disabled && o[k]}
      disabled={disabled}
      toggle={(v) => apply({ [k]: v })}
    />
  )
  const [busy, lock] = useState(false)
  async function commit() {
    if (!result || busy) return
    warn('')
    lock(true)
    try {
      const changed =
        home.hosted && source.id !== 'file' && !(await projects()).some((r) => r.id === source.id)
      if (changed) throw Error('You no longer have access to the source song.')
      if (s.current.current !== d) throw Error('The destination changed. Check the preview and try again.')
      validateProject(result.song, s.room || home.hosted ? undefined : LOCAL_LIMIT, d)
      s.edit(result.song)
      const t = result.tracks[0]
      s.choose(t, t.clips[0])
      s.scrollTrack(t.id)
      if (!strip) s.seek(result.at)
      s.show('')
      s.tell(
        'Added ' +
          result.tracks.length +
          ' ' +
          (result.tracks.length === 1 ? 'track' : 'tracks') +
          (strip ? '' : ' · ' + result.added + ' regions'),
      )
    } catch (e) {
      warn(errorText(e))
    } finally {
      lock(false)
    }
  }
  const count = showRegions ? regionKeys.length : o.ids.length
  return (
    <div className="tc-layout">
      <div className="tc-left">
        <Tabs
          label="What to copy"
          options={['Tracks', 'Regions', 'Loop', 'Instruments']}
          value={o.scope}
          set={(scope) => apply({ scope })}
        />
        <div className="tc-filter">
          <div className="s-find">
            <Search size={14} />
            <input
              type="search"
              aria-label="Filter tracks"
              placeholder={showRegions ? 'Find a region' : 'Find a track'}
              value={query}
              onChange={(e) => find(e.target.value)}
            />
          </div>
          <button
            className="s-chip"
            disabled={!views.length}
            onClick={() =>
              toggleIds(
                views.flatMap(({ t, clips }) => (showRegions ? clips.map((c) => regionRef(t, c)) : [t.id])),
              )
            }
          >
            All
          </button>
          <button className="s-chip" disabled={!count} onClick={() => toggleIds([], true)}>
            Clear
          </button>
        </div>
        <div className="tc-tracks">
          {views.map(({ t, clips }) => {
            const labels = showRegions ? clips.map((c) => regionRef(t, c)) : [t.id]
            const checked = showRegions
              ? labels.filter((k) => regionKeys.includes(k)).length
              : o.ids.includes(t.id)
                ? 1
                : 0
            const Icon = withAudio(t) ? AudioLines : t.instrument === 'drums' ? Drum : Piano
            const open = showRegions && expanded[t.id] !== false
            const n =
              o.scope === 'Loop'
                ? clips.filter((c) => c.start < p.loopEnd && c.start + c.duration > p.loopStart).length
                : clips.length
            return (
              <section key={t.id}>
                <div className="tc-row">
                  {showRegions && (
                    <IconButton
                      label={(open ? 'Collapse ' : 'Expand ') + t.name}
                      icon={ChevronRight}
                      size={13}
                      cls={open ? 'tc-open' : ''}
                      run={() => fold({ ...expanded, [t.id]: !open })}
                    />
                  )}
                  <button
                    className="tc-track"
                    aria-label={'Copy track ' + t.name}
                    aria-pressed={!!checked}
                    onClick={() => toggleIds(labels)}
                  >
                    <i style={{ color: readable(t.color) }}>
                      <Icon size={16} />
                    </i>
                    <span>
                      {t.name}
                      <small>
                        {t.kitName || t.sampler?.name || t.instrument}
                        {!strip && ' · ' + n + (n === 1 ? ' region' : ' regions')}
                        {t.fx?.length ? ' · ' + t.fx.length + ' FX' : ''}
                      </small>
                    </span>
                    <b>{checked > 0 && (checked === labels.length ? <Check size={13} /> : <span />)}</b>
                  </button>
                </div>
                {open &&
                  clips.map((c) => (
                    <button
                      key={c.id}
                      className="tc-track tc-region"
                      aria-label={'Copy region ' + c.name}
                      aria-pressed={regionKeys.includes(regionRef(t, c))}
                      onClick={() => toggleIds([regionRef(t, c)])}
                    >
                      <span>
                        {c.name}
                        <small>{length(p, c)}</small>
                      </span>
                      <b>{regionKeys.includes(regionRef(t, c)) && <Check size={13} />}</b>
                    </button>
                  ))}
              </section>
            )
          })}
          {!views.length && <Help>No matching {showRegions ? 'regions' : 'tracks'}.</Help>}
        </div>
        <Help>
          {o.scope === 'Loop'
            ? 'Source loop · ' + meter(p).position(p.loopStart) + ' – ' + meter(p).position(p.loopEnd)
            : showRegions
              ? 'The first selected region starts at the insertion point. Spacing between regions is retained.'
              : strip
                ? 'Bring instruments, pads and sound settings into empty channels. Preview plays a short test pattern.'
                : 'Bring over complete tracks, including the space before the first note.'}
        </Help>
      </div>
      <div className="tc-right">
        <div className="tc-dest">
          <span>
            Into <strong title={d.name}>{d.name}</strong>
          </span>
          <small>
            {d.bpm} BPM · {d.key}
          </small>
        </div>
        {!strip && (
          <>
            <Tabs
              label="Import timing"
              options={['Beat grid', 'Keep time', 'Fit loop']}
              value={o.clock}
              set={(clock) => apply({ clock })}
            />
            {o.clock === 'Fit loop' ? (
              <Help>
                Fit to bars {round(grid.barsAt(d.loopStart) + 1, 2)} – {round(grid.barsAt(d.loopEnd) + 1, 2)}{' '}
                of this song.
              </Help>
            ) : (
              <div className="s-strip">
                <Num
                  compact
                  label="Start bar"
                  caption="Bar"
                  value={grid.barsAt(o.at) + 1}
                  min={1}
                  max={grid.barsAt(32768) + 1}
                  step={0.25}
                  set={(v) => apply({ at: grid.beatAt(v - 1) })}
                />
                <button className="s-chip" onClick={() => apply({ at: s.beat() })}>
                  Playhead
                </button>
                <button className="s-chip" onClick={() => apply({ at: d.loopStart })}>
                  Loop start
                </button>
              </div>
            )}
            <Help>
              {o.clock === 'Keep time'
                ? 'Keep elapsed seconds across tempo changes.'
                : o.clock === 'Beat grid'
                  ? 'Follow the destination tempo, including changes.'
                  : 'Time-stretch the selection into the current loop.'}
            </Help>
            <div className="s-strip">
              <Num
                label="Transpose"
                value={o.pitch}
                unit="st"
                min={-36}
                max={36}
                set={(n) => apply({ pitch: Math.round(n) })}
                reset={0}
              />
              <button className="s-chip" aria-label="Match root" onClick={() => apply({ pitch: root })}>
                Match root {root > 0 ? '+' : ''}
                {root}
              </button>
            </div>
          </>
        )}
        <div className="tc-options">
          {options('mix', 'Mix & effects')}
          {options('routing', 'Groups & sends', !o.mix)}
          {!strip && (
            <>
              {options('automation', 'Automation')}
              {options('markers', 'Markers', !p.markers?.length)}
              {options('chords', 'Chord symbols', !p.chords?.length)}
              {options('harmony', 'Follow chords', !d.chords?.length && !o.chords)}
              {options('pitchAudio', 'Shift audio', !o.pitch)}
            </>
          )}
        </div>
        <div className="tc-footer">
          {result ? (
            <>
              <strong>
                {result.tracks.length} {result.tracks.length === 1 ? 'track' : 'tracks'}
                {!strip && ' · ' + result.added + ' regions · ' + round(result.seconds, 2) + ' s'}
                {result.buses.length > 0 && ' · ' + result.buses.length + ' buses'}
              </strong>
              {result.skipped > 0 && <Help>{result.skipped} overlapping chord symbols skipped.</Help>}
              <Listen result={result} mode={o.scope} />
            </>
          ) : (
            !error && <Help>Choose {showRegions ? 'regions' : 'tracks'} to preview the import.</Help>
          )}
          {!!raw && (
            <Help>Includes {sizeText(raw)} of original audio, including material outside edits.</Help>
          )}
          {(warning || error) && <span role="alert">{warning || error}</span>}
          <button
            className="s-action"
            type="button"
            disabled={!result || busy}
            onClick={() => void commit()}
            aria-label="Import selected tracks"
          >
            <Import size={15} />
            Import {strip ? 'instruments' : 'tracks'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function TrackImport({ s }: S) {
  const [rows, list] = useState<Available[]>([])
  const [source, open] = useState<Source>(),
    [busy, wait] = useState(true),
    [err, warn] = useState('')
  const seq = useRef(0)
  async function read(id: string, file?: File) {
    const n = ++seq.current
    wait(true)
    warn('')
    open(undefined)
    try {
      if (!id) {
        const skip = home.hosted ? s.room : s.deviceId
        const options = (await projects()).filter((v) => v.kind === 'studio' && v.id !== skip)
        if (n !== seq.current) return
        list(options)
        id = options[0]?.id
        if (!id) return
      }
      const value = file
        ? readProject(await file.text())
        : validateProject((await songSource(id)).music, LOCAL_LIMIT)
      if (n === seq.current) open({ id, value })
    } catch (e) {
      if (n === seq.current) warn(errorText(e))
    } finally {
      if (n === seq.current) wait(false)
    }
  }
  useEffect(() => {
    void read('')
    return () => {
      ++seq.current
    }
  }, [])
  const song = source?.value
  return (
    <Modal
      title="Import tracks"
      subtitle="FORMA  /  MUSIC"
      width={846}
      cls="tc-modal"
      close={() => s.show('')}
    >
      <div className="tc-source">
        <Music2 size={18} />
        {rows.length ? (
          <select
            className="grow"
            aria-label="Source song"
            value={source?.id || ''}
            disabled={busy}
            onChange={(e) => void read(e.target.value)}
          >
            {!source && <option value="">Choose a song</option>}
            {source?.id === 'file' && <option value="file">{source.value.name}</option>}
            {rows.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        ) : (
          <b>{song?.name || 'Song library'}</b>
        )}
        {song && (
          <small>
            {song.bpm} BPM · {song.key}
          </small>
        )}
        <IconButton
          label="Refresh songs"
          run={() => void read('')}
          disabled={busy}
          icon={RefreshCw}
          size={14}
        />
        <label className="s-secondary">
          <FileUp size={14} />
          Open .forma
          <input
            aria-label="Open .forma file"
            type="file"
            accept=".json,.forma"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) {
                if (f.size > 240 * 1024 * 1024) warn('Choose a smaller .forma project.')
                else void read('file', f)
              }
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {busy ? (
        <div className="tc-empty">
          <LoaderCircle size={21} /> Reading song…
        </div>
      ) : source ? (
        <Transfer s={s} key={source.id} source={source} />
      ) : (
        <div className="tc-empty">
          <Music2 size={25} />
          <strong>Bring parts of another song into this one</strong>
          <Help>Open a .forma project above or save a second song in your library.</Help>
        </div>
      )}
      {err && <span role="alert">{err}</span>}
    </Modal>
  )
}
