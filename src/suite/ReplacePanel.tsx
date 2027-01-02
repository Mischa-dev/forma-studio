import { useEffect, useState } from 'react'
import { openable } from '../convertMedia'
import { attachCredit, creditOf } from './credit'
import { FileUp, ArrowRightLeft } from 'lucide-react'
import type { Source, Reference } from './model'
import { isMatte, mediaOf, sizeText, errorText, timecode } from './model'
import { pictureAccept } from './media'
import { ProjectPicker } from './LinksPanel'
import { projects, renderReference, type Available } from './links'
import { following } from './live'
import { replaceMedia } from './replace'
import { Help, Select, Tabs } from './widgets'
import type { WorkProps } from './workbench'

const family = (src: Source) => src.mime.split('/')[0]
const details = (q: Source) =>
  [
    q.width ? q.width + ' × ' + q.height : '',
    q.duration ? timecode(q.duration, 30, false) : '',
    sizeText(q.bytes),
  ]
    .filter(Boolean)
    .join(' · ')

function Preview({ file, w, row }: { file?: File; row?: Source } & WorkProps) {
  const [url, show] = useState('')
  const mime = file?.type || row?.mime || ''
  useEffect(() => {
    let stale = false,
      temp = ''
    show('')
    if (file) {
      temp = URL.createObjectURL(file)
      show(temp)
    } else if (row)
      w.s.files
        .url(row)
        .then((u) => {
          if (!stale) show(u)
        })
        .catch(() => {})
    return () => {
      stale = true
      if (temp) URL.revokeObjectURL(temp)
    }
  }, [row?.id, file])
  return (
    <div className="lr-view">
      {url &&
        (mime.startsWith('video/') ? (
          <video controls playsInline preload="metadata" src={url} />
        ) : mime.startsWith('audio/') ? (
          <audio controls src={url} />
        ) : (
          <img alt="" src={url} />
        ))}
      <strong title={file?.name || row?.name}>{file?.name || row?.name || 'Choose a replacement'}</strong>
      <small>{file ? sizeText(file.size) : row ? details(row) : ' '}</small>
    </div>
  )
}
function Change({ w, old }: WorkProps & { old: Source }) {
  const { s, d } = w
  const [file, set] = useState<File>(),
    [id, pick] = useState('')
  const [page, tab] = useState<'File' | 'In project' | 'Link project'>('File')
  const [fit, fitEnds] = useState(false),
    [partial, limit] = useState(false)
  const [list, load] = useState<Available[]>([]),
    [error, warn] = useState('')
  const type = family(old)
  const options = d.sources.filter((a) => !isMatte(a) && a.id !== old.id && family(a) === type)
  const replacement = options.find((q) => q.id === id) || options[0]
  const using = d.items.filter((i) => mediaOf(i).includes(old.id))
  const selected = using.filter((i) => s.ids.includes(i.id))
  const choices = selected.length > 0 && selected.length < using.length
  useEffect(() => {
    let alive = true
    if (page === 'Link project')
      projects()
        .then((q) => {
          if (alive) load(q.filter((p) => p.id !== s.id))
        })
        .catch((e) => {
          if (alive) warn(errorText(e))
        })
    return () => {
      alive = false
    }
  }, [page])
  async function choose(picked: File) {
    // The preview needs a picture this browser can show, so an iPhone photo opens now.
    const next = await s.task('Opening file…', () => openable(picked))
    if (next) set(next === picked ? next : attachCredit(next, creditOf(picked)))
  }
  async function apply(input?: Reference) {
    const controller = (w.abort = new AbortController())
    try {
      const result = await s.task('Reading replacement…', async () => {
        const asset = input ? await renderReference(await following(s.id, input), controller.signal, s.setBusy) : undefined
        controller.signal.throwIfAborted()
        let next: Source
        if (asset) {
          w.media.links.set(asset.file, asset.project)
          next = await w.media.add(asset.file)
        } else if (page === 'File' && file) next = await w.media.add(file)
        else if (page === 'In project' && replacement) next = replacement
        else throw Error('Choose the new file first.')
        controller.signal.throwIfAborted()
        if (!w.d.sources.includes(old))
          throw Error('The source changed while you were editing. Choose it again.')
        s.edit(
          replaceMedia(w.d, old, next, fit, partial ? selected.map((i) => i.id) : undefined),
          'Replace media',
        )
        return true
      })
      if (result) {
        w.close()
        s.tell('Media replaced. Undo to restore the previous file.')
      }
    } finally {
      w.abort = undefined
    }
  }
  return (
    <>
      <div className="s-strip">
        <Help>
          {using.length} {using.length === 1 ? 'use' : 'uses'} · {details(old)}
        </Help>
      </div>
      <Help>
        Keep placement, timing, crop and effects. Replacing a linked file also changes its link. Everyone with
        access to this project can use the new copy.
      </Help>
      {(choices || partial) && (
        <label className="s-strip">
          <input type="checkbox" checked={partial} onChange={(e) => limit(e.target.checked)} />
          Only replace selected items ({selected.length})
        </label>
      )}
      {old.duration > 0 && (
        <label className="s-strip">
          <input type="checkbox" checked={fit} onChange={(e) => fitEnds(e.target.checked)} />
          Fit clip ends to new duration
        </label>
      )}
      <Tabs
        label="Replacement source"
        value={page}
        options={['File', 'In project', 'Link project']}
        set={tab}
      />
      {page === 'Link project' ? (
        <>
          {error && <p role="alert">{error}</p>}
          <ProjectPicker
            target={d.kind}
            list={list}
            link={apply}
            accept={(m) =>
              type === 'audio'
                ? m === 'mix'
                : type === 'video'
                  ? m === 'movie'
                  : m === 'image' || m === 'frame'
            }
          />
        </>
      ) : (
        <>
          <div className="lr-pair">
            <Preview w={w} row={old} />
            <ArrowRightLeft size={15} />
            <Preview
              w={w}
              file={page === 'File' ? file : undefined}
              row={page === 'In project' ? replacement : undefined}
            />
          </div>
          {page === 'File' ? (
            <label className="s-secondary lr-file">
              <FileUp size={15} />
              Choose {type} file
              <input
                type="file"
                aria-label="Replacement file"
                accept={type === 'image' ? pictureAccept : type + '/*'}
                onChange={(e) => {
                  const picked = e.target.files?.[0]
                  e.target.value = ''
                  if (picked) void choose(picked)
                }}
              />
            </label>
          ) : replacement ? (
            <Select
              label="Use instead"
              values={options.map((q) => q.id)}
              value={replacement.id}
              set={pick}
              format={(id) => options.find((q) => q.id === id)?.name || ''}
            />
          ) : (
            <Help>No other {type} files in this project.</Help>
          )}
          <button
            className="s-action"
            disabled={page === 'File' ? !file : !replacement}
            onClick={() => void apply()}
          >
            <ArrowRightLeft size={15} />
            Replace {partial ? 'selection' : using.length ? 'all uses' : 'source'}
          </button>
        </>
      )}
    </>
  )
}
export default function ReplacePanel({ w }: WorkProps) {
  const [id, select] = useState(w.replacement)
  const old = w.d.sources.find((q) => q.id === id) || (!id ? w.d.sources.find((q) => !isMatte(q)) : undefined)
  return (
    <>
      {w.d.sources.length > 0 && (
        <Select
          label="Original"
          values={w.d.sources.filter((q) => !isMatte(q)).map((q) => q.id)}
          value={old?.id || ''}
          set={select}
          format={(id) => w.d.sources.find((q) => q.id === id)?.name || 'Choose media'}
        />
      )}
      {old ? (
        <Change key={old.id} old={old} w={w} />
      ) : (
        <Help>Source no longer available. Choose a different file.</Help>
      )}
    </>
  )
}
