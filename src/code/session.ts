// One conversation about a project's code: what is in the editor, what running
// it would change, and what Claude is doing. It goes on while its panel is closed.
import type { Workspace } from '../suite/model'
import { apply, codeOf, CodeError, CodeProblems, isDoc, type Files, type Knob, type Result, type Work } from '.'
import type { Knobs } from './run'
import { errorText } from '../suite/model'

export type Draft = { result: Result; source: string; base: Work; at: string }
export interface Host {
  /** The project as it is now. */
  current(): Work
  editable(): boolean
  files: Files
  /** Make files that code drew available to previews. */
  add(result: Result): void
  /** Put the result into the project, as one step to undo. */
  commit(result: Result, label: string): boolean
  tell(message: string): void
}
/** The whole project, a saved script, or a new one. */
export type Place = 'project' | 'new' | (string & {})
export type Trouble = { message: string; line?: number; column?: number }

export const starter: Record<Workspace, string> = {
  studio: `song({ bpm: 96, key: 'A minor' })
chords(1, 'Am9 | Fmaj7 | C | G')

const energy = knob('Energy', 0.6)

track('Keys', { sound: 'Studio Grand Piano' }, [
  clip('Chords', { start: bar(1), times: 2 },
    ['Am9', 'Fmaj7', 'C', 'G'].map((name, i) => strum(chord(name, { near: 'C4' }), i * 4, 4))),
])
track('Drums', { kit: 'Studio 808' }, [
  clip('Beat', { start: bar(1), times: 8 },
    drums({ kick: 'x..x..x.', snare: '....X...', hat: energy > 0.5 ? 'xoxoxoxo' : 'x.x.x.x.' }, { step: 0.5 })),
])
`,
  photo: `const night = colorKnob('Sky', '#1b2a5c')

rect('Sky', { left: 0, top: 0, w: width, h: height, fill: linear([night, '#f29b7a'], 90) })
for (const i of range(5)) {
  const y = height * (0.5 + i * 0.1)
  const line = range(0, 13).map((x) => (x * width) / 12 + ' ' + (y + noise(x * 0.6, i) * 120))
  path('Hill ' + (i + 1), 'M0 ' + height + 'L' + line.join('L') + 'L' + width + ' ' + height + 'Z',
    { fill: mixColor(night, '#050914', i / 5) })
}
`,
  video: `canvas({ size: '1920x1080', background: '#101216' })
const accent = colorKnob('Accent', '#ffb347')

ellipse('Sun', { x: width / 2, y: 540, w: 520, h: 520, fill: accent, start: 0, duration: 5,
  keys: animate({ 0: { scale: 0.6, opacity: 0 }, 1.2: { scale: 1, opacity: 1, ease: 'out' } }) })
text('Title', 'Hello', { x: width / 2, y: 540, w: 1500, h: 260, size: 190, align: 'center', color: '#101216',
  start: 0.8, duration: 4.2, fadeIn: 0.5, fadeOut: 0.5 })
`,
  board: `const plan = note('Plan', 'What should we make?', { color: '#ffd166' })
const steps = tasks('To do', ['Collect ideas', 'Pick one', 'Make it'])
connect(plan, steps)
palette('Colors', ['#ffd166', '#ef476f', '#118ab2', '#073b4c'])
`,
}
export class CodeSession {
  place: Place = 'project'
  source = ''
  name = ''
  knobs: Knobs = {}
  /** Sliders of the last run. */
  controls: Knob[] = []
  draft?: Draft
  trouble: Trouble[] = []
  running = false
  /** The project whose code is in the editor, for “Whole project”. */
  private from: Work
  private printed = ''
  private turn = 0
  private subscribers = new Set<() => void>()
  version = 0
  constructor(public host: Host) {
    this.from = host.current()
    const p = this.from
    const empty = isDoc(p) ? !p.items.length : p.tracks.every((t) => !t.clips.length)
    this.open(p.scripts?.length && empty ? p.scripts[0].id : empty ? 'new' : 'project')
  }
  get kind(): Workspace {
    const p = this.host.current()
    return isDoc(p) ? p.kind : 'studio'
  }
  subscribe = (fn: () => void) => {
    this.subscribers.add(fn)
    return () => void this.subscribers.delete(fn)
  }
  snapshot = () => this.version
  changed() {
    this.version++
    this.subscribers.forEach((fn) => fn())
  }
  /** Has the code been changed since it was opened? */
  get touched() {
    return this.source !== this.printed
  }
  /** Somebody changed the project after its code was printed here. */
  get behind() {
    return this.place === 'project' && this.from !== this.host.current()
  }
  open(place: Place) {
    this.turn++
    const p = this.host.current()
    const script = p.scripts?.find((s) => s.id === place)
    this.place = script || place === 'new' ? place : 'project'
    this.from = p
    this.source = script ? script.source : place === 'new' ? starter[this.kind] : codeOf(p).code
    this.printed = this.source
    this.name = script?.name || (place === 'new' ? 'Script ' + ((p.scripts?.length || 0) + 1) : '')
    this.knobs = { ...script?.knobs }
    this.controls = []
    this.draft = undefined
    this.trouble = []
    this.running = false
    this.changed()
  }
  write(source: string) {
    if (source === this.source) return
    this.source = source
    this.trouble = []
    this.changed()
  }
  private request(source: string) {
    return this.place === 'project'
      ? { source, before: codeOf(this.from).code, from: this.from }
      : {
          source,
          knobs: this.knobs,
          script: { id: this.place === 'new' ? undefined : this.place, name: this.name.trim() || 'Script' },
        }
  }
  /** Run the code against the project as it is now, and keep the result as a draft. */
  async run(): Promise<Draft | undefined> {
    const turn = ++this.turn
    const source = this.source,
      base = this.host.current()
    this.running = true
    this.trouble = []
    this.changed()
    try {
      const result = await apply(base, this.request(source), this.host.files)
      if (turn !== this.turn) return
      this.host.add(result)
      this.controls = this.place === 'project' ? [] : result.knobs
      this.draft = { result, source, base, at: JSON.stringify(this.knobs) }
      return this.draft
    } catch (e) {
      if (turn !== this.turn) return
      this.draft = undefined
      this.trouble =
        e instanceof CodeProblems
          ? e.problems.slice(0, 30).map((p) => ({ message: p.where[0].toUpperCase() + p.where.slice(1) + ' ' + p.message }))
          : e instanceof CodeError
            ? [{ message: e.message, line: e.line, column: e.column }]
            : [{ message: errorText(e) }]
    } finally {
      if (turn === this.turn) {
        this.running = false
        this.changed()
      }
    }
  }
  turnKnob(name: string, value: string | number | boolean) {
    this.knobs = { ...this.knobs, [name]: value }
    this.controls = this.controls.map((k) => (k.name === name ? ({ ...k, value } as Knob) : k))
    this.changed()
  }
  /** Put the draft into the project. Runs again first if anything moved on since. */
  async keep(): Promise<boolean> {
    if (!this.host.editable()) return false
    let draft = this.draft
    if (!draft || draft.source !== this.source || draft.base !== this.host.current() || draft.at !== JSON.stringify(this.knobs)) draft = await this.run()
    if (!draft || draft.base !== this.host.current()) return false
    const { result } = draft
    if (!this.host.commit(result, this.place === 'project' ? 'Edit as code' : 'Run ' + (this.name || 'script'))) return false
    const place = result.script?.id ?? 'project'
    const controls = this.controls,
      knobs = this.knobs
    this.open(place)
    if (place !== 'project') {
      this.controls = controls
      this.knobs = knobs
      this.changed()
    }
    return true
  }
  /** Forget a script. What it made stays. */
  remove(id: string) {
    const p = this.host.current()
    const scripts = p.scripts?.filter((s) => s.id !== id)
    const project = { ...p, scripts: scripts?.length ? scripts : undefined } as Work
    if (!scripts?.length) delete (project as { scripts?: unknown }).scripts
    if (this.host.commit({ project, files: [], knobs: [], logs: [], changes: [], clashes: [] }, 'Remove script')) this.open('project')
  }
}
