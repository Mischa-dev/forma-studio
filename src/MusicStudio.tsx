import { dropped } from './dropped'
import { home } from './home'
import { demo } from './demo/flag'
import { describeProject } from './report/report'
import { musicCover, previewBlob, sendPreview } from './suite/covers'
import { lazy, Suspense, useEffect } from 'react'
import { useStudio } from './studio'
import { live, useSteady } from './view'
import { resumeTour, useTour } from './start/tour'
import HeaderView from './Header'
import SpaceNotice from './SpaceNotice'
import SaveRecovery, { MissingAudio, TakeRecovery } from './SaveRecovery'
import Arrangement from './Arrangement'
import DockView from './Dock'
import AssistantView from './AssistantPanel'
import { anyFile } from './fileKinds'
import './dock.css'
import './compact.css'
import './musicBridge.css'
import './calm.css'
import Hints from './Hints'
const Header = live(HeaderView)
const Dock = live(DockView)
const Assistant = live(AssistantView)
const Rides = lazy(() => import('./rides/Panel'))
const Orbit = lazy(() => import('./orbit/Editor'))
const Monk = lazy(() => import('./monk/Editor'))
const PluginPanel = lazy(() => import('./plugins/Panel'))
const MusicReview = lazy(() => import('./review/Music'))
const TrackImport = lazy(() => import('./TrackImport'))
const MusicRepair = lazy(() => import('./repair/Bridge').then((m) => ({ default: m.MusicRepair })))
const HitDialog = lazy(() => import('./HitDialog'))
const SplitDialog = lazy(() => import('./parts/SplitDialog'))
const StemDialog = lazy(() => import('./stemImport/StemDialog'))
const MasterDialog = lazy(() => import('./master/MasterDialog'))
const FindChords = lazy(() => import('./listen/FindChords'))
const HumDialog = lazy(() => import('./hum/HumDialog'))
const Release = lazy(() => import('./release/Release'))
const MusicBridge = lazy(() => import('./MusicBridge'))
const MidiPanel = lazy(() => import('./MidiPanel'))
const Harmony = lazy(() => import('./ChordEditor'))
const AddPlayers = lazy(() => import('./players/AddPlayers'))
const TempoEditor = lazy(() => import('./TempoEditor'))
const Picture = live(lazy(() => import('./Picture')))
const MusicTour = lazy(() => import('./start/MusicTour'))
const Dialogs = lazy(() => import('./Dialogs'))
const SoundBrowser = live(lazy(() => import('./SoundBrowser')))
const DemoNotice = demo ? lazy(() => import('./demo/DemoNotice')) : undefined
export default function Music() {
  const s = useSteady(useStudio())
  const touring = useTour() === 'studio'
  useEffect(() => {
    // A sound on its way in starts the guide itself, once it has landed.
    if (!new URLSearchParams(location.search).has('transfer')) resumeTour('studio')
  }, [])
  useEffect(
    () =>
      describeProject(() => ({
        Project: s.project.name,
        'Project size':
          s.project.tracks.length +
          ' tracks, ' +
          s.project.tracks.reduce((n, t) => n + t.clips.length, 0) +
          ' clips, ' +
          s.project.bpm +
          ' BPM',
        Saving: s.room ? s.status : s.saved,
      })),
    [s.project, s.room, s.status, s.saved],
  )
  useEffect(() => {
    const id = home.hosted
      ? s.status === 'Live'
        ? s.room
        : ''
      : !s.room && s.saved === 'Saved'
        ? s.deviceId
        : ''
    if (!s.ready || !id || s.loadError) return
    let live = true
    const timer = window.setTimeout(() => {
      const art = musicCover(s.project)
      if (art)
        void previewBlob(art)
          .then((file) => (live ? sendPreview(id, 'auto', file) : undefined))
          .catch(() => {})
    }, 450)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [s.project, s.status, s.room, s.ready, s.saved, s.deviceId, s.loadError])
  if (s.loadError)
    return (
      <div className="overlay">
        <div className="dialog">
          <h2>Unable to open song</h2>
          <p>{s.loadError}</p>
          <button className="primary" onClick={() => location.assign('/')}>
            Studio home
          </button>
        </div>
      </div>
    )
  if (!s.ready)
    return (
      <div className="overlay">
        <div className="busy">Opening Music…</div>
      </div>
    )
  return (
    <div
      className="shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void dropped(e.dataTransfer).then((files) => s.importFiles(files))
      }}
    >
      <Header s={s} />
      <Hints keyFor={s.keyFor} />
      {s.dialog !== 'transfer' && <SaveRecovery s={s} />}
      <MissingAudio s={s} />
      <SpaceNotice />
      {DemoNotice && (
        <Suspense fallback={null}>
          <DemoNotice name={s.project.name} download={() => void s.saveFile('forma')} />
        </Suspense>
      )}
      {touring && (
        <Suspense fallback={null}>
          <MusicTour s={s} />
        </Suspense>
      )}
      <main>
        <h1 className="only-heard">{s.project.name + ', Music'}</h1>
        <div className="workspace">
          <Arrangement s={s} />
          <Dock s={s} />
        </div>
        <Assistant s={s} />
        {s.monitor && (
          <Suspense fallback={<aside className="assistant" />}>
            <Picture s={s} />
          </Suspense>
        )}
        {s.sounds && (
          <Suspense fallback={<aside className="assistant" />}>
            <SoundBrowser s={s} />
          </Suspense>
        )}
      </main>
      <input
        type="file"
        hidden
        ref={s.fileInput}
        multiple
        accept={anyFile}
        onChange={(e) => {
          void s.importFiles([...(e.target.files || [])], { stems: s.pickingStems.current })
          e.target.value = ''
        }}
      />
      {s.dialog && (
        <Suspense fallback={null}>
          {s.dialog === 'rides' ? (
            <Rides s={s} />
          ) : s.dialog === 'orbit' ? (
            <Orbit key={s.track.id} s={s} />
          ) : s.dialog === 'monk' ? (
            <Monk key={s.track.id} s={s} />
          ) : s.dialog === 'plugin' ? (
            <PluginPanel s={s} />
          ) : s.dialog === 'review' ? (
            <MusicReview s={s} />
          ) : s.dialog === 'copyTracks' ? (
            <TrackImport s={s} />
          ) : s.dialog === 'repair' ? (
            <MusicRepair s={s} />
          ) : s.dialog === 'drumHits' ? (
            <HitDialog s={s} />
          ) : s.dialog === 'split' ? (
            <SplitDialog s={s} />
          ) : s.dialog === 'stems' ? (
            <StemDialog s={s} />
          ) : s.dialog === 'master' ? (
            <MasterDialog s={s} />
          ) : s.dialog === 'chords' ? (
            <FindChords s={s} />
          ) : s.dialog === 'hum' || s.dialog === 'voiceNotes' ? (
            <HumDialog key={s.dialog} s={s} />
          ) : s.dialog === 'release' ? (
            <Release
              current={{
                music: s.project,
                id: home.hosted
                  ? s.status === 'Live'
                    ? s.room
                    : undefined
                  : s.room
                    ? undefined
                    : s.deviceId,
              }}
              navigate={s.navigate}
              close={() => s.show('')}
            />
          ) : s.dialog === 'midi' ? (
            <MidiPanel s={s} />
          ) : s.dialog === 'harmony' ? (
            <Harmony s={s} />
          ) : s.dialog === 'players' ? (
            <AddPlayers s={s} />
          ) : s.dialog === 'tempoMap' ? (
            <TempoEditor s={s} />
          ) : ['find', 'folder', 'elsewhere', 'linkVideo', 'transfer', 'shelf', 'mood', 'code', 'library', 'send'].includes(s.dialog) ? (
            <MusicBridge key={s.dialog} s={s} />
          ) : (
            <Dialogs key={s.dialog} s={s} />
          )}
        </Suspense>
      )}
      {s.unplaced && <TakeRecovery s={s} />}
      {s.toast && (
        <div className="toast" role="status">
          {s.toast}
        </div>
      )}
      {home.hosted && s.room && s.status === 'Connecting' && (
        <div className="overlay">
          <div className="busy">Connecting to studio…</div>
        </div>
      )}
      {s.busy && (
        <div className="overlay">
          <div className="busy">
            {s.busy}
            {s.cancelExport && (
              <button className="inline" style={{ marginLeft: 18 }} onClick={s.cancelExport}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
