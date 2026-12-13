import { useEffect, useState, useRef } from 'react'
import { available, current, plan, prepare, removePack, inspectInstallation } from './offline'
import { home } from './home'
import './offline.css'
function mb(size: number) {
  return (size / 1048576).toFixed(1) + ' MiB'
}
export default function OfflineInstall() {
  if (!available || home.hosted) return null
  return <Installer />
}
function Installer() {
  const [installed, show] = useState<Awaited<ReturnType<typeof current>>>()
  const [pack, choose] = useState<Awaited<ReturnType<typeof plan>>>()
  const [busy, wait] = useState(false)
  const [progress, mark] = useState(0)
  const [confirm, ask] = useState(false)
  const [message, tell] = useState('')
  const abort = useRef<AbortController | null>(null)
  const offline = document.documentElement.dataset.formaOffline === 'true'
  useEffect(() => {
    void inspectInstallation()
      .then(show)
      .catch(() => tell('Storage unavailable in this browser.'))
    return () => abort.current?.abort()
  }, [])
  async function run(action: 'plan' | 'install' | 'remove') {
    wait(true)
    tell('')
    mark(0)
    try {
      if (action === 'plan') {
        const next = await plan()
        if (next.version === installed?.version) tell('The offline copy is up to date.')
        else choose(next)
      }
      if (action === 'install' && pack) {
        const controller = new AbortController()
        abort.current = controller
        await prepare(pack, controller.signal, mark)
        choose(undefined)
        tell('Offline copy ready. Open this same address in this browser.')
      }
      if (action === 'remove') {
        await removePack()
        ask(false)
        choose(undefined)
        tell('Offline app removed. Local projects are unchanged.')
      }
      show(await current())
    } catch (e) {
      tell(
        abort.current?.signal.aborted
          ? 'Cancelled. Your previous copy is unchanged.'
          : e instanceof Error
            ? e.message
            : 'Offline install failed.',
      )
    } finally {
      wait(false)
      abort.current = null
    }
  }
  return (
    <details className="local-offline">
      <summary>
        {offline
          ? 'Working offline'
          : installed
            ? 'Offline studio · ' + mb(installed.bytes)
            : 'Offline studio'}
      </summary>
      <p>
        Save all four editors and their built-in sounds and artwork here. No projects, logins or imported
        media go in this download. Back up your work separately.
      </p>
      {offline ? (
        <p>Device projects only. Restart the local server and reload to use sessions or refresh this copy.</p>
      ) : (
        <>
          <div>
            {!pack && !confirm && (
              <button type="button" disabled={busy} onClick={() => void run('plan')}>
                {installed ? 'Check for updates' : 'Check download size'}
              </button>
            )}
            {pack && !busy && (
              <>
                <button type="button" onClick={() => void run('install')}>
                  Download for offline use · {mb(pack.bytes)}
                </button>
                <button type="button" onClick={() => choose(undefined)}>
                  Not now
                </button>
              </>
            )}
            {busy && pack && (
              <>
                <progress aria-label="Offline download" value={progress} max={pack.bytes} />
                <button type="button" onClick={() => abort.current?.abort()}>
                  Cancel download
                </button>
              </>
            )}
            {installed &&
              !pack &&
              !busy &&
              (confirm ? (
                <>
                  <button type="button" onClick={() => void run('remove')}>
                    Remove app files only
                  </button>
                  <button type="button" onClick={() => ask(false)}>
                    Keep offline copy
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => ask(true)}>
                  Remove offline copy
                </button>
              ))}
          </div>
          {installed && (
            <p>
              Use your browser’s Install app or Add to Home Screen if available. Keep the same port and
              browser profile. Downloading an update temporarily needs space for both copies.
            </p>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
