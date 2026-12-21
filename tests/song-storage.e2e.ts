import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
import type { Project } from '../src/model'

// Only a brand-new disposable profile and a loopback build: this test fills
// storage, damages rows and kills its own browser.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
const profile = await mkdtemp(join(tmpdir(), 'forma-song-storage-'))
const errors: string[] = []
async function start() {
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    viewport: { width: 1440, height: 900 },
  })
  context.setDefaultTimeout(15000)
  const page = context.pages()[0]
  page.on('pageerror', (e) => errors.push(e.message))
  return { context, page }
}
// No chance to flush or close anything, as in a power cut or a forced quit.
async function kill(context: BrowserContext) {
  const closed = new Promise<void>((resolve) => context.once('close', () => resolve()))
  execFileSync('pkill', ['-9', '-f', '--', profile])
  await closed
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const saved = (p: Page) => p.locator('.saved[title^="Autosaved"]').waitFor({ state: 'attached' })
async function rename(p: Page, name: string) {
  await button(p, 'Project menu').click()
  await button(p, 'Rename project').click()
  await p.getByLabel('Name', { exact: true }).fill(name)
  await button(p, 'Rename').click()
}
async function exported(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
type Rows = { key: string; json: string; bytes: number }[]
const rows = (p: Page, db: string, store: string) =>
  p.evaluate(
    ([db, store]) =>
      new Promise<Rows>((resolve, reject) => {
        const open = indexedDB.open(db)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const found: Rows = []
          const cursor = open.result.transaction(store).objectStore(store).openCursor()
          cursor.onsuccess = () => {
            const c = cursor.result
            if (!c) {
              open.result.close()
              return resolve(found)
            }
            found.push({
              key: String(c.key),
              json: JSON.stringify(c.value) ?? '',
              bytes: c.value.data?.size ?? 0,
            })
            c.continue()
          }
        }
      }),
    [db, store],
  )
const recordings = async (p: Page, db = 'forma-suite-v1-local', store = 'files') =>
  (await rows(p, db, store)).filter((r) => r.key.includes(':media:'))

function wav(seconds: number, hz: number) {
  const frames = Math.round(seconds * 8000)
  const b = Buffer.alloc(44 + frames * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(16000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++)
    b.writeInt16LE(Math.round(9000 * Math.sin((i / 8000) * hz * 2 * Math.PI)), 44 + i * 2)
  return 'data:audio/wav;base64,' + b.toString('base64')
}
const [voice, guitar] = [wav(1.5, 220), wav(1.7501, 330)]
const song: Project = { ...blank(), name: 'Old song' }
const peaks = [0.2, 0.4, 0.1]
song.tracks = [
  {
    ...makeTrack('audio', 0),
    // Split takes reuse a recording. It should be stored once.
    clips: [0, 4].map((start) => ({
      id: 'voice' + start,
      name: 'Voice ' + start,
      start,
      duration: 2,
      notes: [],
      audio: voice,
      peaks,
    })),
  },
  {
    ...makeTrack('piano', 1),
    sampler: {
      audio: guitar,
      name: 'Guitar',
      offset: 0,
      length: 1.5,
      peaks,
      mode: 'classic',
      root: 60,
      from: 0,
      to: 1.5,
      reverse: false,
      cuts: [],
    },
  },
]
const sounds = (p: Project) =>
  p.tracks.flatMap((t) => [...t.clips.map((c) => c.audio), t.sampler?.audio]).filter(Boolean)

const id = 'a'.repeat(32)
const link = url + '/?studio#song=' + id
let { context, page } = await start()
try {
  // Exactly the rows that builds before separate recordings wrote.
  await page.goto(url)
  await page.locator('#recent').waitFor()
  type Entry = [store: string, value: unknown, key?: string]
  const seed = (db: string, entries: Entry[], create = false) =>
    page.evaluate(
      ([db, entries, create]) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open(db, 1)
          open.onupgradeneeded = () => {
            if (!create) return
            open.result.createObjectStore('titles', { keyPath: 'id' })
            open.result.createObjectStore('projects')
          }
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const tx = open.result.transaction([...new Set(entries.map((e) => e[0]))], 'readwrite')
            for (const [store, value, key] of entries) tx.objectStore(store).put(value, key)
            tx.oncomplete = () => {
              open.result.close()
              resolve()
            }
            tx.onabort = () => reject(tx.error)
          }
        }),
      [db, entries, create] as const,
    )
  await seed('forma-suite-v1-local', [
    ['docs', { music: song, revision: 7 }, id],
    ['index', { id, name: song.name, kind: 'studio', updated: Date.now() }, id],
  ])
  await seed(
    'forma-library',
    [
      ['titles', { id: 'old', title: 'First take', project: song.name, saved: 1, tracks: 2 }],
      ['projects', song, 'old'],
    ],
    true,
  )
  await page.goto(link)
  await saved(page)
  const opened = await exported(page)
  assert.deepEqual(sounds(opened), sounds(song))
  assert.equal((await recordings(page)).length, 0, 'Opening a song must not rewrite it')

  await rename(page, 'New song')
  await saved(page)
  const doc = async () => (await rows(page, 'forma-suite-v1-local', 'docs')).find((r) => r.key === id)!
  let row = await doc()
  assert.ok(!row.json.includes('data:audio'), 'Recordings were saved inside the song')
  assert.equal(JSON.parse(row.json).revision, 8)
  const stored = await recordings(page)
  assert.equal(stored.length, 2)
  assert.ok(stored.every((r) => r.key.startsWith(id + ':')))
  await page.reload()
  await saved(page)
  assert.deepEqual(await exported(page), { ...opened, name: 'New song' })
  await rename(page, 'Newer song')
  await saved(page)
  assert.deepEqual((await recordings(page)).map((r) => r.key).sort(), stored.map((r) => r.key).sort())
  console.log(
    'PASS · An older song opens, converts on its first edit and keeps every byte of its recordings.',
  )

  await kill(context)
  ;({ context, page } = await start())
  await page.goto(link)
  await saved(page)
  assert.deepEqual(await exported(page), { ...opened, name: 'Newer song' })
  // Kill at different points of a save. Either version is fine, but the song
  // must open with all of its audio.
  for (const [n, wait] of [0, 15, 60, 180, 260].entries()) {
    const before = (await exported(page)).name
    await rename(page, 'Crash ' + n)
    await page.waitForTimeout(wait)
    await kill(context)
    ;({ context, page } = await start())
    await page.goto(link)
    await saved(page)
    const after = await exported(page)
    assert.ok([before, 'Crash ' + n].includes(after.name), after.name)
    assert.deepEqual({ ...after, name: '' }, { ...opened, name: '' })
    assert.equal((await recordings(page)).length, 2)
  }
  console.log('PASS · Six forced browser kills, five of them around a save, reopened the whole song.')

  await button(page, 'Project menu').click()
  await button(page, 'Project versions').click()
  const versions = page.locator('.versions > div')
  await versions.filter({ hasText: 'First take' }).waitFor()
  for (const title of ['One', 'Two']) {
    await page.getByPlaceholder('Version name').fill(title)
    await button(page, 'Save version').click()
    await versions.filter({ hasText: title }).waitFor()
  }
  const shared = () => recordings(page, 'forma-library', 'projects')
  assert.equal((await shared()).length, 2, 'Versions should share recordings')
  const remove = async (title: string) => {
    const version = versions.filter({ hasText: title })
    await version.getByRole('button', { name: 'Delete version' }).click()
    await version.getByRole('button', { name: 'Confirm delete' }).click()
    await version.waitFor({ state: 'detached' })
  }
  await remove('One')
  assert.equal((await shared()).length, 2)
  await versions.filter({ hasText: 'Two' }).getByRole('button').first().click()
  await versions.first().waitFor({ state: 'detached' })
  await saved(page)
  assert.deepEqual(sounds(await exported(page)), sounds(song))
  await button(page, 'Project menu').click()
  await button(page, 'Project versions').click()
  await versions.filter({ hasText: 'First take' }).getByRole('button').first().click()
  await versions.first().waitFor({ state: 'detached' })
  await saved(page)
  assert.deepEqual(await exported(page), opened)
  await button(page, 'Project menu').click()
  await button(page, 'Project versions').click()
  await versions.first().waitFor()
  for (let left = await versions.count(); left; left--) {
    await versions.last().getByRole('button', { name: 'Delete version' }).click()
    await page.getByRole('button', { name: 'Confirm delete' }).click()
    await page.waitForFunction((n) => document.querySelectorAll('.versions > div').length === n, left - 1)
  }
  assert.equal((await shared()).length, 0, 'Deleted versions left recordings behind')
  console.log('PASS · Old and new versions restore, share recordings and clean up after the last one.')

  await page.goto(url)
  await page.goto(link)
  await saved(page)
  const before = (await exported(page)).name
  // Reject the commit the way a full disk does: nothing in it is written.
  await page.evaluate(() => {
    const { transaction } = IDBDatabase.prototype
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const tx = transaction.call(this, stores, mode, options)
      if (mode === 'readwrite' && Reflect.get(window, 'diskFull') !== false) {
        Object.defineProperty(tx, 'error', { value: new DOMException('Disk full', 'QuotaExceededError') })
        queueMicrotask(() => tx.abort())
      }
      return tx
    }
  })
  await rename(page, 'No room')
  await page.getByRole('alert').filter({ hasText: 'out of space' }).waitFor()
  assert.equal(JSON.parse((await doc()).json).song.name, before)
  await page.evaluate(() => Reflect.set(window, 'diskFull', false))
  await button(page, 'Retry save').click()
  await saved(page)
  row = await doc()
  assert.equal(JSON.parse(row.json).song.name, 'No room')
  const real = await page.evaluate(() => fetch('/api/space').then((r) => r.json()))
  assert.ok(real.free > 0)
  await page.route('**/api/space', (route) => route.fulfill({ json: { free: 90e6 } }))
  await page.reload()
  await page.getByText('Space is running low. 90 MB left').waitFor()
  await page.unroute('**/api/space')
  await page.goto(url)
  await page.locator('.space-status', { hasText: 'used' }).waitFor()
  console.log('PASS · A full device keeps the last save and recovers on retry. Low space warns first.')

  // Lose one recording the way a damaged disk would.
  const lost = (await recordings(page)).filter((r) => r.key.startsWith(id)).sort((a, b) => a.bytes - b.bytes)
  assert.equal(lost.length, 2)
  await page.evaluate(
    (key) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('forma-suite-v1-local')
        open.onsuccess = () => {
          const tx = open.result.transaction('files', 'readwrite')
          tx.objectStore('files').put({ head: 'data:audio/wav;base64,' }, key)
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
    lost[0].key,
  )
  await page.goto(link)
  await page.getByRole('alert').filter({ hasText: "1 recording couldn't be read" }).waitFor()
  await saved(page)
  const rest = await exported(page)
  assert.equal(rest.tracks[1].sampler!.audio, guitar)
  assert.notEqual(rest.tracks[0].clips[0].audio, voice)
  await rename(page, 'Still editable')
  await saved(page)
  const kept = (await recordings(page)).find((r) => r.key === lost[0].key)
  assert.equal(kept?.bytes, 0, 'Saving replaced the unreadable row with silence')
  console.log('PASS · One unreadable recording leaves the rest of the song open, and is never overwritten.')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: '/tmp/song-storage-error.png' }).catch(() => {})
  throw e
} finally {
  await context.close().catch(() => {})
}
