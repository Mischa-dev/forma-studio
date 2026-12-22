import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloudOff, FolderSync, History, LoaderCircle, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { errorText } from '../explain'
import { home } from '../home'
import { Modal } from '../suite/widgets'
import { Copies } from './Copies'
import { connect, disconnect, nameDevice, resume, run, start, useBackup } from './service'
import './backup.css'
import '../suite/workspace.css'
const RestoreList = lazy(() => import('./RestoreList'))

function ago(at: number, now: number) {
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago')
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
function useNow() {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 20000)
    return () => clearInterval(timer)
  }, [])
  return Math.max(now, Date.now())
}

/** Where backups stand, on the home page. */
export default function BackupCard() {
  const s = useBackup()
  const now = useNow()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [window_, open] = useState<'' | 'settings' | 'restore'>('')
  useEffect(() => void start(), [])
  async function act(fn: () => Promise<void>) {
    if (busy) return
    warn('')
    wait(true)
    try {
      await fn()
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  if (s.state === 'loading') return <section className="backup-card" aria-label="Backup" aria-busy="true" />
  const on = s.state === 'on' || s.state === 'working'
  const waiting = [
    ...s.open.map((w) => '“' + w.name + '” is open in another tab. Close it to get the changes from ' + w.from + '.'),
    ...(s.arriving.length
      ? [
          (s.arriving.length === 1 ? '“' + s.arriving[0] + '” is' : s.arriving.length + ' projects are') +
            ' still being copied to this device. Forma will add ' +
            (s.arriving.length === 1 ? 'it' : 'them') +
            ' when that’s done.',
        ]
      : []),
    ...s.problems,
  ]
  return (
    <section className={'backup-card is-' + s.state} aria-label="Backup">
      <div className="backup-line">
        {s.state === 'working' || busy ? (
          <LoaderCircle className="backup-spin" size={22} />
        ) : on ? (
          <ShieldCheck size={22} />
        ) : s.state === 'failed' || s.state === 'paused' ? (
          <TriangleAlert size={22} />
        ) : s.state === 'unsupported' ? (
          <CloudOff size={22} />
        ) : (
          <FolderSync size={22} />
        )}
        <div role="status">
          <b>
            {on
              ? 'Backed up'
              : s.state === 'paused'
                ? 'Backup is paused'
                : s.state === 'failed'
                  ? 'Backup stopped'
                  : s.state === 'unsupported'
                    ? 'No automatic backup in this browser'
                    : home.hosted
                      ? 'Keep a copy on this computer'
                      : 'Back up and sync your projects'}
          </b>
          <span>
            {s.state === 'working'
              ? (s.doing || 'Checking for changes') + '…'
              : s.state === 'on'
                ? 'To ' + s.folder + (s.at ? ' · ' + ago(s.at, now) : '')
                : s.state === 'paused'
                  ? 'Your browser needs a click before Forma can use ' + s.folder + ' again.'
                  : s.state === 'failed'
                    ? s.error
                    : s.state === 'unsupported'
                      ? home.hosted
                        ? 'Your projects are on the server. Open Forma in Chrome or Edge on a computer to keep a copy there too.'
                        : 'Open Forma in Chrome or Edge on a computer to set one up. Until then, download a copy of anything important.'
                      : home.hosted
                        ? 'Your account already follows you to every device. Choose a folder to keep a second copy of everything here.'
                        : 'Choose a folder and Forma keeps a copy of everything there. Pick one in iCloud Drive, Dropbox or OneDrive to have the same projects on all your computers.'}
          </span>
        </div>
        <div className="backup-actions">
          {s.state === 'off' && (
            <button type="button" className="backup-main" disabled={busy} onClick={() => void act(connect)}>
              Choose folder
            </button>
          )}
          {s.state === 'paused' && (
            <button type="button" className="backup-main" disabled={busy} onClick={() => void act(resume)}>
              Resume backup
            </button>
          )}
          {s.state === 'failed' && (
            <>
              <button type="button" className="backup-main" disabled={busy} onClick={() => void act(run)}>
                Try again
              </button>
              <button type="button" disabled={busy} onClick={() => void act(connect)}>
                Choose folder
              </button>
            </>
          )}
          {on && (
            <>
              <button type="button" onClick={() => open('restore')}>
                <History size={15} /> Older copies
              </button>
              <button type="button" onClick={() => open('settings')}>
                Settings
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {on && waiting.length > 0 && (
        <ul className="backup-waiting">
          {waiting.slice(0, 6).map((text) => (
            <li key={text}>{text}</li>
          ))}
          {waiting.length > 6 && <li>And {waiting.length - 6} more.</li>}
        </ul>
      )}
      <Copies />
      {home.hosted && home.backup && (
        <p className="backup-server">
          {home.backup.error
            ? 'The server’s own daily backup didn’t work. ' + home.backup.error
            : home.backup.at
              ? 'The server backed itself up ' + ago(home.backup.at, now) + '.'
              : 'The server makes its first backup within a few minutes of starting.'}
        </p>
      )}
      {window_ &&
        createPortal(
          <Modal
            title={window_ === 'settings' ? 'Backup' : 'Older copies'}
            subtitle="FORMA"
            width={window_ === 'settings' ? 440 : 620}
            close={() => open('')}
          >
            {window_ === 'settings' ? (
              <Settings close={() => open('')} />
            ) : (
              <Suspense fallback={<p className="s-help">Reading the backup folder…</p>}>
                <RestoreList />
              </Suspense>
            )}
          </Modal>,
          document.body,
        )}
    </section>
  )
}

function Settings({ close }: { close: () => void }) {
  const s = useBackup()
  const [sure, ask] = useState(false)
  const [error, warn] = useState('')
  const attempt = (fn: () => Promise<void>) => fn().catch((e) => warn(errorText(e)))
  return (
    <div className="s-form backup-settings">
      <p className="s-help">
        Backing up to <b>{s.folder}</b>. Forma checks it every {home.hosted ? 'ten minutes' : 'minute'} while a tab is
        open.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void attempt(() => nameDevice(String(new FormData(e.currentTarget).get('device')))).then(close)
        }}
      >
        <label>
          Name of this computer
          <input name="device" defaultValue={s.device} maxLength={40} required />
        </label>
        <p className="s-help">
          {home.hosted
            ? 'Shown beside the copies it makes.'
            : 'If you change a project on two devices at once, Forma keeps both and uses this name to tell them apart.'}
        </p>
        <button type="submit" className="s-action">
          Save name
        </button>
      </form>
      <button type="button" className="s-secondary" onClick={() => void attempt(run).then(close)}>
        Back up now
      </button>
      <button type="button" className="s-secondary" onClick={() => void attempt(connect).then(close)}>
        Use a different folder
      </button>
      {sure ? (
        <div className="backup-sure">
          <p className="s-help">
            New work will no longer be backed up from this computer. The projects here and the copies in the folder both
            stay.
          </p>
          <button type="button" className="s-secondary" onClick={() => void attempt(disconnect).then(close)}>
            Stop backing up
          </button>
          <button type="button" className="s-secondary" onClick={() => ask(false)}>
            <X size={14} /> Keep it on
          </button>
        </div>
      ) : (
        <button type="button" className="s-secondary" onClick={() => ask(true)}>
          Stop backing up…
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
