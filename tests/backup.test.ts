import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Cloned, Engine, type Device, type Folder, type Incoming, type Piece, type Row } from '../src/backup/engine'
import { compare, join, latest, mergeItems, noticed, sha, thin, type Head, type Items, type Media } from '../src/backup/model'

/** A device's copy of the shared folder. A cloud drive carries files between them, late and in any order. */
class Disk implements Folder {
  files = new Map<string, Blob>()
  full = false
  async read(path: string) {
    return this.files.get(path)
  }
  async write(path: string, data: Blob | string) {
    if (this.full) throw Error('Disk full')
    this.files.set(path, new Blob([data]))
  }
  async remove(path: string) {
    this.files.delete(path)
  }
  async list(dir: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(dir + '/')).map((k) => k.slice(dir.length + 1))
  }
}
type Project = { key: string; name: string; updated: number; text: string; media: string[] }
let clockTime = 1_800_000_000_000
const tick = () => (clockTime += 1000)
const hex = (n: number) => n.toString(16).padStart(32, '0')
let serial = 0
class Computer implements Device {
  projects = new Map<string, Project>()
  blobs = new Map<string, Blob>()
  table = new Map<string, Row>()
  opened = new Set<string>()
  items = new Map<string, unknown>()
  memory: Items = {}
  crash = 0
  constructor(
    public id: string,
    public name: string,
  ) {}
  private step() {
    if (this.crash && !--this.crash) throw Error('Power cut')
  }
  async entries() {
    return new Map([...this.projects].map(([id, p]) => [id, { key: p.key, name: p.name }]))
  }
  async rows() {
    return new Map(this.table)
  }
  async changeRow(id: string, change: (r?: Row) => Row) {
    this.step()
    const row = change(this.table.get(id))
    this.table.set(id, row)
    return row
  }
  async read(id: string): Promise<Piece | undefined> {
    const p = this.projects.get(id)
    return (
      p && {
        ...p,
        kind: 'photo',
        content: JSON.stringify({ name: p.name, text: p.text }),
        media: p.media.map((m) => ({ id: m, bytes: 5 })),
        versions: [],
      }
    )
  }
  async file(_: string, m: Media) {
    return this.blobs.get(m.id)
  }
  async heal(_: string, m: Media, file: Blob) {
    this.blobs.set(m.id, file)
  }
  async closed<T>(id: string, run: () => Promise<T>) {
    return this.opened.has(id) ? undefined : run()
  }
  async store(id: string, p: Incoming, row: Row, expected?: string) {
    this.step()
    const media: [string, Blob][] = []
    for (const m of p.media) media.push([m.id, (await p.file(m))!])
    if (this.projects.get(id)?.key !== expected || (this.table.get(id)?.deleted && !this.table.get(id)?.told)) return false
    for (const [k, b] of media) this.blobs.set(k, b)
    const key = 'k' + ++serial
    const doc = JSON.parse(p.content)
    this.projects.set(id, { key, name: p.name, updated: p.updated, text: doc.text, media: p.media.map((m) => m.id) })
    this.table.set(id, { ...row, key })
    return true
  }
  async erase(id: string, row: Row, expected?: string) {
    this.step()
    if (this.projects.get(id)?.key !== expected) return false
    this.projects.delete(id)
    this.table.set(id, row)
    return true
  }
  lists: Device['lists'] = {
    known: async () => this.memory,
    remember: async (items) => void (this.memory = items),
    here: async () => new Map(this.items),
    apply: async (changes) => {
      for (const [key, [, value]] of Object.entries(changes)) value === null ? this.items.delete(key) : this.items.set(key, value)
      return true
    },
    file: async () => undefined,
  }
  edit(id: string, text: string, media: string[] = []) {
    const old = this.projects.get(id)
    for (const m of media) this.blobs.set(m, new Blob(['media']))
    this.projects.set(id, {
      key: 'k' + ++serial,
      name: old?.name ?? 'Song',
      updated: tick(),
      text,
      media: [...(old?.media ?? []), ...media],
    })
  }
  delete(id: string) {
    this.projects.delete(id)
    const row = this.table.get(id)
    if (row) this.table.set(id, { ...row, deleted: tick(), told: false })
  }
}
const setUp = (...names: string[]) =>
  names.map((name, i) => {
    const device = new Computer(hex(i + 1), name)
    const disk = new Disk()
    return { device, disk, engine: new Engine(disk, device, undefined, () => clockTime) }
  })
type Place = ReturnType<typeof setUp>[number]
/** The cloud drive copies files that one computer wrote. Nobody else writes those. */
function carry(from: Place, to: Place, only: (path: string) => boolean = () => true) {
  for (const [path, blob] of from.disk.files) {
    const mine = path.startsWith('files/') || path.includes(from.device.id)
    if (mine && only(path)) to.disk.files.set(path, blob)
  }
}
const texts = (p: Place) => [...p.device.projects.values()].map((x) => x.text).sort()
async function meet(places: Place[], rounds = 6) {
  for (let n = 0; n < rounds; n++)
    for (const a of places) {
      const report = await a.engine.round()
      assert.deepEqual(report.problems, [])
      for (const b of places) if (a !== b) carry(a, b)
    }
}
const song = hex(99)

