import { useEffect, useState } from 'react'
import { Palette } from './Landing'
import { home } from './home'
import { Switcher } from './suite/Workspaces'
import { Bug, SunMoon, Command, MessageSquare, Disc3, Gem, Cloud, HardDrive, ArrowRightLeft, Search, Film, Images } from 'lucide-react'
import {
  Layers,
  LayoutGrid,
  BookOpen,
  FileDown,
  FilePenLine,
  House,
  Plus,
  Upload,
  LibraryBig,
  ChevronDown,
  FolderOpen,
  Folders,
  FileCode2,
  FileMusic,
  Save,
  History,
  Undo2,
  Redo2,
  CloudOff,
  LoaderCircle,
  Download,
  UserRoundPlus,
  SkipBack,
  Play,
  Pause,
  Square,
  Repeat2,
  SlidersHorizontal,
  Keyboard,
  Users,
  KeyboardMusic,
} from 'lucide-react'
import { Btn, LogoIcon, type S } from './ui'
import { useBeat, type Dialog } from './studio'
import { Popup, fileMenu } from './suite/widgets'
import { engine } from './audio'
import { openReport } from './report/report'
import { demo } from './demo/flag'
import { openLook, themed } from './look/look'
import { liveChord } from './chords'
import { meter, timing } from './conductor'
function Timing({ s, held }: S & { held: string }) {
  const beat = useBeat(),
    p = s.project,
    sig = meter(p).at(beat)
  const bpm = timing(p).tempo(beat)
  const mapped = !!(p.tempos?.length || p.meters?.length)
  return (
    <>
      <button title="Tempo" className={mapped ? 'timing-active' : ''} onClick={() => s.show('timing')}>
        <span className="tempo-value">
          {Math.round(bpm * 10) / 10}
          {held && <span className="held-chord" aria-hidden="true">{held}</span>}
        </span>
        <small>BPM</small>
      </button>
      <span className="chord-status" role="status" aria-label="Live chord">{held}</span>
      <button title="Time signature" className="signature" onClick={() => s.show('timing')}>
        {sig.beats}/{sig.unit}
      </button>
    </>
  )
}

