import type { Workspace } from '../suite/model'
import {
  compare,
  expand,
  fileOf,
  filesIn,
  first,
  headSchema,
  itemsSchema,
  join,
  latest,
  mergeItems,
  noticed,
  sha,
  squeeze,
  thin,
  type Clock,
  type Head,
  type Items,
  type Media,
  type SavedVersion,
} from './model'

/** The shared folder. Paths have one level, such as "heads/a.json". */
export type Folder = {
  read(path: string): Promise<Blob | undefined>
  /** Replaces a file in one step: a reader sees the old one or the new one. */
  write(path: string, data: Blob | string): Promise<void>
  remove(path: string): Promise<void>
  list(dir: string): Promise<string[]>
}
export type LocalVersion = Omit<SavedVersion, 'content'> & { content: string }
/** One project as this device has it. */
export type Piece = {
  /** Changes whenever the saved project does. */
  key: string
  kind: Workspace
  name: string
  updated: number
  width?: number
  height?: number
  content: string
  media: Media[]
  cover?: Blob
  versions: LocalVersion[]
}
/** What this device remembers about a project it shares. */
export type Row = {
  /** Every change this device has dealt with. */
  clock: Clock
  /** The changes that led to the copy it holds. */
  lineage: Clock
  /** The key, content and versions when it was last in step. */
  key?: string
  content?: string
  versions?: string
  /** The last number this device gave out, saved before it is used. */
  count?: number
  mark?: string
  deleted?: number
  /** The other devices can see the deletion. */
  told?: boolean
}
export type Incoming = Piece & { file: (m: Media) => Promise<Blob | undefined> }
export type Device = {
  id: string
  name: string
  entries(): Promise<Map<string, { key: string; name: string }>>
  rows(): Promise<Map<string, Row>>
  /** Change a row in one step, so that a deletion in another tab isn't undone. */
  changeRow(id: string, change: (row?: Row) => Row): Promise<Row>
  read(id: string): Promise<Piece | undefined>
  file(id: string, m: Media): Promise<Blob | undefined>
  /** Put back a file this device lost. */
  heal(id: string, m: Media, file: Blob): Promise<void>
  /** Run while no editor has the project open. Undefined means one does. */
  closed<T>(id: string, run: () => Promise<T>): Promise<T | undefined>
  /** Store a project if it is still the copy named by `expected`. Returns the row's new key. */
  store(id: string, piece: Incoming, row: Row, expected?: string): Promise<boolean>
  erase(id: string, row: Row, expected?: string): Promise<boolean>
  lists: {
    known(): Promise<Items>
    remember(items: Items): Promise<void>
    here(known: Items): Promise<Map<string, unknown>>
    /** Store changed rows. False if an open editor could undo them. */
    apply(changes: Items, file: (m: Media) => Promise<Blob | undefined>): Promise<boolean>
    file(key: string, m: Media): Promise<Blob | undefined>
  }
}
/** `apart`: both copies changed, so closing the project leaves two. */
export type Waiting = { id: string; name: string; from: string; apart?: boolean }
export type Report = {
  /** Newer copies that wait for an editor to close. */
  open: Waiting[]
  /** Files that the cloud drive has not finished copying. */
  arriving: string[]
  copies: { id: string; name: string; copy: string; from: string }[]
  problems: string[]
  sent: number
  received: number
}

/** Something the folder promises has not arrived yet. */
export class Arriving extends Error {}
/** Another computer started from a copy of this one's browser data. */
export class Cloned extends Error {}
/** The folder itself stopped working, so nothing else will succeed either. */
export class FolderLost extends Error {}

const keepDeleted = 60 * 86400000
const orphanAge = 7 * 86400000
const versionKey = (list: { checkpointId: string }[]) =>
  list
    .map((v) => v.checkpointId)
    .sort()
    .join()
const headFile = (id: string, device: string) => 'heads/' + id + '.' + device + '.json'

export class Engine {
  private cache = new Map<string, { stamp: string; head: Head }>()
  private files = new Set<string>()
  private heads = new Map<string, Map<string, Head>>()
  private unread = false
  /** Every head has been read, not just those of one project. */
  private whole = false
  report: Report = this.blank()
  constructor(
    readonly folder: Folder,
    readonly device: Device,
    readonly say: (text: string) => void = () => {},
    readonly now = Date.now,
  ) {}
  private blank(): Report {
    return { open: [], arriving: [], copies: [], problems: [], sent: 0, received: 0 }
  }

