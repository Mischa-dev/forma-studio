import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { themed } from '../look/look'
import { dropped } from '../dropped'
import { ArrowUpRight, Compass, FileUp, ImageUp, Layers, Plus, X } from 'lucide-react'
import { home } from '../home'
import { Destination } from '../Access'
import { accents, names, type Doc, type Kind, type Workspace } from '../suite/model'
import { ProjectForm, roomy } from '../suite/Projects'
import { appIcons, apps, route } from '../suite/Workspaces'
import { musicCover } from '../suite/covers'
import { recentProjects, type Recent } from './recent'
import { guided, startTour, startTourNext } from './tour'
import { useOpenHere } from './openHere'
import { anyFile } from '../fileKinds'
import { artURL, templates } from './visual'
import { exampleSong, shownStyles, songTemplates, styleTemplates, type SongTemplate } from './songs'
import { blank } from '../music'
import type { Project } from '../model'
import '../suite/workspace.css'
import './start.css'

const nouns = { studio: 'song', photo: 'picture', video: 'video', board: 'board' }
const bring = {
  studio: { name: 'Open a sound or MIDI', info: 'Or drop files anywhere here' },
  photo: { name: 'Open a picture', info: 'Or drop one anywhere here' },
  video: { name: 'Open clips', info: 'Or drop them anywhere here' },
  board: { name: 'Add pictures', info: 'Or drop them anywhere here' },
}
const examples = {
  studio: { name: 'Neon Drift', art: '' },
  photo: { name: 'Afterglow · Cover', art: '/art/afterglow.png' },
  video: { name: 'Neon Drift · Visualizer', art: artURL('visualizer') },
  board: { name: 'Afterglow · Direction', art: artURL('moodboard') },
}

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function SongArt({ make }: { make: () => Project }) {
  const holder = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    // Arrangements are drawn from their real notes, one at a time, after the page shows.
    const timer = setTimeout(() => {
      const art = musicCover(make())
      if (art) holder.current?.replaceChildren(art)
    }, 0)
    return () => clearTimeout(timer)
  }, [])
  return <span ref={holder} className="st-song" />
}
function Card({
  name,
  info,
  pressed,
  choose,
  open,
  children,
}: {
  name: string
  info: string
  pressed?: boolean
  choose: () => void
  open?: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="st-card"
      aria-label={name}
      aria-pressed={pressed}
      onClick={choose}
      onDoubleClick={open}
    >
      <span className="st-art">{children}</span>
      <b>{name}</b>
      <small>{info}</small>
    </button>
  )
}
function RecentCard({ project }: { project: Recent }) {
  const [art, set] = useState('')
  useEffect(() => {
    let url = '',
      live = true
    void project
      .cover()
      .then((src) => {
        url = src
        if (live) set(src)
        else if (src.startsWith('blob:')) URL.revokeObjectURL(src)
      })
      .catch(() => {})
    return () => {
      live = false
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    }
  }, [project])
  return (
    <a className="st-recent" href={project.url} aria-label={'Continue ' + project.name}>
      <span className="st-recent-art">{art && <img src={art} alt="" />}</span>
      <span>
        <b>{project.name}</b>
        <small>{day(project.updated)}</small>
      </span>
    </a>
  )
}

function SongForm({
  chosen,
  create,
  cancel,
  children,
}: {
  chosen?: SongTemplate
  create: (project: Project, folder: number) => void
  cancel: () => void
  children: ReactNode
}) {
  const [typed, type] = useState<string>()
  const song = useMemo(() => chosen?.make(), [chosen])
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const name = String(form.get('name')).trim()
    if (!name) return
    create({ ...(song || blank()), name }, Number(form.get('folder') || 0))
  }
  return (
    <form className="s-form" onSubmit={submit}>
      <label>
        Project name
        <input
          name="name"
          aria-label="Project name"
          value={typed ?? song?.name ?? 'Untitled'}
          onChange={(e) => type(e.target.value)}
          autoFocus={roomy()}
          onFocus={(e) => e.target.select()}
          autoComplete="off"
          maxLength={48}
          required
        />
      </label>
      {song && (
        <dl className="st-facts">
          <div>
            <dt>Tempo</dt>
            <dd>{song.bpm} BPM</dd>
          </div>
          <div>
            <dt>Key</dt>
            <dd>{song.key}</dd>
          </div>
          <div>
            <dt>Tracks</dt>
            <dd>{song.tracks.length}</dd>
          </div>
        </dl>
      )}
      <Destination />
      {children}
      <div className="s-strip">
        <button type="button" className="s-secondary" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="s-action grow">
          <Plus size={15} /> Create project
        </button>
      </div>
    </form>
  )
}

