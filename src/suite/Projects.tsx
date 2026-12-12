import { useEffect, useState } from 'react'
import { Copy, Download, History, Plus } from 'lucide-react'
import { type Doc, type Kind, blank, errorText, projectURL, nano, docSchema } from './model'
import { type WorkProps } from './workbench'
import { PeerTools } from './Presence'
import { useDoc } from './session'
import { Files, archive, unarchive, versions, readVersion, type Version, save } from './storage'
import { download, safeFilename } from './media'
import { home } from '../home'
import { Destination, Access } from '../Access'
import { Dimensions } from './ImageOutput'
import { Help, Color, Num } from './widgets'

export async function saveArchive(w: WorkProps['w']) {
  await w.s.task('Packing source files…', async () => {
    const file = await archive(w.d, w.s.files)
    download(file, safeFilename(w.d.name) + '.forma.zip')
  })
}
export async function openArchive(w: WorkProps['w'], file: File) {
  const { s } = w
  const url = await s.task('Importing project…', async () => {
    const target = new Files(nano())
    try {
      const d = await unarchive(file, target)
      await target.persist(d.sources, (n) => s.setBusy('Saving sources ' + Math.round(n * 100) + '%'))
      const result = await save(target.id, 0, d, 0)
      if (result.conflict) throw Error('Project could not be saved. Please try again.')
      return projectURL(d.kind, target.id)
    } finally {
      target.dispose()
    }
  })
  if (url) await s.leave(url)
}
export function ProjectForm({
  kind,
  create,
  cancel,
}: {
  kind: Kind
  create: (doc: Doc, folder: number) => Promise<void>
  cancel: () => void
}) {
  const [d, set] = useState(() => blank(kind))
  const [err, warn] = useState(''),
    [pending, busy] = useState(false)
  return (
    <form
      className="s-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending) return
        busy(true)
        warn('')
        const fd = new FormData(e.currentTarget)
        const next = { ...d, name: String(fd.get('name')).trim() }
        try {
          if (!next.name) throw Error('Give your project a name.')
          if (!docSchema.safeParse(next).success)
            throw Error('Use whole pixel dimensions up to 64 megapixels in total.')
          await create(next, Number(fd.get('folder') || 0))
        } catch (e) {
          warn(errorText(e))
          busy(false)
        }
      }}
    >
      <label>
        Project name
        <input
          name="name"
          aria-label="Project name"
          autoFocus
          onFocus={(e) => e.target.select()}
          defaultValue={d.name}
          maxLength={160}
          required
        />
      </label>
      {kind !== 'board' && (
        <Dimensions
          width={d.width}
          height={d.height}
          video={kind === 'video'}
          set={(width, height) => set({ ...d, width, height })}
        />
      )}
      {kind === 'board' && (
        <Help>The board expands as you work. Use frames to define the parts you want to export.</Help>
      )}
      {kind === 'video' && (
        <div className="s-grid2">
          <Num min={1} max={120} label="FPS" value={d.fps} set={(v) => set({ ...d, fps: Math.round(v) })} />
          <Num label="BPM" min={20} max={400} value={d.bpm} set={(bpm) => set({ ...d, bpm })} />
        </div>
      )}
      <div className="s-strip">
        <Color
          label="Background"
          value={d.background === 'transparent' ? '#ffffff' : d.background}
          set={(background) => set({ ...d, background })}
        />
        {kind === 'photo' && (
          <button
            type="button"
            className="s-chip"
            aria-pressed={d.background === 'transparent'}
            onClick={() =>
              set({ ...d, background: d.background === 'transparent' ? '#ffffff' : 'transparent' })
            }
          >
            Transparent
          </button>
        )}
      </div>
      {home.hosted ? (
        <Destination />
      ) : (
        <Help>Autosaves to this device. Use Download project to back up the source files and edits.</Help>
      )}
      {err && <p role="alert">{err}</p>}
      <div className="s-strip">
        <button type="button" className="s-secondary" disabled={pending} onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="s-action grow" disabled={pending}>
          <Plus size={15} />
          {pending ? 'Creating…' : 'Create project'}
        </button>
      </div>
    </form>
  )
}
export function Rename({ w }: WorkProps) {
  return (
    <form
      className="s-form"
      onSubmit={(e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name') || '').trim()
        if (!name) return
        if (name !== w.d.name) w.s.update({ name }, 'Rename project')
        w.close()
      }}
    >
      <input
        aria-label="Project name"
        name="name"
        defaultValue={w.d.name}
        required
        autoFocus
        onFocus={(e) => e.target.select()}
        maxLength={200}
      />
      <button className="s-action" type="submit">
        Rename
      </button>
    </form>
  )
}
export function Share({ w }: WorkProps) {
  const { s } = w
  const { people, error, revision } = useDoc(s)
  const [note, warn] = useState('')
  if (!home.hosted)
    return (
      <>
        <Help>
          This project lives in this browser. Download an editable copy with the source media and send the
          file to a collaborator. They can open it using File → Open project.
        </Help>
        <button className="s-action" onClick={() => saveArchive(w)}>
          <Download size={16} /> Download project
        </button>
        <Help>
          On a self-hosted studio, sign in to invite a collaborator, edit live and leave project notes.
        </Help>
      </>
    )
  if (!revision) return <Help>{error || 'Saving a private copy…'}</Help>
  return (
    <>
      <Access song={s.id} />
      <PeerTools w={w} />
      <button
        className="s-secondary"
        onClick={() =>
          navigator.clipboard
            .writeText(projectURL(s.kind, s.id))
            .then(() => warn('Link copied'))
            .catch(() => warn('Copy the project URL from the address bar.'))
        }
      >
        <Copy size={16} /> Copy project link
      </button>
      <Help>{note || 'A link only opens the project for accounts that already have access.'}</Help>
    </>
  )
}
export function Versions({ w }: WorkProps) {
  const { s } = w
  const [list, rows] = useState<Version[]>([]),
    [err, warn] = useState(''),
    [ready, done] = useState(false),
    [pick, choose] = useState<Version>()
  const [pending, busy] = useState(false)
  async function load(title?: string) {
    busy(true)
    warn('')
    try {
      await s.flush()
      rows(await versions(s.id, title))
      done(true)
    } catch (e) {
      warn(errorText(e))
    } finally {
      busy(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  async function restore(v: Version) {
    busy(true)
    warn('')
    try {
      const doc = await readVersion(s.id, v)
      if (!doc) {
        choose(undefined)
        rows(await versions(s.id))
        warn('This version is no longer available. Check the updated list and choose another.')
        return
      }
      s.edit(doc, 'Restore ' + v.title)
      s.select([])
      w.close()
      s.tell('Restored “' + v.title + '” · Undo to return')
    } catch (e) {
      warn(errorText(e))
    } finally {
      busy(false)
    }
  }
  return (
    <>
      <Help>
        Keep up to 20 named checkpoints of your edits. Restoring one changes this project for everyone with
        access. You can undo the restore.
      </Help>
      <form
        className="s-strip"
        onSubmit={(e) => {
          e.preventDefault()
          const title = String(new FormData(e.currentTarget).get('title') || '').trim()
          if (title) {
            void load(title)
            e.currentTarget.reset()
          }
        }}
      >
        <input
          placeholder="e.g. First color pass"
          aria-label="Version name"
          name="title"
          maxLength={90}
          required
        />
        <button className="s-action" disabled={pending}>
          <Plus size={15} /> Save version
        </button>
      </form>
      {err && <p role="alert">{err}</p>}
      {list.map((v) => (
        <div className="s-version" key={v.checkpointId ?? v.seq}>
          <History size={17} />
          <span>
            {v.title}
            <small>
              {v.author} · {new Date(v.created).toLocaleString()}
            </small>
          </span>
          <button disabled={pending} className="s-chip" onClick={() => (pick === v ? restore(v) : choose(v))}>
            {pick === v ? 'Confirm restore' : 'Restore'}
          </button>
        </div>
      ))}
      {!list.length && ready && <Help>No saved versions yet. Autosave is always on.</Help>}
    </>
  )
}
