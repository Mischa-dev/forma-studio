import { errorText } from '../explain'
import { useEffect, useState } from 'react'
import { request } from '../home'

type Grant = { id: string; expires: number }
type State = { available: boolean; grant?: Grant; token?: string }
export function SavedPair({
  project,
  listen,
  active,
}: {
  project: string
  listen: (id: string) => void
  active: boolean
}) {
  const [state, set] = useState<State>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    let stopped = false
    request('grants', { project, action: 'status' }).then(
      (v) => {
        if (!stopped) set(v)
      },
      () => {},
    )
    return () => {
      stopped = true
    }
  }, [project])
  const grant = state?.grant
  if (!state?.available) return null
  async function change(action: 'create' | 'revoke') {
    wait(true)
    warn('')
    try {
      set(await request('grants', { project, action, ...(action === 'revoke' ? { id: grant?.id } : {}) }))
    } catch (e) {
      warn(errorText(e, 'Connection unavailable.'))
    } finally {
      wait(false)
    }
  }
  return (
    <details>
      <summary>Saved connection · this project</summary>
      <p>
        One trusted client can reconnect for seven days. Each time you resume, it can read the current outline
        and propose drafts for up to 15 minutes. No media. Only you can apply.
      </p>
      {grant ? (
        <>
          <small>Expires {new Date(grant.expires).toLocaleString()}</small>
          {state.token && (
            <>
              <p>Shown once. Save privately as FORMA_PAIR in your MCP client, not in chat.</p>
              <input
                aria-label="Private saved connection"
                readOnly
                value={state.token}
                onFocus={(e) => e.currentTarget.select()}
              />
            </>
          )}
          {!active && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                set({ available: true, grant })
                listen(grant.id)
              }}
            >
              Resume saved connection
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => change('revoke')}>
            Revoke saved connection
          </button>
        </>
      ) : (
        !active && (
          <button type="button" disabled={busy} onClick={() => change('create')}>
            Create 7-day connection
          </button>
        )
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
