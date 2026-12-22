import { lazy, Suspense, useEffect, useState } from 'react'
const Panel = lazy(() => import('./Panel'))

/** Lives beside the workspace, so the same choices open from anywhere in Forma. */
export function LookHost() {
  const [open, show] = useState(false)
  useEffect(() => {
    const ask = () => show(true)
    window.addEventListener('forma:look', ask)
    return () => window.removeEventListener('forma:look', ask)
  }, [])
  return open ? (
    <Suspense fallback={null}>
      <Panel close={() => show(false)} />
    </Suspense>
  ) : null
}
