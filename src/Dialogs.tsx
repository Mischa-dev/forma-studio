import { layouts } from './keymap'
import { describeHistory, trackChoices } from './historyMerge'
import type { Project } from './model'
import MicSetup from './recorder/MicSetup'
import { inputSettings, setInput } from './recorder/input'
import PreferencesPanel, { ToolChooser } from './Preferences'
import PrintStems from './StemOptions'
import { Access, Destination } from './Access'
import { ProjectNotes } from './StudioLibrary'
import { House } from './House'
import { home } from './home'
import { demo } from './demo/flag'
import { songTemplates, styleTemplates } from './start/songs'
import { startTour } from './start/tour'
import { useState, useMemo, useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  AudioLines,
  Orbit,
  MicVocal,
  Plug,
  Mic,
  Music,
  KeyboardMusic,
  Download,
  FileMusic,
  FolderOpen,
  Copy,
  Trash2,
  Check,
  Users,
  UsersRound,
  Link,
  VolumeX,
  X,
  Scissors,
  Repeat2,
  ChevronRight,
  Sparkles,
  Gem,
  type LucideIcon,
} from 'lucide-react'
import { SaveWays } from './SaveWays'
import { Btn, type S, instruments, studioStarters } from './ui'
import { catalog } from './instruments'
import { uid, type Instrument } from './model'
import { deleteVersion, restoreVersion, saveVersion, listVersions, type Snapshot } from './library'
import { type Dialog } from './studio'
import type { BeatUnit } from './model'
import { meter } from './conductor'
import { masterLabel } from './master/chain'

