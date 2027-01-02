import { resumeTour } from './start/tour'
import { commands as keyCommands } from './keymap'
import { timing } from './conductor'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
const MoodPanel = lazy(() => import('./suite/MoodPanel'))
const MusicCode = lazy(() => import('./code/MusicCode'))
const MusicLibrary = lazy(() => import('./MusicLibrary'))
const FolderPanel = lazy(() => import('./suite/FolderPanel'))
const ShelfSounds = lazy(() => import('./ShelfSounds'))
import { midiMarkers } from './videoCues'
import {
  HardDrive,
  Film,
  Music,
  Clapperboard,
  LoaderCircle,
  AudioLines,
  ArrowUpRight,
  Command as Key,
  FilePlus,
} from 'lucide-react'
import { type S } from './ui'
import { type Dialog, type Panel } from './studio'
import { home } from './home'
import { blank, makeTrack } from './music'
import { loopProject } from './range'
import { engine } from './audio'
import { uid, clamp } from './model'
import { importAudio } from './media'
import { LOCAL_LIMIT, validateProject } from './validate'
import { saveVersion } from './library'
import {
  type ShelfItem,
  type Transfer,
  type Handoff,
  linkPicture,
  linkedPicture,
  receive,
  sendTo,
  shelfList,
  toShelf,
  finishTransfer,
  transferURL,
} from './suite/storage'
import { linkTo } from './suite/projectFolders'
import { nano, sizeText, errorText, timecode } from './suite/model'
import { safeFilename, when, openVideo, releaseMedia } from './suite/media'
import { Modal, Select, Tabs, Help, SearchCommands, type Command } from './suite/widgets'
import ScoreLink from './ScoreLink'
import SaveRecovery from './SaveRecovery'
import { Shelf } from './suite/Shelf'
import Elsewhere from './suite/Elsewhere'
import { sortFile } from './fileKinds'
import { folderOf } from './dropped'
import './suite/workspace.css'
import './musicBridge.css'
import { openReport } from './report/report'
import { demo } from './demo/flag'
import { openLook } from './look/look'