  /** Read what every device says it has. */
  async look(only?: string) {
    this.unread = false
    this.whole = !only
    this.files = new Set(await this.folder.list('files'))
    this.heads = new Map()
    for (const name of await this.folder.list('heads')) {
      // Cloud drives add their own names to files they are still copying.
      if (!/^[a-f0-9]{32}\.[a-f0-9]{32}\.json$/.test(name) || (only && !name.startsWith(only))) continue
      const file = await this.folder.read('heads/' + name)
      if (!file) continue
      const time = (file as File).lastModified
      const stamp = time ? time + ':' + file.size : ''
      let head = stamp && this.cache.get(name)?.stamp === stamp ? this.cache.get(name)!.head : undefined
      if (!head) {
        let value: unknown
        try {
          value = JSON.parse(await file.text())
        } catch {
          this.unread = true
          continue
        }
        const parsed = headSchema.safeParse(value)
        if (!parsed.success || name !== parsed.data.id + '.' + parsed.data.device + '.json') {
          this.unread = true
          if (Number((value as Head | null)?.format) > 1)
            this.report.problems.push('Another device uses a newer Forma. Update Forma here to get its changes.')
          continue
        }
        head = parsed.data
        if (stamp) this.cache.set(name, { stamp, head })
      }
      this.keep(head)
    }
    return this.heads
  }
  known(id: string) {
    return [...(this.heads.get(id)?.values() ?? [])]
  }
  private keep(head: Head) {
    const list = this.heads.get(head.id) ?? new Map<string, Head>()
    list.set(head.device, head)
    this.heads.set(head.id, list)
  }

  /** Send what changed here and bring in what changed elsewhere. */
  async round(only?: string) {
    this.report = this.blank()
    await this.look(only)
    // Rows first: a project saved in between then looks changed, not missing.
    const rows = await this.device.rows()
    const entries = await this.device.entries()
    const ids = only ? [only] : [...new Set([...entries.keys(), ...rows.keys(), ...this.heads.keys()])]
    for (const id of ids) {
      try {
        await this.settle(id, entries.get(id), rows.get(id))
      } catch (e) {
        if (e instanceof Cloned || e instanceof FolderLost) throw e
        const name = entries.get(id)?.name ?? [...(this.heads.get(id)?.values() ?? [])][0]?.name ?? ''
        if (e instanceof Arriving) this.report.arriving.push(name)
        else if (e instanceof Error) this.report.problems.push('“' + name + '”: ' + e.message)
        else throw e
      }
    }
    if (!only) await this.lists()
    return this.report
  }

  private async settle(id: string, entry?: { key: string; name: string }, row?: Row) {
    const me = this.device.id
    const own = () => this.heads.get(id)?.get(me)
    const mine = own()
    if (mine && row) {
      const n = mine.clock[me] ?? 0,
        known = row.count ?? 0
      if (n > known || (n === known && mine.mark !== row.mark)) throw new Cloned()
    }
    if (row && !row.deleted && !entry) row = undefined
    if (row?.deleted && entry)
      row = await this.device.changeRow(id, (r) => ({ ...(r ?? row!), deleted: undefined, told: undefined, key: undefined }))
    if (row?.deleted && !row.told) row = await this.announce(id, row)
    if (entry) row = await this.send(id, entry, row)

    const others = () =>
      latest([...(this.heads.get(id)?.values() ?? [])].filter((h) => h.content || h.deleted))
        .filter((h) => ['newer', 'apart'].includes(compare(h.clock, row?.clock ?? {})))
        // Continue the copy held here before weighing up the rest.
        .sort((a, b) => {
          const next = (h: Head) => Number(compare(h.clock, row?.lineage ?? {}) === 'newer')
          return next(b) - next(a) || (first(a, b) === a ? -1 : 1)
        })
    for (let guard = 0; guard < 32; guard++) {
      const head = others()[0]
      if (!head) return
      const clock = join(row?.clock ?? {}, head.clock)
      const fresh = () => this.device.changeRow(id, (r) => ({ ...(r ?? row!), clock }))
      if (!row || compare(head.clock, row.lineage) === 'newer') {
        // Everything held here is part of what arrived.
        if (!row && head.deleted)
          row = await this.device.changeRow(id, () => ({
            clock,
            lineage: head.clock,
            deleted: head.deleted,
            told: true,
            count: own()?.clock[me],
            mark: own()?.mark,
          }))
        else row = await this.take(id, head, clock, row)
      } else if (row.deleted) {
        // Work done elsewhere outlives a deletion that didn't know about it.
        row = head.deleted ? await fresh() : await this.take(id, head, clock, row)
      } else if (head.deleted) row = await fresh()
      else if (head.content === row.content) {
        row = await this.device.changeRow(id, (r) => ({
          ...(r ?? row!),
          clock,
          lineage: join(row!.lineage, head.clock),
        }))
      } else {
        let held = [...this.heads.get(id)!.values()].find((h) => h.content === row!.content)
        if (!held) {
          row = await this.send(id, entry!, row, true)
          held = own()!
          continue
        }
        // Changed on two devices without either seeing the other: keep both.
        const winner = first(held, head)
        if (winner !== held && (await this.device.closed(id, async () => true)) === undefined) {
          this.report.open.push({ id, name: head.name, from: head.from, apart: true })
          return
        }
        const other = winner === held ? head : held
        const copy = await this.fork(other)
        row = winner === held ? await fresh() : await this.take(id, head, clock, row)
        if (row && copy) this.report.copies.push({ id, name: winner.name, copy, from: other.from })
      }
      if (!row) return
    }
  }

