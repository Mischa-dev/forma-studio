import { useState, useEffect } from 'react'
import { LockKeyhole, Users } from 'lucide-react'
import { projectURL } from './suite/model'
import { home, request } from './home'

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
export function Access({ song, folder, changed }: { song?: string; folder?: number; changed?: () => void }) {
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
  async function grant(text: string) {
    lock(true)
    warn('')
    try {
      set(await request('library', { action: song ? 'shareSong' : 'shareFolder', id: song, folder, text }))
      changed?.()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock(false)
    }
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
  const [folders, set] = useState<FolderInfo[]>([])
  const [id, select] = useState(0)
  useEffect(() => {
    request('library')
      .then((d) => {
        set(d.folders)
        const proposed = Number(new URLSearchParams(location.search).get('folder'))
        if (followLocation && d.folders.some((f: FolderInfo) => f.id === proposed && f.owner))
          select(proposed)
      })
      .catch(() => {})
  }, [followLocation])
  const member = partner(folders.find((f) => f.id === id))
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
        <option value="0">Unfiled · Private</option>
        {folders
          .filter((f) => f.owner)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {f.title} · {partner(f) ? 'Shared with ' + partner(f) : 'Private'}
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
