import { Link2, SquareArrowOutUpRight } from 'lucide-react'
import { names } from './model'
import { openLink } from './openLink'
import { IconButton } from './widgets'
import type { WorkProps } from './workbench'
import './links.css'

/** Tells where a linked picture, clip or mix comes from, and leads back to it. */
export function LinkedNote({ w }: WorkProps) {
  const source = w.d.sources.find((s) => s.id === w.record?.source),
    ref = source?.project
  if (!ref) return null
  const behind = w.root.live.problem(source)
  return (
    <div className="lr-note">
      <Link2 size={15} />
      <button onClick={() => w.show('links')} title="Open Project links">
        {behind
          ? 'A newer version is waiting'
          : ref.live
            ? 'Updates when you change it in ' + names[ref.kind]
            : 'Linked from ' + names[ref.kind]}
      </button>
      <IconButton icon={SquareArrowOutUpRight} label="Edit original" run={() => openLink(ref)} />
    </div>
  )
}
