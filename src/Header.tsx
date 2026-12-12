import { Palette } from './Landing'
import { home } from './home'
import { Cloud } from 'lucide-react'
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
  CloudCheck,
  CloudOff,
  Download,
  UserRoundPlus,
  SkipBack,
  Play,
  Pause,
  Square,
  Repeat2,
  Metronome,
  SlidersHorizontal,
  Keyboard,
  PenLine,
  Users,
  KeyboardMusic,
} from 'lucide-react'
import { Btn, Menu, LogoIcon, type S } from './ui'
import { useBeat } from './studio'
import { formatBeat } from './utils'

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
    <button className="counter" onClick={() => s.seek(0)} title="Bar • Beat • Sixteenth · Return to start">
      {formatBeat(v, p.beats)
        .split('.')
        .map((n, i) => (
          <span key={i}>{n}</span>
        ))}
    </button>
  )
}
export default function Header({ s }: S) {
  function goHome() {
    if (s.recording || (s.room && s.status !== 'Live') || (!s.room && s.saved === 'Saving')) {
      s.tell('Finish recording and wait for saves to complete before leaving.')
      return
    }
    location.assign('/')
  }
  const p = s.project
  return (
    <header>
      <div className="head-left">
        <button className="brand" aria-label="Forma home" onClick={goHome}>
          <span className="logomark" />
          Forma
        </button>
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
            Sound library<kbd>B</kbd>
          </button>
          <button onClick={() => s.show('versions')}>
            <History />
            Project versions
          </button>
          <button onClick={() => s.saveFile('forma')}>
            <Save />
            Save a copy<kbd>⌘ S</kbd>
          </button>
          <hr />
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
            Studio guide<kbd>?</kbd>
          </button>
        </Menu>
        <span
          className={'saved ' + (s.room ? 'live' : '')}
          title={s.room ? s.status : s.saved === 'Saved' ? 'Autosaved on this device' : s.saved}
        >
          {s.saved === 'Save failed' ? <CloudOff /> : s.room ? <Users /> : <CloudCheck />}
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
          <button title="Tempo" onClick={() => s.show('timing')}>
            {p.bpm}
            <small>BPM</small>
          </button>
          <button title="Time signature" className="signature" onClick={() => s.show('timing')}>
            {p.beats}/4
          </button>
          <button title="Song key" className="songkey" onClick={() => s.show('timing')}>
            {p.key.replace('minor', 'min').replace('major', 'maj')}
          </button>
        </div>
        <Btn
          cls="metro"
          icon={Metronome}
          label="Metronome"
          size={19}
          active={s.metro}
          onClick={() => s.setMetro(!s.metro)}
        />
      </div>
      <div className="head-right">
        {home.hosted && <Btn icon={Cloud} label="Server projects" onClick={() => s.show('house')} />}
        {!s.sounds && !s.ai && (
          <Btn label="Sound library (B)" cls="show-ai" icon={LibraryBig} onClick={() => s.openSounds()} />
        )}
        {!s.ai && !s.sounds && (
          <Btn label="Show assistant" cls="show-ai" onClick={() => s.setAi(true)}>
            <LogoIcon />
          </Btn>
        )}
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