/** Where every new project begins: blank, a template or an example, the same way in all four workspaces. */
export default function Start(
  props:
    | { app: 'studio'; create: (project: Project, folder: number, stems?: File[]) => void }
    | { app: Kind; create: (doc: Doc, folder: number) => Promise<void> },
) {
  const { app } = props
  const [id, pick] = useState('')
  const [all, showAll] = useState(false)
  const [recent, setRecent] = useState<Recent[]>([])
  const [guide, setGuide] = useState(() => !guided(app))
  const panel = useRef<HTMLElement>(null)
  const song = [...songTemplates, ...styleTemplates].find((t) => t.id === id)
  const design = app === 'studio' ? undefined : templates[app].find((t) => t.id === id)
  const doc = useMemo(() => design?.make(), [design])
  const chosen = song || design
  const cancel = () => location.assign('/')
  const folder = Number(new URLSearchParams(location.search).get('folder')) || 0
  const files = useOpenHere(app, folder, false, (url) => {
    const next = new URL(url, location.href).searchParams
    const to = apps.find((a) => next.has(a))
    if (guide && to && (to === app || !guided(to))) startTourNext(to)
  }, design?.design)
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.title = 'New ' + nouns[app] + ' · Forma ' + names[app]
    let live = true
    void recentProjects(app)
      .then((list) => {
        if (!live) return
        setRecent(list.slice(0, 4))
        // Someone with work here already knows their way around.
        if (list.length) setGuide(false)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [app])
  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) cancel()
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [])
  function choose(next: string) {
    pick(next)
    // On a phone the button that creates the project sits below the choices.
    if (matchMedia('(max-width: 820px)').matches)
      panel.current?.scrollIntoView({
        block: 'end',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }
  const submit = () => panel.current?.querySelector('form')?.requestSubmit()
  const begin = () => {
    if (guide) startTour(app)
  }
  const example = () => {
    if (props.app === 'studio') {
      begin()
      props.create(exampleSong(), folder)
    } else location.assign(route(app, 'demo'))
  }
  /** Stems from another studio open in an empty song, which they then fill. */
  const bringStems = (files: File[]) => {
    if (props.app === 'studio' && files.length) props.create(blank(), folder, files)
  }
  const Icon = appIcons[app]
  const offer = (
    <label className="st-guide">
      <input type="checkbox" checked={guide} onChange={(e) => setGuide(e.target.checked)} />
      <span>
        Show me around <small>A one-minute guide you follow by doing</small>
      </span>
    </label>
  )
  const songCard = (t: SongTemplate) => (
    <Card
      key={t.id}
      name={t.name}
      info={t.info}
      pressed={id === t.id}
      choose={() => choose(t.id)}
      open={submit}
    >
      <SongArt make={t.make} />
    </Card>
  )
  return (
    <div className="suite st" style={{ '--accent': themed(accents[app]) } as CSSProperties}>
      <header className="st-top">
        <button type="button" className="st-home" aria-label="Forma home" onClick={cancel}>
          <span className="logomark" />
          <b>Forma</b>
        </button>
        <nav aria-label="Workspace">
          {apps.map((a) => {
            const Icon = appIcons[a]
            return (
              <a
                key={a}
                href={route(a, 'new' + (folder > 0 ? '&folder=' + folder : ''))}
                aria-current={a === app ? 'page' : undefined}
                style={{ '--tone': themed(accents[a]) } as CSSProperties}
              >
                <Icon size={15} />
                <span>{names[a]}</span>
              </a>
            )
          })}
        </nav>
        <button type="button" className="st-close" aria-label="Close" onClick={cancel}>
          <X size={18} />
        </button>
      </header>
      {files.notice}
      <main className="st-main">
        <div className="st-choices">
          <input
            ref={picker}
            hidden
            type="file"
            multiple
            accept={anyFile}
            aria-label={bring[app].name}
            onChange={(e) => {
              void files.open([...(e.target.files || [])])
              e.target.value = ''
            }}
          />
          <h1>Start a new {nouns[app]}</h1>
          {!!recent.length && (
            <section aria-labelledby="st-recent">
              <h2 id="st-recent">Pick up where you left off</h2>
              <div className="st-recents">
                {recent.map((p) => (
                  <RecentCard key={p.id} project={p} />
                ))}
              </div>
            </section>
          )}
          <section aria-labelledby="st-new">
            <h2 id="st-new">Start from a file, fresh or from a template</h2>
            <div className="st-grid">
              <Card
                name={bring[app].name}
                info={bring[app].info}
                choose={() => {
                  pick('')
                  picker.current?.click()
                }}
              >
                <span className="st-blank st-bring">
                  {app === 'photo' || app === 'board' ? <ImageUp size={26} /> : <FileUp size={26} />}
                </span>
              </Card>
              <Card
                name="Blank"
                info={app === 'studio' ? 'One synth track and silence' : 'Your size, nothing on it'}
                pressed={!id}
                choose={() => choose('')}
                open={submit}
              >
                <span className="st-blank">
                  <Plus size={26} />
                </span>
              </Card>
              {app === 'studio'
                ? songTemplates.map(songCard)
                : templates[app].map((t) => (
                    <Card
                      key={t.id}
                      name={t.name}
                      info={t.info}
                      pressed={id === t.id}
                      choose={() => choose(t.id)}
                      open={submit}
                    >
                      <img src={artURL(t.id)} alt="" draggable={false} />
                    </Card>
                  ))}
            </div>
          </section>
          {app === 'studio' && (
            <section aria-labelledby="st-stems">
              <h2 id="st-stems">Already started somewhere else?</h2>
              <label
                className="st-example st-stems"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  void dropped(e.dataTransfer).then(bringStems)
                }}
              >
                <input
                  type="file"
                  multiple
                  aria-label="Bring in stems"
                  accept="audio/*,.mid,.midi,.zip,.caf,.aif,.aiff"
                  onChange={(e) => bringStems([...(e.target.files || [])])}
                />
                <span>
                  <b>
                    <Layers size={16} /> Keep mixing a BandLab song
                  </b>
                  <small>
                    Choose or drop the stems you downloaded. Stems from Logic, GarageBand or any other studio work too.
                  </small>
                </span>
                <ArrowUpRight size={17} />
              </label>
            </section>
          )}
          {app === 'studio' && (
            <section aria-labelledby="st-styles">
              <h2 id="st-styles">Start from a style</h2>
              <p>Full arrangements with editable parts, a rough mix and a track for your voice.</p>
              <div className="st-grid">
                {(all ? styleTemplates : styleTemplates.slice(0, shownStyles)).map(songCard)}
              </div>
              {!all && (
                <button type="button" className="s-secondary st-more" onClick={() => showAll(true)}>
                  Show all {styleTemplates.length} styles
                </button>
              )}
            </section>
          )}
          <section aria-labelledby="st-example">
            <h2 id="st-example">Just looking?</h2>
            <button type="button" className="st-example" aria-label="See an example" onClick={example}>
              <span className="st-art">
                {app === 'studio' ? <SongArt make={exampleSong} /> : <img src={examples[app].art} alt="" />}
              </span>
              <span>
                <b>
                  <Compass size={16} /> See an example
                </b>
                <small>
                  “{examples[app].name}” is a finished {nouns[app]}. Poke at anything, it’s your own copy.
                </small>
              </span>
              <ArrowUpRight size={17} />
            </button>
          </section>
        </div>
        <aside ref={panel} className="st-panel" aria-label="New project">
          <div className="st-chosen">
            <Icon size={18} />
            <div>
              <b>{chosen?.name || 'Blank ' + nouns[app]}</b>
              <small>{chosen?.info || 'Start from nothing'}</small>
            </div>
          </div>
          {design?.design && (
            <div className="st-own">
              <button type="button" className="s-action" onClick={() => picker.current?.click()}>
                <ImageUp size={16} /> Choose your picture
              </button>
              <p>Then type your words on it. Or create it now with a stand-in picture.</p>
            </div>
          )}
          {props.app === 'studio' ? (
            <SongForm
              chosen={song}
              cancel={cancel}
              create={(project, folder) => {
                begin()
                props.create(project, folder)
              }}
            >
              {offer}
            </SongForm>
          ) : (
            <ProjectForm
              kind={props.app}
              template={doc}
              cancel={cancel}
              create={async (doc, folder) => {
                await props.create(doc, folder)
                begin()
              }}
            >
              {offer}
            </ProjectForm>
          )}
        </aside>
      </main>
    </div>
  )
}