function Option({
  label,
  info,
  icon: Icon,
  run,
  disabled,
}: {
  label: string
  info: string
  icon: LucideIcon
  run: () => void
  disabled?: boolean
}) {
  return (
    <button type="button" className="option" onClick={run} disabled={disabled}>
      <Icon size={20} />
      <span>
        <b>{label}</b>
        <small>{info}</small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
function Share({ s }: S) {
  const [notesOpen, setNotesOpen] = useState(false)
  const [copied, set] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [hosts, setHosts] = useState<string[]>([])
  const [host, setHost] = useState('')
  useEffect(() => {
    if (home.hosted || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return
    fetch('/api/lan')
      .then((response) => response.json())
      .then((data) => {
        if (Array.isArray(data.hosts) && data.hosts.length) {
          setHosts(data.hosts)
          setHost(data.hosts[0])
        }
      })
      .catch(() => {})
  }, [])
  const link = host ? 'http://' + host + location.pathname + location.search + location.hash : location.href
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      set(true)
      setTimeout(() => set(false), 2400)
    } catch {
      input.current?.select()
      s.tell('Link selected. Press Ctrl or ⌘ and C to copy.')
    }
  }
  if (home.hosted && !s.room) return <House s={s} />
  if (!s.room)
    return (
      <>
        <p>
          Everyone with the link can edit tracks and recordings. Live playing stays local unless you enable
          live notes.
        </p>
        <label>
          Your nickname
          <input
            maxLength={28}
            value={s.name}
            onChange={(e) => s.setName(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <div className="hint">
          {location.hostname.endsWith('.preview.chatgpt.site')
            ? 'This preview is private to your account. Run the downloaded studio on your computer to invite someone else. '
            : ''}
          Share only with people you trust. Sessions end 30 minutes after everyone leaves or when the server
          stops. Export a project copy to keep your work.
        </div>
        <button type="button" className="primary" onClick={s.share} disabled={!s.name.trim()}>
          <Users size={17} />
          Start session
        </button>
      </>
    )
  const expired = ['Room full', 'Room not found', 'Sync error'].includes(s.status)
  return (
    <>
      <div className="session-status">
        <b>{s.status}</b>
        {s.status === 'Live' && <span>{s.peers.length + 1} connected</span>}
      </div>
      {expired ? (
        <p>
          We couldn’t sync this session. Check the invite, room capacity and shared audio limit of 32 MiB.
          Export any unsaved work before leaving.
        </p>
      ) : (
        <>
          {home.hosted && <Access song={s.room} />}
          <p>
            {home.hosted
              ? 'Changes save automatically while Live.'
              : 'Keep the invite private. Anyone who can open it can edit the song. Save a project copy before you finish.'}
          </p>
          {hosts.length > 0 && (
            <label>
              Invite address
              <select
                value={host}
                onChange={(e) => {
                  setHost(e.target.value)
                  set(false)
                }}
              >
                {hosts.map((value) => (
                  <option key={value} value={value}>
                    Local network · {value}
                  </option>
                ))}
                <option value="">This computer only</option>
              </select>
            </label>
          )}
          <div className="hbox">
            <input
              ref={input}
              aria-label="Session link"
              readOnly
              onClick={(e) => e.currentTarget.select()}
              value={link}
            />
            <button type="button" className="primary" onClick={copy} disabled={s.status !== 'Live'}>
              {copied ? <Check size={15} /> : <Link size={15} />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <div className="hint">
            {home.hosted
              ? 'Copying a link does not change who has access.'
              : host
                ? 'Use this address only on trusted Wi-Fi. HTTP is unencrypted. Device permissions on a second computer require HTTPS.'
                : location.hostname === 'localhost' || location.hostname === '127.0.0.1'
                  ? 'This link works on this computer. On a trusted Wi-Fi network, replace localhost with your host’s local IP. Use HTTPS for MIDI and microphones on both devices.'
                  : location.hostname.endsWith('trycloudflare.com')
                    ? 'Everyone needs access to this temporary tunnel.'
                    : 'Both people need access to the server. An account-only preview link works only for the owner.'}
          </div>
          <div>
            <label className="checkbox">
              <input type="checkbox" checked={s.liveNotes} onChange={s.toggleLiveNotes} />
              Share and hear live notes
            </label>
            <p className="follow-description">
              Each player turns this on to play together. Off by default when you join or reload.
              Recorded tracks are always shared.
            </p>
          </div>
          <div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={s.follow}
                disabled={s.status !== 'Live'}
                onChange={s.toggleFollow}
              />
              Follow playback
            </label>
            <p className="follow-description">
              When someone plays, pauses or stops, follow them here. Timing depends on your connection.
            </p>
          </div>
          <p>
            <strong>{s.name} (you)</strong>
            {s.peers.map((name, i) => (
              <span key={i}> · {name}</span>
            ))}
          </p>
        </>
      )}
      {home.hosted && !expired && (
        <details onToggle={(e) => setNotesOpen(e.currentTarget.open)}>
          <summary>Project notes</summary>
          {notesOpen && <ProjectNotes id={s.room} />}
        </details>
      )}
      <div className="actions">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            s.leave()
            s.show('')
          }}
        >
          {s.guest ? 'Return to local draft' : 'Leave session'}
        </button>
        <button type="button" className="primary" onClick={() => s.saveFile('forma')}>
          Download project
        </button>
      </div>
    </>
  )
}
function Versions({ s }: S) {
  const [comparison, compare] = useState<{ title: string; song: Project; baseline: Project; beat: number }>()
  const [part, pickPart] = useState(0)
  const [clip, pickClip] = useState(-1)
  const old = comparison?.song.tracks[part]
  const [preview, listen] = useState<{ label: string; url: string }>()
  const changes = useMemo(
    () => comparison && describeHistory(s.project.tracks, comparison.song.tracks),
    [s.project, comparison],
  )
  const choices = old ? trackChoices(s.project, old) : []
  const stale = comparison && s.project !== comparison.baseline
  async function hear(saved: boolean) {
    if (!comparison || saving || s.recording || s.current.current !== comparison.baseline) return
    if (s.playing) s.stop(false, false)
    setSaving(true)
    listen(undefined)
    try {
      const { excerpt } = await import('./sdk/capture')
      const source = saved ? comparison.song : comparison.baseline
      const wav = await excerpt(source, comparison.beat)
      if (s.current.current === comparison.baseline)
        listen({
          label: (saved ? 'Saved' : 'Current') + ' · ' + wav.label,
          url: 'data:audio/wav;base64,' + wav.data,
        })
    } catch (e) {
      s.tell((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  async function merge(title: string) {
    if (!comparison || !old || saving || s.recording) return
    setSaving(true)
    try {
      const { validateProject } = await import('./validate')
      const current = s.current.current
      if (current !== comparison.baseline) throw Error('The song changed. Choose Recover part again.')
      const option = trackChoices(current, old).find((x) => x.title === title)
      if (!option) throw Error('Use a matching track or copy as a muted track.')
      const next = { ...current, tracks: current.tracks.map((x) => (x.id === old.id ? option.revised : x)) }
      validateProject(next, s.room ? undefined : Infinity)
      if (s.edit(next)) {
        s.show('')
        s.tell('Restored ' + title + ' only · Undo to return')
      }
    } catch (e) {
      s.tell((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  async function recover() {
    if (!old || !comparison) return
    setSaving(true)
    try {
      const { copyTracks, baseCopy, regionRef } = await import('./trackTransfer')
      const { validateProject } = await import('./validate')
      const { song, tracks } = copyTracks(comparison.song, s.current.current, {
        ...baseCopy,
        scope: clip >= 0 ? 'Regions' : old.clips.length ? 'Tracks' : 'Instruments',
        ids: [old.id],
        regions: clip >= 0 ? [regionRef(old, old.clips[clip])] : [],
        at: clip >= 0 ? old.clips[clip].start : 0,
      })
      const recovered = {
        ...tracks[0],
        mute: true,
        solo: false,
        name: ('Recovered · ' + old.name).slice(0, 80),
      }
      const next = { ...song, tracks: song.tracks.map((t) => (t === tracks[0] ? recovered : t)) }
      validateProject(next, s.room ? undefined : Infinity)
      if (s.edit(next)) {
        s.choose(recovered, recovered.clips[0])
        s.scrollTrack(recovered.id)
        s.show('')
        s.tell('Added as a muted track · Unmute to compare')
      }
    } catch (e) {
      s.tell((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const [versions, update] = useState<Snapshot[]>([])
  const [remove, setRemove] = useState('')
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const error = () => s.tell('Saved versions couldn’t be read. Reload the page and try again.')
  const refresh = () => listVersions().then(update).catch(error)
  useEffect(() => {
    refresh()
  }, [])
  async function save() {
    setSaving(true)
    try {
      await saveVersion(s.project, title.trim() || 'Snapshot')
      setTitle('')
      await refresh()
      s.tell('Saved on this device')
    } catch {
      error()
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <p>
        Keep alternate arrangements here. These versions stay in this browser.{' '}
        {s.room ? 'Opening a version leaves the session.' : 'Export a copy to use it on another device.'}
      </p>
      <div className="hbox">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Version name"
          maxLength={60}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save()
            }
          }}
        />
        <button type="button" className="primary" onClick={save} disabled={saving}>
          Save version
        </button>
      </div>
      {comparison && old && (
        <div className="recover-track">
          <strong>
            {comparison.title} · {comparison.song.bpm} BPM · {comparison.song.key}
          </strong>
          <small>Tracks since this version: {changes}</small>
          {stale ? (
            <small>Song changed. Choose Recover part again to compare the latest mix.</small>
          ) : (
            <>
              <div className="hbox">
                <button type="button" disabled={saving || s.recording} onClick={() => void hear(false)}>
                  Hear current mix
                </button>
                <button type="button" disabled={saving || s.recording} onClick={() => void hear(true)}>
                  Hear saved mix
                </button>
              </div>
              {preview && (
                <>
                  <small>{preview.label}</small>
                  <audio controls autoPlay style={{ width: '100%', maxWidth: '100%' }} src={preview.url} />
                </>
              )}
            </>
          )}
          <select
            aria-label="Version track"
            value={part}
            onChange={(e) => {
              pickPart(+e.target.value)
              pickClip(-1)
            }}
          >
            {comparison.song.tracks.map((t, i) => (
              <option value={i} key={t.id}>
                {i + 1} · {t.name}
              </option>
            ))}
          </select>
          <select aria-label="Version region" value={clip} onChange={(e) => pickClip(+e.target.value)}>
            <option value={-1}>Entire track · {old.clips.length} regions</option>
            {old.clips.map((c, i) => (
              <option key={c.id} value={i}>
                {c.name} · beat {c.start + 1}
              </option>
            ))}
          </select>
          <small>
            {old.kitName || old.instrument} · {old.fx?.length || 0} inserts · Added to this project at its
            original beat. Other tracks stay intact.
          </small>
          {!stale &&
            choices.map((option) => (
              <div key={option.title}>
                <button
                  type="button"
                  disabled={saving || s.recording}
                  onClick={() => void merge(option.title)}
                >
                  Restore {option.title} only
                </button>
                <small> {option.detail}</small>
              </div>
            ))}
          <button type="button" className="primary" disabled={saving || s.recording} onClick={recover}>
            Copy as muted track
          </button>
        </div>
      )}
      {versions.length === 0 ? (
        <div className="hint">No saved versions on this device yet.</div>
      ) : (
        <div className="versions">
          {versions.map((row) => (
            <div key={row.id}>
              <button
                type="button"
                onClick={() =>
                  restoreVersion(row.id)
                    .then(async (p) => (p ? s.load(p) : error()))
                    .catch(error)
                }
              >
                <strong>
                  {row.project} · {row.title}
                </strong>
                <small>
                  {new Date(row.saved).toLocaleString()} · {row.tracks} tracks
                </small>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true)
                  try {
                    const song = await restoreVersion(row.id)
                    if (!song) return error()
                    pickPart(0)
                    pickClip(-1)
                    listen(undefined)
                    compare({ title: row.title, song, baseline: s.current.current, beat: s.beat() })
                  } catch {
                    error()
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                Recover part
              </button>
              {remove === row.id ? (
                <button type="button" onClick={() => deleteVersion(row.id).then(refresh).catch(error)}>
                  Confirm delete
                </button>
              ) : (
                <Btn label="Delete version" icon={Trash2} size={14} onClick={() => setRemove(row.id)} />
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
const titles: Record<Dialog, string> = {
  players: 'Session players',
  preferences: 'Studio settings',
  tools: 'Tools',
  position: 'Go to bar',
  orbit: 'Orbit',
  monk: 'MonkSynth',
  plugin: 'Plugins on this computer',
  rides: 'Write automation',
  folder: '',
    '': '',
  elsewhere: 'Open in another workspace',
  review: 'Project notes',
  copyTracks: 'Import tracks',
  repair: 'Audio repair',
  drumHits: 'Hits to MIDI',
  split: 'Split into parts',
  stems: 'Bring in your stems',
  master: 'Master your song',
  chords: 'Find chords',
  release: 'Release kit',
  linkVideo: 'Score to picture',
  shelf: 'Media shelf',
  mood: 'Moodboards',
  code: 'Code',
  library: 'Library',
  send: 'Send to a workspace',
  transfer: 'Media transfer',
  find: 'Find a command',
  add: 'Add track',
  record: 'Record a take',
  midi: 'MIDI devices',
  export: 'Save or share',
  help: 'Workspace guide',
  project: 'Rename project',
  new: 'New project',
  demo: 'Open Neon Drift',
  timing: 'Project settings',
  tempoMap: 'Tempo map',
  harmony: 'Chord track',
  track: 'Track settings',
  clip: 'Clip settings',
  house: 'Server projects',
  share: 'Live session',
  marker: 'Arrangement marker',
  versions: 'Version history',
}
export default function Dialogs({ s }: S) {
  const close = () => s.show('')
  const p = s.project,
    t = s.track,
    c = s.clip,
    d = s.dialog
  const [starter, selectStarter] = useState('')
  const [pattern, setPattern] = useState(false)
  const [more, showMore] = useState(false)
  const [count, countBars] = useState(s.prefs.count)
  const [punch, punchMode] = useState(() => inputSettings().punch)
  const tapped = useRef<number[]>([])
  const [tempo, setTempo] = useState(String(p.bpm))
  const tap = () => {
    const now = performance.now()
    const times = tapped.current
    if (now - (times.at(-1) || 0) > 3000) times.length = 0
    times.push(now)
    if (times.length > 8) times.shift()
    if (times.length >= 2)
      setTempo(
        String(Math.min(400, Math.max(20, Math.round((60000 * (times.length - 1)) / (now - times[0]))))),
      )
    else s.tell('Tap again on the next beat')
  }
  const point = p.markers?.find((m) => m.id === s.markerId)
  const [color, setColor] = useState(d === 'marker' ? point?.color || '#b09aff' : t.color)
  const [busy, setBusy] = useState(false)
  const [advanced, expand] = useState(false)
  const [bits, depth] = useState<16 | 24 | 32>(24)
  const [rate, hz] = useState<44100 | 48000>(44100)
  const [target, loudness] = useState<-14 | -10 | -16 | null>(null)
  const [fixed, range] = useState(false)
  const [printing, setPrinting] = useState(false)
  const made = masterLabel(p)
  const panel = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const from = document.activeElement
    if (!panel.current?.contains(from)) panel.current?.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      if (from instanceof HTMLElement && from.isConnected && (!now || now === document.body)) from.focus({ preventScroll: true })
    }
  }, [])
  /** Tab goes round inside the window, never to the song behind it. */
  function stay(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== 'Tab') return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex="0"]')].filter(
      (el) => !el.matches(':disabled') && el.tabIndex >= 0 && el.getClientRects().length,
    )
    const at = document.activeElement
    const edge = e.shiftKey ? all[0] : all.at(-1)
    if (at !== edge && !(e.shiftKey && at === e.currentTarget)) return
    e.preventDefault()
    ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
  }
  const recTrack = p.tracks.find((a) => a.id === s.arm) || t
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (key: string) => String(form.get(key) || '').trim()
    if (d === 'position') {
      s.seek(Math.min(32768, meter(p).start(Number(value('bar')) - 1)))
      close()
      return
    }
    if (d === 'preferences' || d === 'tools') return
    const name = value('name')
    if (d === 'project' && name) s.patch({ name })
    if (d === 'new' && name) {
      const template = [...songTemplates, ...styleTemplates].find((t) => t.id === starter)?.make()
      s.load(
        template ? { ...template, name: name === 'Untitled' ? template.name : name } : { ...s.blank(), name },
        Number(value('folder')),
      )
      return
    }
    if (d === 'demo') {
      s.load(s.demo())
      return
    }
    if (d === 'track' && name) s.modTrack(t, { name, color })
    if (d === 'clip' && c && name) s.modClip(t, c, { name })
    if (d === 'marker' && name) {
      const beat = meter(p).start(Number(value('bar')) - 1)
      const rest = (p.markers || []).filter((m) => m.id !== s.markerId)
      if (rest.some((m) => m.beat === beat)) {
        s.tell('That bar already has a marker.')
        return
      }
      if (rest.length >= 1024) {
        s.tell('The song already has 1,024 markers.')
        return
      }
      s.patch({
        markers: [...rest, { id: point?.id || uid(), name, color, beat }].sort((a, b) => a.beat - b.beat),
      })
    }
    if (d === 'timing') {
      const beats = Number(value('beats'))
      const start = Number(value('loopStart')) - 1,
        end = Number(value('loopEnd'))
      if (end <= start) {
        s.tell('The last bar must follow the start of the loop.')
        return
      }
      const unit = Number(value('unit')) as BeatUnit
      const changes = { bpm: Number(value('bpm')), beats, beatUnit: unit, key: value('key') }
      const grid = meter({ ...p, ...changes })
      const loopStart = grid.beatAt(start),
        loopEnd = grid.beatAt(end)
      if (loopEnd > 32768 || loopStart >= loopEnd) {
        s.tell('Choose a loop inside the project.')
        return
      }
      s.patch({ ...changes, loopStart, loopEnd })
      if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'map') {
        s.show('tempoMap')
        return
      }
    }
    close()
  }
  const name = (v: string) => (
    <label>
      Name
      <input
        name="name"
        autoComplete="off"
        required
        maxLength={48}
        defaultValue={v}
        autoFocus
        onFocus={(e) => e.target.select()}
      />
    </label>
  )
  const actions = (label: string) => (
    <div className="actions">
      <button type="button" className="secondary" onClick={close}>
        Cancel
      </button>
      <button className="primary" type="submit">
        {label}
      </button>
    </div>
  )
  const replace =
    !home.hosted && !s.room ? (
      <p>Your current song stays in Studio home. This opens a separate project on this device.</p>
    ) : (
      <p>
        {s.room
          ? 'Opening another project leaves this live session. '
          : 'The current song will be saved in Version history on this device. '}
        <button type="button" className="inline" onClick={() => s.saveFile('forma')}>
          Download a copy
        </button>{' '}
        to keep this version.
      </p>
    )
  let body: ReactNode
  switch (d) {
    case 'versions':
      body = <Versions s={s} />
      break
    case 'house':
      body = <House s={s} />
      break
    case 'share':
      body = <Share s={s} />
      break
    case 'export':
      body = printing ? (
        <PrintStems s={s} bits={bits} rate={rate} fixed={fixed} back={() => setPrinting(false)} />
      ) : (
        <>
          <SaveWays
            share={() => s.show('share')}
            send={() => s.show('send')}
          />
          <div className="options">
            <Option
              label={made ?? 'Master the song first'}
              info={made ? 'Listen again or change it' : 'Finish it in one step, so it’s loud and even everywhere'}
              icon={Gem}
              disabled={!!s.recording}
              run={() => s.show('master')}
            />
            <Option
              label="MP3"
              info="A small file to send or post anywhere · 320 kbps"
              icon={Music}
              run={() => s.saveFile('mp3', { rate, target, fixed })}
            />
            <Option
              label="Stereo WAV"
              info={
                (fixed ? 'Loop' : 'Full mix with effects') + ' · ' + rate / 1000 + ' kHz, ' + bits + '-bit'
              }
              icon={AudioLines}
              run={() => s.saveFile('wav', { bits, rate, target, fixed })}
            />
            <Option
              label="WAV stems"
              info={'Tracks, groups or sources · ' + rate / 1000 + ' kHz, ' + bits + '-bit'}
              icon={Download}
              run={() => setPrinting(true)}
            />
            <Option
              label="MIDI file"
              info="Instrument notes, tempo, meter and expression"
              icon={KeyboardMusic}
              run={() => s.saveFile('midi')}
            />
            <Option
              label="Forma project"
              info="Editable tracks, mix settings and recordings"
              icon={FileMusic}
              run={() => s.saveFile('forma')}
            />
          </div>
          <div className="hbox">
            <label>
              WAV depth
              <select value={bits} onChange={(e) => depth(+e.target.value as typeof bits)}>
                <option value={16}>16-bit PCM</option>
                <option value={24}>24-bit PCM</option>
                <option value={32}>32-bit float</option>
              </select>
            </label>
            <label>
              Sample rate
              <select value={rate} onChange={(e) => hz(+e.target.value as typeof rate)}>
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
              </select>
            </label>
          </div>
          <div className="hbox">
            <label>
              Loudness
              <select
                aria-label="Loudness"
                value={target ?? 0}
                onChange={(e) => loudness((+e.target.value as -10 | -14 | -16) || null)}
              >
                <option value={0}>Keep mix level</option>
                {[-16, -14, -10].map((n) => (
                  <option key={n} value={n}>
                    {n} LUFS
                  </option>
                ))}
              </select>
            </label>
            <label>
              Range
              <select aria-label="Range" value={fixed ? 1 : 0} onChange={(e) => range(e.target.value === '1')}>
                <option value={0}>Song + tails</option>
                <option value={1}>Loop only</option>
              </select>
            </label>
          </div>
          {target && (
            <p>Gain adjusts toward the target with a peak ceiling of −1 dBTP. Dynamics stay intact.</p>
          )}
        </>
      )
      break
    case 'add': {
      const starter = (program: number) => {
        const [, label, icon, info] = studioStarters.find(([p]) => p === program)!
        return (
          <Option
            key={program}
            label={label}
            info={info}
            icon={icon}
            run={() => s.addTrack(catalog[program].instrument, pattern, program)}
          />
        )
      }
      const basic = (kind: Instrument) => {
        const [label, icon, info] = instruments[kind]
        return <Option key={kind} label={label} info={info} icon={icon} run={() => s.addTrack(kind, pattern)} />
      }
      const [piano, strings, brass, fingers] = studioStarters.map(([program]) => program)
      body = (
        <>
          <div className="options pairs">
            <Option
              label="Voice or audio"
              info="Sing, play or bring in a recording"
              icon={Mic}
              run={() => s.addTrack('audio')}
            />
            {basic('drums')}
            {starter(piano)}
            {basic('guitar')}
            {starter(fingers)}
            {basic('lead')}
          </div>
          <button
            className="secondary"
            type="button"
            aria-expanded={more}
            onClick={() => showMore(!more)}
          >
            <ChevronRight size={16} className={more ? 'turned' : ''} /> {more ? 'Fewer instruments' : 'More instruments'}
          </button>
          {more && (
            <div className="options pairs">
              {starter(strings)}
              {starter(brass)}
              {basic('piano')}
              {basic('bass')}
              {basic('pad')}
              {basic('pluck')}
              <Option
                label="Orbit"
                info="Shape your own sound on a wavetable synth"
                icon={Orbit}
                run={() => s.orbit(true, pattern)}
              />
              <Option
                label="MonkSynth"
                info="A synth that sings like a choir of monks"
                icon={MicVocal}
                run={() => s.monk(true, pattern)}
              />
              {!demo && (
                <Option
                  label="Plugin on this computer"
                  info="Play a VST or Audio Unit you already own"
                  icon={Plug}
                  run={() => s.plugin(true, pattern)}
                />
              )}
            </div>
          )}
          <label className="checkbox">
            <input type="checkbox" checked={pattern} onChange={(e) => setPattern(e.target.checked)} />
            Start with a four-bar MIDI pattern
          </label>
          <div className="add-else">
            <button className="secondary" type="button" onClick={() => s.openSounds('Instruments')}>
              <KeyboardMusic size={16} /> Browse every sound
            </button>
            <button className="secondary" type="button" onClick={() => s.show('players')}>
              <UsersRound size={16} /> Session players
            </button>
            <button className="secondary" type="button" onClick={() => s.pickFile()}>
              <FolderOpen size={16} /> Open a file
            </button>
          </div>
        </>
      )
      break
    }
    case 'record':
      body = (
        <>
          <p>
            Press Space to finish. Overlapping takes get their own tracks. Combine the best passages in Takes.
          </p>
          <div className="hbox">
            <label>
              Count-in
              <select value={count} onChange={(e) => {
                  countBars(+e.target.value)
                  s.updatePrefs({ ...s.prefs, count: +e.target.value })
                }}>
                <option value="0">Off</option>
                <option value="1">1 bar</option>
                <option value="2">2 bars</option>
              </select>
            </label>
            <label>
              Record range
              <select value={punch ? 1 : 0} onChange={(e) => {
                  punchMode(e.target.value === '1')
                  setInput({ punch: e.target.value === '1' })
                }}>
                <option value="0">From playhead</option>
                <option value="1">Punch into loop</option>
              </select>
            </label>
          </div>
          {punch && (
            <p>
              Start at the loop’s first beat and stop automatically after one pass. Shift-drag the ruler to
              change the range.
            </p>
          )}
          <div className="options">
            <Option
              label="MIDI or computer keyboard"
              info={
                recTrack.instrument === 'audio'
                  ? 'Record onto a new piano track'
                  : 'Record on ' + recTrack.name
              }
              icon={KeyboardMusic}
              run={() => s.record(false, count, punch)}
            />
            <Option
              label="Microphone"
              info={
                recTrack.instrument !== 'audio' ? 'Create a new audio track' : 'Record on ' + recTrack.name
              }
              icon={Mic}
              run={() => s.record(true, count, punch)}
            />
          </div>
          <MicSetup s={s} />
          <div className="hint">
            {recTrack.id === s.arm
              ? 'This track is armed, so R and the red button start right away. Right-click the button to come back here. '
              : 'Arm a track with the circle beside its name to skip this window next time. '}
            Use headphones to keep the backing track out of your microphone.{' '}
            {s.room && 'Completed takes are shared with everyone in the session.'}
          </div>
          <button className="secondary" type="button" onClick={() => s.show('midi')}>
            MIDI devices
          </button>
        </>
      )
      break
    case 'project':
      body = (
        <>
          {name(p.name)}
          {actions('Rename')}
        </>
      )
      break
    case 'new':
      body = (
        <>
          {replace}
          {name('Untitled')}
          {home.hosted && <Destination />}
          <label>
            Start with
            <select
              aria-label="Song template"
              value={starter}
              onChange={(e) => selectStarter(e.target.value)}
            >
              <option value="">Blank project</option>
              {songTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {styleTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.info}
                </option>
              ))}
            </select>
          </label>
          {starter && (
            <p>
              {starter.startsWith('style:')
                ? 'Includes editable MIDI, a starting mix, four marked song sections and a track for your voice.'
                : songTemplates.find((t) => t.id === starter)!.info + '.'}
            </p>
          )}
          <button type="button" className="inline" onClick={() => s.navigate('/?studio&new')}>
            See the templates and styles
          </button>
          {actions('Create project')}
        </>
      )
      break
    case 'demo':
      body = (
        <>
          {replace}
          {actions('Open demo')}
        </>
      )
      break
    case 'timing':
      body = (
        <>
          <div className="hbox">
            <label>
              Tempo (BPM)
              <input
                type="number"
                min={20}
                max={400}
                step="any"
                name="bpm"
                required
                value={tempo}
                onChange={(e) => setTempo(e.target.value)}
                autoFocus
                onFocus={(e) => e.target.select()}
              />
            </label>
            <label>
              Meter
              <select name="beats" defaultValue={p.beats}>
                {Array.from({ length: 16 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Unit
              <select name="unit" defaultValue={p.beatUnit ?? 4}>
                {[2, 4, 8, 16].map((n) => (
                  <option key={n} value={n}>
                    /{n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Song key
              <select name="key" defaultValue={p.key}>
                {['major', 'minor'].flatMap((mode) =>
                  ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((key) => (
                    <option key={key + mode}>{key + ' ' + mode}</option>
                  )),
                )}
              </select>
            </label>
          </div>
          <button type="button" className="secondary" onClick={tap}>
            Tap tempo
          </button>
          <p>
            The key guides new patterns. To change existing notes, ask the assistant to transpose the song.
          </p>
          <div className="hbox">
            <label>
              First loop bar
              <input
                type="number"
                name="loopStart"
                min="1"
                step="any"
                max="131072"
                required
                defaultValue={1 + meter(p).barsAt(p.loopStart)}
              />
            </label>
            <label>
              Last loop bar
              <input
                type="number"
                name="loopEnd"
                min="0.01"
                step="any"
                max="131072"
                required
                defaultValue={meter(p).barsAt(p.loopEnd)}
              />
            </label>
          </div>
          <button type="submit" className="secondary" value="map">
            Edit tempo map
          </button>
          {actions('Apply settings')}
        </>
      )
      break
    case 'marker':
    case 'track':
      body = (
        <>
          {d === 'marker' ? (
            <>
              {name(point?.name || 'Section ' + ((p.markers?.length || 0) + 1))}
              <label>
                Start at bar
                <input
                  name="bar"
                  type="number"
                  min={1}
                  max={meter(p).bar(32768) + 1}
                  step={1}
                  required
                  defaultValue={meter(p).bar(point?.beat ?? s.beat()) + 1}
                />
              </label>
              <p>Click a section to jump there. Double-click it to edit.</p>
            </>
          ) : (
            name(t.name)
          )}
          <div className="swatches">
            {[
              '#b09aff',
              '#67d2ee',
              '#ff976e',
              '#66dbad',
              '#f390c4',
              '#f4cb68',
              '#9dc2ff',
              '#e2b096',
              '#eaeaec',
            ].map((v) => (
              <button
                aria-label={'Set ' + d + ' color to ' + v}
                type="button"
                key={v}
                style={{ background: v }}
                onClick={() => setColor(v)}
              >
                {color === v && <Check size={15} />}
              </button>
            ))}
          </div>
          {d === 'marker' && point && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                s.patch({ markers: p.markers?.filter((m) => m !== point) })
                close()
              }}
            >
              Delete marker
            </button>
          )}
          {actions(d === 'marker' ? 'Save marker' : 'Save track')}
        </>
      )
      break
    case 'clip':
      body = c ? (
        <>
          {name(c.name)}
          {c.audio && (
            <>
              <button className="secondary" type="button" onClick={() => s.sampleClip()}>
                Play in Sampler
              </button>
              {c.origin && <p style={{ overflowWrap: 'anywhere', userSelect: 'text' }}>{c.origin}</p>}
            </>
          )}
          <div className="clip-action">
            <Btn
              label="Duplicate"
              icon={Copy}
              onClick={() => {
                s.duplicate()
                close()
              }}
            >
              Duplicate
            </Btn>
            <Btn
              label="Split at playhead"
              icon={Scissors}
              onClick={() => {
                s.split()
                close()
              }}
            >
              Split
            </Btn>
            <Btn
              label="Mute clip"
              icon={VolumeX}
              active={!!c.muted}
              onClick={() => {
                s.modClip(t, c, { muted: !c.muted })
                close()
              }}
            >
              {c.muted ? 'Unmute' : 'Mute'}
            </Btn>
            <Btn
              label="Loop clip"
              icon={Repeat2}
              onClick={() => {
                s.patch({ loopStart: c.start, loopEnd: c.start + c.duration })
                s.setLoop(true)
                s.seek(c.start)
                close()
              }}
            >
              Loop
            </Btn>
            <Btn
              label="Delete clip"
              icon={Trash2}
              onClick={() => {
                s.remove()
                close()
              }}
            >
              Delete
            </Btn>
          </div>
          {c.loop && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                s.separateLoops(t, c)
                close()
              }}
            >
              <Repeat2 size={15} />
              Turn loops into separate clips
            </button>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              s.setAi(true)
              close()
              requestAnimationFrame(() => document.querySelector('textarea')?.focus())
            }}
          >
            <Sparkles size={15} />
            Ask about this clip
          </button>
          {actions('Save clip')}
        </>
      ) : null
      break
    case 'tools':
      body = <ToolChooser s={s} />
      break
    case 'preferences':
      body = <PreferencesPanel s={s} />
      break
    case 'position':
      body = (
        <>
          <label>
            Bar number
            <input
              type="number"
              autoFocus
              required
              min={1}
              max={8192}
              name="bar"
              defaultValue={1 + meter(p).bar(s.beat())}
              onFocus={(e) => e.target.select()}
            />
          </label>
          {actions('Go to bar')}
        </>
      )
      break
    case 'help':
      body = (
        <>
          <div className="guide">
            <div className="guide-keys">
              {layouts.map((l) => (
                <button
                  type="button"
                  className="secondary"
                  key={l}
                  aria-pressed={s.prefs.layout === l}
                  onClick={() => s.pickLayout(l)}
                >
                  {l} shortcuts
                </button>
              ))}
              <button type="button" className="inline" onClick={() => s.show('preferences')}>
                See or change every key
              </button>
            </div>
            <b>Start with sound</b>
            <p>
              Press Space to play or pause. Select an instrument and use A through K for white keys and W E T Y U
              for sharps. {s.keyFor('typing')} turns typing notes on or off. On a drum track, each pad shows its own key. Use MIDI
              to connect a controller.
            </p>
            <b>Shape a part</b>
            <p>
              Double-click an empty lane to write notes. Double-click a clip to edit it. At its right end,
              drag the bottom corner to change the length or the top corner to loop it. Alt-drag to copy.
              Right-click for clip actions. Drag along the top edge of the ruler to choose a part to repeat,
              and click it to turn repeating on or off. Pinch, or hold Alt and scroll, to zoom, all the way in
              to single waves. In the piano roll, Step in adds notes one at a time as you play them.
            </p>
            <b>Find sounds</b>
            <p>
              Press {s.keyFor('sounds')} for the library. Preview loops, drag to an empty space or use + for a new track. Pick a
              sample name and Play as instrument to map it to your keys.
            </p>
            <b>Arrange and mix</b>
            <p>
              Shift-click track names, then put them in a folder from the menu beside a name. Its arrow hides
              the tracks, and its mute, solo and level act on all of them.
            </p>
            <p>
              Press {s.keyFor('marker')} for a marker. Use the grid beside Tracks to launch cells on the next bar. Append scene
              writes your picks to the song. In Effects, stack inserts on a track or the master.
            </p>
            <b>Record a vocal</b>
            <p>
              Record with headphones. Select each take to tune in Pitch. Use Takes to combine the best
              passages. Use the track options menu to bounce effects into audio.
            </p>
            <b>Ask the assistant</b>
            <p>
              Say what you want in your own words, such as “add a jazz band”, “make the drummer busier” or “the
              piano is too loud”. You see what changed and can undo it. Then try “a bit more” or “less”.
            </p>
            <b>Keep a copy</b>
            <p>
              The last solo project saves on this device. Use Save or share to save a complete .forma file. Drag a
              project, audio or MIDI file into the studio to open it.
            </p>
            <button type="button" className="inline" onClick={() => expand(!advanced)}>
              {advanced ? 'Hide' : 'More'} shortcuts
            </button>
            {advanced && (
              <p>
                {s.keyFor('record')} records on an armed track, or asks what to record, and {s.keyFor('rewind')} rewinds.{' '}
                {s.keyFor('undo')} undoes, {s.keyFor('redo')} redoes, {s.keyFor('split')} splits and{' '}
                {s.keyFor('duplicate')} duplicates. Choose Automation to draw volume, pan, filter, EQ and send changes. Right-click a point to
                remove it. Shift-click regions or drag an empty lane for group edits. Open Arrange to edit
                whole sections across tracks. Use {s.keyFor('find')} to
                search for any command.
              </p>
            )}
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              close()
              startTour('studio')
            }}
          >
            Show me around
          </button>
          <button type="button" className="primary" onClick={close}>
            Back to studio
          </button>
        </>
      )
      break
  }
  return (
    <div
      className="overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <form
        ref={panel}
        tabIndex={-1}
        onKeyDown={stay}
        role="dialog"
        aria-label={titles[d]}
        aria-modal="true"
        className={d === 'preferences' ? 'dialog pref-dialog' : 'dialog'}
        onSubmit={submit}
      >
        <div className="dialog-title">
          <h2>{printing ? 'Export stems' : titles[d]}</h2>
          <button type="button" aria-label="Close dialog" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {body}
      </form>
    </div>
  )
}