  private async upload(name: string, blob: () => Promise<Blob | undefined>) {
    if (this.files.has(name)) return true
    const data = await blob()
    if (!data) return false
    await this.folder.write('files/' + name, data)
    this.files.add(name)
    return true
  }
  private async uploadText(text: string) {
    const name = await sha(text)
    await this.upload(name, () => squeeze(text))
    return name
  }
  private async uploadMedia(media: Media[], read: (m: Media) => Promise<Blob | undefined>) {
    const out: Media[] = []
    for (const m of media)
      out.push((await this.upload(fileOf(m), () => read(m))) ? { ...m, lost: undefined } : { ...m, lost: true })
    return out
  }
  /** Copy a project to the folder and return its description, without publishing it. */
  async pack(id: string, piece: Piece, content?: string) {
    const read = (m: Media) => this.device.file(id, m)
    const media = await this.uploadMedia(piece.media, read)
    const versions: SavedVersion[] = []
    for (const v of piece.versions)
      versions.push({
        ...v,
        content: await this.uploadText(v.content),
        media: await this.uploadMedia(v.media, read),
      })
    let cover: string | undefined
    if (piece.cover) {
      cover = await sha(await piece.cover.arrayBuffer())
      await this.upload(cover, async () => piece.cover)
    }
    const { kind, name, updated, width, height } = piece
    return {
      kind,
      name,
      updated,
      width,
      height,
      media,
      versions,
      cover,
      content: content && this.files.has(content) ? content : await this.uploadText(piece.content),
    }
  }
  async publish(head: Head) {
    const before = this.heads.get(head.id)?.get(head.device)
    await this.folder.write(headFile(head.id, head.device), JSON.stringify(head))
    this.keep(head)
    this.report.sent++
    // Free the copy this one replaces, unless it was kept as an older version.
    if (before?.content && this.whole && !this.unread) {
      const name = before.content
      for (const list of this.heads.values()) for (const h of list.values()) if (filesIn(h).has(name)) return
      if (this.files.delete(name)) await this.folder.remove('files/' + name).catch(() => {})
    }
  }
  past(own: Head | undefined, content?: string) {
    const now = this.now()
    const list = own?.past ?? []
    if (!own?.content || own.content === content) return list
    const { media, name, updated } = own
    return thin([{ content: own.content, media, name, updated, at: now }, ...list], now)
  }