async function movieLength(file: File) {
  const src = URL.createObjectURL(file)
  const video = openVideo(src)
  try {
    if (video.readyState < 1) await when(video, 'loadedmetadata')
    const duration = video.duration
    if (!duration || !Number.isFinite(duration) || duration > 86400)
      throw Error('Choose a movie with a fixed duration under 24 hours.')
    return duration
  } finally {
    releaseMedia(video)
    URL.revokeObjectURL(src)
  }
}
/** Every Music tool by name, for the search and for the assistant to offer. */
export function commands(s: S['s']): Command[] {
  const action = (name: string, run: () => void, keys?: string, group?: string) => ({
    name,
    run,
    keys,
    group,
  })
  const dialog = (name: string, key: Dialog, keys?: string) =>
    action(name, () => s.show(key), keys, 'Project')
  const panel = (name: Panel) => action(name, () => s.openPanel(name), undefined, 'Editor')
  const audio = s.track.instrument === 'audio'
  return [
    dialog('Studio settings · key commands and playback', 'preferences', s.keyFor('settings')),
    action(
      s.prefs.layout === 'Logic Pro' ? 'Use Forma shortcuts' : 'Use Logic shortcuts',
      () => s.pickLayout(s.prefs.layout === 'Logic Pro' ? 'Forma' : 'Logic Pro'),
      undefined,
      'Project',
    ),
    dialog('Go to bar', 'position', s.keyFor('goTo')),
    dialog('Tools · draw, paint, mute, split and play', 'tools', s.keyFor('toolMenu')),
    dialog('New music project', 'new'),
    dialog('Project settings · tempo, meter and key', 'timing'),
    dialog('Tempo map and time signatures', 'tempoMap'),
    dialog('Chord track · progression, detection and accompaniment', 'harmony'),
    dialog('Rename project', 'project'),
    ...(demo ? [] : [dialog('Share project', 'share')]),
    dialog('Version history', 'versions'),
    dialog('Project folder', 'folder'),
    dialog('Library · sounds, pictures, fonts, colors and presets', 'library'),
    dialog('Media shelf', 'shelf'),
    dialog('Moodboards', 'mood'),
    dialog('Code · have AI write this song as code you can edit', 'code'),
    action('Open project', () => s.pickFile('project'), s.keyFor('open'), 'Project'),
    action('Save', s.saveNow, s.keyFor('save'), 'Project'),
    action('Download project', () => void s.saveFile('forma'), s.keyFor('download'), 'Project'),
    action('Appearance and size', openLook, undefined, 'Project'),
    ...(demo ? [] : [action('Report a problem', openReport, undefined, 'Project')]),
    action(
      'Release kit',
      () => {
        s.stop()
        s.show('release')
      },
      undefined,
      'Project',
    ),
    dialog('Send mix to Video', 'send'),
    dialog('Master the song · finish it, loud and even', 'master'),
    dialog('Export mix, stems, MIDI or project', 'export'),
    dialog('Link Video project to score', 'linkVideo'),
    action(
      'Project notes',
      () => {
        s.stop(false, false)
        s.show('review')
      },
      s.keyFor('notes'),
      'Project',
    ),
    action(
      'Import tracks',
      () => {
        s.stop(false, false)
        s.show('copyTracks')
      },
      undefined,
      'Project',
    ),
    action(
      'Audio repair',
      () => {
        s.stop()
        s.show('repair')
      },
      undefined,
      'Editor',
    ),
    ...(s.clip?.audio
      ? [
          action('Split into parts · vocals, drums, bass', () => s.show('split'), undefined, 'Editor'),
          action('Find chords in this recording', () => s.show('chords'), undefined, 'Editor'),
          action('Turn this voice into notes', () => s.show('voiceNotes'), undefined, 'Editor'),
        ]
      : []),
    action('Show picture monitor', () => s.showPicture(), undefined, 'Studio'),
    action('Ask the assistant', () => s.setAi(true), undefined, 'Studio'),
    action('Find sounds and instruments', () => s.openSounds(), s.keyFor('sounds'), 'Studio'),
    action('Import files', () => s.pickFile(), s.keyFor('import'), 'Studio'),
    action('Import stems · keep mixing a song from BandLab or another studio', () => s.pickFile('stems'), undefined, 'Studio'),
    action(s.grid ? 'Show arrangement' : 'Live grid', () => s.setGrid(!s.grid), undefined, 'Studio'),
    action('Add Orbit wavetable synth track', () => s.orbit(true), undefined, 'Studio'),
    action('Add MonkSynth singing voice track', () => s.monk(true), undefined, 'Studio'),
    ...(demo ? [] : [action('Add a plugin from this computer (VST or Audio Unit)', () => s.plugin(true), undefined, 'Studio')]),
    ...(!audio && s.track.instrument !== 'drums'
      ? [
          action(
            s.track.orbit ? 'Open Orbit synthesizer' : 'Switch instrument to Orbit',
            () => s.orbit(),
            undefined,
            'Editor',
          ),
          action(
            s.track.monk ? 'Open MonkSynth' : 'Switch instrument to MonkSynth',
            () => s.monk(),
            undefined,
            'Editor',
          ),
        ]
      : []),
    action('Add track', () => s.show('add'), undefined, 'Studio'),
    action('Hum a tune · sing or whistle it into notes', () => s.show('hum'), undefined, 'Studio'),
    action('Add session players', () => s.show('players'), undefined, 'Studio'),
    action('Record a take', () => s.startRecording(), s.keyFor('record'), 'Studio'),
    action('Recording settings', () => s.show('record'), '', 'Studio'),
    action('Connect MIDI keyboard', () => s.show('midi'), undefined, 'Studio'),
    action('Add marker', () => s.marker(), s.keyFor('marker'), 'Studio'),
    ...(audio
      ? (['Audio', 'Pitch', 'Flex', 'Takes'] as Panel[])
      : ([
          'Instrument',
          'Piano Roll',
          'Score',
          'MIDI FX',
          ...(s.track.sampler ? ['Sampler' as const] : []),
        ] as Panel[])
    ).map(panel),
    panel('Mixer'),
    panel('EQ'),
    panel('Effects'),
    action('Select all regions', () => s.selectRegions('all'), s.keyFor('all'), 'Arrange'),
    action('Select track regions', () => s.selectRegions('track'), s.keyFor('lane'), 'Arrange'),
    action('Select regions in loop', () => s.selectRegions('loop'), undefined, 'Arrange'),
    action('Repeat loop section', () => s.section('duplicate'), undefined, 'Arrange'),
    action('Insert silence', () => s.section('insert'), undefined, 'Arrange'),
    action('Write automation pass', s.openRides, s.keyFor('rides'), 'Arrange'),
    action('Draw automation', () => s.setTool('Automate'), undefined, 'Arrange'),
    ...(s.selected.length
      ? [
          action('Duplicate selected regions', () => s.duplicate(), s.keyFor('duplicate'), 'Arrange'),
          action('Split regions at playhead', () => s.split(), s.keyFor('split'), 'Arrange'),
          action('Loop selected regions', s.cycleSelection, s.keyFor('cycle'), 'Arrange'),
          action('Mute or unmute regions', s.muteRegions, s.keyFor('regionMute'), 'Arrange'),
          action('Transpose up one semitone', () => s.transpose(1), s.keyFor('pitchUp'), 'Arrange'),
          action('Transpose down one semitone', () => s.transpose(-1), s.keyFor('pitchDown'), 'Arrange'),
          ...(!audio
            ? [action('Quantize MIDI', () => s.quantizeRegions(), s.keyFor('quantize'), 'Arrange')]
            : []),
        ]
      : []),
    ...keyCommands
      .filter((c) =>
        [
          'groupTracks',
          'sharedPlate',
          'sharedDelay',
          'groupMembers',
          'cycleBars',
          'cyclePrev',
          'cycleNext',
          'markerCycle',
          'laneFollowing',
          'muted',
          'overlap',
          'sameColor',
          'invert',
          'lift',
          'repeat',
          'version',
          'clearSolo',
          'clearMute',
          'loopClip',
          'library',
          'arm',
        ].includes(c.id),
      )
      .map((c) => action(c.label, () => s.keyAction(c.id), s.keyFor(c.id), 'Arrange')),
    action('Bounce track to audio', () => void s.bounce(s.track), undefined, 'Arrange'),
    action('Freeze or unfreeze track', () => s.freeze(s.track), undefined, 'Arrange'),
    action('Workspace guide', () => s.show('help'), s.keyFor('guide'), 'Help'),
  ]
}
type Done = { close: () => void }
async function attach(s: S['s'], data: Transfer, mode: 'new' | 'add', name = data.name) {
  if (s.recording || s.grid) throw Error('Finish recording and return to the arrangement first.')
  const file = data.files[0],
    video = file.type.startsWith('video/')
  if (!video && !file.type.startsWith('audio/')) throw Error('Choose an audio or video file.')
  const before = s.current.current
  const fresh = mode === 'new'
  const project = fresh ? blank() : { ...before }
  if (fresh) {
    project.name = (name.trim() || 'New score').slice(0, 180)
    project.bpm = clamp(data.bpm || before.bpm, 20, 400)
  }
  const rate = project.bpm / 60
  const at = fresh ? 0 : s.beat()
  if (video) {
    const duration = await movieLength(file)
    const existing = project.picture
    const id = existing?.id || nano()
    if (existing && Math.abs(duration - existing.duration) > Math.max(0.5, 1 / existing.fps)) {
      throw Error('This movie has a different duration. Unlink the current picture first to replace it.')
    }
    project.picture = existing || { id, fps: data.fps || 24, duration, start: 0, video: data.sourceVideo }
  } else {
    const source = await importAudio(file, file.name, data.bpm ? project.bpm : project, at)
    if (data.bpm && data.bpm !== project.bpm && !fresh) {
      source.sourceBpm = data.bpm
      source.duration = (source.duration * data.bpm) / project.bpm
    }
    if (source.start + source.duration > 32768) throw Error('The track is too long for this tempo.')
    const track = {
      ...makeTrack('audio', project.tracks.length),
      clips: [source],
      volume: 1,
      name: source.name.slice(0, 70),
    }
    project.tracks = fresh ? [track, ...project.tracks] : [...project.tracks, track]
  }
  if (fresh) {
    const seconds = project.picture?.duration || data.seconds || project.tracks[0].clips[0]?.duration / rate
    if (seconds * rate > 32768) throw Error('Choose a shorter sequence.')
    project.loopEnd = clamp(seconds * rate, 0.25, 32768)
    project.markers = (data.cues || []).slice(0, 1024).map((m) => ({
      id: uid(),
      beat: clamp(m.at * rate, 0, 32768),
      color: m.color,
      name: m.name.slice(0, 180),
    }))
  }
  validateProject(project, home.hosted || s.room ? undefined : LOCAL_LIMIT, before)
  if (s.current.current !== before) throw Error('The arrangement changed during import. Please try again.')
  if (fresh) {
    const loaded = await s.load(project, s.sentTo(), async () => {
      if (video && project.picture) await linkPicture(project.picture.id, data.ids[0])
      if (!s.room && before.tracks.some((t) => t.clips.length))
        await saveVersion(before, 'Before ' + project.name)
    })
    if (!loaded) return false
  } else {
    if (video && project.picture) await linkPicture(project.picture.id, data.ids[0])
    if (s.current.current !== before) throw Error('The arrangement changed during import. Please try again.')
    s.edit(project)
  }
  if (video) {
    s.showPicture(true)
    s.refreshPicture()
    if (fresh) {
      s.setLoop(false)
      s.seek(0)
    }
  } else {
    const t = fresh ? project.tracks[0] : project.tracks.at(-1)!
    s.choose(t, t.clips[0])
    s.scrollTrack(t.id)
    s.openPanel('Audio')
  }
  return true
}
function TransferPrompt({ s, close }: S & Done) {
  const [data, show] = useState<Transfer>(),
    [error, warn] = useState(''),
    [name, title] = useState(''),
    [busy, working] = useState(false)
  // The address changes as soon as the new song loads.
  const [id] = useState(() => new URLSearchParams(location.search).get('transfer'))
  const [together] = useState(() => new URLSearchParams(location.search).has('stems'))
  useEffect(() => {
    if (!id) {
      warn('Open the media shelf to choose a file.')
      return
    }
    receive(id)
      .then(async (x) => {
        // Songs, MIDI and scores open directly. There is nothing to choose.
        const kind = x.files[0] && (await sortFile(x.files[0])).kind
        for (const [i, folder] of Object.entries(x.folders || {})) folderOf.set(x.files[x.ids.length + +i], folder)
        const stems = together || kind === 'sounds' || (x.files.length > 1 && (kind === 'audio' || kind === 'midi'))
        if (stems || kind === 'song' || kind === 'midi' || kind === 'score') {
          close()
          const added = await s.importFiles(x.files, { fresh: true, stems })
          // Closing the stems window ends it too. The files can be large, and this address no longer leads to them.
          if (added || stems) await finishTransfer(id, x)
          if (added && x.notice) s.tell(x.notice)
          resumeTour('studio')
          return
        }
        show(x)
        title(
          (
            x.name.replace(/ · Reference$/, '') + (x.files[0]?.type.startsWith('video/') ? ' · Score' : '')
          ).slice(0, 180),
        )
      })
      .catch((e) => warn(errorText(e)))
  }, [])
  async function open(kind: 'new' | 'add') {
    if (!data || busy) return
    working(true)
    warn('')
    try {
      if (await attach(s, data, kind, name)) {
        if (id) await finishTransfer(id, data)
        close()
        resumeTour('studio')
      }
    } catch (e) {
      warn(errorText(e))
    } finally {
      working(false)
    }
  }
  const file = data?.files[0],
    video = file?.type.startsWith('video/')
  return (
    <Modal
      title={video ? 'Score to picture' : 'Bring audio into Music'}
      subtitle="FORMA  /  MUSIC"
      close={() => !busy && close()}
    >
      <SaveRecovery s={s} disabled={busy} />
      {file && data ? (
        <>
          <div className="mb-file">
            {video ? <Film /> : <Music />}
            <span>
              {file.name}
              <small>
                {[
                  data.seconds ? timecode(data.seconds, data.fps) : '',
                  data.bpm ? data.bpm + ' BPM' : '',
                  sizeText(file.size),
                ]
                  .filter(Boolean)
                  .join('  ·  ')}
              </small>
            </span>
          </div>
          {data.notice && <Help>{data.notice}</Help>}
          <Help>
            {video
              ? 'The movie will follow your playhead. Only timing information and cue markers are saved with the song. The reference stays on this device.'
              : 'Start with the original tempo or add a tempo-matched audio track at the current playhead.'}
          </Help>
          <label className="s-property">
            Project name
            <input name="name" value={name} maxLength={180} onChange={(e) => title(e.target.value)} />
          </label>
          <button className="s-action" disabled={busy} onClick={() => open('new')}>
            {busy ? <LoaderCircle size={16} /> : <FilePlus size={16} />}
            {video ? 'Create new score' : 'Create new song'}
          </button>
          <Help>
            {home.hosted
              ? 'New projects are private.'
              : 'Your current draft will be saved as a version before switching.'}
          </Help>
          {(!home.hosted || s.room) && (
            <button className="s-secondary" disabled={busy} onClick={() => open('add')}>
              {video ? 'Attach to ' : 'Add to '}
              {s.project.name}
            </button>
          )}
        </>
      ) : (
        !error && <Help>Opening transfer…</Help>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="s-chip"
        disabled={busy}
        onClick={() => {
          close()
          s.show('shelf')
        }}
      >
        Open media shelf instead
      </button>
    </Modal>
  )
}

function Send({ s, close }: S & Done) {
  const p = s.project
  const [images, set] = useState<ShelfItem[]>([]),
    [image, choose] = useState(''),
    [picture, ref] = useState('')
  const [error, warn] = useState(''),
    [busy, working] = useState(false)
  const [mode, select] = useState<'Visualizer' | 'Cover' | 'Score' | 'Audio only'>(
    p.picture ? 'Score' : 'Visualizer',
  )
  const [range, scope] = useState<'Full mix' | 'Loop'>('Full mix')
  const art = images.find((a) => a.id === image)
  useEffect(() => {
    shelfList()
      .then(async (rows) => {
        const photos = rows.filter((i) => i.mime.startsWith('image/'))
        set(photos)
        choose(photos[0]?.id || '')
        if (p.picture) {
          const id = await linkedPicture(p.picture.id)
          if (id && rows.some((r) => r.id === id)) ref(id)
          else select('Visualizer')
        }
      })
      .catch((e) => warn(errorText(e)))
  }, [p.picture?.id])
  const score = mode === 'Score',
    fixed = range === 'Loop' && !score
  const span = fixed ? timing(p).span(p.loopStart, p.loopEnd) : undefined
  const [source, setSource] = useState('')
  const [pitch, setPitch] = useState('')
  const tracks = useMemo(
    () =>
      p.tracks.flatMap((t, i) =>
        t.clips.some((c) => !c.audio && c.notes.length)
          ? [{ id: t.id, name: i + 1 + ' · ' + (t.name.trim() || 'Untitled') }]
          : [],
      ),
    [p.tracks],
  )
  const guide = useMemo(
    () => (source ? midiMarkers(p, source, pitch, fixed) : undefined),
    [p, source, pitch, fixed],
  )
  const missing = source && !tracks.some((t) => t.id === source)
  const missingPitch = pitch && !guide?.options.some((o) => o.id === pitch)
  const issue = !source
    ? ''
    : missing
      ? 'That MIDI track is no longer available. Choose another source.'
      : !guide?.count
        ? 'No active note starts here. Change the range, note or track.'
        : !guide.cues
          ? 'Video holds up to 2,000 markers. Choose a shorter loop or a single note.'
          : ''
  async function bounce(send: boolean) {
    if (busy) return
    working(true)
    warn('')
    try {
      if (s.recording) throw Error('Finish recording before sending a mix.')
      if (send && issue) throw Error(issue)
      if (send) s.allowNavigation()
      s.stop()
      const project = fixed ? loopProject(p) : p
      const blob = await engine.render(project, { rate: 48000, bits: 24, fixed })
      const seconds = (blob.size - 44) / (2 * 3 * 48000)
      const filename = safeFilename(p.name) + (fixed ? ' · Loop' : '') + '.wav'
      const audio = await toShelf(blob, filename, 'studio', project.tempos?.length ? undefined : project.bpm)
      if (!send) {
        s.tell('Stereo mix added to the media shelf')
        close()
        return
      }
      s.allowNavigation()
      const design: Handoff['design'] = score
        ? 'score'
        : mode === 'Visualizer'
          ? 'release'
          : mode === 'Cover'
            ? 'cover'
            : 'plain'
      const files = score
        ? [picture, audio.id]
        : mode === 'Cover' || (mode === 'Visualizer' && art)
          ? [image, audio.id]
          : [audio.id]
      const cues =
        guide?.cues ??
        project.markers?.map((m) => ({
          color: m.color,
          name: m.name,
          at: timing(project).seconds(m.beat),
        }))
      await sendTo('video', {
        name: p.name,
        design,
        seconds,
        bpm: project.bpm,
        fps: score ? p.picture?.fps : 30,
        files,
        links: await linkTo(
          s.room || (home.hosted ? '' : s.deviceId || ''),
          'mix',
          fixed ? { beats: [p.loopStart, p.loopEnd] } : {},
          files.length - 1,
        ),
        cues,
        videoOffset: score ? p.picture?.start : 0,
      })
    } catch (e) {
      warn(errorText(e))
    } finally {
      working(false)
    }
  }
  return (
    <Modal title="Send a mix" subtitle="FORMA  /  MUSIC" width={491} close={() => !busy && close()}>
      <div className="mb-file">
        <AudioLines size={22} />
        <span>
          {p.name}
          <small>48 kHz · 24-bit WAV · {p.bpm} BPM · Stereo</small>
        </span>
      </div>
      {!score && <Tabs value={range} set={scope} label="Mix range" options={['Full mix', 'Loop']} />}
      {span !== undefined && (
        <Help>Loop length {span.toFixed(2)} s. Effects tails are trimmed at the loop end.</Help>
      )}
      <button className="s-secondary" disabled={busy} onClick={() => bounce(false)}>
        <HardDrive size={15} /> Add WAV to media shelf
      </button>
      <div className="mb-section">
        <Clapperboard size={16} />
        Create an editable video
      </div>
      <Tabs
        label="Video design"
        options={
          picture ? ['Visualizer', 'Cover', 'Score', 'Audio only'] : ['Visualizer', 'Cover', 'Audio only']
        }
        value={mode}
        set={select}
      />
      {mode === 'Visualizer' || mode === 'Cover' ? (
        <>
          {!!images.length && (
            <div className="mb-art">
              {art?.thumb && <img alt="" src={art.thumb} />}
              <Select
                label="Artwork"
                value={image}
                set={choose}
                values={['', ...images.map((a) => a.id)]}
                format={(v) => (v ? images.find((a) => a.id === v)!.name : 'No image')}
              />
            </div>
          )}
          <Help>
            {mode === 'Visualizer'
              ? 'Build a title and audio-reactive graphics above the mix. '
              : 'Keep the image on screen for the length of the song. '}
            {!images.length ? 'Save a PNG from Photo to use your own artwork here.' : ''}
          </Help>
        </>
      ) : (
        <Help>
          {score
            ? 'Reunite the music with the linked movie at its current sync offset. This uses the local preview file and mutes the guide sound.'
            : 'Start with the song and cue markers on a clean timeline.'}
        </Help>
      )}
      {(!!tracks.length || !!source) && (
        <>
          <Select
            label="Video markers"
            value={source}
            values={['', ...tracks.map((t) => t.id), ...(missing ? [source] : [])]}
            format={(v) =>
              v ? (tracks.find((t) => t.id === v)?.name ?? 'Unavailable track') : 'Project markers'
            }
            set={(v) => {
              setSource(v)
              setPitch('')
            }}
          />
          {guide && !missing && (guide.options.length > 1 || !!pitch) && (
            <Select
              label={guide.kit ? 'Drum pad' : 'MIDI note'}
              value={pitch}
              values={['', ...guide.options.map((o) => o.id), ...(missingPitch ? [pitch] : [])]}
              format={(v) =>
                v ? (guide.options.find((o) => o.id === v)?.name ?? 'Unavailable') : 'All starts'
              }
              set={setPitch}
            />
          )}
          {issue ? (
            <p role="alert">{issue}</p>
          ) : guide ? (
            <div role="status">
              <Help>
                {guide.count} MIDI {guide.count === 1 ? 'marker replaces' : 'markers replace'} project markers
                in this video only. Track mute and solo don't change the timing.
              </Help>
            </div>
          ) : null}
        </>
      )}
      <button
        className="s-action"
        disabled={busy || !!issue || (mode === 'Cover' && !image) || (score && !picture)}
        onClick={() => bounce(true)}
      >
        {busy ? (
          <>
            <LoaderCircle size={16} />
            Rendering stereo mix…
          </>
        ) : (
          <>
            Create in Video <ArrowUpRight size={15} />
          </>
        )}
      </button>
      {error && <p role="alert">{error}</p>}
      <Help>
        A copy of the mix stays in this browser’s local media shelf. You can also open a saved Video project
        and add this WAV from the shelf.
      </Help>
    </Modal>
  )
}
export default function MusicBridge({ s }: S) {
  const close = () => {
    if (location.search.includes('transfer='))
      window.history.replaceState(null, '', '/?studio' + location.hash)
    s.show('')
  }
  if (s.dialog === 'find') return <SearchCommands commands={commands(s)} close={close} />
  if (s.dialog === 'linkVideo') return <ScoreLink s={s} close={close} />
  if (s.dialog === 'send') return <Send s={s} close={close} />
  if (s.dialog === 'folder') {
    const id = s.room || (home.hosted ? '' : s.deviceId)
    return (
      <Modal title="Project folder" subtitle="FORMA  /  MUSIC" width={465} close={close}>
        <Suspense fallback={<Help>Opening your folders…</Help>}>
          {id ? (
            <FolderPanel project={id} name={s.project.name} navigate={s.navigate} />
          ) : (
            <Help>This song is a draft on this device. Choose Share to save it to your library first.</Help>
          )}
        </Suspense>
      </Modal>
    )
  }
  if (s.dialog === 'elsewhere')
    return (
      <Modal title="Open in another workspace" subtitle="FORMA  /  MUSIC" width={465} close={close}>
        <Elsewhere
          app="studio"
          files={s.away}
          close={close}
          leave={(url) => {
            s.allowNavigation()
            s.stop()
            location.assign(url)
          }}
          extra={
            s.away.length === 1 && s.away[0].kind === 'video'
              ? [
                  {
                    name: 'Play it beside this song',
                    icon: Film,
                    run: async () => {
                      const { file } = s.away[0]
                      const { id } = await toShelf(file, file.name, 'studio')
                      const url = await transferURL('studio', {
                        files: [id],
                        name: file.name.replace(/\.[^.]+$/, ''),
                      })
                      window.history.replaceState(null, '', url + location.hash)
                      s.show('transfer')
                    },
                  },
                ]
              : []
          }
        />
      </Modal>
    )
  if (s.dialog === 'mood')
    return (
      <Modal title="Moodboards" subtitle="FORMA  /  MUSIC" width={720} close={close}>
        <Suspense fallback={<Help>Opening your boards…</Help>}>
          <MoodPanel
            app="studio"
            colorUse={'color the “' + s.track.name + '” track'}
            color={(color) => s.modTrack(s.track, { color })}
            bring={async (file) => {
              const { id } = await toShelf(file, file.name, 'board')
              await attach(s, { files: [file], ids: [id], name: file.name.replace(/\.[^.]*$/, '') }, 'add')
              close()
            }}
          />
        </Suspense>
      </Modal>
    )
  if (s.dialog === 'code')
    return (
      <Modal title="Code" subtitle="FORMA  /  MUSIC" width={1240} cls="code-modal" close={close}>
        <Suspense fallback={<Help>Opening the code…</Help>}>
          <MusicCode s={s} />
        </Suspense>
      </Modal>
    )
  if (s.dialog === 'library')
    return (
      <Modal title="Library" subtitle="FORMA  /  MUSIC" width={720} close={close}>
        <Suspense fallback={<Help>Opening your library…</Help>}>
          <MusicLibrary s={s} attach={(data) => attach(s, data, 'add')} close={close} />
        </Suspense>
      </Modal>
    )
  if (s.dialog === 'transfer') return <TransferPrompt s={s} close={close} />
  return (
    <Modal title="Media shelf" subtitle="FORMA  /  MUSIC" width={690} close={close}>
      <Shelf
        app="studio"
        builtins={(query) => (
          <Suspense fallback={<Help>Opening sound catalog…</Help>}>
            <ShelfSounds s={s} query={query} close={close} />
          </Suspense>
        )}
        beforeSwitch={async () => s.allowNavigation()}
        close={close}
        bring={async (file, entry) => {
          await attach(
            s,
            { files: [file], ids: [entry.id], name: entry.name.replace(/\.[^.]*$/, ''), bpm: entry.bpm },
            'add',
          )
        }}
      />
    </Modal>
  )
}
