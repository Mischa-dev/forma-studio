import { type Item, type Smart } from './model'
import { Session } from './session'
import { contentsOf, setContents } from '../photo/smart'

const find = (items: Item[], id: string): Item | undefined => {
  for (const i of items) {
    if (i.smart?.id === id) return i
    const inner = i.smart && find(i.smart.items, id)
    if (inner) return inner
  }
}
/**
 * Editing what is inside a smart object, as if it were a project of its own.
 * Every change goes straight into the project that holds it, which saves it.
 */
export class Contents extends Session {
  private smart: Smart
  private stop: () => void
  /** Runs when the smart object is no longer there, for example removed by someone else. */
  gone?: () => void
  constructor(
    readonly parent: Session,
    i: Item,
  ) {
    super(contentsOf(parent.doc, i), parent.files)
    this.smart = i.smart!
    this.stop = parent.subscribe(this.follow)
    this.follow()
  }
  private follow = () => {
    const { status, error } = this.parent.snapshot()
    const now = find(this.parent.doc.items, this.smart.id)
    if (!now) {
      this.gone?.()
      return
    }
    if (now.smart !== this.smart) {
      // Someone else changed the same contents.
      const same = JSON.stringify(now.smart) === JSON.stringify(this.smart)
      this.smart = now.smart!
      if (!same) this.adopt(contentsOf(this.parent.doc, now))
    }
    this.report(status, error)
  }
  protected override schedule() {
    if (this.pendingEdit || !this.dirty) return
    const { width, height, background, items, sources } = this.doc
    const next: Smart = {
      id: this.smart.id,
      width,
      height,
      items,
      ...(background === 'transparent' ? {} : { background }),
    }
    this.smart = next
    this.settle()
    this.parent.edit(
      (d) => {
        const have = new Set(d.sources.map((s) => s.id)),
          added = sources.filter((s) => !have.has(s.id))
        return {
          ...d,
          items: setContents(d.items, next.id, next),
          ...(added.length ? { sources: [...d.sources, ...added] } : {}),
        }
      },
      'Edit smart object',
      'contents-' + next.id,
    )
  }
  override flush = () => this.parent.flush()
  override async restore() {
    throw Error('Close this smart object first.')
  }
  override leave(url: string) {
    return this.parent.leave(url)
  }
  override dispose() {
    this.stop()
    super.dispose(false)
  }
}