  private async send(id: string, entry: { key: string; name: string }, row?: Row, force = false) {
    const me = this.device.id
    const heads = this.heads.get(id)
    const own = heads?.get(me)
    if (!force && row?.key === entry.key) {
      // Unchanged. Check that the folder still has everything, in case someone tidied it.
      const complete = own?.content !== row.content || [...filesIn(own!)].every((f) => this.files.has(f))
      if (complete && heads?.size) return row
      force = true
    }
    const piece = await this.device.read(id)
    if (!piece) return row
    const content = await sha(piece.content)
    const versions = versionKey(piece.versions)
    if (!force && row && row.content === content && row.versions === versions)
      return this.device.changeRow(id, (r) => ({ ...(r ?? row!), key: piece.key }))
    if (!row) {
      const known = [...(heads?.values() ?? [])].find((h) => h.content === content && !h.deleted)
      if (known)
        return this.device.changeRow(id, () => ({
          clock: known.clock,
          lineage: known.clock,
          key: piece.key,
          content,
          versions,
          count: own?.clock[me],
          mark: own?.mark,
        }))
    }
    this.say('Backing up “' + piece.name + '”')
    const parts = await this.pack(id, piece, content)
    for (const m of piece.media) if (m.lost && this.files.has(fileOf(m))) await this.restoreFile(id, m)
    // Take the number before using it. After a crash the next one is higher.
    const count = Math.max(row?.count ?? 0, own?.clock[me] ?? 0) + 1
    const mark = crypto.randomUUID()
    const clock = { ...row?.clock, [me]: count }
    await this.device.changeRow(id, (r) => ({ ...(r ?? row ?? { clock: {}, lineage: {} }), count, mark }))
    const head: Head = {
      format: 1,
      id,
      device: me,
      from: this.device.name,
      clock,
      mark,
      ...parts,
      past: this.past(own, parts.content),
    }
    await this.publish(head)
    return this.device.changeRow(id, (r) => ({
      ...(r ?? row),
      clock,
      lineage: clock,
      key: piece.key,
      content: parts.content,
      versions,
      count,
      mark,
    }))
  }
  private async restoreFile(id: string, m: Media) {
    const file = await this.folder.read('files/' + fileOf(m))
    if (file?.size === m.bytes) await this.device.heal(id, { ...m, lost: undefined }, file)
  }

  private async announce(id: string, row: Row) {
    const me = this.device.id
    const heads = [...(this.heads.get(id)?.values() ?? [])]
    const own = heads.find((h) => h.device === me)
    const last = heads.find((h) => h.content === row.content && !h.deleted)
    // A deletion of something the folder never had concerns nobody else.
    if (!heads.length) return this.device.changeRow(id, (r) => ({ ...(r ?? row), told: true }))
    const count = Math.max(row.count ?? 0, own?.clock[me] ?? 0) + 1
    const mark = crypto.randomUUID()
    const clock = { ...row.clock, [me]: count }
    await this.device.changeRow(id, (r) => ({ ...(r ?? row), count, mark }))
    const base = last ?? own ?? heads[0]
    await this.publish({
      ...base,
      device: me,
      from: this.device.name,
      clock,
      mark,
      past: base === own ? own.past : this.past(own, base.content),
      deleted: row.deleted,
    })
    return this.device.changeRow(id, (r) => ({ ...(r ?? row), clock, lineage: clock, count, mark, told: true }))
  }

  async text(content: string) {
    const file = await this.folder.read('files/' + content)
    if (!file) throw new Arriving()
    const text = await expand(file).catch(() => '')
    if ((await sha(text)) !== content) throw new Arriving()
    return text
  }
  readonly fetch = async (m: Media) => {
    if (m.lost) return
    const file = await this.folder.read('files/' + fileOf(m))
    // Compressed text checks itself, and its size depends on the browser.
    if (!file || (m.bytes && file.size !== m.bytes)) throw new Arriving()
    return file
  }
  /** Everything needed to store a copy from the folder. */
  async unpack(head: Pick<Head, 'content' | 'media' | 'versions' | 'cover' | 'kind' | 'name' | 'updated' | 'width' | 'height'>) {
    const versions: LocalVersion[] = []
    for (const v of head.versions) versions.push({ ...v, content: await this.text(v.content) })
    const { kind, name, updated, width, height, media } = head
    return {
      key: '',
      kind,
      name,
      updated,
      width,
      height,
      media,
      versions,
      content: await this.text(head.content!),
      cover: head.cover ? await this.folder.read('files/' + head.cover) : undefined,
      file: this.fetch,
    } satisfies Incoming
  }
  /** Replace the copy here with one from the folder. Undefined if that must wait. */
  private async take(id: string, head: Head, clock: Clock, row?: Row) {
    const own = this.heads.get(id)?.get(this.device.id)
    const next: Row = {
      clock,
      lineage: head.clock,
      content: head.content,
      versions: versionKey(head.versions),
      count: row?.count ?? own?.clock[this.device.id],
      mark: row?.mark ?? own?.mark,
    }
    const expected = row && !row.deleted ? row.key : undefined
    if (head.deleted) {
      Object.assign(next, { deleted: head.deleted, told: true })
      const done = await this.device.closed(id, () => this.device.erase(id, next, expected))
      if (done === undefined) this.report.open.push({ id, name: head.name, from: head.from })
      if (done) this.report.received++
      return done ? next : undefined
    }
    this.say('Getting “' + head.name + '”')
    const piece = await this.unpack(head)
    const done = await this.device.closed(id, () => this.device.store(id, piece, next, expected))
    if (done === undefined) this.report.open.push({ id, name: head.name, from: head.from })
    if (!done) return
    this.report.received++
    return (await this.device.rows()).get(id)
  }

