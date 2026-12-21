import { describeHistory, layerChoices } from '../historyMerge'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Copy, Download, History, Plus } from 'lucide-react'
import { type Doc, type Kind, blank, filesOf, errorText, projectURL, nano, docSchema } from './model'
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
      await target.persist(filesOf(d), (n) => s.setBusy('Saving sources ' + Math.round(n * 100) + '%'))
      const result = await save(target.id, 0, d, 0)
      if (result.conflict) throw Error('Project could not be saved. Please try again.')
      return projectURL(d.kind, target.id)
    } finally {
      target.dispose()
    }
  })
  if (url) await s.leave(url)
}
/** On a narrow screen the name sits below the templates. Focusing it would scroll past them. */
export const roomy = () => matchMedia('(min-width: 821px)').matches
export function ProjectForm({
  kind,
  template,
  create,
  cancel,
  children,
}: {
  kind: Kind
  /** A design to start from. It brings its own size and background. */
  template?: Doc
  children?: ReactNode
  create: (doc: Doc, folder: number) => Promise<void>
  cancel: () => void
}) {
  const [d, set] = useState(() => blank(kind))
  const [typed, type] = useState<string>()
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
        const next = { ...(template || d), name: String(fd.get('name')).trim() }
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
          autoFocus={roomy()}
          onFocus={(e) => e.target.select()}
          value={typed ?? (template || d).name}
          onChange={(e) => type(e.target.value)}
          maxLength={160}
          required
        />
      </label>
      {template && kind !== 'board' && (
        <Help>
          {template.width} × {template.height} pixels{kind === 'video' && ', ' + template.fps + ' frames a second'}. You
          can change this later.
        </Help>
      )}
      {!template && kind !== 'board' && (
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
      {!template && kind === 'video' && (
        <div className="s-grid2">
          <Num min={1} max={120} label="FPS" value={d.fps} set={(v) => set({ ...d, fps: Math.round(v) })} />
          <Num label="BPM" min={20} max={400} value={d.bpm} set={(bpm) => set({ ...d, bpm })} />
        </div>
      )}
      {!template && <div className="s-strip">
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
      </div>}
      {home.hosted ? (
        <Destination />
      ) : (
        <Help>Autosaves to this device. Use Download project to back up the source files and edits.</Help>
      )}
      {children}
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
import { copyable, layerPlan } from './layerTransfer'
import { snapshot } from '../sdk/capture'
function Comparison({ w, doc }: { w: WorkProps['w']; doc: Doc }) {
  const [pictures, set] = useState<string[]>([])
  const [error, warn] = useState('')
  const d = w.d
  const [at, seek] = useState(() => w.tools?.time?.() ?? 0)
  useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      try {
        const images = []
        for (const source of [d, doc]) {
          if (!active) return
          images.push((await snapshot(w, source, at)).toDataURL('image/jpeg', 0.86))
        }
        if (active) {
          set(images)
          warn('')
        }
      } catch (e) {
        if (active) warn(errorText(e))
      }
    }, 150)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [d, doc, at, w])
  return (
    <>
      {error ? (
        <Help>{error}</Help>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {pictures.map((src, i) => (
            <div key={i}>
              <img
                src={src}
                style={{ width: '100%', height: 112, objectFit: 'contain', background: '#141418' }}
                alt={i ? 'Saved preview' : 'Current preview'}
              />
              {i ? 'Saved' : 'Current'}
            </div>
          ))}
        </div>
      )}
      {doc.kind === 'video' && (
        <input
          aria-label="Compare at time"
          type="range"
          min={0}
          max={Math.max(0, ...doc.items.map((i) => i.start + i.duration - 1 / doc.fps))}
          step={1 / doc.fps}
          value={at}
          onChange={(e) => seek(+e.target.value)}
        />
      )}
    </>
  )
}
export function Versions({ w }: WorkProps) {
  const [compare, setComparison] = useState<{ doc: Doc; title: string; baseline: Doc }>()
  const [choice, chooseItem] = useState('')
  const available = compare ? copyable(compare.doc, w.d.kind) : []
  const selected = available.find((i) => i.id === choice)
  const changes = useMemo(() => compare && describeHistory(w.d.items, compare.doc.items), [compare, w.d])
  const choices = selected ? layerChoices(w.d, selected) : []
  const stale = compare && w.d !== compare.baseline
  async function merge(title: string) {
    if (!compare || !selected) return
    s.setBusy('Restoring selection…')
    busy(true)
    warn('')
    try {
      if (w.s.doc !== compare.baseline) throw Error('Project changed. Compare again.')
      const option = layerChoices(w.s.doc, selected).find((x) => x.title === title)
      if (!option) throw Error('No matching editable item. Recover a copy instead.')
      await w.s.restore(
        compare.baseline,
        { ...w.s.doc, items: w.s.doc.items.map((x) => (x.id === selected.id ? option.revised : x)) },
        'Recover ' + title,
      )
      w.s.select(selected.id)
      w.close()
      w.s.tell('Restored ' + title + ' only · Undo to return')
    } catch (e) {
      warn(errorText(e))
    } finally {
      s.setBusy('')
      busy(false)
    }
  }
  function recover() {
    const source = compare?.doc,
      i = available.find((i) => i.id === choice)
    if (!i || !source) return
    try {
      const plan = layerPlan(w.d, source, [i.id], {
        mode: 'Original size',
        position: { x: i.x, y: i.y },
        at: i.start,
        seconds: i.duration,
        group: false,
        markers: false,
        masters: true,
      })
      w.s.edit(plan.doc, 'Recover ' + i.name)
      w.s.select(plan.items.map((x) => x.id))
      w.close()
      w.tools?.locate?.({ time: plan.at, point: plan.destination })
      w.s.tell('Recovered a copy · Undo to remove')
    } catch (e) {
      warn(errorText(e))
    }
  }
  const { s } = w
  const [list, rows] = useState<Version[]>([]),
    [err, warn] = useState(''),
    [ready, done] = useState(false),
    [pick, choose] = useState<{ row: Version; baseline: Doc }>()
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
    s.setBusy('Restoring version…')
    choose(undefined)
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
      if (!pick || pick.row !== v) return
      await s.restore(pick.baseline, doc, 'Restore ' + v.title)
      s.select([])
      w.close()
      s.tell('Restored “' + v.title + '” · Undo to return')
    } catch (e) {
      warn(errorText(e))
    } finally {
      s.setBusy('')
      busy(false)
    }
  }
  return (
    <>
      <Help>
        Keep up to 20 named checkpoints of your edits. Restoring one changes this project for everyone with
        access. You can undo the restore.{' '}
        {!home.hosted && 'Local projects also keep up to five automatic versions, separate from named saves.'}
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
      {compare && (
        <>
          <strong>
            {compare.title} · {compare.doc.items.length} items
          </strong>
          <Help>Items since this version: {changes}</Help>
          <Comparison key={compare.title} w={w} doc={compare.doc} />
          <select
            aria-label="Recover item"
            style={{ maxWidth: '100%' }}
            value={choice}
            onChange={(e) => chooseItem(e.target.value)}
          >
            <option value="">Choose a layer, clip or card…</option>
            {available.map((i, n) => (
              <option key={i.id} value={i.id}>
                {n + 1} · {i.name}
              </option>
            ))}
          </select>
          <div className="s-strip">
            <button className="s-action" disabled={!choice || pending} onClick={recover}>
              Recover as copy
            </button>
            <button
              className="s-chip"
              disabled={pending}
              onClick={async () => {
                busy(true)
                try {
                  download(await archive(compare.doc, s.files), safeFilename(compare.title) + '.forma.zip')
                } catch (e) {
                  warn(errorText(e))
                } finally {
                  busy(false)
                }
              }}
            >
              Download version
            </button>
          </div>
          {selected && stale && (
            <Help>Project changed. Choose Compare again to review the latest edits.</Help>
          )}
          {selected && !stale && choices.length > 0 && (
            <>
              <Help>Restore one property on the matching item. Everything else stays current.</Help>
              {choices.map((choice) => (
                <div className="s-strip" key={choice.title}>
                  <button
                    type="button"
                    className="s-chip"
                    disabled={pending}
                    onClick={() => void merge(choice.title)}
                  >
                    Restore {choice.title} only
                  </button>
                  <small style={{ overflowWrap: 'anywhere' }}>{choice.detail}</small>
                </div>
              ))}
            </>
          )}
          <Help>Recovery adds an editable copy to the current project. Collaborators see the new item.</Help>
        </>
      )}
      {list.map((v) => (
        <div className="s-version" key={v.checkpointId ?? v.seq}>
          <History size={17} />
          <span>
            {v.title}
            <small>
              {v.author} · {new Date(v.created).toLocaleString()}
            </small>
          </span>
          <button
            className="s-chip"
            disabled={pending}
            onClick={async () => {
              busy(true)
              warn('')
              choose(undefined)
              try {
                const doc = await readVersion(s.id, v)
                if (!doc) throw Error('Version unavailable.')
                chooseItem('')
                setComparison({ doc, title: v.title, baseline: s.doc })
              } catch (e) {
                warn(errorText(e))
              } finally {
                busy(false)
              }
            }}
          >
            Compare
          </button>
          <button
            disabled={pending}
            className="s-chip"
            onClick={() => (pick?.row === v ? restore(v) : choose({ row: v, baseline: s.doc }))}
          >
            {pick?.row === v ? 'Confirm restore' : 'Restore'}
          </button>
        </div>
      ))}
      {!list.length && ready && <Help>No saved versions yet. Autosave is always on.</Help>}
    </>
  )
}
