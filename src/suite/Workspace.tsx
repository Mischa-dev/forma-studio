import {
  useState,
  useEffect,
  useRef,
  useCallback,
  lazy,
  Suspense,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  Bug,
  SunMoon,
  Compass,
  Package,
  AudioLines,
  Component as Linked,
  Frame,
  PanelRight,
  FileCode2,
  Palette,
  Link2,
  ChevronDown,
  Undo2,
  Redo2,
  FolderOpen,
  Folders,
  Plus,
  Save,
  History,
  Search,
  HardDrive,
  LibraryBig,
  Users,
  MessageSquare,
  Command as Keys,
  ArrowUpRight,
  Download,
  FileDown,
  FilePenLine,
  Ellipsis,
  AlertCircle,
  Maximize2,
  House,
  Images,
  Cloud,
  Upload,
  WifiOff,
  BookOpen,
  LoaderCircle,
  ArrowRightLeft,
  Search as Find,
  Sparkles,
} from 'lucide-react'
import { colorSelection, fontSelection } from './applyTo'
import { home } from '../home'
import SpaceNotice from '../SpaceNotice'
import { describeProject, openReport } from '../report/report'
import { demo } from '../demo/flag'
import { openLook, themed } from '../look/look'
import { useDock, DockContext, DockSettings } from './Dock'
const Review = lazy(() => import('../review/Visual'))
import { projectURL, names, accents, nano, validID, blank, canvasFor, type Kind, type Doc, errorText } from './model'
import { Files, finishTransfer, receive } from './storage'
import { Session, useDoc } from './session'
import { Contents } from './contents'
import { useLiveLinks } from './live'
import { Applied } from './assist/Applied'
import { type WorkProps, Workbench, type DialogName } from './workbench'
import { Switcher, route } from './Workspaces'
import {
  type Command,
  fileMenu,
  showKeys,
  Help,
  Popup,
  IconButton,
  Modal,
  SearchCommands,
  cx,
  saveField,
  useHotkeys,
} from './widgets'
import { resumeTour, startTour, useTour } from '../start/tour'
import { Shelf } from './Shelf'
import { MoodColors } from './moodColors'
import { MissingFonts } from './FontPicker'
import { Resize } from './ImageOutput'
import { Rename, Share, Versions, saveArchive } from './Projects'
import '@fontsource/anton/400.css'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/bodoni-moda'
import './workspace.css'

