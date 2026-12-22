import { type ReactNode, useLayoutEffect } from 'react'
import { type Session } from './session'
import { Resources } from './media'
import { fontMessage, installFonts } from './fonts'
import { Painter } from './render'
import { LiveLinks } from './live'
import { warmGrade } from './grade'
import { type Item, type Doc, type Point, nano, mediaOf } from './model'
import {
  alignItems,
  copyItems,
  move,
  replaceItems,
  reorder,
  withFrameContents,
  bounds,
  enclose,
} from './geometry'
import type { Command } from './widgets'
import { importProject, planFiles, prepareFile, sortFiles } from '../openFiles'
import type { Sorted } from '../fileKinds'

export type DialogName =
  | 'layout'
  | 'elsewhere'
  | 'folder'
  | 'artboards'
  | 'components'
  | 'silence'
  | 'creative'
  | 'styles'
  | 'mood'
  | 'library'
  | 'cutout'
  | 'warp'
  | 'replace'
  | 'links'
  | 'file'
  | 'new'
  | 'resize'
  | 'export'
  | 'versions'
  | 'share'
  | 'notes'
  | 'shelf'
  | 'help'
  | 'find'
  | 'assistant'
  | 'rename'
  | 'about'
  | 'send'
  | 'open'
  | ''
export type Toolset = {
  commands: Command[]
  time?: () => number
  cover?: () => Promise<HTMLCanvasElement | undefined>
  afterPlan?: (change: import('./assist/actions').Change) => void
  center?: () => Point
  locate?: (peer: Pick<import('./Presence').Peer, 'time' | 'point'>) => void
  transferred?: (data: import('./storage').Transfer) => void
  bring: (files: File[], at?: Point, seconds?: number) => Promise<void>
  /** Take pasted content that isn't a file. True when it was used. */
  paste?: (data: DataTransfer) => boolean
  copied?: (items: Item[]) => void
  /** Fonts that were just dropped here, for a workspace that shows them. */
  fonts?: (families: string[], at?: Point) => void
  accept: string
  export: () => ReactNode
  send?: () => ReactNode
  resize?: () => ReactNode
  /** Start painting with a brush, in a workspace that has them. */
  brush?: (b: import('../photo/brushes').Brush) => void
  extra?: () => ReactNode
  beforeLeave?: () => void
  /** True while something is playing that a new render would interrupt. */
  playing?: () => boolean
}
export class Workbench {
  replacement = ''
  replace = (id = '') => {
    this.replacement = id
    this.show('replace')
  }
  assistantModel = ''
  /** The last request that was applied, so the helper can do more or less of it. */
  asked?: import('./assist/again').Asked
  /** What the helper just changed. Shown until the project changes again. */
  applied?: { doc: Doc; steps: string[] }
  /** Commands every workspace shares, for the helper to offer. */
  utilities: Command[] = []
  readonly media: Resources
  readonly paint: Painter
  dialog: DialogName = ''
  show: (name: DialogName) => void = () => {}
  pick: (accept?: string) => void = () => {}
  abort?: AbortController
  tools?: Toolset
  clipboard: Item[] = []
  /** Effects copied from one layer to put on others. */
  effects?: Item['effects']
  /** Edit what is inside a smart object. Set by the workspace that shows it. */
  open?: (i: Item) => void
  /** Keeps linked projects up to date. One for the whole project. */
  readonly live = new LiveLinks(this)
  constructor(
    readonly s: Session,
    /** The project around it, while editing the contents of a smart object. */
    readonly outer?: Workbench,
  ) {
    this.media = outer?.media ?? new Resources(s.files)
    this.paint = outer?.paint ?? new Painter(this.media)
    if (outer) return
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => warmGrade())
    else setTimeout(warmGrade, 500)
  }
  /** The complete project, also from inside a smart object. */
  get root(): Workbench {
    return this.outer?.root ?? this
  }
  get d() {
    return this.s.doc
  }
  get record() {
    return this.s.selected
  }
  get selected() {
    return this.d.items.filter((i) => this.s.ids.includes(i.id))
  }
  get movable() {
    return this.selected.filter((i) => !i.locked && !this.d.lanes.some((l) => l.id === i.lane && l.locked))
  }
  get enabled() {
    return !!this.movable.length
  }
  close = () => this.show('')
  import = () => this.pick(this.tools?.accept)
  /** Files that belong in another workspace, waiting for a choice. */
  away: Sorted[] = []
  // Every drop, paste and picker comes through here, whatever the file is.
  bring = async (files: File[], at?: Point, seconds?: number, place = this.tools?.bring) => {
    if (!place || !files.length) return
    const { kind } = this.d
    const plan = await this.s.task('Reading files…', async () => {
      const plan = planFiles(kind, await sortFiles(files, this.s.setBusy))
      const ready: File[] = []
      for (const s of plan.use) ready.push(await prepareFile(kind, s))
      if (ready.length) await place(ready, at, seconds)
      return plan
    })
    if (!plan) return
    if (plan.project) {
      const url = await this.s.task('Opening project…', () => importProject(plan.project!, this.s.setBusy))
      if (url) await this.s.leave(url)
      return
    }
    const notes = [...plan.problems]
    if (plan.fonts.length) {
      const result = await this.s.task('Adding fonts…', () => installFonts(plan.fonts.map((s) => s.file)))
      if (result) {
        notes.unshift(fontMessage(result))
        if (result.families.length) this.tools?.fonts?.(result.families, at)
      }
    }
    if (notes.length) this.s.tell(notes.join(' '))
    if (plan.away.length) {
      this.away = plan.away
      this.show('elsewhere')
    }
  }
  /** Save fonts on this device. Resolves with the families that can now be used. */
  addFonts = async (files: File[]) => {
    const result = await this.s.task('Adding fonts…', () => installFonts(files))
    if (result) this.s.tell(fontMessage(result))
    return result?.families ?? []
  }
  add = (items: Item[], label = 'Add layer', patch: Partial<Doc> = {}) => {
    if (!items.length) return
    this.s.edit({ ...this.d, ...patch, items: [...this.d.items, ...items] }, label)
    this.s.select(items.map((i) => i.id))
  }
  patch = (patch: Partial<Item>, label = 'Edit selection', key = '') => {
    const ids = new Set(this.movable.map((i) => i.id))
    if (!ids.size) return
    this.s.update(
      { items: this.d.items.map((i) => (ids.has(i.id) ? { ...i, ...patch } : i)) },
      label,
      key ? key + '-' + this.s.ids.join(',') : '',
    )
  }
  nudge = (x: number, y: number) => {
    if (!this.enabled) return
    this.s.edit(
      replaceItems(
        this.d,
        withFrameContents(this.d.items, this.movable).map((i) => move(i, x, y)),
      ),
      'Nudge',
      'move-' + this.s.ids.join(','),
    )
  }
  align = (how: string) => {
    const items = this.movable
    if (!items.length) return
    const target = items.length > 1 ? undefined : { x: 0, y: 0, w: this.d.width, h: this.d.height }
    this.s.edit(replaceItems(this.d, alignItems(items, how, target)), 'Align')
  }
  order = (how: 'front' | 'back' | 'up' | 'down') =>
    this.s.update(
      {
        items: reorder(
          this.d.items,
          this.movable.map((i) => i.id),
          how,
        ),
      },
      'Arrange layers',
    )
  group = (release = false) => {
    const ids = new Set(this.movable.map((i) => i.id))
    const groups = new Set(this.movable.flatMap((i) => (i.group ? [i.group] : [])))
    if (!ids.size || (!release && ids.size < 2)) return
    if (release) {
      this.s.update(
        {
          items: this.d.items.map((i) =>
            i.group && groups.has(i.group) ? { ...i, group: undefined, groupName: undefined } : i,
          ),
        },
        'Ungroup',
      )
      return
    }
    const id = nano(),
      groupName = 'Group ' + (new Set(this.d.items.flatMap((i) => (i.group ? [i.group] : []))).size + 1)
    this.patch({ group: id, groupName }, 'Group')
  }
  copy = () => {
    this.clipboard = withFrameContents(this.d.items, this.selected, true)
    if (this.clipboard.length) this.tools?.copied?.(this.clipboard)
    if (this.clipboard.length) this.s.tell('Copied ' + this.clipboard.length + ' to the project clipboard')
  }
  paste = (dx = 28, dy = 28) => {
    const items = copyItems(this.clipboard, dx, dy).filter(
      (i) =>
        mediaOf(i).every((id) => this.d.sources.some((s) => s.id === id)),
    )
    if (!items.length) {
      this.s.tell('Copy an item in this project first.')
      return
    }
    this.add(items, 'Paste')
    this.clipboard = items
  }
  duplicate = () => {
    const frames = this.selected.filter((i) => i.type === 'frame')
    if (!frames.length) {
      this.add(copyItems(this.selected), 'Duplicate')
      return
    }
    const original = withFrameContents(this.d.items, this.selected, true)
    const box = enclose(original.map(bounds)),
      all = enclose(this.d.items.filter((i) => !i.from).map(bounds))
    let order = Math.max(0, ...this.d.items.map((i) => i.order || 0))
    const items = copyItems(original, all.x + all.w + 64 - box.x, 0)
    for (const f of items.filter((i) => i.type === 'frame').sort((a, b) => (a.order || 0) - (b.order || 0)))
      f.order = ++order
    this.add(items, 'Duplicate shot')
    this.s.select(items.filter((i) => i.type === 'frame').map((i) => i.id))
  }
  remove = () => {
    const ids = new Set(this.movable.map((i) => i.id))
    if (!ids.size) return
    this.s.update(
      {
        items: this.d.items.filter(
          (i) => !(ids.has(i.id) || (i.from && ids.has(i.from)) || (i.to && ids.has(i.to))),
        ),
      },
      'Delete',
    )
    this.s.select([])
  }
  all = () => this.s.select(this.d.items.filter((i) => !i.locked && !i.hidden).map((i) => i.id))
  escape = () => this.s.select([])
}
export type WorkProps = { w: Workbench }
export function useTools(w: Workbench, tools: Toolset) {
  useLayoutEffect(() => {
    w.tools = tools
  })
}
export function editKey(w: Workbench, k: string, e: KeyboardEvent) {
  switch (k) {
    case 'mod+a':
      w.all()
      break
    case 'mod+c':
      w.copy()
      break
    case 'mod+x':
      w.copy()
      w.remove()
      break
    case 'mod+v':
      if (!w.clipboard.length) return false
      w.paste()
      break
    case 'mod+d':
      w.duplicate()
      break
    case 'mod+g':
      w.group()
      break
    case 'mod+shift+g':
      w.group(true)
      break
    case 'backspace':
    case 'delete':
      w.remove()
      break
    case 'escape':
      w.escape()
      break
    case '[':
      w.order('down')
      break
    case ']':
      w.order('up')
      break
    default:
      if (e.key.startsWith('Arrow') && w.enabled) {
        const step = e.shiftKey ? 10 : 1
        w.nudge(
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
        )
      } else return false
  }
  return true
}
export function editCommands(w: Workbench): Command[] {
  return [
    { name: 'Select all', keys: '⌘ A', run: w.all },
    { name: 'Deselect', keys: 'Esc', run: w.escape },
    { name: 'Duplicate', keys: '⌘ D', run: w.duplicate, disabled: !w.record },
    { name: 'Copy', keys: '⌘ C', run: w.copy, disabled: !w.record },
    { name: 'Paste', keys: '⌘ V', run: () => w.paste() },
    { name: 'Group selection', keys: '⌘ G', run: () => w.group(), disabled: w.movable.length < 2 },
    { name: 'Ungroup', keys: '⇧ ⌘ G', run: () => w.group(true), disabled: !w.record?.group },
    { name: 'Bring to front', run: () => w.order('front'), disabled: !w.enabled },
    { name: 'Send to back', run: () => w.order('back'), disabled: !w.enabled },
    { name: 'Delete selection', keys: '⌫', run: w.remove, disabled: !w.enabled },
  ].map((c) => ({ ...c, group: 'Edit' }))
}
