import Library from './StudioLibrary'
import { home, request } from './home'
import { Landing } from './Landing'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/500.css'
import { useStudio } from './studio'
import Header from './Header'
import Arrangement from './Arrangement'
import Dock from './Dock'
import Assistant from './AssistantPanel'
import './app.css'
import './dock.css'
import './landing.css'
import './compact.css'

const Dialogs = lazy(() => import('./Dialogs'))
const SoundBrowser = lazy(() => import('./SoundBrowser'))
function App() {
  const s = useStudio()
  return (
    <div
      className="shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const file = e.dataTransfer.files[0]
        if (file) s.importFile(file)
      }}
    >
      <Header s={s} />
      <main>
        <div className="workspace">
          <Arrangement s={s} />
          <Dock s={s} />
        </div>
        <Assistant s={s} />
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
        accept=".mid,.midi,.json,.forma,audio/*"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) s.importFile(file)
          e.target.value = ''
        }}
      />
      {s.dialog && (
        <Suspense fallback={null}>
          <Dialogs key={s.dialog} s={s} />
        </Suspense>
      )}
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
          <div className="busy">{s.busy}</div>
        </div>
      )}
    </div>
  )
}
const root = createRoot(document.getElementById('root')!)
request('home')
  .then((value) => {
    Object.assign(home, value)
    if (home.user && new URLSearchParams(location.search).has('fromHome')) {
      let fragment = ''
      try {
        fragment = sessionStorage.getItem('studio-return') || ''
        sessionStorage.removeItem('studio-return')
      } catch {}
      const target = /^#(room|folder)=[a-z0-9_-]+$/i.test(fragment) ? fragment : ''
      const next = target.startsWith('#room=') ? '/?studio' + target : '/' + target
      // The studio reads its initial room when its module loads.
      if (target) return location.replace(next)
      history.replaceState(null, '', '/')
    }
    const direct = new URLSearchParams(location.search).has('studio') || location.hash.includes('room=')
    root.render(
      direct && (!home.hosted || home.user) ? <App /> : home.hosted && home.user ? <Library /> : <Landing />,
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
