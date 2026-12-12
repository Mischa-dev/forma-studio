import { useEffect, useRef, useState } from 'react'
import { Check, Download, Upload, Trash2, Search, Save, FolderHeart, X } from 'lucide-react'
import { localKey } from '../home'
import { download, safeFilename } from '../suite/media'
import { IconButton, cx } from '../suite/widgets'
import { type Preset, presetSchema } from './schema'
import { factory, init } from './presets'
import { preview } from './tables'
import { path } from './controls'

const slot = () => localKey() + '-orbit-bank-v1'
export function localPatches(): Preset[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(slot()) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.slice(0, 200).flatMap((p) => {
      const parsed = presetSchema.safeParse(p)
      return parsed.success ? [parsed.data] : []
    })
  } catch {
    return []
  }
}
export const exportPatch = (preset: Preset) =>
  download(
    new Blob([JSON.stringify(preset)], { type: 'application/json' }),
    safeFilename(preset.orbit.name) + '.orbit.json',
  )

type Props = {
  current: Preset
  load: (q: Preset) => void
  mine: Preset[]
  refresh: () => void
  save: boolean
  edit: () => void
}
export function Library({ current, load, mine, refresh, save, edit }: Props) {
  const [tab, choose] = useState<string>(save ? 'Saved' : 'All')
  const [query, find] = useState(''),
    [warn, message] = useState('')
  const [name, rename] = useState(current.orbit.name)
  const [confirm, confirmDelete] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (save) {
      choose('Saved')
      rename(current.orbit.name)
    }
  }, [save])
  const store = (next: Preset[]) => {
    try {
      if (next.length > 200) throw Error()
      localStorage.setItem(slot(), JSON.stringify(next))
      refresh()
      return true
    } catch {
      message('Device storage is full or unavailable. Download a patch file to keep this sound.')
      return false
    }
  }
  const matching = (v: Preset) => v.orbit.name.trim().toLowerCase() === name.trim().toLowerCase()
  const exists = mine.some(matching)
  function add() {
    if (!name.trim()) return
    const next = { ...current, orbit: { ...current.orbit, name: name.trim() } }
    if (store([next, ...localPatches().filter((q) => !matching(q))])) {
      load(next)
      find('')
      choose('Saved')
      message('')
    }
  }
  async function open(file: File) {
    try {
      if (file.size > 60000) throw Error()
      const data = presetSchema.parse(JSON.parse(await file.text()))
      load(data)
    } catch {
      message('This file is not a valid Orbit preset. Choose an .orbit.json from Music.')
    }
  }
  const tabs = ['All', 'Saved', ...new Set(factory.map((s) => s.category))]
  const rows = [
    ...mine.map((preset) => ({ category: 'Saved', tags: ['user'], preset })),
    ...factory,
    { category: 'Init', tags: ['sine'], preset: init },
  ]
  const shown = rows.filter(({ category, preset, tags }) => {
    const meta = (category + ' ' + preset.orbit.name + ' ' + tags.join(' ')).toLowerCase()
    return (
      (tab === 'All' || tab === category) &&
      query
        .toLowerCase()
        .split(/\s+/)
        .every((x) => meta.includes(x))
    )
  })
  return (
    <section className="or-unit or-library">
      <div className="or-row">
        <div className="or-find">
          <Search size={15} />
          <input
            type="search"
            aria-label="Find Orbit patch"
            value={query}
            onChange={(e) => find(e.target.value)}
            placeholder="Search patches or tags"
          />
        </div>
        <IconButton label="Import patch" icon={Upload} run={() => picker.current?.click()} />
        <IconButton label="Download patch" icon={Download} run={() => exportPatch(current)} />
        <input
          ref={picker}
          aria-label="Patch file"
          hidden
          type="file"
          accept=".json,.orbit"
          onChange={(e) => {
            if (e.target.files?.[0]) void open(e.target.files[0])
            e.target.value = ''
          }}
        />
      </div>
      <form
        className="or-save"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <div className="or-row">
          <input
            aria-label="Patch name"
            value={name}
            maxLength={80}
            onChange={(e) => rename(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            autoFocus={save}
          />
          <button className="s-action" disabled={!name.trim()} type="submit">
            <Save size={14} />
            {exists ? 'Update' : 'Save patch'}
          </button>
        </div>
        <p>Saved patches stay on this device. A copy of the active patch travels with the song.</p>
      </form>
      {warn && <p role="alert">{warn}</p>}
      <div className="or-row or-tabs">
        {tabs.map((q) => (
          <button
            key={q}
            className="s-chip"
            aria-pressed={q === tab}
            onClick={() => {
              choose(q)
              confirmDelete('')
            }}
          >
            {q === 'Saved' && <FolderHeart size={13} />}
            {q}
          </button>
        ))}
      </div>
      <div className="or-list">
        {shown.map(({ preset: q, category, tags }) => {
          const p = q.orbit
          const active =
            q.orbit.name === current.orbit.name &&
            JSON.stringify(presetSchema.parse(q)) === JSON.stringify(presetSchema.parse(current))
          return (
            <div className={cx('or-patch', active && 'selected')} key={category + p.name}>
              <button onClick={() => load(q)} aria-label={'Load ' + p.name} aria-pressed={active}>
                <svg aria-hidden viewBox="0 0 1000 200" preserveAspectRatio="none">
                  <path
                    d={path(preview(p.a, p.b, p.morph, 64))}
                    strokeWidth={1.5}
                    stroke="currentColor"
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <span>
                  <strong>{p.name}</strong>
                  <small>
                    {category}
                    {category !== 'Saved' && ' · ' + [p.a.shape, p.b.shape].join(' / ')}
                  </small>
                </span>
                {active && <Check size={14} />}
              </button>
              {category === 'Saved' &&
                (confirm === p.name ? (
                  <div className="or-row">
                    <button
                      className="s-chip"
                      onClick={() => {
                        store(localPatches().filter((m) => m.orbit.name !== p.name))
                        confirmDelete('')
                      }}
                    >
                      Delete
                    </button>
                    <IconButton label="Cancel" icon={X} run={() => confirmDelete('')} />
                  </div>
                ) : (
                  <IconButton label={'Remove ' + p.name} icon={Trash2} run={() => confirmDelete(p.name)} />
                ))}
            </div>
          )
        })}
        {!shown.length && (
          <p>
            {tab === 'Saved' && !mine.length
              ? 'Save a patch to reuse it in another song.'
              : 'No matches. Try a different search.'}
          </p>
        )}
      </div>
    </section>
  )
}