  /** Keep a copy that lost its place as a project of its own. Every device makes the same one. */
  private async fork(head: Head) {
    const id = (await sha([head.id, head.device, head.clock[head.device] ?? 0].join())).slice(0, 32)
    const name = head.name.slice(0, 100) + ' (from ' + head.from.slice(0, 40) + ')'
    const [entries, rows] = await Promise.all([this.device.entries(), this.device.rows()])
    if (entries.has(id) || rows.has(id)) return
    if (!this.heads.has(id)) {
      const content = await this.uploadText(
        JSON.stringify({ ...(JSON.parse(await this.text(head.content!)) as object), name }),
      )
      await this.publish({
        ...head,
        id,
        name,
        content,
        device: this.device.id,
        from: this.device.name,
        clock: { fork: 1 },
        mark: 'fork',
        past: [],
      })
    }
    const made = latest([...this.heads.get(id)!.values()])[0]
    if (made.deleted) return
    await this.take(id, made, made.clock)
    return id
  }

  private async lists() {
    const { lists, id } = this.device
    const known = await lists.known()
    const mine = noticed(known, await lists.here(known), this.now())
    const others: Items[] = []
    let before = ''
    for (const name of await this.folder.list('lists')) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue
      const text = await (await this.folder.read('lists/' + name))?.text()
      if (name === id + '.json') before = text ?? ''
      try {
        others.push(itemsSchema.parse(JSON.parse(text ?? '')) as Items)
      } catch {
        this.unread = true
      }
    }
    for (const [key, [, value]] of Object.entries(mine))
      for (const m of filesOfItem(value)) await this.upload(fileOf(m), () => lists.file(key, m))
    const all = mergeItems(mine, ...others)
    const incoming = Object.fromEntries(
      Object.entries(all).filter(
        ([key, item]) =>
          JSON.stringify(item) !== JSON.stringify(mine[key]) &&
          filesOfItem(item[1]).every((m) => this.files.has(fileOf(m))),
      ),
    )
    let held = mine
    if (Object.keys(incoming).length)
      try {
        if (await lists.apply(incoming, this.fetch)) held = { ...mine, ...incoming }
      } catch (e) {
        // Next time, once the files are here.
        if (!(e instanceof Arriving)) throw e
      }
    await lists.remember(held)
    const text = JSON.stringify(Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1))))
    if (text !== before) await this.folder.write('lists/' + id + '.json', text)
  }

  /** Free what nothing has used for a week. Returns what to remember until next time. */
  async tidy(orphans: Record<string, number>) {
    await this.look()
    const now = this.now(),
      me = this.device.id
    for (const list of this.heads.values()) {
      const [newest] = latest([...list.values()])
      const own = list.get(me)
      if (own?.content && newest?.deleted && now - newest.deleted > keepDeleted)
        await this.publish({ ...own, content: undefined, cover: undefined, media: [], versions: [], past: [] })
    }
    const used = new Set([...this.heads.values()].flatMap((l) => [...l.values()].flatMap((h) => [...filesIn(h)])))
    for (const name of await this.folder.list('lists')) {
      try {
        const items = itemsSchema.parse(JSON.parse((await (await this.folder.read('lists/' + name))?.text()) ?? ''))
        for (const [, value] of Object.values(items)) for (const m of filesOfItem(value)) used.add(fileOf(m))
      } catch {
        this.unread = true
      }
    }
    // With part of the picture missing, everything might still be needed.
    if (this.unread) return orphans
    const next: Record<string, number> = {}
    for (const name of this.files) {
      if (used.has(name)) continue
      next[name] = orphans[name] ?? now
      if (now - next[name] < orphanAge) continue
      await this.folder.remove('files/' + name).catch(() => {})
      delete next[name]
    }
    return next
  }
}
/** Rows that need a file, such as a font, list it under `files`. */
export const filesOfItem = (value: unknown) => (value as { files?: Media[] } | null)?.files ?? []
