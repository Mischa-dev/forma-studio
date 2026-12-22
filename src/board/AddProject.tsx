import { useEffect, useState } from 'react'
import { themed } from '../look/look'
import { Search } from 'lucide-react'
import { accents, errorText, names } from '../suite/model'
import { type Available, projects } from '../suite/links'
import { ProjectThumb } from '../suite/ProjectThumb'
import { Help, Modal, Tabs } from '../suite/widgets'

const kinds = { Music: 'studio', Photo: 'photo', Video: 'video', Boards: 'board' } as const
export default function AddProject({
  current,
  add,
  close,
}: {
  current: string
  add: (row: Available) => void
  close: () => void
}) {
  const [list, set] = useState<Available[]>(),
    [query, search] = useState(''),
    [error, warn] = useState('')
  const [kind, choose] = useState<'All' | keyof typeof kinds>('All')
  useEffect(() => {
    projects()
      .then((rows) => set(rows.filter((r) => r.id !== current).sort((a, b) => b.updated - a.updated)))
      .catch((e) => warn(errorText(e)))
  }, [])
  const shown = list?.filter(
    (r) =>
      (kind === 'All' || r.kind === kinds[kind]) && r.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Modal title="Add a project" subtitle="FORMA  /  BOARDS" width={720} close={close}>
      <Help>
        The card always shows the latest version. Play a song or video right on the board, or open the project
        with one click.
      </Help>
      <div className="s-find">
        <Search size={15} />
        <input
          type="search"
          aria-label="Find a project"
          placeholder="Find a project"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <Tabs
        label="Workspace"
        value={kind}
        options={['All', 'Music', 'Photo', 'Video', 'Boards']}
        set={choose}
      />
      {error && <p role="alert">{error}</p>}
      <div className="bd-projects">
        {shown?.map((row) => (
          <button key={row.id} type="button" aria-label={'Add ' + row.name} onClick={() => add(row)}>
            <ProjectThumb row={row} />
            <span>
              {row.name}
              <small style={{ color: themed(accents[row.kind]) }}>{names[row.kind]}</small>
            </span>
          </button>
        ))}
      </div>
      {!shown?.length && !error && (
        <Help>
          {!list
            ? 'Loading projects…'
            : list.length
              ? 'No matching projects.'
              : 'Nothing here yet. Make a song, picture or video first, then add it.'}
        </Help>
      )}
    </Modal>
  )
}
