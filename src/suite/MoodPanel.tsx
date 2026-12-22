import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Music2, Plus } from 'lucide-react'
import { type Doc, type Source, type Workspace, errorText, projectURL } from './model'
import { type Available, projects } from './links'
import { Files, load } from './storage'
import { adoptFonts, fontLabel } from './fonts'
import { attachCredit } from './credit'
import { showColors, useColorSource } from './moodColors'
import { collect } from './mood'
import { webURL } from '../board/cards'
import { Help } from './widgets'
import './mood.css'

type Props = {
  app: Workspace
  /** The open project, which isn't offered to itself. */
  current?: string
  bring: (file: File) => Promise<void>
  /** Colors what is selected. Missing when nothing here can take a color. */
  color?: (color: string) => void
  colorUse?: string
  font?: (family: string, weight?: number) => void
}
type Open = { id: string; doc: Doc; files: Files }
const last = 'forma-moodboard'
function Thumb({ files, src }: { files: Files; src: Source }) {
  const [url, set] = useState('')
  useEffect(() => {
    let live = true
    files
      .url(src)
      .then((v) => live && set(v))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [src.id])
  if (!url) return <i />
  return src.mime.startsWith('video/') ? (
    <video src={url} muted playsInline preload="metadata" />
  ) : (
    <img src={url} alt="" loading="lazy" draggable={false} />
  )
}
export default function MoodPanel({ app, current, bring, color, colorUse, font }: Props) {
  const [boards, list] = useState<Available[]>(),
    [id, choose] = useState(''),
    [open, set] = useState<Open>(),
    [message, tell] = useState(''),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const pinned = useColorSource()
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    projects()
      .then((rows) => {
        const found = rows
          .filter((r) => r.kind === 'board' && r.id !== current)
          .sort((a, b) => b.updated - a.updated)
        let old = ''
        try {
          old = localStorage.getItem(last) || ''
        } catch {}
        list(found)
        choose(found.find((r) => r.id === old)?.id || found[0]?.id || '')
      })
      .catch((e) => warn(errorText(e)))
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    if (!id) return
    const files = new Files(id)
    let stopped = false
    set(undefined)
    warn('')
    load(id)
      .then(async ({ doc }) => {
        if (!doc) throw Error('This board can’t be opened. Choose another one.')
        await adoptFonts(doc, files)
        if (stopped) return
        set({ id, doc, files })
        try {
          localStorage.setItem(last, id)
        } catch {}
      })
      .catch((e) => !stopped && warn(errorText(e)))
    return () => {
      stopped = true
      files.dispose()
    }
  }, [id])
  if (boards && !boards.length)
    return (
      <Help>
        No boards to pick from yet. Collect pictures, colors, fonts and links on a board, and they’ll be ready
        to use here.
      </Help>
    )
  const found = open && collect(open.doc)
  async function use(src: Source) {
    if (busy || !open) return
    wait(true)
    warn('')
    try {
      const blob = await open.files.blob(src)
      await bring(attachCredit(new File([blob], src.name, { type: src.mime }), src.credit))
    } catch (e) {
      if (live.current) warn(errorText(e))
    } finally {
      if (live.current) wait(false)
    }
  }
  async function pickColor(c: string) {
    if (color) {
      color(c)
      tell('Used ' + c.toUpperCase() + '.')
      return
    }
    await navigator.clipboard.writeText(c).then(
      () => tell('Copied ' + c.toUpperCase() + '. Select something first to color it directly.'),
      () => tell(c.toUpperCase() + '. Select something first to color it directly.'),
    )
  }
  const shows = {
    pictures: app !== 'studio',
    fonts: app !== 'studio',
    videos: app !== 'photo',
    sounds: app !== 'photo',
  }
  const media = found && [...(shows.pictures ? found.pictures : []), ...(shows.videos ? found.videos : [])]
  const empty =
    found &&
    !media!.length &&
    !found.palettes.length &&
    !(shows.sounds && found.sounds.length) &&
    !(shows.fonts && found.fonts.length) &&
    !found.links.length
  return (
    <div className="mood">
      <div className="s-strip">
        <select aria-label="Board" value={id} onChange={(e) => choose(e.target.value)} disabled={busy}>
          {boards?.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {id && (
          <a className="s-chip" href={projectURL('board', id)} target="_blank" rel="noopener noreferrer">
            Open board <ArrowUpRight size={13} />
          </a>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status" className="s-help">
        {message}
      </p>
      {!open && !error && <Help>Opening your boards…</Help>}
      {found && !!found.palettes.length && (
        <section>
          <h3>Colors</h3>
          <Help>{color ? 'Click to ' + (colorUse || 'color what’s selected') + '.' : 'Click to copy.'}</Help>
          {found.palettes.map((p) => {
            const active = pinned?.id === p.id
            return (
              <div className="mood-palette" key={p.id}>
                <span>
                  {p.colors!.map((c, n) => (
                    <button
                      key={n}
                      type="button"
                      style={{ background: c }}
                      title={c.toUpperCase()}
                      aria-label={'Use ' + c}
                      onClick={() => void pickColor(c)}
                    />
                  ))}
                </span>
                {app !== 'studio' && (
                  <button
                    type="button"
                    className="s-chip"
                    aria-pressed={active}
                    title="Show these colors first in every color picker"
                    onClick={() => {
                      showColors(active ? undefined : { id: p.id, name: p.name, colors: p.colors! })
                      tell(
                        active
                          ? 'Color pickers are back to normal.'
                          : 'These colors now come first in every color picker.',
                      )
                    }}
                  >
                    {active ? 'In color pickers' : 'Add to color pickers'}
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}
      {found && shows.fonts && !!found.fonts.length && (
        <section>
          <h3>Fonts</h3>
          <Help>
            {font
              ? 'Click to use it for the selected text.'
              : 'Ready in every Font list. Select text to apply one here.'}
          </Help>
          <div className="mood-fonts">
            {found.fonts.map((i) => (
              <button
                key={i.id}
                type="button"
                disabled={!font}
                aria-label={'Use ' + fontLabel(i.font)}
                style={{ fontFamily: '"' + i.font + '", "Inter Variable"', fontWeight: i.weight }}
                onClick={() => {
                  font?.(i.font, i.weight)
                  tell('Used ' + fontLabel(i.font) + '.')
                }}
              >
                {fontLabel(i.font)}
              </button>
            ))}
          </div>
        </section>
      )}
      {!!media?.length && (
        <section>
          <h3>{shows.pictures ? (shows.videos ? 'Pictures and videos' : 'Pictures') : 'Videos'}</h3>
          <div className="mood-media">
            {media.map(({ name, src }) => (
              <button
                key={src.id}
                type="button"
                disabled={busy}
                title={name}
                aria-label={'Add ' + name}
                onClick={() => void use(src)}
              >
                <Thumb files={open!.files} src={src} />
                <Plus size={15} />
              </button>
            ))}
          </div>
        </section>
      )}
      {found && shows.sounds && !!found.sounds.length && (
        <section>
          <h3>Sounds</h3>
          <div className="mood-rows">
            {found.sounds.map(({ name, src }) => (
              <button
                key={src.id}
                type="button"
                disabled={busy}
                aria-label={'Add ' + name}
                onClick={() => void use(src)}
              >
                <Music2 size={15} />
                <span>{name}</span>
                <Plus size={14} />
              </button>
            ))}
          </div>
        </section>
      )}
      {found && !!found.links.length && (
        <section>
          <h3>Links</h3>
          <div className="mood-rows">
            {found.links.map((i) => (
              <a key={i.id} href={webURL(i.url!)!.href} target="_blank" rel="noopener noreferrer">
                <ArrowUpRight size={15} />
                <span>{i.name}</span>
                <small>{webURL(i.url!)!.hostname.replace(/^www\./, '')}</small>
              </a>
            ))}
          </div>
        </section>
      )}
      {empty && <Help>Nothing on this board can be used here. Choose another board.</Help>}
    </div>
  )
}
