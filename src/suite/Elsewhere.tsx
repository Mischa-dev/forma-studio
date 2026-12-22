import { useState } from 'react'
import { ArrowUpRight, type LucideIcon } from 'lucide-react'
import { names, errorText, type Workspace } from './model'
import { appIcons } from './Workspaces'
import { Help } from './widgets'
import { awayText, carryFiles, destinations } from '../openFiles'
import type { Sorted } from '../fileKinds'

export type Choice = { name: string; icon: LucideIcon; run: () => void | Promise<void> }
/** Offer the right workspace for files this one cannot use. */
export default function Elsewhere({
  app,
  files,
  leave,
  close,
  extra = [],
}: {
  app: Workspace
  files: Sorted[]
  leave: (url: string) => void | Promise<void>
  close: () => void
  extra?: Choice[]
}) {
  const [busy, work] = useState(false),
    [error, warn] = useState('')
  const targets = destinations(files)
  async function go(run: () => void | Promise<void>) {
    if (busy) return
    work(true)
    warn('')
    try {
      await run()
    } catch (e) {
      warn(errorText(e))
    } finally {
      work(false)
    }
  }
  return (
    <>
      <Help>{awayText(app, files)}</Help>
      {extra.map(({ name, icon: Icon, run }) => (
        <button key={name} type="button" className="s-secondary" disabled={busy} onClick={() => go(run)}>
          <Icon size={16} /> {name}
        </button>
      ))}
      {targets.map((to, i) => {
        const Icon = appIcons[to]
        return (
          <button
            key={to}
            type="button"
            className={i ? 's-secondary' : 's-action'}
            disabled={busy}
            onClick={() => go(async () => leave(await carryFiles(app, to, files)))}
          >
            <Icon size={16} /> Open in {names[to]} <ArrowUpRight size={14} />
          </button>
        )
      })}
      {targets.length > 0 ? (
        <Help>This starts a new project there. The project you have open is saved and stays as it is.</Help>
      ) : (
        <Help>These belong in different workspaces. Drop them in one kind at a time.</Help>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="s-chip" disabled={busy} onClick={close}>
        Cancel
      </button>
    </>
  )
}
