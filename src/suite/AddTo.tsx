import { useEffect, useState } from 'react'
import { Clapperboard, Image, PanelsTopLeft, Plus } from 'lucide-react'
import { recentProjects, type Recent } from '../start/recent'
import type { Kind } from './model'

const icons = { photo: Image, video: Clapperboard, board: PanelsTopLeft }

/** The newest projects in other workspaces, to add a picture to what someone is already making. */
export function AddTo({ apps, add, disabled }: { apps: Kind[]; add: (app: Kind, id: string) => void; disabled?: boolean }) {
  const [rows, show] = useState<(Recent & { app: Kind })[]>([])
  const wanted = apps.join()
  useEffect(() => {
    let here = true
    Promise.all(
      apps.map(async (app) => (await recentProjects(app).catch(() => [])).slice(0, 4).map((r) => ({ ...r, app }))),
    ).then((all) => here && show(all.flat().sort((a, b) => b.updated - a.updated).slice(0, 5)))
    return () => {
      here = false
    }
  }, [wanted])
  if (!rows.length) return null
  return (
    <div className="s-add-to" role="group" aria-label="Add to a project you have">
      <b>Or add it to a project you have</b>
      {rows.map((r) => {
        const Icon = icons[r.app]
        return (
          <button key={r.id} className="s-secondary" disabled={disabled} onClick={() => add(r.app, r.id)}>
            <Icon size={16} />
            <span>{r.name || 'Untitled'}</span>
            <Plus size={14} />
          </button>
        )
      })}
    </div>
  )
}
