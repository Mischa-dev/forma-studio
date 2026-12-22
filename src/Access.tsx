import { useState, useEffect } from 'react'
import { LockKeyhole, Users } from 'lucide-react'
import { projectURL } from './suite/model'
import { home, request } from './home'
import { overview, type ProjectFolder } from './suite/projectFolders'

export type FolderInfo = {
  mediaCount?: number
  id: number
  title: string
  owner: string | null
  guest: string | null
}
type Item = { id: string; owner: string | null; guest: string | null; folder: number }
type Listing = { members: string[]; folders: FolderInfo[]; songs: Item[] }
export const partner = (f?: FolderInfo) => (f?.owner === home.user ? f.guest : f?.owner)
type Review = {
  member: string
  title: string
  version: string
  folder: number
  projects: { name: string; kind: string; direct: boolean }[]
  files: string[]
}
type AccessProps = { song?: string; folder?: number; changed?: () => void }
export function Access(props: AccessProps) {
  return <AccessPanel key={props.song ?? props.folder} {...props} />
}
function AccessPanel({ song, folder, changed }: AccessProps) {
  const [review, preview] = useState<Review>()
  const [data, set] = useState<Listing>()
  const [error, warn] = useState(''),
    [busy, lock] = useState(false)
  useEffect(() => {
    let live = true
    request('library')
      .then((d) => {
        if (live) set(d)
      })
      .catch((e) => warn(e.message))
    return () => {
      live = false
    }
  }, [song, folder])
  if (!data) return <p>{error || 'Checking access…'}</p>
  const item = song ? data.songs.find((x) => x.id === song) : data.folders.find((x) => x.id === folder)
  if (!item) return <p>Access is no longer available.</p>
  async function duplicate() {
    lock(true)
    try {
      const copy = await request('library', { action: 'copy', id: song })
      location.assign(projectURL(copy.kind || 'studio', copy.id))
    } catch (e) {
      warn((e as Error).message)
      lock(false)
    }
  }
  const privateCopy = song && (
    <button type="button" disabled={busy} className="secondary" onClick={duplicate}>
      Open a private copy
    </button>
  )
  if (!item.owner)
    return (
      <div className="access-settings">
        <p>Existing studio item · Shared before private projects were introduced.</p>
        {privateCopy}
        {error && <p role="alert">{error}</p>}
      </div>
    )
  const parent = 'folder' in item ? data.folders.find((f) => f.id === item.folder) : undefined
  const via = partner(parent)
  const mine = item.owner === home.user
  const shared = !mine || item.guest || via
  async function grant(text: string, version?: string) {
    if (busy) return
    lock(true)
    warn('')
    try {
      if (folder && text && !version) {
        const next: Review = await request('library', { action: 'reviewFolder', folder, text })
        if (!next.version || next.member !== text || next.folder !== folder)
          throw Error('Update the Studio server before sharing this folder.')
        preview(next)
        return
      }
      set(
        await request('library', {
          action: song ? 'shareSong' : 'shareFolder',
          id: song,
          folder,
          text,
          version,
        }),
      )
      preview(undefined)
      changed?.()
    } catch (e) {
      preview(undefined)
      if (folder) {
        try {
          set(await request('library'))
        } catch {}
      }
      warn((e as Error).message)
    } finally {
      lock(false)
    }
  }
  if (review && mine && folder && review.folder === folder) {
    return (
      <section className="access-settings" aria-label="Review folder sharing">
        <strong>
          Share “{review.title}” with {review.member}?
        </strong>
        <p>
          {review.member} can edit these projects, read their notes, use the media and add files. Future
          additions are shared too. Copies and downloads can remain after you stop sharing.
        </p>
        <div className="access-contents" tabIndex={0} role="region" aria-label="Included projects and files">
          <b>
            {review.projects.length} {review.projects.length === 1 ? 'project' : 'projects'} ·{' '}
            {review.files.length} {review.files.length === 1 ? 'shelf file' : 'shelf files'}
          </b>
          <ul>
            {review.projects.map((p, i) => (
              <li key={'p' + i}>
                {p.name} · {p.kind === 'studio' ? 'Music' : p.kind}
                {p.direct ? ' · Also shared directly' : ''}
              </li>
            ))}
            {review.files.map((name, i) => (
              <li key={'f' + i}>{name} · Media</li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          autoFocus
          disabled={busy}
          className="secondary"
          onClick={() => preview(undefined)}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className="primary"
          onClick={() => grant(review.member, review.version)}
        >
          Confirm folder access
        </button>
      </section>
    )
  }
  return (
    <div className="access-settings">
      <strong>
        {shared ? <Users size={16} /> : <LockKeyhole size={16} />}
        {!mine
          ? 'Shared by ' + item.owner
          : !shared
            ? 'Private · Only you'
            : 'Shared with ' + [...new Set([item.guest, via].filter(Boolean))].join(', ')}
      </strong>
      {mine && (
        <>
          <p>
            {song
              ? 'Editors can change this project and see its notes.'
              : 'Editors can open and edit all current and future projects here and add their own.'}
          </p>
          {via && <p>Access via “{parent?.title}”. Move this project to Unfiled to remove folder access.</p>}
          {item.guest ? (
            <>
              <p>
                {folder
                  ? 'Stopping folder sharing returns their contributions to their library. Direct project shares stay active.'
                  : via
                    ? 'Folder access stays active if you remove the direct share.'
                    : ''}
              </p>
              <button type="button" disabled={busy} className="secondary" onClick={() => grant('')}>
                {via ? 'Remove direct share' : 'Stop sharing'}
              </button>
            </>
          ) : (
            data.members
              .filter((m) => m !== via)
              .map((m) => (
                <button key={m} type="button" className="primary" disabled={busy} onClick={() => grant(m)}>
                  Share with {m}
                </button>
              ))
          )}
          {folder && (
            <p>
              Folder access covers all projects and media in this folder, including future additions. Files
              copied into another project stay there.
            </p>
          )}
          {!data.members.length && <p>Once another account joins, you can invite them here.</p>}
        </>
      )}
      {shared && privateCopy}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function Destination({
  followLocation = true,
  collection = false,
}: { followLocation?: boolean; collection?: boolean } = {}) {
  const [folders, set] = useState<ProjectFolder[]>([])
  const [id, select] = useState(0)
  useEffect(() => {
    overview()
      .then((d) => {
        set(d.folders)
        const proposed = Number(new URLSearchParams(location.search).get('folder'))
        if (followLocation && d.folders.some((f) => f.id === proposed))
          select(proposed)
      })
      .catch(() => {})
  }, [followLocation])
  const member = folders.find((f) => f.id === id)?.partner
  // On this device, saving needs no choice until there are folders.
  if (!home.hosted && !folders.length) return null
  return (
    <label>
      Save to
      <select
        name="folder"
        aria-label="Save to"
        aria-describedby={member ? 'folder-sharing-notice' : undefined}
        value={id}
        onChange={(e) => select(+e.target.value)}
      >
        <option value="0">{home.hosted ? 'Unfiled · Private' : 'No folder'}</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>
            {f.title}
            {f.partner ? ' · Shared with ' + f.partner : home.hosted ? ' · Private' : ''}
          </option>
        ))}
      </select>
      {member && (
        <span id="folder-sharing-notice">
          {collection ? 'Every new project and its included media' : 'This project'} will be editable by{' '}
          {member}.
        </span>
      )}
    </label>
  )
}