function Readout({ s }: { s: S['s'] }) {
  const v = useBeat(),
    p = s.project
  if (s.countIn)
    return (
      <button className="counter" style={{ color: themed('#ff7a83') }} onClick={() => s.stop()} aria-live="polite">
        IN · {s.countIn}
      </button>
    )
  return (
    <button className="counter" onClick={() => s.seek(0)} title="Bar • Beat • Subdivision · Return to start">
      {meter(p)
        .position(v)
        .split('.')
        .map((n, i) => (
          <span key={i}>{n}</span>
        ))}
    </button>
  )
}
// Only this small icon subscribes to the transport clock. The click
// stays an independent button setting.
function MetronomeArm({
  project,
  playing,
  countIn,
}: Pick<S['s'], 'project' | 'playing' | 'countIn'>) {
  const beat = useBeat()
  const signature = meter(project).at(beat)
  const counting = playing && countIn > 0
  const [lead, setLead] = useState(0)
  useEffect(() => {
    if (!counting) return
    // The song playhead waits for the count-in. Read the existing remaining
    // cue time only during those beats; don't advance the song clock or audio.
    let frame = 0
    const animate = () => {
      setLead(engine.leadTime())
      frame = requestAnimationFrame(animate)
    }
    animate()
    return () => cancelAnimationFrame(frame)
  }, [counting])
  // One traversal per beat in the current meter, including the cue at the
  // start tempo before transport begins. During playback the song beat suffices.
  // Cues are placed relative to the take start, which can be between the
  // song's beats. Use their grid until playback actually enters the song.
  const pulse =
    (counting ? (-lead * timing(project).tempo(beat)) / 60 : beat - signature.beat) / signature.tick
  const tilt = playing ? -25 * Math.cos(Math.PI * pulse) : 0
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3 21 5-17h8l5 17Z" />
      <g className="metro-arm" style={{ transform: 'rotate(' + tilt.toFixed(2) + 'deg)' }}>
        <path d="M12 18V7m-2 4h4" />
      </g>
    </svg>
  )
}
export default function Header({ s }: S) {
  const p = s.project
  const halt = (dialog: Dialog) => () => {
    s.stop(false, false)
    s.show(dialog)
  }
  // Photo, Video and Boards list the same groups in the same order.
  const file = fileMenu({
    Project: [
      { name: 'Studio home', icon: House, run: () => s.navigate('/') },
      { name: 'New project', icon: Plus, run: () => s.show('new'), keys: s.keyFor('new') },
      {
        name: 'Project folder…',
        icon: Folders,
        run: () => s.show('folder'),
        hint: 'Keep this song with its pictures, video and boards',
      },
      ...(home.hosted ? [{ name: 'Server projects', icon: Cloud, run: () => s.show('house') }] : []),
      { name: 'Open project…', icon: FolderOpen, run: () => s.pickFile('project'), keys: s.keyFor('open') },
      {
        name: 'Import files…',
        icon: Upload,
        run: () => s.pickFile(),
        keys: s.keyFor('import'),
        hint: 'Any kind. You can also drop files in',
      },
      {
        name: 'Import stems…',
        icon: Layers,
        run: () => s.pickFile('stems'),
        hint: 'Keep mixing a song from BandLab or another studio',
      },
      { name: 'Import tracks', icon: FileMusic, run: halt('copyTracks'), hint: 'From another song' },
      { name: 'Open demo', icon: FileMusic, run: () => s.show('demo') },
    ],
    Save: [
      { name: 'Save', icon: Save, run: s.saveNow, keys: s.keyFor('save') },
      {
        name: 'Download project',
        icon: FileDown,
        run: () => void s.saveFile('forma'),
        keys: s.keyFor('download'),
        hint: 'One .forma file with everything in it',
      },
      { name: 'Version history', icon: History, run: () => s.show('versions'), keys: s.keyFor('history') },
      { name: 'Rename…', icon: FilePenLine, run: () => s.show('project') },
      {
        name: 'Project settings…',
        icon: SlidersHorizontal,
        run: () => s.show('timing'),
        keys: s.keyFor('project'),
        hint: 'Tempo, time signature and key',
      },
    ],
    Share: [
      ...(demo ? [] : [{ name: 'Share…', icon: Users, run: () => s.show('share') }]),
      {
        name: 'Project notes',
        icon: MessageSquare,
        disabled: s.recording,
        run: halt('review'),
        keys: s.keyFor('notes'),
      },
      { name: 'Send to workspace…', icon: ArrowRightLeft, run: () => s.show('send') },
      { name: 'Master the song…', icon: Gem, disabled: s.recording, run: () => s.show('master') },
      { name: 'Export…', icon: Download, run: () => s.show('export'), keys: s.keyFor('export') },
      {
        name: 'Release kit',
        icon: Disc3,
        run: () => {
          s.stop()
          s.show('release')
        },
      },
    ],
    Tools: [
      {
        name: 'Library',
        icon: LibraryBig,
        run: () => s.show('library'),
        hint: 'Sounds, pictures, fonts, colors and presets in one place',
      },
      { name: 'Media shelf', icon: HardDrive, run: () => s.show('shelf') },
      {
        name: 'Code',
        icon: FileCode2,
        run: () => s.show('code'),
        hint: 'Have AI write music as code that turns into real tracks',
      },
      {
        name: 'Moodboards',
        icon: Images,
        run: () => s.show('mood'),
        hint: 'Use the sounds and colors from your boards here',
      },
      { name: 'Sound library', icon: LibraryBig, run: () => s.openSounds(), keys: s.keyFor('sounds') },
      {
        name: s.grid ? 'Show arrangement' : 'Live grid',
        icon: LayoutGrid,
        run: () => s.setGrid(!s.grid),
        keys: s.keyFor('grid'),
      },
      {
        name: (s.monitor ? 'Hide' : 'Show') + ' picture',
        icon: Film,
        run: () => s.showPicture(!s.monitor),
      },
      { name: 'MIDI devices', icon: KeyboardMusic, run: () => s.show('midi'), keys: s.keyFor('midi') },
    ],
    'Settings and help': [
      { name: 'Studio settings', icon: Keyboard, run: () => s.show('preferences'), keys: s.keyFor('settings') },
      {
        name: s.prefs.layout === 'Logic Pro' ? 'Use Forma shortcuts' : 'Use Logic shortcuts',
        icon: Command,
        run: () => s.pickLayout(s.prefs.layout === 'Logic Pro' ? 'Forma' : 'Logic Pro'),
      },
      { name: 'Find a command', icon: Search, run: () => s.show('find'), keys: s.keyFor('find') },
      { name: 'Workspace guide', icon: BookOpen, run: () => s.show('help'), keys: s.keyFor('guide') },
      { name: 'Appearance and size', icon: SunMoon, run: openLook, hint: 'Light or dark, larger or smaller' },
      ...(demo
        ? []
        : [{ name: 'Report a problem', icon: Bug, run: openReport, hint: 'Type it, say it or record the sound' }]),
    ],
  })
  return (
    <header>
      <div className="head-left">
        <Switcher
          app="studio"
          navigate={s.navigate}
          project={s.room || (home.hosted ? '' : s.deviceId)}
          manage={() => s.show('folder')}
        />
        <i />
        <Popup label="File menu" commands={file} className="btn file-opener" foot={<Palette />}>
          <span>File</span>
          <ChevronDown size={13} />
        </Popup>
        <button className="project-name" title={'Rename ' + p.name} onClick={() => s.show('project')}>
          <b>{p.name}</b>
          <span
            className={'saved ' + (s.room ? 'live' : '')}
            title={s.room ? s.status : s.saved === 'Saved' ? 'Autosaved on this device' : s.saved}
          >
            {s.room ? (
              <Users />
            ) : s.saved === 'Save failed' ? (
              <CloudOff />
            ) : s.saved === 'Saved' ? (
              <HardDrive />
            ) : (
              <LoaderCircle />
            )}
            <small>
              {s.room ? (s.status === 'Live' ? 'Live now' : s.status) : s.saved === 'Saving' || s.saved === 'Loading' ? s.saved + '…' : s.saved}
            </small>
          </span>
        </button>
      </div>
      <div className="transport">
        <Btn cls="back" label="Return to start (Home)" onClick={() => s.seek(0)}>
          <SkipBack size={16} fill="currentColor" />
        </Btn>
        <Btn label="Stop and rewind" cls="stop" onClick={() => s.stop(true)}>
          <Square size={14} fill="currentColor" />
        </Btn>
        <Btn label={s.playing ? 'Pause (Space)' : 'Play (Space)'} cls="play" onClick={s.togglePlay}>
          {s.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </Btn>
        <Btn
          label={s.recording ? 'Stop recording' : 'Record (R)'}
          cls={'rec ' + (s.recording ? 'recording' : '')}
          onClick={() => (s.recording ? s.stop() : s.startRecording())}
          onContextMenu={(e) => {
            e.preventDefault()
            if (!s.recording) s.show('record')
          }}
        >
          <span />
        </Btn>
        <Btn
          label="Loop playback"
          cls="cycle"
          icon={Repeat2}
          size={20}
          onClick={() => s.setLoop(!s.loop)}
          active={s.loop || s.grid}
          disabled={s.grid}
        />
        <div className="display">
          <Readout s={s} />
          <Timing s={s} held={liveChord(s.held, p.key)} />
          <button title="Song key" className="songkey" onClick={() => s.show('timing')}>
            {p.key.replace('minor', 'min').replace('major', 'maj')}
          </button>
        </div>
        <Btn cls="metro" label="Metronome" active={s.metro} onClick={() => s.setMetro(!s.metro)}>
          <MetronomeArm project={p} playing={s.playing} countIn={s.countIn} />
        </Btn>
      </div>
      <div className="head-right">
        {home.hosted && <Btn icon={Cloud} label="Server projects" onClick={() => s.show('house')} />}
        {!s.sounds && !s.ai && (
          <Btn label="Sound library (B)" cls="show-ai" icon={LibraryBig} onClick={() => s.openSounds()}>
            <span className="lbl keep">Sounds</span>
          </Btn>
        )}
        {!s.ai && !s.sounds && (
          <Btn label="Show assistant" cls="show-ai" onClick={() => s.setAi(true)}>
            <LogoIcon />
          </Btn>
        )}
        {s.project.picture && (
          <Btn
            icon={Film}
            cls="picture-toggle"
            label="Picture monitor"
            active={s.monitor}
            onClick={() => s.showPicture(!s.monitor)}
          />
        )}
        {!demo && (
          <Btn icon={Bug} cls="music-report" label="Report a problem" onClick={openReport}>
            <span className="lbl">Report</span>
          </Btn>
        )}
        <Btn icon={Search} cls="music-command" label="Find a command" onClick={() => s.show('find')}>
          <span className="lbl">Search</span>
        </Btn>
        {/* Working together lives in Save or share, until there is someone to work with. */}
        {!demo && (home.hosted || s.room) && (
          <Btn cls="share" icon={s.room ? Users : UserRoundPlus} label="Share" onClick={() => s.show('share')}>
            <span>{s.room ? (s.status === 'Live' ? s.peers.length + 1 + ' live' : s.status) : 'Share'}</span>
          </Btn>
        )}
        <Btn cls="export" label="Save or share" icon={Download} size={16} onClick={() => s.show('export')}>
          <span>Save or share</span>
        </Btn>
      </div>
    </header>
  )
}
export function Undo({ s }: S) {
  return (
    <div className="undo">
      <Btn
        label="Undo (Ctrl / ⌘ Z)"
        icon={Undo2}
        disabled={!s.history.past.length}
        onClick={() => s.undo()}
      />
      <Btn
        label="Redo (Ctrl / ⌘ Shift Z)"
        icon={Redo2}
        disabled={!s.history.next.length}
        onClick={() => s.undo(true)}
      />
    </div>
  )
}
