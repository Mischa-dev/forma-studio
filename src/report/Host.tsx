import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { openReport } from './report'
import { demo } from '../demo/flag'
const Panel = lazy(() => import('./Panel'))

/** Lives beside the workspace, so a report survives a workspace that fails. */
export function ReportHost() {
  // 0 means never opened. Each request to open brings the panel back with
  // whatever the reporter had already written or recorded.
  const [calls, call] = useState(0)
  useEffect(() => {
    const open = () => call((n) => n + 1)
    window.addEventListener('forma:report', open)
    return () => window.removeEventListener('forma:report', open)
  }, [])
  return calls ? (
    <Suspense fallback={null}>
      <Panel calls={calls} />
    </Suspense>
  ) : null
}

export class CrashScreen extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    // React reports caught errors to the console only. Pass the message on so
    // that it reaches the report's list of recent errors.
    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }))
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="overlay">
        <div className="dialog" role="alert">
          <h2>Forma ran into a problem</h2>
          <p>
            Your last saved work is safe. {demo ? 'Reload' : 'Tell us what you were doing, then reload'} to carry on.
          </p>
          <div className="actions">
            {!demo && (
              <button className="secondary" onClick={openReport}>
                Report a problem
              </button>
            )}
            <button className="primary" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