const Start = lazy(() => import('../start/Start'))
const VisualTour = lazy(() => import('../start/VisualTour'))
const SuiteCode = lazy(() => import('../code/SuiteCode'))
const Ask = lazy(() => import('./assist/Ask'))
import { SaveWays } from '../SaveWays'
import { visualCover, sendPreview } from './covers'
const CutoutPanel = lazy(() => import('../photo/CutoutPanel'))
const WarpPanel = lazy(() => import('./WarpPanel'))
const ReplacePanel = lazy(() => import('./ReplacePanel'))
const Components = lazy(() => import('../photo/Components'))
const Elsewhere = lazy(() => import('./Elsewhere'))
const Artboards = lazy(() => import('../photo/Artboards'))
const Silence = lazy(() => import('../video/Silence'))
const Creative = lazy(() => import('./CreativePanel'))
const SuiteLibrary = lazy(() => import('./SuiteLibrary'))
const MoodPanel = lazy(() => import('./MoodPanel'))
const StylePanel = lazy(() => import('./Styles'))
const FolderPanel = lazy(() => import('./FolderPanel'))
const LinksPanel = lazy(() => import('./LinksPanel'))
export type Module = { editor: ComponentType<WorkProps>; demo: () => Doc }
/** `joins` means the sent files go into a project that already exists. */
type Boot = { session: Session; transfer?: string; joins?: boolean }
export function Loader({ message = 'Loading workspace…' }: { message?: string }) {
  return (
    <div className="s-load">
      <i className="logomark" />
      <span>{message}</span>
    </div>
  )
}
function Failure({ message }: { message: string }) {
  return (
    <div className="s-load">
      <i className="logomark" />
      <span>{message}</span>
      <button className="secondary" onClick={() => location.assign('/')}>
        Studio home
      </button>
    </div>
  )
}
async function read(kind: Kind, m: Module): Promise<Boot> {
  const query = new URLSearchParams(location.search)
  const id = new URLSearchParams(location.hash.slice(1)).get(kind)
  if (id) {
    if (!validID(id)) throw Error('This project link is incomplete.')
    return { session: await Session.open(id, kind), transfer: query.get('transfer') || undefined, joins: true }
  }
  const transfer = query.get('transfer') || undefined
  const d = transfer ? blank(kind) : m.demo()
  const folder = (transfer && Number(query.get('folder'))) || 0
  const session = new Session(d, undefined, 0, folder)
  if (!transfer && d.items.length) {
    if (kind === 'photo') session.select((d.items.find((i) => i.type === 'adjust') || d.items.at(-1))!.id)
    if (kind === 'video') session.select(d.items.find((i) => i.type === 'video')?.id || '')
  }
  return { session, transfer }
}
/** A Photo link that names no project opens the start screen. The demo waits behind "See an example". */
export function startsNew(kind: Kind, search = location.search, hash = location.hash) {
  const query = new URLSearchParams(search)
  if (query.has('new')) return true
  const named = new URLSearchParams(hash.slice(1)).has(kind) || query.has('transfer') || query.has('demo')
  return kind === 'photo' && !named
}
export default function Workspace({ kind, mod }: { kind: Kind; mod: Module }) {
  const [current, open] = useState<Boot>(),
    [failure, fail] = useState('')
  const [creating, form] = useState(() => startsNew(kind))
  useEffect(() => {
    let mounted = true
    if (!creating)
      read(kind, mod)
        .then((state) => (mounted ? open(state) : state.session.dispose()))
        .catch((e) => fail(errorText(e)))
    return () => {
      mounted = false
    }
  }, [kind, mod])
  useEffect(() => {
    // From a plain link, picking recent work or pasting a project's link only changes what follows the #.
    if (!creating) return
    const refresh = () => location.reload()
    window.addEventListener('hashchange', refresh)
    return () => window.removeEventListener('hashchange', refresh)
  }, [creating])
  useEffect(() => {
    if (!current) return
    const refresh = () => location.reload()
    window.addEventListener('hashchange', refresh)
    return () => {
      window.removeEventListener('hashchange', refresh)
      current.session.dispose()
    }
  }, [current])
  if (failure) return <Failure message={failure} />
  if (creating)
    return (
      <Suspense fallback={<Loader />}>
        <Start
          app={kind}
          create={async (doc, folder) => {
            const session = new Session(doc, new Files(nano()), 0, folder)
            try {
              await session.flush()
              open({ session })
              form(false)
            } catch (e) {
              session.dispose()
              throw e
            }
          }}
        />
      </Suspense>
    )
  if (!current) return <Loader />
  return <Nest key={current.session.id} boot={current} Component={mod.editor} />
}
// A smart object opens in the same editor. Closing it returns to the project around it.
function Nest({ boot, Component }: { boot: Boot; Component: ComponentType<WorkProps> }) {
  const [stack, set] = useState(() => [new Workbench(boot.session)])
  const w = stack.at(-1)!
  const latest = useRef(stack)
  latest.current = stack
  useEffect(() => () => latest.current.slice(1).forEach((b) => b.s.dispose()), [])
  const close = (from: Workbench) => {
    const at = latest.current.indexOf(from)
    if (at < 1) return
    latest.current
      .slice(at)
      .reverse()
      .forEach((b) => b.s.dispose())
    set(latest.current.slice(0, at))
  }
  w.open = (i) => {
    const s = new Contents(w.s, i),
      next = new Workbench(s, w)
    s.gone = () => close(next)
    s.select(i.smart!.items.at(-1)?.id || '')
    opened.add(boot)
    set([...stack, next])
  }
  return (
    <Editor
      key={stack.length}
      w={w}
      transfer={stack.length === 1 && !opened.has(boot) ? boot.transfer : undefined}
      joins={boot.joins}
      Component={Component}
      bar={
        w.outer && (
          <div className="s-inside">
            <Package size={15} />
            <span>
              Editing <b>{w.d.name}</b> inside {w.outer.d.name}. Changes show in every copy.
            </span>
            <button className="s-action" onClick={() => close(w)}>
              Done
            </button>
          </div>
        )
      }
    />
  )
}
// Projects whose shelf media has been placed, so returning to one doesn't place it again.
const opened = new WeakSet<Boot>()
// These act on a complete project, not on the contents of a smart object.
export const insideOnly = 'Choose Done to leave this smart object first.'
const DemoNotice = demo ? lazy(() => import('../demo/DemoNotice')) : undefined
const wholeProject = new Set<DialogName>(['artboards', 'versions', 'share', 'notes', 'send', 'rename'])
function Editor({
  w,
  transfer,
  joins,
  Component,
  bar,
}: {
  w: Workbench
  transfer?: string
  joins?: boolean
  Component: ComponentType<WorkProps>
  bar?: ReactNode
}) {
  const { s, outer } = w
  const leaveFirst = () => s.tell(insideOnly)
  const [dialog, setDialog] = useState<DialogName>('')
  const show = useCallback(
    (name: DialogName) => {
      if (outer && wholeProject.has(name)) leaveFirst()
      else setDialog(name)
    },
    [outer, s],
  )
  const state = useDoc(s)
  const { doc: d, undo, redo, busy, error, status, people, connection, revision } = state
  const { kind } = d
  // The contents of a smart object belong to the project around them.
  const whole = w.root.s
  const touring = useTour() === kind && !w.outer
  const input = useRef<HTMLInputElement>(null)
  const [drag, dragging] = useState(false)
  const dock = useDock(kind, () => show('layout'))
  useEffect(() => {
    if (!revision || status !== 'Saved' || s.dirty) return
    let live = true
    const timer = window.setTimeout(() => {
      const cover = w.tools?.cover
      if (!cover) return
      void visualCover(d, cover)
        .then((file) => {
          if (file && live && s.doc === d && s.revision === revision)
            return sendPreview(s.id, 'auto', file, revision)
        })
        .catch(() => {}) // Previews must never block a save.
    }, 380)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [w, d, status, revision, s])
  const live = useLiveLinks(w)
  const go = useCallback(
    (url: string) => {
      w.tools?.beforeLeave?.()
      void s.leave(url)
    },
    [w, s],
  )
  w.dialog = dialog
  w.show = show
  w.pick = (accept) => {
    const el = input.current
    if (el) {
      el.accept = accept || ''
      el.value = ''
      el.click()
    }
  }
  useEffect(
    () =>
      describeProject(() => ({
        Project: s.doc.name,
        'Project size': s.doc.items.length + ' items, ' + s.doc.width + ' × ' + s.doc.height,
        Saving: status,
      })),
    [s, status],
  )
  useEffect(() => {
    document.title = d.name + ' · Forma ' + names[kind]
  }, [d.name, kind])
  useEffect(() => {
    if (!transfer) {
      if (!w.outer) resumeTour(kind)
      return
    }
    const id = transfer
    void s.task('Opening media…', async () => {
      const data = await receive(id)
      for (const [n, ref] of Object.entries(data.links || {}))
        if (data.files[+n]) w.media.links.set(data.files[+n], ref)
      if (!w.tools) throw Error('Open the media shelf to finish the transfer.')
      if (joins) {
        // A reload must not add them again.
        const link = location.href
        history.replaceState(null, '', projectURL(kind, s.id))
        try {
          await w.tools.bring(data.files, undefined, data.seconds)
        } catch (e) {
          // It didn't arrive, so a reload may try again.
          history.replaceState(null, '', link)
          throw e
        }
        s.tell('Added “' + data.name + '” to ' + s.doc.name)
        await s.flush()
        return finishTransfer(id, data)
      }
      let next = { ...s.doc, name: data.name.slice(0, 200) || s.doc.name, bpm: data.bpm || s.doc.bpm }
      // RAW, Photoshop and vector files set the size when they are placed.
      const img =
        kind === 'photo' && data.files[0]
          ? await createImageBitmap(data.files[0]).catch(() => undefined)
          : undefined
      if (img) {
        next = { ...next, ...canvasFor(img.width, img.height) }
        img.close()
      }
      s.begin()
      try {
        s.update(next, 'Name project')
        await w.tools.bring(data.files, undefined, data.seconds)
        w.tools.transferred?.(data)
      } finally {
        s.end()
      }
      s.tell(data.notice || (data.ids.length ? 'Media added from the shelf' : 'Added ' + data.name))
      resumeTour(kind)
      await s.flush()
      if (s.doc.items.length) await finishTransfer(id, data)
      else {
        // A RAW photo is placed later, once it is developed. Until then a reload opens it again.
        const stop = s.subscribe(() => {
          if (!s.doc.items.length) return
          stop()
          void s.flush().then(() => finishTransfer(id, data), () => {})
        })
      }
    })
  }, [])
  useEffect(() => {
    if (dialog === 'share' || dialog === 'notes') void s.flush().catch(() => {})
    if (
      dialog === 'notes' ||
      dialog === 'export' ||
      dialog === 'send' ||
      dialog === 'links' ||
      dialog === 'replace' ||
      dialog === 'assistant'
    )
      w.tools?.beforeLeave?.()
  }, [dialog])
  function handle(files: File[]) {
    void w.bring(files)
  }
  useEffect(() => {
    function paste(e: ClipboardEvent) {
      if (dialog || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const files = [...(e.clipboardData?.files || [])]
      if (files.length) {
        e.preventDefault()
        handle(files)
      } else if (
        e.clipboardData &&
        !document.querySelector('dialog[open]') &&
        w.tools?.paste?.(e.clipboardData)
      )
        e.preventDefault()
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [dialog])
  const saveNow = () =>
    void s.task('Saving…', async () => {
      await s.flush()
      s.tell('Saved ' + (home.hosted ? 'to your library' : 'on this device'))
    })
  const download = () => void saveArchive(w)
  // Music's File menu follows the same groups in the same order.
  const all: Command[] = fileMenu({
    Project: [
      { name: 'Studio home', icon: House, run: () => go('/') },
      { name: 'New project', icon: Plus, run: () => go(route(kind, 'new')) },
      {
        name: 'Project folder…',
        icon: Folders,
        run: () => show('folder'),
        hint: 'Keep this with its song, pictures, video and boards',
      },
      { name: 'Open project…', icon: FolderOpen, run: () => w.pick('.forma,.zip,.json'), keys: '⌘ O' },
      {
        name: 'Import files…',
        icon: Upload,
        run: w.import,
        keys: '⌘ I',
        hint: 'Any kind. You can also drop files in',
      },
    ],
    Save: [
      { name: 'Save', icon: Save, run: saveNow, keys: '⌘ S' },
      {
        name: 'Download project',
        icon: FileDown,
        run: download,
        keys: '⇧ ⌘ S',
        hint: 'One .forma file with everything in it',
      },
      { name: 'Version history', icon: History, run: () => show('versions') },
      { name: 'Rename…', icon: FilePenLine, run: () => show('rename') },
      ...(kind !== 'board'
        ? [{ name: 'Project settings…', icon: Maximize2, run: () => show('resize'), hint: 'Size and format' }]
        : []),
    ],
    Share: [
      ...(demo ? [] : [{ name: 'Share…', icon: Users, run: () => show('share') }]),
      { name: 'Project notes', icon: MessageSquare, keys: '⌘ ⌥ M', run: () => show('notes') },
      { name: 'Send to workspace…', icon: ArrowRightLeft, run: () => show('send') },
      { name: 'Export…', icon: Download, run: () => show('export'), keys: '⌘ E' },
    ],
    Tools: [
      {
        name: 'Library',
        icon: LibraryBig,
        run: () => show('library'),
        hint: 'Sounds, pictures, fonts, colors and presets in one place',
      },
      { name: 'Media shelf', icon: HardDrive, run: () => show('shelf') },
      ...(kind === 'photo'
        ? [
            {
              name: 'Artboards',
              icon: Frame,
              run: () => show('artboards'),
              hint: 'Several designs in one project, exported together',
            },
            {
              name: 'Linked components',
              icon: Linked,
              run: () => show('components'),
              hint: 'Copies of a layer you can update together',
            },
          ]
        : kind === 'video'
          ? [
              {
                name: 'Remove silence',
                icon: AudioLines,
                run: () => show('silence'),
                hint: 'Find quiet parts and cut them out',
              },
            ]
          : []),
      { name: 'Ask Forma', icon: Sparkles, run: () => show('assistant'), keys: '⌘ J' },
      {
        name: 'Code',
        icon: FileCode2,
        run: () => show('code'),
        hint: 'Have AI make work as code that turns into real layers',
      },
      {
        name: 'Creative library',
        icon: Palette,
        run: () => show('creative'),
        hint: 'Editable graphics, type, layouts and motion',
      },
      {
        name: 'Moodboards',
        icon: Images,
        run: () => show('mood'),
        hint: 'Use the pictures, colors and fonts from your boards here',
      },
      {
        name: 'Style kits',
        icon: Palette,
        run: () => show('styles'),
        hint: 'Reuse color palettes and fonts across workspaces',
      },
      {
        name: 'Project links',
        icon: Link2,
        run: () => show('links'),
        keys: '⇧ ⌘ L',
        hint: 'Place a render of a song, photo, video or board',
      },
      {
        name: 'Replace media…',
        icon: ArrowRightLeft,
        run: () => w.replace(w.record?.source),
        disabled: !w.d.sources.length,
        hint: 'Keep position, masks, motion and timing',
      },
    ],
    'Settings and help': [
      {
        name: 'Panel layout',
        icon: PanelRight,
        run: dock.open,
        hint: 'Resize and dock the inspector or follow your home accent',
      },
      { name: 'Find a command', icon: Search, run: () => show('find'), keys: '⌘ K' },
      { name: 'Workspace guide', icon: BookOpen, run: () => show('help'), keys: '?' },
      { name: 'Appearance and size', icon: SunMoon, run: openLook, hint: 'Light or dark, larger or smaller' },
      ...(demo
        ? []
        : [{ name: 'Report a problem', icon: Bug, run: openReport, hint: 'Type it, say it or record the sound' }]),
    ],
  })
  // Inside a smart object, leave out what acts on a complete project.
  const file = outer
    ? all.filter(
        (c) =>
          !/^(New project|Open project|Share|Send to|Project notes|Version history|Rename|Artboards|Download)/.test(
            c.name,
          ),
      )
    : all
  const utility: Command[] = [
    ...dock.commands,
    { name: 'Undo ' + undo, icon: Undo2, disabled: !undo, run: s.undo, keys: '⌘ Z' },
    { name: 'Redo ' + redo, icon: Redo2, disabled: !redo, run: s.redo, keys: '⇧ ⌘ Z' },
  ]
  w.utilities = [...file, ...utility]
  const controls: Record<string, () => void> = {
    'mod+alt+m': () => show('notes'),
    'mod+shift+l': () => show('links'),
    'mod+j': () => show('assistant'),
    'mod+z': s.undo,
    'mod+shift+z': s.redo,
    'mod+y': s.redo,
    'mod+k': () => show('find'),
    'mod+s': saveNow,
    'mod+e': () => show('export'),
    'mod+i': w.import,
    'shift+?': () => show('help'),
    'mod+o': () => (outer ? leaveFirst() : w.pick('.forma,.zip,.json')),
    'mod+shift+s': () => (outer ? leaveFirst() : download()),
  }
  useHotkeys((k) => {
    if (controls[k]) {
      controls[k]()
      return true
    }
  }, !dialog && !busy)
  const dismiss = () => {
    if (!busy) show('')
  }
  const title = (
    {
      layout: 'Panel layout',
      folder: 'Project folder',
      elsewhere: 'Open in another workspace',
      artboards: 'Artboards',
      components: 'Linked components',
      silence: 'Remove silence',
      creative: 'Creative library',
      mood: 'Moodboards',
      code: 'Code',
      library: 'Library',
      styles: 'Style kits',
      cutout: 'Cut out subject',
      warp: 'Warp & liquify',
      replace: 'Replace media',
      links: 'Project links',
      export: 'Save or share',
      share: 'Share project',
      send: 'Send to a workspace',
      shelf: 'Media shelf',
      versions: 'Version history',
      rename: 'Rename project',
      resize: 'Project settings',
      notes: 'Project notes',
      help: 'Workspace guide',
      assistant: 'Ask Forma',
    } as Record<string, string>
  )[dialog]
  const accent = accents[kind]
  const saveTarget = home.hosted ? 'Your library' : 'This device'
  return (
    <div
      className={cx('suite', 'suite-' + kind, drag && 's-drag', dock.layout.left && 'dock-left')}
      style={
        {
          '--accent': dock.layout.studio ? 'var(--lime)' : themed(accent),
          '--panel-width': dock.width + 'px',
        } as CSSProperties
      }
      onKeyDownCapture={(e) => {
        // Validate before the field handles the key. An invalid draft must
        // stay editable, not be cleared or reported as saved.
        const field = saveField(e.nativeEvent)
        if (!field) return
        if (e.repeat || busy || dialog || document.querySelector('dialog[open]')) e.preventDefault()
        else if (field.getAttribute('aria-invalid') === 'true' || (field.required && !field.value.trim())) {
          e.preventDefault()
          s.tell('Finish the value in this field before saving.')
        }
      }}
      onKeyDown={(e) => {
        // Flush only after numeric and inline-name fields commit, without
        // blurring them: Delete must still edit text, not remove a layer.
        if (!saveField(e.nativeEvent)) return
        e.preventDefault()
        saveNow()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragging(false)
      }}
      onDropCapture={() => dragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        handle([...e.dataTransfer.files])
      }}
    >
      <div className="s-bar" role="banner">
        <Switcher
          app={kind}
          navigate={go}
          project={whole.id}
          manage={() => show('folder')}
        />
        <i />
        <Popup label="File menu" commands={file}>
          <span className="s-optional">File</span>
          <ChevronDown className="s-optional" size={13} />
          <Ellipsis size={17} className="s-small" />
        </Popup>
        <div className="s-history">
          <IconButton icon={Undo2} label={'Undo' + (undo ? ' ' + undo : '')} disabled={!undo} run={s.undo} />
          <IconButton icon={Redo2} label={'Redo' + (redo ? ' ' + redo : '')} disabled={!redo} run={s.redo} />
        </div>
        <button className="s-title" title={'Rename ' + d.name} onClick={() => show('rename')}>
          <span>{d.name}</span>
          <small title={saveTarget}>
            {!home.hosted ? (
              <HardDrive size={12} />
            ) : connection === 'offline' ? (
              <WifiOff size={12} />
            ) : (
              <Cloud size={12} />
            )}
            {status === 'Unsaved' ? 'New project' : status}
          </small>
        </button>
        <div className="s-bar-actions">
          <IconButton cls="s-ask" icon={Sparkles} label="Ask Forma" run={() => show('assistant')} />
          <IconButton
            cls="s-optional"
            icon={Find}
            label="Find a command (Ctrl / ⌘ K)"
            run={() => show('find')}
          />
          <IconButton cls="s-optional" icon={LibraryBig} label="Library" run={() => show('library')} />
          <IconButton cls="s-optional" icon={HardDrive} label="Media shelf" run={() => show('shelf')} />
          <IconButton cls="s-optional" icon={Link2} label="Project links" run={() => show('links')} />
          <IconButton cls="s-optional" icon={History} label="Version history" run={() => show('versions')} />
          <IconButton cls="s-optional" icon={MessageSquare} label="Project notes" run={() => show('notes')} />
          {!demo && (
            <>
              <IconButton cls="s-optional" icon={Bug} label="Report a problem" run={openReport} />
              {(home.hosted || !!people.length) && (
                <IconButton icon={Users} label="Share project" run={() => show('share')}>
                  {people.length ? <span>{people.length + 1} live</span> : <span className="s-label">Share</span>}
                </IconButton>
              )}
            </>
          )}
          <button className="s-action" onClick={() => show('export')}>
            Save or share
          </button>
        </div>
      </div>
      {error && (
        <div className="s-warning" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
          <button onClick={saveNow}>Retry</button>
          <button onClick={() => saveArchive(w)}>Download</button>
        </div>
      )}
      {bar}
      <SpaceNotice />
      {DemoNotice && !outer && (
        <Suspense fallback={null}>
          <DemoNotice name={d.name} download={download} />
        </Suspense>
      )}
      <MoodColors />
      {touring && (
        <Suspense fallback={null}>
          <VisualTour w={w} />
        </Suspense>
      )}
      <MissingFonts w={w} />
      {live.updating && (
        <div className="s-following" role="status">
          <LoaderCircle size={14} /> Updating “{live.updating}”…
        </div>
      )}
      <DockContext.Provider value={dock}>
        <main className="s-work">
          <h1 className="only-heard">{d.name + ', ' + names[kind]}</h1>
          <Component w={w} />
        </main>
      </DockContext.Provider>
      <input
        hidden
        ref={input}
        multiple
        type="file"
        onChange={(e) => {
          handle([...(e.target.files || [])])
          e.target.value = ''
        }}
      />
      {state.message && (
        <div className="s-toast" role="status">
          {state.message}
        </div>
      )}
      {w.applied?.doc === d && !dialog && (
        <Applied
          steps={w.applied.steps}
          undo={() => {
            w.applied = undefined
            s.undo()
          }}
          more={() => show('assistant')}
          close={() => {
            w.applied = undefined
            s.tell('')
          }}
        />
      )}
      {busy && (
        <div className="s-busy" role="status">
          <span>
            <LoaderCircle size={19} />
            {busy}
            {w.abort && (
              <button className="s-chip" onClick={() => w.abort?.abort()}>
                Cancel
              </button>
            )}
          </span>
        </div>
      )}
      {dialog === 'find' && (
        <SearchCommands
          close={dismiss}
          commands={[
            ...file,
            ...utility.map((c) => ({ ...c, group: 'Workspace' })),
            ...(w.tools?.commands || []),
          ]}
        />
      )}
      {title && (
        <Modal
          title={title}
          subtitle={'FORMA  /  ' + names[kind].toUpperCase()}
          close={dismiss}
          cls={dialog === 'notes' ? 'rv-modal' : dialog === 'code' ? 'code-modal' : ''}
          width={
            dialog === 'notes'
              ? 1040
              : dialog === 'code'
                ? 1240
              : dialog === 'cutout' || dialog === 'warp'
                ? 950
                : dialog === 'links' || dialog === 'library' || dialog === 'mood' || dialog === 'creative' || dialog === 'replace'
                  ? 720
                  : dialog === 'assistant'
                    ? 590
                    : dialog === 'shelf'
                      ? 690
                      : dialog === 'help'
                        ? 580
                        : dialog === 'export'
                          ? 490
                          : 465
          }
        >
          {dialog === 'assistant' && (
            <Suspense fallback={<Help>Opening the assistant…</Help>}>
              <Ask w={w} />
            </Suspense>
          )}
          {dialog === 'code' && (
            <Suspense fallback={<Help>Opening the code…</Help>}>
              <SuiteCode w={w} />
            </Suspense>
          )}
          {dialog === 'elsewhere' && (
            <Suspense fallback={<Help>Opening…</Help>}>
              <Elsewhere
                app={kind}
                files={w.away}
                close={dismiss}
                leave={async (url) => {
                  w.tools?.beforeLeave?.()
                  await s.leave(url)
                }}
              />
            </Suspense>
          )}
          {dialog === 'folder' && (
            <Suspense fallback={<Help>Opening your folders…</Help>}>
              <FolderPanel
                project={whole.id}
                name={whole.doc.name}
                prepare={() => whole.flush()}
                navigate={go}
              />
            </Suspense>
          )}
          {dialog === 'components' && (
            <Suspense fallback={<Help>Opening linked components…</Help>}>
              <Components w={w} />
            </Suspense>
          )}
          {dialog === 'artboards' && (
            <Suspense fallback={<Help>Opening artboards…</Help>}>
              <Artboards w={w} />
            </Suspense>
          )}
          {dialog === 'silence' && (
            <Suspense fallback={<Help>Opening audio…</Help>}>
              <Silence w={w} />
            </Suspense>
          )}
          {dialog === 'creative' && (
            <Suspense fallback={<Help>Opening library…</Help>}>
              <Creative w={w} />
            </Suspense>
          )}
          {dialog === 'mood' && (
            <Suspense fallback={<Help>Opening your boards…</Help>}>
              <SuiteMood w={w} />
            </Suspense>
          )}
          {dialog === 'library' && (
            <Suspense fallback={<Help>Opening your library…</Help>}>
              <SuiteLibrary w={w} />
            </Suspense>
          )}
          {dialog === 'styles' && (
            <Suspense fallback={<Help>Opening styles…</Help>}>
              <StylePanel w={w} />
            </Suspense>
          )}
          {dialog === 'links' && (
            <Suspense fallback={<Help>Opening projects…</Help>}>
              <LinksPanel w={w} />
            </Suspense>
          )}
          {dialog === 'cutout' && (
            <Suspense fallback={<Help>Preparing mask…</Help>}>
              <CutoutPanel w={w} />
            </Suspense>
          )}
          {dialog === 'warp' && (
            <Suspense fallback={<Help>Opening Warp…</Help>}>
              <WarpPanel w={w} />
            </Suspense>
          )}
          {dialog === 'replace' && (
            <Suspense fallback={<Help>Opening media…</Help>}>
              <ReplacePanel w={w} />
            </Suspense>
          )}
          {dialog === 'rename' && <Rename w={w} />}
          {dialog === 'share' && <Share w={w} />}
          {dialog === 'notes' && (
            <Suspense fallback={<Help>Opening notes…</Help>}>
              {revision > 0 ? <Review w={w} /> : <Help>{error || 'Saving project…'}</Help>}
            </Suspense>
          )}
          {dialog === 'shelf' && (
            <Shelf
              app={kind}
              builtins={(query) => (
                <Suspense fallback={<Help>Opening catalog…</Help>}>
                  <Creative w={w} shelfQuery={query} />
                </Suspense>
              )}
              bring={async (file) => {
                await w.bring([file])
              }}
              beforeSwitch={async () => {
                w.tools?.beforeLeave?.()
                if (s.dirty) await s.flush()
              }}
              close={dismiss}
            />
          )}
          {dialog === 'resize' && (w.tools?.resize?.() || <Resize w={w} />)}
          {dialog === 'layout' && <DockSettings dock={dock} />}
          {dialog === 'versions' && <Versions w={w} />}
          {dialog === 'export' && (
            <SaveWays
              share={() => show('share')}
              send={w.tools?.send && (() => show('send'))}
              keep={() => void saveArchive(w)}
            />
          )}
          {dialog === 'export' && w.tools?.export()}
          {dialog === 'send' && w.tools?.send?.()}
          {dialog === 'help' && <Guide w={w} />}
          {state.message && <Help>{state.message}</Help>}
          {busy && (
            <div className="s-busy">
              <span>
                <LoaderCircle size={18} />
                {busy}
                {w.abort && (
                  <button className="s-chip" onClick={() => w.abort?.abort()}>
                    Cancel
                  </button>
                )}
              </span>
            </div>
          )}
        </Modal>
      )}
      {w.tools?.extra?.()}
    </div>
  )
}
/** Put what someone picks from a board to work in this project. */
function SuiteMood({ w }: WorkProps) {
  return (
    <MoodPanel
      app={w.d.kind}
      current={w.s.id}
      bring={async (file) => {
        w.close()
        await w.bring([file])
      }}
      color={colorSelection(w, 'Color from moodboard')}
      font={fontSelection(w, 'Font from moodboard')}
    />
  )
}
function Guide({ w }: WorkProps) {
  const kind = w.d.kind
  return (
    <>
      <Help>
        {kind === 'photo'
          ? 'Drop images onto the canvas. Use the Layers list to unlock, reorder or select artwork. Double-click type to edit. Add an adjustment above a layer to grade everything below it.'
          : kind === 'video'
            ? 'Drop footage, artwork or music into the bin. Drag clips to the timeline. Move the playhead, split a clip, and drag either edge to trim. Use keyframes for animation.'
            : 'Drag images onto the board, collect colors and group references. Frame a set of cards and send your frames to Video as a storyboard.'}
      </Help>
      <Help>
        Use the wheel or pinch to zoom. Drag with the hand tool to pan. Hold Alt while dragging to bypass
        snapping. On smaller screens, open the right panel for details.
      </Help>
      <div className="s-shortcuts">
        {[
          { name: 'Find any command', keys: '⌘ K' },
          { name: 'Undo', keys: '⌘ Z' },
          { name: 'Redo', keys: '⇧ ⌘ Z' },
          { name: 'Save', keys: '⌘ S' },
          { name: 'Download project', keys: '⇧ ⌘ S' },
          { name: 'Open project', keys: '⌘ O' },
          { name: 'Import files', keys: '⌘ I' },
          { name: 'Export', keys: '⌘ E' },
          ...(w.tools?.commands || []),
        ]
          .filter((c) => c.keys)
          .map((c) => (
            <div key={c.name}>
              {c.name}
              <kbd>{showKeys(c.keys!)}</kbd>
            </div>
          ))}
      </div>
      <div className="s-strip">
        <button
          className="s-action"
          onClick={() => {
            w.close()
            startTour(kind)
          }}
        >
          <Compass size={15} /> Show me around
        </button>
        <button className="s-secondary" onClick={() => w.show('find')}>
          <Search size={15} /> Search commands
        </button>
      </div>
    </>
  )
}