test('copies are compared by what each has seen', () => {
  assert.equal(compare({ a: 1 }, { a: 1 }), 'same')
  assert.equal(compare({ a: 2 }, { a: 1 }), 'newer')
  assert.equal(compare({ a: 1 }, { a: 1, b: 1 }), 'older')
  assert.equal(compare({ a: 2 }, { a: 1, b: 1 }), 'apart')
  assert.deepEqual(join({ a: 2 }, { a: 1, b: 3 }), { a: 2, b: 3 })
  const h = (clock: Head['clock']) => ({ clock }) as Head
  assert.equal(latest([h({ a: 1 }), h({ a: 2 }), h({ a: 2 }), h({ b: 1 })]).length, 2)
})

test('an edit, a new recording and a deletion reach the other device', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.edit(song, 'one', [hex(500)])
  await meet([mac, imac])
  assert.deepEqual(texts(imac), ['one'])
  assert.equal(await imac.device.blobs.get(hex(500))!.text(), 'media')
  imac.device.edit(song, 'two')
  await meet([mac, imac])
  assert.deepEqual(texts(mac), ['two'])
  assert.equal(mac.device.projects.size, 1)
  mac.device.delete(song)
  await meet([mac, imac])
  assert.equal(imac.device.projects.size, 0)
  // The last copy stays in the folder.
  const tomb = [...(await mac.engine.look()).get(song)!.values()].find((h) => h.deleted)!
  assert.match(await mac.engine.text(tomb.content!), /two/)
})

test('changes made apart are both kept, the same way on every device', async () => {
  const [mac, imac, pc] = setUp('Mac', 'iMac', 'PC')
  mac.device.edit(song, 'start')
  await meet([mac, imac, pc])
  mac.device.edit(song, 'mac work')
  imac.device.edit(song, 'imac work')
  await meet([mac, imac, pc])
  for (const place of [mac, imac, pc]) assert.deepEqual(texts(place), ['imac work', 'mac work'])
  assert.equal(imac.device.projects.get(song)!.text, 'imac work')
  const names = [...pc.device.projects.values()].map((p) => p.name).sort()
  assert.deepEqual(names, ['Song', 'Song (from Mac)'])
  assert.deepEqual([...mac.device.projects.keys()].sort(), [...pc.device.projects.keys()].sort())
})

test('work done elsewhere outlives a deletion', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.edit(song, 'start')
  await meet([mac, imac])
  mac.device.edit(song, 'more')
  imac.device.delete(song)
  await meet([mac, imac])
  assert.deepEqual([texts(mac), texts(imac)], [['more'], ['more']])
})

test('an open project is never replaced under its editor', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.edit(song, 'start')
  await meet([mac, imac])
  mac.device.opened.add(song)
  imac.device.edit(song, 'elsewhere')
  await meet([mac, imac])
  assert.deepEqual(texts(mac), ['start'])
  const report = await mac.engine.round()
  assert.deepEqual(report.open, [{ id: song, name: 'Song', from: 'iMac' }])
  mac.device.edit(song, 'typed here')
  await meet([mac, imac])
  assert.deepEqual(texts(mac), ['elsewhere', 'typed here'])
  assert.equal(mac.device.projects.get(song)!.text, 'typed here')
  mac.device.opened.clear()
  await meet([mac, imac])
  assert.deepEqual(texts(imac), ['elsewhere', 'typed here'])
})

test('half-copied files wait instead of opening damaged', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.edit(song, 'start', [hex(500)])
  await mac.engine.round()
  carry(mac, imac, (p) => !p.includes(hex(500)))
  assert.deepEqual((await imac.engine.round()).arriving, ['Song'])
  assert.equal(imac.device.projects.size, 0)
  imac.disk.files.set('files/' + hex(500), new Blob(['me']))
  assert.deepEqual((await imac.engine.round()).arriving, ['Song'])
  const [text] = [...mac.disk.files.keys()].filter((p) => /^files\/.{64}$/.test(p))
  carry(mac, imac)
  imac.disk.files.set(text, mac.disk.files.get(text)!.slice(0, 20))
  assert.deepEqual((await imac.engine.round()).arriving, ['Song'])
  carry(mac, imac)
  await imac.engine.round()
  assert.deepEqual(texts(imac), ['start'])
})

