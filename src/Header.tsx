import { useEffect, useState } from 'react'
import { Palette } from './Landing'
import { home } from './home'
import { Switcher } from './suite/Workspaces'
import { Bug, Command, MessageSquare, Disc3, Cloud, HardDrive, ArrowRightLeft, Search, Film } from 'lucide-react'
import {
  LayoutGrid,
  LibraryBig,
  ChevronDown,
  FilePlus,
  FolderOpen,
  FileMusic,
  Save,
  History,
  Undo2,
  Redo2,
  FileCheck2,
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
  PenLine,
  Users,
  KeyboardMusic,
} from 'lucide-react'
import { Btn, Menu, LogoIcon, type S } from './ui'
import { useBeat } from './studio'
import { engine } from './audio'
import { openReport } from './report/report'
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
      <button className="counter" style={{ color: '#ff7a83' }} onClick={() => s.stop()} aria-live="polite">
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
  const goHome = () => s.navigate('/')
  const p = s.project
  return (
    <header>
      <div className="head-left">
        <Switcher app="studio" navigate={s.navigate} />
        <i />
        <Menu
          cls="project-name"
          label="Project menu"
          button={
            <>
              <b>{p.name}</b>
              <ChevronDown size={14} />
            </>
          }
        >
          <Palette />
          <button onClick={goHome}>
            <LayoutGrid />
            Studio home
          </button>
          <button onClick={() => s.show('project')}>
            <PenLine />
            Rename project
          </button>
          {home.hosted && (
            <button onClick={() => s.show('house')}>
              <Cloud />
              Server projects
            </button>
          )}
          <button onClick={() => s.show('new')}>
            <FilePlus />
            New project
          </button>
          <button onClick={() => s.show('demo')}>
            <FileMusic />
            Open demo
          </button>
          <hr />
          <button onClick={() => s.fileInput.current?.click()}>
            <FolderOpen />
            Open or import…
          </button>
          <button onClick={() => s.setGrid(!s.grid)}>
            <LayoutGrid />
            {s.grid ? 'Show arrangement' : 'Open live grid'}
          </button>
          <button onClick={() => s.openSounds()}>
            <LibraryBig />
            Sound library<kbd>{s.keyFor('sounds')}</kbd>
          </button>
          <button onClick={() => s.show('find')}>
            <Search />
            Find a command<kbd>{s.keyFor('find')}</kbd>
          </button>
          <button
            disabled={s.recording}
            onClick={() => {
              s.stop(false, false)
              s.show('review')
            }}
          >
            <MessageSquare />
            Project notes<kbd>{s.keyFor('notes')}</kbd>
          </button>
          <button
            onClick={() => {
              s.stop(false, false)
              s.show('copyTracks')
            }}
          >
            <FileMusic />
            Import tracks
          </button>
          <button onClick={() => s.show('shelf')}>
            <HardDrive />
            Media shelf
          </button>
          <button
            onClick={() => {
              s.stop()
              s.show('release')
            }}
          >
            <Disc3 />
            Release kit
          </button>
          <button onClick={() => s.show('send')}>
            <ArrowRightLeft />
            Send to Video
          </button>
          <button onClick={() => s.showPicture(!s.monitor)}>
            <Film />
            {s.monitor ? 'Hide' : 'Show'} picture
          </button>
          <button onClick={() => s.show('versions')}>
            <History />
            Project versions
          </button>
          <button onClick={() => s.saveFile('forma')}>
            <Save />
            Save a copy<kbd>{s.keyFor('save')}</kbd>
          </button>
          <hr />
          <button onClick={() => s.show('preferences')}>
            <Keyboard />
            Studio settings<kbd>{s.keyFor('settings')}</kbd>
          </button>
          <button onClick={() => s.pickLayout(s.prefs.layout === 'Logic Pro' ? 'Forma' : 'Logic Pro')}>
            <Command />
            {s.prefs.layout === 'Logic Pro' ? 'Use Forma shortcuts' : 'Use Logic shortcuts'}
          </button>
          <button onClick={() => s.show('timing')}>
            <SlidersHorizontal />
            Project settings
          </button>
          <button onClick={() => s.show('midi')}>
            <KeyboardMusic />
            MIDI devices
          </button>
          <button onClick={() => s.show('help')}>
            <Keyboard />
            Studio guide<kbd>{s.keyFor('guide')}</kbd>
          </button>
          <button onClick={openReport}>
            <Bug />
            Report a problem
          </button>
        </Menu>
        <span
          className={'saved ' + (s.room ? 'live' : '')}
          title={s.room ? s.status : s.saved === 'Saved' ? 'Autosaved on this device' : s.saved}
        >
          {s.room ? (
            <Users />
          ) : s.saved === 'Save failed' ? (
            <CloudOff />
          ) : s.saved === 'Saved' ? (
            <FileCheck2 />
          ) : (
            <LoaderCircle />
          )}
        </span>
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
          onClick={() => (s.recording ? s.stop() : s.show('record'))}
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
        <Btn icon={Bug} cls="music-report" label="Report a problem" onClick={openReport}>
          <span className="lbl">Report</span>
        </Btn>
        <Btn icon={Search} cls="music-command" label="Find a command" onClick={() => s.show('find')}>
          <span className="lbl">Search</span>
        </Btn>
        <Btn cls="share" icon={s.room ? Users : UserRoundPlus} label="Share" onClick={() => s.show('share')}>
          <span>{s.room ? (s.status === 'Live' ? s.peers.length + 1 + ' live' : s.status) : 'Share'}</span>
        </Btn>
        <Btn cls="export" label="Export" icon={Download} size={16} onClick={() => s.show('export')}>
          <span>Export</span>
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
