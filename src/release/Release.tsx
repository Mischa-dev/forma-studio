import { useEffect, useState, useMemo, useRef, type CSSProperties } from 'react'
import { themed } from '../look/look'
import { createPortal } from 'react-dom'
import { Disc3, ArrowUpRight, ImagePlus, Upload, Check, LoaderCircle, LockKeyhole } from 'lucide-react'
import { home } from '../home'
import { Destination } from '../Access'
import { createFolder, freeTitle, moveProjects, overview } from '../suite/projectFolders'
import { songSource } from '../suite/storage'
import { pictureAccept } from '../suite/media'
import { projectURL, names, accents, errorText, timecode, type Source, clamp } from '../suite/model'
import { appIcons } from '../suite/Workspaces'
import { projects, type Available, renderReference } from '../suite/links'
import { kits } from '../suite/identity'
import { StyleControls } from '../suite/Styles'
import { Modal, Tabs, Help } from '../suite/widgets'
import { type Brief } from './art'
import { type Ratio } from './layouts'
import {
  type Music,
  type Spec,
  type Row,
  type Song,
  type Passage,
  Producer,
  sample,
  selection,
} from './produce'
import Preview, { type Play, type PreviewMode } from './Preview'
import '@fontsource/anton/400.css'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/bodoni-moda'
import '../suite/workspace.css'
import './release.css'

