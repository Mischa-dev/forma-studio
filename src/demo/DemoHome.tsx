import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Download, FileMusic, HardDrive, LoaderCircle, SunMoon, Upload } from 'lucide-react'
import { Palette } from '../Landing'
import { errorText } from '../explain'
import { openLook } from '../look/look'
import { download } from '../suite/media'
import { localList, transferURL } from '../suite/storage'
import { Credits, LocalProjects, Tiles } from '../suite/Workspaces'
import { exampleStems } from './stems'
import './demo.css'

const missing = [
  ['Working together', 'Share links, live sessions and accounts'],
  ['Claude and other AI models', 'The built-in helper works, because it runs in your browser'],
  ['Plugins from your computer', 'VST and Audio Unit. The built-in instruments and effects are all here'],
  ['Things that come from other sites', 'Online sound and picture search, previews of web links, speech captions and searching footage'],
]
const today = () => new Date().toISOString().slice(0, 10)

/** The demo's front page. It leads into mixing a song that was started in BandLab. */
export default function DemoHome() {
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [over, drag] = useState(false)
  const [count, setCount] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.title = 'Forma demo'
    const look = () =>
      void localList()
        .then((list) => setCount(list.length))
        .catch(() => {})
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [])
  async function act(text: string, run: () => Promise<unknown>) {
    if (busy) return
    warn('')
    wait(text)
    try {
      await run()
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait('')
    }
  }
  const mix = (files: File[], name = '') =>
    act('Opening your song…', async () => {
      if (!files.length) return
      location.assign(await transferURL('studio', { files: [], loose: files, name: name || 'My song' }))
    })
  const example = () =>
    act('Getting the example…', async () => {
      const files = await exampleStems()
      location.assign(await transferURL('studio', { files: [], loose: files, name: 'Front Porch' }))
    })
  const keepAll = () =>
    act('Packing your projects…', async () => {
      const [{ overview }, { packFolder }] = await Promise.all([
        import('../suite/projectFolders'),
        import('../suite/bundle'),
      ])
      const { pieces } = await overview()
      const title = 'Forma demo ' + today()
      download(await packFolder(title, pieces, new AbortController().signal, wait), title + '.forma')
    })
  return (
    <div
      role="main"
      className="landing creative demo"
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) drag(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        void mix([...e.dataTransfer.files])
      }}
    >
      <div className="front">
        <nav>
          <b>
            <i className="logomark" />
            Forma
          </b>
          <span className="demo-badge">Demo</span>
          <Palette />
          <button type="button" title="Appearance and size" aria-label="Appearance and size" onClick={openLook}>
            <SunMoon size={18} />
          </button>
        </nav>
        <section className="demo-lead">
          <div>
            <h1>
              Keep mixing your <em>BandLab song</em>
            </h1>
            <p>Bring in the stems and every part gets its own track, lined up and ready to mix. No account needed.</p>
            <ol>
              <li>In your BandLab Library, open the menu beside the song and choose Download Stems.</li>
              <li>Drop the files here. WAV keeps the most quality.</li>
            </ol>
          </div>
          <div className={'demo-drop' + (over ? ' is-over' : '')}>
            <FileMusic size={34} />
            <b>{over ? 'Let go to open them' : 'Drop your stems here'}</b>
            <button type="button" className="demo-main" disabled={!!busy} onClick={() => picker.current?.click()}>
              <Upload size={16} /> Choose stems
            </button>
            <button type="button" disabled={!!busy} onClick={() => void example()}>
              No stems? Mix an example song <ArrowRight size={15} />
            </button>
            <small>Your files stay on this computer. Nothing is uploaded.</small>
            <input
              ref={picker}
              hidden
              type="file"
              multiple
              aria-label="Stems"
              accept="audio/*,.wav,.m4a,.mp3,.flac,.aif,.aiff,.zip,.forma"
              onChange={(e) => {
                void mix([...(e.target.files || [])])
                e.target.value = ''
              }}
            />
          </div>
        </section>
        {busy && (
          <p className="demo-status" role="status">
            <LoaderCircle size={16} /> {busy}
          </p>
        )}
        {error && (
          <p className="demo-status" role="alert">
            {error}
          </p>
        )}
        <section className="demo-keep" aria-labelledby="demo-keep">
          <HardDrive size={22} />
          <div>
            <h2 id="demo-keep">Your work is saved only in this browser</h2>
            <p>
              Clearing your browsing data or closing a private window deletes it for good, and nobody can get it back.
              Download what you want to keep. Any copy of Forma can open the file.
            </p>
          </div>
          {count > 0 && (
            <button type="button" className="demo-main" disabled={!!busy} onClick={() => void keepAll()}>
              <Download size={15} /> Download everything
            </button>
          )}
        </section>
        <section className="s-hub">
          <div className="s-home-line">
            <h2>Or start something new</h2>
          </div>
          <Tiles />
        </section>
        <LocalProjects />
        <section className="demo-missing" aria-labelledby="demo-missing">
          <h2 id="demo-missing">What isn’t in the demo</h2>
          <ul>
            {missing.map(([name, info]) => (
              <li key={name}>
                <b>{name}</b>
                <span>{info}</span>
              </li>
            ))}
          </ul>
        </section>
        <p className="demo-fine">Forma isn’t made by BandLab or connected with it.</p>
        <Credits />
      </div>
    </div>
  )
}
