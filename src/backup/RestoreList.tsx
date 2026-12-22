import { useEffect, useState } from 'react'
import { errorText } from '../explain'
import { home } from '../home'
import { appIcons } from '../suite/Workspaces'
import { accents, projectURL } from '../suite/model'
import { deviceURL } from '../suite/storage'
import { bringBack, restorable, type Kept, type Restorable } from './service'

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export default function RestoreList() {
  const [list, show] = useState<Restorable[]>()
  const [search, find] = useState('')
  const [picked, pick] = useState<Record<string, string>>({})
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [made, done] = useState<{ name: string; url: string }>()
  useEffect(() => {
    let live = true
    restorable()
      .then((all) => live && show(all))
      .catch((e) => live && warn(errorText(e)))
    return () => {
      live = false
    }
  }, [])
  async function restore(from: Restorable, copy: Kept) {
    wait(from.part + from.id)
    warn('')
    try {
      const id = await bringBack(from, copy)
      const song = from.kind === 'studio'
      const url = !song ? projectURL(from.kind, id) : home.hosted ? '/?studio#room=' + id : deviceURL(id)
      done({ name: copy.name, url })
    } catch (e) {
      warn('“' + copy.name + '” couldn’t be brought back. ' + errorText(e))
    } finally {
      wait('')
    }
  }
  const found = list?.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase())) ?? []
  // The same project can be here twice, from an account and from a computer.
  const several = new Set(list?.map((r) => r.part)).size > 1
  return (
    <div className="backup-restore">
      <p className="s-help">
        Pick a project and a time. It opens as a new project, so what you have now stays as it is. Deleted projects stay
        here for 60 days.
      </p>
      {made && (
        <p className="backup-made" role="status">
          “{made.name}” is back as a new project. <a href={made.url}>Open it</a>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <input
        type="search"
        aria-label="Search backed up projects"
        placeholder="Search projects"
        value={search}
        onChange={(e) => find(e.target.value)}
      />
      {!list && !error && <p className="s-help">Reading the backup folder…</p>}
      {list && !found.length && <p className="s-help">{list.length ? 'No matching projects.' : 'Nothing is backed up yet.'}</p>}
      <ul>
        {found.map((r) => {
          const key = r.part + r.id
          const Icon = appIcons[r.kind]
          const copy = r.copies.find((c) => c.content === picked[key]) ?? r.copies[0]
          return (
            <li key={key}>
              <Icon size={17} color={accents[r.kind]} />
              <span>
                <b>{r.name}</b>
                {(r.deleted || several) && (
                  <small>
                    {[
                      r.deleted ? 'Deleted ' + when(r.deleted) : '',
                      several ? (r.part === 'devices' ? 'From a computer' : 'From the account ' + r.part.slice(8)) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </span>
              <select
                aria-label={'Copy of ' + r.name}
                value={copy.content}
                onChange={(e) => pick({ ...picked, [key]: e.target.value })}
              >
                {r.copies.map((c, i) => (
                  <option key={c.content} value={c.content}>
                    {(c.label ? c.label + ' · ' : i === 0 ? 'Newest · ' : '') + when(c.at)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="s-secondary"
                disabled={!!busy}
                aria-label={'Bring back ' + r.name}
                onClick={() => void restore(r, copy)}
              >
                {busy === key ? 'Bringing back…' : 'Bring back'}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
