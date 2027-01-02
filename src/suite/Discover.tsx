import { demo } from '../demo/flag'
import { useEffect, useRef, useState } from 'react'
import { fetchSound, getSounds, onlineEnabled, searchOnline, type Sound } from '../soundSources'
import { download } from './media'
import { attachCredit, commonsLicense } from './credit'
import { Help } from './widgets'
import { errorText } from './model'

type Asset = Pick<Sound, 'id' | 'name' | 'credit' | 'license' | 'source' | 'url'> & {
  audio?: Sound
  licenseUrl?: string
}
type WikiPage = {
  pageid: number
  title: string
  imageinfo?: {
    thumburl?: string
    url: string
    mime: string
    size: number
    extmetadata?: Record<string, { value: string }>
  }[]
}
function plain(html: string) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}
export function commonsAsset(p: WikiPage): Asset | undefined {
  const file = p.imageinfo?.[0]
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.mime)) return
  const url = file.thumburl || (file.size <= 16000000 ? file.url : '')
  if (!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(url)) return
  const meta = file.extmetadata,
    license = meta?.LicenseShortName?.value || ''
  const credit = plain(meta?.Artist?.value || '')
  const link = commonsLicense(meta?.LicenseUrl?.value || '')
  if (
    !/^(Public domain|CC0|CC0 1.0)$/i.test(license) &&
    !(credit && /^CC BY(-SA)? [1-4]\.0$/.test(license) && link)
  )
    return
  return {
    id: 'commons-' + p.pageid,
    name: p.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''),
    url,
    credit: credit || 'Wikimedia Commons',
    license,
    source: 'https://commons.wikimedia.org/?curid=' + p.pageid,
    licenseUrl: link,
  }
}
async function commons(q: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: q + ' filetype:bitmap',
    gsrlimit: '16',
    gsroffset: String(page * 16),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiurlwidth: '1280',
    iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist',
  })
  const r = await fetch('https://commons.wikimedia.org/w/api.php?' + params, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!r.ok) throw Error('Wikimedia Commons can’t be reached right now. Try again in a few minutes.')
  const data = await r.json()
  if (data.error) throw Error('Commons could not run this search.')
  return {
    items: Object.values<WikiPage>(data.query?.pages || {}).flatMap((p) => commonsAsset(p) ?? []),
    more: !!data.continue,
  }
}
function audioAsset(s: Sound): Asset {
  return { ...s, audio: s }
}
export function Discover({
  save,
  busy,
  destination,
  back,
}: {
  save: (files: File[]) => void
  busy: boolean
  destination: string
  back: () => void
}) {
  const [where, set] = useState('Sounds'),
    [query, search] = useState(''),
    [pack, pick] = useState('')
  const [bank, load] = useState<Sound[]>([]),
    [online, enable] = useState(false),
    [rows, list] = useState<Asset[]>([])
  const [page, turn] = useState(0),
    [more, next] = useState(false),
    [pending, wait] = useState(false),
    [err, warn] = useState(''),
    [focus, select] = useState('')
  const seq = useRef(0),
    ctrl = useRef<AbortController | null>(null)
  const local = where === 'Sounds'
  useEffect(() => {
    getSounds()
      .then(load)
      .catch((e) => warn(errorText(e)))
    onlineEnabled().then(enable)
    return () => {
      seq.current++
      ctrl.current?.abort()
    }
  }, [])
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = local
    ? bank
        .filter((s) => !pack || s.pack === pack)
        .filter((s) => {
          const text = [s.name, s.pack, s.category, s.kind, s.bpm, s.key, s.credit, ...s.tags]
            .join(' ')
            .toLowerCase()
            .replace(/hi-hat/g, 'hi hat')
          return words.every((w) => text.includes(w.replace('hi-hat', 'hi hat')))
        })
    : []
  const results = local ? matches.slice(page * 16, page * 16 + 16).map(audioAsset) : rows
  const selected = results.find((r) => r.id === focus) || results[0]
  function reset() {
    seq.current++
    ctrl.current?.abort()
    list([])
    turn(0)
    next(false)
    select('')
    warn('')
    wait(false)
  }
  async function run(n: number) {
    if (local) {
      turn(n)
      select('')
      return
    }
    if (!query.trim()) return
    const token = ++seq.current
    ctrl.current?.abort()
    const abort = (ctrl.current = new AbortController())
    wait(true)
    warn('')
    try {
      const data =
        where === 'Commons'
          ? await commons(query, n, abort.signal)
          : await searchOnline(query, n + 1).then((r) => ({ items: r.items.map(audioAsset), more: r.more }))
      if (token === seq.current) {
        list(data.items)
        turn(n)
        select('')
        next(data.more)
        if (!data.items.length) warn('No supported results on this page. Try another search or page.')
      }
    } catch (e) {
      if (token === seq.current) warn(errorText(e))
    } finally {
      if (token === seq.current) wait(false)
    }
  }
  async function add(entry: Asset) {
    wait(true)
    warn('')
    const token = ++seq.current
    try {
      const blob = entry.audio
        ? await fetchSound(entry.audio)
        : await fetch(entry.url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => {
            if (!r.ok || !/^image\/(png|jpeg|webp)$/.test(r.headers.get('Content-Type') || ''))
              throw Error('This preview cannot be imported. Try another image.')
            return r.blob()
          })
      if (blob.size > 24000000) throw Error('Choose a smaller preview.')
      const ext = blob.type.split('/')[1].replace('mpeg', 'mp3').split(';')[0]
      const file = new File(
        [blob],
        (entry.id + ' ' + entry.license + ' ' + entry.name.replace(/[\\/]/g, '-')).slice(0, 116) + '.' + ext,
        { type: blob.type },
      )
      if (token === seq.current)
        save([
          attachCredit(file, {
            title: entry.name,
            creator: entry.credit,
            license: entry.license,
            source: entry.source,
            ...(entry.licenseUrl ? { licenseUrl: entry.licenseUrl } : {}),
            ...(!local ? { changes: 'Imported provider preview; document any later edits.' } : {}),
          }),
        ])
    } catch (e) {
      if (token === seq.current) warn(errorText(e))
    } finally {
      if (token === seq.current) wait(false)
    }
  }
  return (
    <div className="discover">
      <div className="s-strip">
        <button className="s-chip" onClick={back}>
          ← Shelf
        </button>
        {['Sounds', ...(demo ? [] : ['Commons']), ...(online ? ['Freesound'] : [])].map((x) => (
          <button
            key={x}
            className={where === x ? 's-action' : 's-chip'}
            onClick={() => {
              reset()
              set(x)
              search('')
              pick('')
            }}
          >
            {x}
          </button>
        ))}
      </div>
      <Help>
        {local
          ? 'Bundled samples and loops · ' + matches.length.toLocaleString() + ' results'
          : 'Search sends your words to ' +
            where +
            '. Check the source and license before reuse. Save credits for attribution and indicate any edits. ShareAlike terms may apply.'}
      </Help>
      <div className="s-strip">
        <input
          type="search"
          className="grow"
          aria-label="Discover assets"
          placeholder={local ? 'Kick, 808, nylon, field…' : 'Enter search terms'}
          value={query}
          onChange={(e) => {
            reset()
            search(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void run(0)
            }
          }}
        />
        {local ? (
          <select
            aria-label="Sound pack"
            value={pack}
            onChange={(e) => {
              pick(e.target.value)
              turn(0)
              select('')
            }}
          >
            <option value="">All packs</option>
            {[...new Set(bank.map((x) => x.pack))].sort().map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        ) : (
          <button className="s-action" disabled={!query.trim() || pending} onClick={() => run(0)}>
            Search
          </button>
        )}
      </div>
      {err && <p role="alert">{err}</p>}
      <div className="discover-grid">
        <section key={page + where + pack}>
          {results.map((a) => (
            <button key={a.id} aria-pressed={a === selected} onClick={() => select(a.id)}>
              {!a.audio && <img referrerPolicy="no-referrer" loading="lazy" src={a.url} alt="" />}
              <span>
                {a.name}
                <small>
                  {a.audio?.pack || a.license} · {a.audio?.category || a.credit}
                </small>
              </span>
            </button>
          ))}
        </section>
        {selected && (
          <aside>
            {selected.audio ? (
              <audio key={selected.url} controls preload="none" src={selected.url} />
            ) : (
              <img referrerPolicy="no-referrer" src={selected.url} alt={selected.name} />
            )}
            <strong>{selected.name}</strong>
            <small>
              {selected.credit} · {selected.license}
            </small>
            <div className="s-strip">
              <a href={selected.source} rel="noreferrer" target="_blank">
                Source ↗
              </a>
              <button
                className="s-chip"
                onClick={() =>
                  download(
                    new Blob(
                      [
                        [
                          selected.name,
                          selected.credit,
                          selected.license,
                          selected.licenseUrl,
                          new URL(selected.source, location.href).href,
                        ]
                          .filter(Boolean)
                          .join('\n'),
                      ],
                      { type: 'text/plain' },
                    ),
                    selected.id + '-credits.txt',
                  )
                }
              >
                Save credits
              </button>
            </div>
            <button className="s-action" disabled={busy || pending} onClick={() => add(selected)}>
              Add to {destination}
            </button>
          </aside>
        )}
      </div>
      <div className="s-strip">
        <button className="s-chip" disabled={!page || pending} onClick={() => run(page - 1)}>
          Previous
        </button>
        {pending ? 'Loading…' : 'Page ' + (page + 1)}
        <button
          className="s-chip"
          disabled={pending || !(local ? matches.length > (page + 1) * 16 : more)}
          onClick={() => run(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}