/** File a new release together with the song it was made from. */
async function keepTogether(title: string, rows: { id: string }[], song = '') {
  const { folders, pieces } = await overview()
  const own = pieces.find((p) => p.id === song)
  const ids = rows.map((r) => r.id)
  const folder = await createFolder(freeTitle(title, folders))
  await moveProjects(own?.mine && !own.folder ? [own.id, ...ids] : ids, folder)
}
type Props = { current?: Song; close: () => void; navigate?: (url: string) => void }
const pages = ['Details', 'Style', 'Projects'] as const
type Page = (typeof pages)[number]
function titleOf(m: Music) {
  return !m ? '' : ('music' in m ? m.music.name : m.name.replace(/\.[^/.]+$/, '')).trim().slice(0, 80)
}
export default function Release({ current, close, navigate = (url) => location.assign(url) }: Props) {
  const [studio] = useState(() => new Producer())
  const [active] = useState(current)
  const [theme] = useState(sample)
  const [song, useSong] = useState<Music>(active || theme)
  const [choice, select] = useState(active ? 'current' : 'theme')
  const [art, useArt] = useState<Source>(),
    [photo, showPhoto] = useState('')
  const [values, set] = useState<Brief>(() => ({
    title: titleOf(song),
    artist: active ? '' : 'FORMA',
    catalog: '01',
    style: kits[0],
    bpm: 144,
    design: 'Orbit',
  }))
  const [page, change] = useState<Page>('Details')
  const [mode, show] = useState<PreviewMode>('Cover')
  const [rows, list] = useState<Available[]>([])
  const [size, dims] = useState(2048),
    [ratio, crop] = useState<Ratio>('9:16')
  const [bar, jump] = useState(1)
  const [passage, cut] = useState<Passage>('Full mix')
  const [together, keep] = useState(true)
  const [film, video] = useState(true),
    [board, plan] = useState(true)
  const [error, warn] = useState(''),
    [message, status] = useState('')
  const [output, done] = useState<Row[]>()
  const [play, playing] = useState<Play>()
  const task = useRef<AbortController | null>(null),
    panel = useRef<HTMLDivElement>(null)
  const songs = rows.filter((r) => r.kind === 'studio' && r.id !== active?.id)
  const photos = rows.filter((r) => r.kind === 'photo')
  const tuning = selection(song, passage, bar)
  const key = song && 'music' in song ? song.music.key : song?.builtin ? 'F# minor' : ''
  const brief = useMemo(
    () => ({
      ...values,
      title: values.title.trim() || 'Untitled',
      artist: values.artist.trim(),
      key,
      bpm: tuning.bpm,
      style: { ...values.style, name: values.style.name.trim() || 'Custom' },
    }),
    [values, tuning.bpm, key],
  )
  const spec: Spec = { brief, passage, bar, song, art, size, ratio, film, board }
  const edit = (change: Partial<Brief>) => set((v) => ({ ...v, ...change }))
  const stop = () => {
    studio.stop()
    playing(undefined)
  }
  const guarded = async (message: string, fn: (signal: AbortSignal) => Promise<void>) => {
    if (task.current) return
    const controller = new AbortController()
    task.current = controller
    const signal = controller.signal
    warn('')
    status(message)
    try {
      await fn(signal)
    } catch (e) {
      if (!signal.aborted) warn(errorText(e))
    } finally {
      if (task.current === controller) {
        task.current = null
        status('')
      }
    }
  }
  useEffect(() => {
    let mounted = true
    projects()
      .then((options) => {
        if (mounted) list(options)
      })
      .catch((e) => {
        if (mounted) warn(errorText(e))
      })
    return () => {
      mounted = false
      task.current?.abort()
      studio.dispose()
    }
  }, [studio])
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [page])
  const dismiss = () => {
    if (task.current) {
      task.current.abort()
      return
    }
    stop()
    close()
  }
  const chooseSong = (which: string, file?: File) =>
    guarded('Loading music…', async (signal) => {
      stop()
      let next: Music
      if (file) {
        next = await studio.media.add(file)
        if (!next.mime.startsWith('audio/')) throw Error('Choose an audio file.')
      } else if (which === 'current') next = active
      else if (which === 'theme') next = theme
      else if (which) {
        const { music, updated } = await songSource(which)
        const { validateProject, LOCAL_LIMIT } = await import('../validate')
        next = { id: which, music: validateProject(music, LOCAL_LIMIT), updated }
      }
      signal.throwIfAborted()
      if (song && 'mime' in song && !song.builtin) studio.media.discard(song.id)
      select(which)
      useSong(next)
      if (next) edit({ title: titleOf(next), artist: values.artist === 'FORMA' ? '' : values.artist })
      cut('Full mix')
      jump(1)
    })
  const choosePhoto = (which: string, file?: File) =>
    guarded('Loading artwork…', async (signal) => {
      if (which && !file) {
        const row = rows.find((r) => r.id === which)
        if (!row) throw Error('Choose an available photo.')
        const rendered = await renderReference(
          { id: which, version: row.version, kind: 'photo', mode: 'image' },
          signal,
          status,
        )
        file = rendered.file
        studio.media.links.set(file, rendered.project)
      }
      const src = file ? await studio.media.add(file) : undefined
      signal.throwIfAborted()
      if (src && !src.mime.startsWith('image/')) throw Error('Choose a photo.')
      if (art) studio.media.discard(art.id)
      useArt(src)
      showPhoto(which)
      if (src && values.design === 'Orbit') edit({ design: 'Horizon' })
      show('Cover')
    })
  const listen = () => {
    if (play) {
      stop()
      return
    }
    void guarded('Preparing playback…', async (signal) => {
      const result = await studio.listen(spec, signal, status)
      if (!result) return
      signal.throwIfAborted()
      result.el.onended = stop
      playing(result)
      show('Video')
    })
  }
  const create = () => {
    if (page !== 'Projects') {
      change('Projects')
      return
    }
    const folder = Number(panel.current?.querySelector<HTMLSelectElement>('[name="folder"]')?.value || 0)
    stop()
    void guarded('Preparing projects…', async (signal) => {
      if (!values.title.trim()) {
        change('Details')
        throw Error('Enter a release title.')
      }
      const specSong = spec.song
      // A song open in Music may have unsaved changes. Use the snapshot the musician
      // chose. Only mark the link current if the stored version actually matches.
      if (specSong && 'music' in specSong && specSong.id && !specSong.updated) {
        try {
          const row = await songSource(specSong.id)
          spec.song = {
            ...specSong,
            updated: JSON.stringify(specSong.music) === JSON.stringify(row.music) ? row.updated : 0,
          }
        } catch {
          spec.song = { music: specSong.music }
        }
      }
      const result = await studio.produce(spec, folder, signal, status)
      if (!folder && together) {
        // The projects are saved by now. A folder that can't be made is no reason to report a failure.
        await keepTogether(values.title, result, specSong && 'id' in specSong ? specSong.id : '').catch(() => {})
      }
      done(result)
    })
  }
  const count = 1 + Number(film) + Number(board)
  const nav = (tab: Page) => {
    warn('')
    change(tab)
  }
  const pick = (which: PreviewMode) => {
    show(which)
    if (which !== 'Video') stop()
  }
  const imported = song && 'mime' in song && !song.builtin
  return createPortal(
    <Modal
      title="Release kit"
      subtitle="FORMA  /  CREATE"
      cls={'rel-modal' + (output ? ' complete' : '')}
      width={output ? 502 : 948}
      close={dismiss}
    >
      {output ? (
        <div className="rel-complete">
          <div className="s-strip">
            <Check size={18} />{' '}
            {output.length === 1 ? 'Cover saved' : output.length + ' linked projects saved'}
          </div>
          <Help>
            {home.hosted
              ? 'Open any project from Studio home.'
              : 'Open any project from My projects on this device.'}{' '}
            {output.length > 1 && 'Change the cover or the song later and these update to match.'}
          </Help>
          {output.map(({ id, doc }) => {
            const Icon = appIcons[doc.kind]
            return (
              <button
                type="button"
                key={id}
                onClick={() => navigate(projectURL(doc.kind, id))}
                style={{ '--tone': themed(accents[doc.kind]) } as CSSProperties}
              >
                <Icon size={20} />
                <span>
                  <small>{names[doc.kind]}</small>
                  <b>{doc.name}</b>
                </span>
                <ArrowUpRight size={17} />
              </button>
            )
          })}
          <button type="button" className="s-secondary" onClick={dismiss}>
            Done
          </button>
        </div>
      ) : (
        <div className="rel-main">
          <Preview
            studio={studio}
            mode={mode}
            setMode={pick}
            spec={spec}
            busy={!!message}
            play={play}
            listen={listen}
            choose={(design) => {
              edit({ design })
              show('Cover')
              stop()
            }}
          />
          <div className="rel-right">
            <Tabs label="Release settings" options={pages} value={page} set={nav} />
            <div className="rel-page" ref={panel}>
              <fieldset disabled={!!message}>
                <div className="s-form" hidden={page !== 'Details'}>
                  <div className="rel-file">
                    <label>
                      Music
                      <select
                        value={choice}
                        aria-label="Music"
                        onChange={(e) => void chooseSong(e.target.value)}
                      >
                        {active && <option value="current">Now open · {titleOf(active)}</option>}
                        {imported && <option value="upload">{song.name}</option>}
                        {songs.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                        <option value="theme">Neon Drift · Example</option>
                        <option value="">No soundtrack</option>
                      </select>
                    </label>
                    <label className="s-secondary" title="Upload audio">
                      <Upload size={16} />
                      <input
                        type="file"
                        aria-label="Upload music"
                        accept="audio/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void chooseSong('upload', file)
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </div>
                  {song && 'music' in song && (
                    <div className="rel-passage">
                      <label>
                        Passage
                        <select
                          aria-label="Passage"
                          value={passage}
                          onChange={(e) => {
                            stop()
                            cut(e.target.value as Passage)
                            jump(1)
                          }}
                        >
                          {(['Full mix', 'Loop', '15 sec', '30 sec', '60 sec'] as const).map((p) => (
                            <option value={p} key={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </label>
                      {passage.includes('sec') && (
                        <label>
                          Start bar
                          <input
                            aria-label="Start bar"
                            type="number"
                            value={bar}
                            min={1}
                            max={tuning.maxBar}
                            onChange={(e) => {
                              stop()
                              jump(clamp(Math.round(+e.target.value), 1, tuning.maxBar || 1))
                            }}
                          />
                        </label>
                      )}
                      <span>
                        {timecode(tuning.duration, 30, false)}
                        <small>{tuning.bpm} BPM</small>
                      </span>
                    </div>
                  )}
                  <label>
                    Release title
                    <input
                      aria-label="Release title"
                      placeholder="Untitled"
                      maxLength={80}
                      value={values.title}
                      onChange={(e) => edit({ title: e.target.value })}
                    />
                  </label>
                  <div className="rel-pair">
                    <label>
                      Artist
                      <input
                        aria-label="Artist"
                        placeholder="Optional"
                        maxLength={70}
                        value={values.artist}
                        onChange={(e) => edit({ artist: e.target.value })}
                      />
                    </label>
                    <label>
                      Catalog
                      <input
                        aria-label="Catalog"
                        maxLength={22}
                        value={values.catalog}
                        onChange={(e) => edit({ catalog: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="rel-file">
                    <label>
                      Artwork
                      <select
                        value={photo}
                        aria-label="Artwork"
                        onChange={(e) => void choosePhoto(e.target.value)}
                      >
                        <option value="">Layout default</option>
                        {art && photo === 'upload' && <option value="upload">{art.name}</option>}
                        {photos.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="s-secondary" title="Upload a picture">
                      <ImagePlus size={17} />
                      <input
                        type="file"
                        aria-label="Upload artwork"
                        accept={pictureAccept}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void choosePhoto('upload', file)
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </div>
                  <Help>
                    Choose a layout under the preview. Each design opens as editable layers in Photo.
                  </Help>
                </div>
                <div hidden={page !== 'Style'}>
                  <StyleControls
                    options={rows}
                    value={values.style}
                    set={(style) => edit({ style })}
                    compact
                  />
                </div>
                <div className="s-form" hidden={page !== 'Projects'}>
                  <label>
                    Photo · Cover size
                    <select
                      aria-label="Cover size"
                      value={size}
                      onChange={(e) => {
                        dims(+e.target.value)
                        pick('Cover')
                      }}
                    >
                      {[1024, 2048, 3000, 4096].map((n) => (
                        <option key={n} value={n}>
                          {n} × {n} px
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="rel-option">
                    <input
                      type="checkbox"
                      checked={film}
                      onChange={(e) => {
                        video(e.target.checked)
                        pick(e.target.checked ? 'Video' : 'Cover')
                      }}
                    />
                    Video · Visualizer
                  </label>
                  {film && (
                    <Tabs
                      label="Video format"
                      value={ratio}
                      set={(r) => {
                        crop(r)
                        show('Video')
                      }}
                      options={['9:16', '16:9', '1:1'] as const}
                    />
                  )}
                  <label className="rel-option">
                    <input
                      type="checkbox"
                      checked={board}
                      onChange={(e) => {
                        plan(e.target.checked)
                        pick(e.target.checked ? 'Board' : 'Cover')
                      }}
                    />
                    Boards · Release plan
                  </label>
                  <Destination followLocation={false} collection />
                  <label className="rel-option">
                    <input type="checkbox" checked={together} onChange={(e) => keep(e.target.checked)} />
                    Make a project folder for them, unless one is chosen
                  </label>
                  {!home.hosted && (
                    <Help>
                      Saved on this device. Download project files from each editor to keep a backup.
                    </Help>
                  )}
                  <Help>
                    {home.hosted && <LockKeyhole size={12} />}{' '}
                    {film
                      ? 'The video includes a rendered cover and ' +
                        (song ? 'a stereo mix.' : 'no audio.') +
                        ' '
                      : ''}
                    {art ? 'Photo includes the selected picture. ' : ''}Source projects keep their sharing
                    settings.
                  </Help>
                </div>
              </fieldset>
            </div>
            {error && (
              <div className="rel-error" role="alert">
                {error}
              </div>
            )}
            <div className="rel-bottom">
              {message ? (
                <>
                  <span className="grow" role="status">
                    <LoaderCircle size={16} />
                    {message}
                  </span>
                  <button type="button" className="s-secondary" onClick={dismiss}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="s-secondary"
                    type="button"
                    onClick={() =>
                      page === 'Details' ? nav('Style') : page === 'Style' ? nav('Details') : nav('Style')
                    }
                  >
                    {page === 'Details' ? 'Choose style' : page === 'Style' ? 'Details' : 'Back'}
                  </button>
                  <button className="s-action grow" type="button" onClick={create}>
                    <Disc3 size={16} />
                    {page === 'Projects'
                      ? count > 1
                        ? 'Create ' + count + ' projects'
                        : 'Create cover'
                      : 'Review projects'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>,
    document.body,
  )
}