test('a computer set up from a copy of another gets its own identity', async () => {
  const [mac] = setUp('Mac')
  mac.device.edit(song, 'start')
  await mac.engine.round()
  const twin = new Computer(mac.device.id, 'New Mac')
  twin.projects = new Map(mac.device.projects)
  twin.table = new Map(mac.device.table)
  mac.device.edit(song, 'old mac')
  await mac.engine.round()
  twin.edit(song, 'new mac')
  await assert.rejects(new Engine(mac.disk, twin).round(), Cloned)
  twin.id = hex(50)
  await new Engine(mac.disk, twin).round()
  await mac.engine.round()
  assert.deepEqual(texts(mac), ['new mac', 'old mac'])
})

test('a new or emptied folder fills up again, and a reconnected one makes no copies', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.edit(song, 'start', [hex(500)])
  await meet([mac, imac])
  mac.disk.files.clear()
  await mac.engine.round()
  assert.ok(mac.disk.files.has('files/' + hex(500)))
  mac.device.table.clear()
  imac.device.table.clear()
  await meet([mac, imac])
  assert.deepEqual([texts(mac), texts(imac)], [['start'], ['start']])
})

test('older copies thin out with age', () => {
  const now = 1_800_000_000_000,
    past = (hours: number) => ({ content: sha.name + hours, media: [], name: '', updated: 0, at: now - hours * 3600000 })
  const list = thin(Array.from({ length: 24 * 200 }, (_, i) => past(i / 4)), now)
  assert.ok(list.length > 40 && list.length <= 50)
  assert.equal(list[0].at, now)
})

test('small lists keep additions from both sides and carry removals', async () => {
  const [mac, imac] = setUp('Mac', 'iMac')
  mac.device.items.set('heart/a', 1)
  imac.device.items.set('heart/b', 1)
  await meet([mac, imac])
  assert.deepEqual([...mac.device.items.keys()].sort(), ['heart/a', 'heart/b'])
  tick()
  imac.device.items.delete('heart/a')
  await meet([mac, imac])
  assert.deepEqual([...mac.device.items.keys()], ['heart/b'])
  const known = noticed({}, new Map([['x', 1]]), 5)
  assert.deepEqual(noticed(known, new Map(), 1), { x: [6, null] })
  assert.deepEqual(mergeItems({ x: [1, 'a'] }, { x: [1, 'b'] }), mergeItems({ x: [1, 'b'] }, { x: [1, 'a'] }))
})

test('unused files are freed only after a week', async () => {
  const [mac] = setUp('Mac')
  mac.device.edit(song, 'start', [hex(500)])
  await mac.engine.round()
  mac.disk.files.set('files/' + hex(501), new Blob(['x']))
  const seen = await mac.engine.tidy({})
  assert.deepEqual(Object.keys(seen), [hex(501)])
  clockTime += 8 * 86400000
  await mac.engine.tidy(seen)
  assert.ok(!mac.disk.files.has('files/' + hex(501)))
  assert.ok(mac.disk.files.has('files/' + hex(500)))
})

test('no edit is lost in long random use of three devices', async () => {
  let seed = Number(process.env.SEED) || 7
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  for (let run = 0; run < 60; run++) {
    const places = setUp('Mac', 'iMac', 'PC')
    // Which edits each edit was made on top of.
    const above = new Map<string, string | undefined>()
    let n = 0
    const alive = new Set<string>()
    for (let step = 0; step < 70; step++) {
      const p = places[random(3)]
      const ids = [...p.device.projects.keys()]
      const what = random(12)
      if (what < 5) {
        const id = ids.length && random(6) ? ids[random(ids.length)] : hex(1000 + run * 100 + n)
        const text = 'edit ' + n++
        above.set(text, p.device.projects.get(id)?.text)
        alive.add(text)
        p.device.edit(id, text, random(3) ? [] : [hex(9000 + n)])
      } else if (what < 8) {
        if (!random(6)) p.device.crash = 1 + random(4)
        await p.engine.round()
        p.device.crash = 0
      } else if (what < 11) {
        const to = places[random(3)]
        // Only some files make it across this time.
        if (to !== p) carry(p, to, () => random(4) > 0)
      } else if (ids.length) {
        const id = ids[random(ids.length)]
        if (random(2)) p.device.opened.has(id) ? p.device.opened.delete(id) : p.device.opened.add(id)
      }
    }
    for (const p of places) p.device.opened.clear()
    await meet(places, 10)
    const [a, b, c] = places.map((p) => JSON.stringify([...p.device.projects].map(([id, x]) => [id, x.text]).sort()))
    assert.equal(a, b, 'run ' + run)
    assert.equal(b, c, 'run ' + run)
    // Every edit is on screen somewhere, or something made on top of it is.
    const kept = new Set<string>()
    for (const text of texts(places[0])) for (let t: string | undefined = text; t; t = above.get(t)) kept.add(t)
    assert.deepEqual([...alive].filter((t) => !kept.has(t)), [], 'run ' + run)
    for (const p of places)
      for (const x of p.device.projects.values()) for (const m of x.media) assert.ok(p.device.blobs.has(m))
  }
})
