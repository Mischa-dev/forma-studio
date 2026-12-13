import { useState } from 'react'
import { type Credit, creditSchema, creditText } from './credit'
import { download } from './media'
import type { Entry } from './accountShelf'

const fields = [
  ['title', 'Work title', 256],
  ['creator', 'Creator or credit line', 300],
  ['license', 'License or permission', 80],
  ['source', 'Public source URL', 480],
  ['licenseUrl', 'License URL', 480],
  ['changes', 'Edits / restrictions', 300],
] as const

export function Credits({
  entry,
  canEdit,
  busy,
  save,
}: {
  entry: Entry
  canEdit: boolean
  busy: boolean
  save: (credit: Credit, expected?: Credit) => void
}) {
  const [editing, start] = useState<{ before?: Credit } | null>(null)
  const [error, warn] = useState('')
  const c = entry.credit
  if (!c && !canEdit) return null
  const stale = !!editing && JSON.stringify(editing.before) !== JSON.stringify(c)
  return (
    <details className="sh-credit">
      <summary>{c ? 'Credits · ' + c.creator + ' · ' + c.license : 'Add credits'}</summary>
      {c && (
        <>
          <p>{creditText(c)}</p>
          <button
            type="button"
            className="s-chip"
            onClick={() => download(new Blob([creditText(c) + '\n'], { type: 'text/plain' }), 'credits.txt')}
          >
            Download credit
          </button>
        </>
      )}
      {canEdit && !editing && (
        <button
          type="button"
          className="s-chip"
          disabled={busy}
          onClick={() => {
            warn('')
            start({ before: c })
          }}
        >
          Edit credits
        </button>
      )}
      {canEdit && editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const parsed = creditSchema.safeParse(
              Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => String(v).trim())),
            )
            if (!parsed.success) {
              warn('Use plain text and public HTTPS links without private parameters.')
              return
            }
            if (stale) return
            save(parsed.data, editing.before)
            start(null)
          }}
        >
          <small>
            Credits travel with new copies. Folder members can see them. Use only public information. Existing
            projects keep their original credits.
          </small>
          {fields.map(([name, label, limit], i) => (
            <label key={name}>
              {label}
              <input
                aria-label={label}
                name={name}
                required={i < 3}
                defaultValue={editing.before?.[name] || (name === 'title' ? entry.name : '')}
                maxLength={limit}
              />
            </label>
          ))}
          {(stale || error) && (
            <small role="alert">{stale ? 'Credits changed. Cancel and review the new terms.' : error}</small>
          )}
          <div className="s-strip">
            <button className="s-action" disabled={busy || stale}>
              Save credits
            </button>
            <button type="button" className="s-chip" onClick={() => start(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </details>
  )
}
