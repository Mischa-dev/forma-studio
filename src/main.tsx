import './demo/start'
import './look/look'
import './look/announce'
import { offlineHome, hostedOnline } from './offline'
import Library from './StudioLibrary'
import { home, request } from './home'
import { Landing } from './Landing'
import { demo } from './demo/flag'
import { lazy, Suspense, useEffect, useState } from 'react'
import { pending } from './start/pending'
import { CrashScreen, ReportHost } from './report/Host'
import { LookHost } from './look/Host'
import { watchErrors } from './report/report'
import { backupOn } from './backup/flag'
import { editorLock, holdOpen } from './backup/local'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/500.css'
import './app.css'
import './landing.css'
import './look/access.css'
import './look/touch.css'
import { kinds } from './suite/model'
const Studio = lazy(() => import('./MusicStudio'))
const BackupHost = lazy(() => import('./backup/BackupHost'))
const Start = lazy(() => import('./start/Start'))
const DemoHome = demo ? lazy(() => import('./demo/DemoHome')) : Landing
function Music({ fresh }: { fresh: boolean }) {
  const [creating, form] = useState(fresh)
  useEffect(() => {
    // Have the studio ready by the time a template is chosen.
    if (creating) void import('./MusicStudio')
  }, [])
  if (!creating) return <Studio />
  return (
    <Start
      app="studio"
      create={(project, folder, stems) => {
        pending.stems = stems
        pending.song = { project, folder }
        history.replaceState(null, '', '/?studio')
        form(false)
      }}
    />
  )
}
const query = new URLSearchParams(location.search),
  fragment = new URLSearchParams(location.hash.slice(1))
const workspace = kinds.find((k) => query.has(k) || fragment.has(k))
const Visual = lazy(async () => {
  const { default: Workspace } = await import('./suite/Workspace')
  const kind = workspace!
  const mod =
    kind === 'board'
      ? { editor: (await import('./board/Board')).default, demo: (await import('./board/demo')).mood }
      : kind === 'video'
        ? { editor: (await import('./video/Video')).default, demo: (await import('./video/demo')).motionDemo }
        : { editor: (await import('./photo/Photo')).default, demo: (await import('./photo/demo')).cover }
  return { default: () => <Workspace kind={kind} mod={mod} /> }
})
watchErrors()
const root = createRoot(document.getElementById('root')!)
;(demo ? Promise.resolve({ hosted: false }) : request('home').catch(offlineHome))
  .then(async (value) => {
    if(value.hosted)hostedOnline()
    Object.assign(home, value)
    if (home.user && new URLSearchParams(location.search).has('fromHome')) {
      let fragment = ''
      try {
        fragment = sessionStorage.getItem('studio-return') || ''
        sessionStorage.removeItem('studio-return')
      } catch {}
      const target = /^#(room|folder|photo|video|board)=[a-z0-9_-]+$/i.test(fragment) ? fragment : ''
      const next = target.startsWith('#room=') ? '/?studio' + target : '/' + target
      // The studio reads its initial room when its module loads.
      if (target) return location.replace(next)
      history.replaceState(null, '', '/')
    }
    const params = new URLSearchParams(location.search),
      hash = new URLSearchParams(location.hash.slice(1))
    const direct = params.has('studio') || hash.has('room')
    const active = !home.hosted || home.user
    const editing = !!active && (direct || !!workspace)
    if (demo && direct) await import('./demo/arrive').then((m) => m.arrive())
    if (editing) {
      await holdOpen('', editorLock)
      const project = hash.get('song') || (workspace && hash.get(workspace))
      if (project && !home.hosted && backupOn())
        await import('./backup/service').then((s) => s.before(project)).catch(() => {})
    }
    root.render(
      <>
        <CrashScreen>
          <Suspense
            fallback={
              <div className="overlay">
                <div className="busy">Opening Forma…</div>
              </div>
            }
          >
            {direct && active ? (
              <Music fresh={params.has('new') && !hash.has('room') && !hash.has('song')} />
            ) : workspace && active ? (
              <Visual />
            ) : home.hosted && home.user ? (
              <Library />
            ) : (
              <DemoHome />
            )}
          </Suspense>
        </CrashScreen>
        <LookHost />
        {!demo && <ReportHost />}
        {editing && (backupOn() || home.hosted) && (
          <Suspense fallback={null}>
            <BackupHost />
          </Suspense>
        )}
      </>,
    )
  })
  .catch(() =>
    root.render(
      <div className="overlay">
        <button className="primary" onClick={() => location.reload()}>
          Studio unavailable · Retry
        </button>
      </div>,
    ),
  )
