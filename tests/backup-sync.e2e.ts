import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import { readFile } from 'node:fs/promises'
import { readProject, writeProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

// Two computers that share one cloud folder. Each browser has a private folder
// of its own, and the test carries files between them as a cloud drive would.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
type Computer = { name: string; context: BrowserContext; home: Page }
async function computer(name: string): Promise<Computer> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  // A string, because the test's own compiler adds helpers that a page lacks.
  await context.addInitScript({
    content: 'window.__name = (f) => f; window.showDirectoryPicker = () => navigator.storage.getDirectory()',
  })
  context.on('page', (p) => {
    p.setDefaultTimeout(20000)
    p.on('pageerror', (e) => errors.push(name + ': ' + e.message))
  })
  const home = await context.newPage()
  await home.goto(url)
  return { name, context, home }
}
const card = (c: Computer) => c.home.locator('section[aria-label=Backup]')
const settled = (c: Computer) => c.home.locator('.backup-card.is-on').waitFor()
async function connect(c: Computer) {
  await card(c).getByRole('button', { name: 'Choose folder' }).click()
  await settled(c)
  await card(c).getByRole('button', { name: 'Settings' }).click()
  await c.home.getByLabel('Name of this computer').fill(c.name)
  await c.home.getByRole('button', { name: 'Save name' }).click()
  await c.home.getByRole('dialog').waitFor({ state: 'detached' })
}
async function sync(c: Computer) {
  await card(c).getByRole('button', { name: 'Settings' }).click()
  await c.home.getByRole('button', { name: 'Back up now' }).click()
  await c.home.getByRole('dialog').waitFor({ state: 'detached' })
  await settled(c)
}
type Files = Record<string, string>
const take = (c: Computer) =>
  c.home.evaluate(async () => {
    const out: Record<string, string> = {}
    async function walk(dir: any, path: string) {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle, path + name + '/')
        else {
          const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
          let text = ''
          for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
          out[path + name] = btoa(text)
        }
      }
    }
    await walk(await navigator.storage.getDirectory(), '')
    return out
  })
const give = (c: Computer, files: Files) =>
  c.home.evaluate(async (files) => {
    for (const [path, data] of Object.entries(files)) {
      const steps = path.split('/')
      const name = steps.pop()!
      let dir = await navigator.storage.getDirectory()
      for (const step of steps) dir = await dir.getDirectoryHandle(step, { create: true })
      const out = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await out.write(Uint8Array.from(atob(data), (x) => x.charCodeAt(0)))
      await out.close()
    }
  }, files)
/** The cloud drive catches up: each side gets the files the other one wrote. */
async function cloud(a: Computer, b: Computer) {
  const [x, y] = [await take(a), await take(b)]
  // Every file has one writer, so a file both sides hold is newer only where it was written.
  const ids = new Map<Computer, string>()
  for (const c of [a, b])
    ids.set(
      c,
      await c.home.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const open = indexedDB.open('forma-suite-v1-local')
            open.onsuccess = () => {
              const r = open.result.transaction('handoffs').objectStore('handoffs').get('backup:device')
              r.onsuccess = () => resolve(r.result.id)
            }
          }),
      ),
    )
  const pass = (from: Files, there: Files, owner: string) =>
    Object.fromEntries(Object.entries(from).filter(([path]) => !(path in there) || path.includes(owner)))
  await give(b, pass(x, y, ids.get(a)!))
  await give(a, pass(y, x, ids.get(b)!))
}
const projects = async (c: Computer) =>
  (await c.home.locator('.s-device-entry > button:first-child > span:nth-of-type(1)').allTextContents()).sort()
const until = async (what: string, fn: () => Promise<boolean>) => {
  for (let i = 0; i < 80; i++) {
    if (await fn()) return
    await new Promise((r) => setTimeout(r, 150))
  }
  throw Error('Timed out: ' + what)
}
async function shows(c: Computer, names: string[]) {
  const want = JSON.stringify([...names].sort())
  await until(c.name + ' shows ' + want, async () => JSON.stringify(await projects(c)) === want).catch(async (e) => {
    throw Error(e.message + ', has ' + JSON.stringify(await projects(c)) + ' ' + (await card(c).innerText()))
  })
}
const open = async (c: Computer, name: string) => {
  const p = await c.context.newPage()
  await p.goto(url)
  await p.locator('.s-device-entry > button:first-child').filter({ has: p.getByText(name, { exact: true }) }).click()
  await p.waitForURL(/[#?](.*)=/)
  return p
}
const photoSaved = (p: Page) => p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
async function rename(p: Page, name: string) {
  await p.keyboard.press('Escape')
  await p.locator('.s-title').click()
  await p.getByLabel('Project name').fill(name)
  await p.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click()
  await photoSaved(p)
}
const exported = async (p: Page) => {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
const recorded = { ...blank(), name: 'Recorded' }
{
  const wav = Buffer.alloc(44 + 88200)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, v] of [[16, 16], [24, 44100], [28, 88200]]) wav.writeUInt32LE(v, at)
  for (const [at, v] of [[20, 1], [22, 1], [32, 2], [34, 16]]) wav.writeUInt16LE(v, at)
  wav.write('data', 36)
  wav.writeUInt32LE(88200, 40)
  for (let i = 0; i < 44100; i++) wav.writeInt16LE(Math.round(9000 * Math.sin(i / 16)), 44 + i * 2)
  recorded.tracks = [
    {
      ...makeTrack('audio', 0),
      clips: [
        {
          id: 'take',
          name: 'Take one',
          start: 0,
          duration: 2,
          notes: [],
          audio: 'data:audio/wav;base64,' + wav.toString('base64'),
        },
      ],
    },
  ]
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
try {
  const mac = await computer('Studio Mac'),
    imac = await computer('iMac')
  // A picture with an imported file, and a song with a recording.
  const p = await mac.context.newPage()
  await p.goto(url + '/?photo&new')
  await p.getByLabel('Project name').fill('Poster')
  await p.getByRole('button', { name: 'Create project' }).click()
  await photoSaved(p)
  await p.locator('input[type=file]').first().setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png })
  await p.getByText('dot', { exact: false }).first().waitFor()
  await photoSaved(p)
  await p.close()
  const song = await mac.context.newPage()
  await song.goto(url + '/?studio')
  await song.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  await song.locator('input[type=file][accept*=".forma"]').first().setInputFiles({
    name: 'Recorded.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(await writeProject(recorded).text()),
  })
  await song.locator('.project-name', { hasText: 'Recorded' }).waitFor()
  await song.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  const original = await exported(song)
  assert.ok(original.tracks[0].clips[0].audio === recorded.tracks[0].clips[0].audio, 'The recording changed on import')
  await song.close()
  await mac.home.evaluate(() => {
    localStorage.setItem('forma-hearts', '["sound-a"]')
  })
  await imac.home.evaluate(() => {
    localStorage.setItem('forma-hearts', '["sound-b"]')
  })
  await mac.home.reload()
  const all = await (async () => {
    await until('the song is listed', async () => (await projects(mac)).includes('Recorded'))
    return projects(mac)
  })()
  await connect(mac)
  await sync(mac)
  await give(imac, await take(mac))
  await connect(imac)
  await shows(imac, all)
  assert.deepEqual(await imac.home.evaluate(() => JSON.parse(localStorage.getItem('forma-hearts')!).sort()), [
    'sound-a',
    'sound-b',
  ])
  console.log('  first sync')

  // The picture opens on the other computer with its file.
  const there = await open(imac, 'Poster')
  await photoSaved(there)
  await there.getByText('dot', { exact: false }).first().waitFor()
  const media = await there.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const open = indexedDB.open('forma-suite-v1-local')
        open.onsuccess = () => {
          const files = open.result.transaction('files').objectStore('files')
          const keys = files.getAllKeys(),
            rows = files.getAll()
          rows.onsuccess = () =>
            resolve(
              keys.result.flatMap((k, i) => (/^[a-f0-9]{32}:[a-f0-9]{32}$/.test(String(k)) ? [rows.result[i].size] : [])),
            )
        }
      }),
  )
  assert.deepEqual(media, [png.length])

  // Changed on both computers before either heard from the other.
  await rename(there, 'Poster from the iMac')
  const here = await open(mac, 'Poster')
  await photoSaved(here)
  await rename(here, 'Poster from the Mac')
  await sync(imac)
  await sync(mac)
  await cloud(mac, imac)
  await there.close()
  await sync(imac)
  await sync(mac)
  const both = all.filter((n) => n !== 'Poster').concat('Poster from the Mac', 'Poster from the iMac (from iMac)')
  await shows(mac, both)
  await shows(imac, both)
  await card(mac).getByText('was changed on two devices').waitFor()
  await card(mac).getByRole('button', { name: 'OK', exact: true }).click()
  await card(mac).getByText('was changed on two devices').waitFor({ state: 'detached' })
  console.log('  both copies kept')

  // An open editor keeps its copy and is told about the newer one.
  const far = await open(imac, 'Poster from the Mac')
  await photoSaved(far)
  await rename(far, 'Poster final')
  await far.close()
  await sync(imac)
  await cloud(mac, imac)
  await sync(mac)
  await here.getByText('A newer copy of this project arrived from iMac.').waitFor()
  assert.equal(await here.getByText('Poster final').count(), 0)
  await here.getByRole('button', { name: 'Open the newer copy' }).click()
  await here.getByText('Poster final').first().waitFor()
  await here.close()
  console.log('  open editor told')

  // A deletion travels, and the folder can bring the project back.
  mac.home.on('dialog', (d) => d.accept())
  await mac.home.reload()
  await mac.home.getByRole('button', { name: 'Delete Poster final' }).click()
  await until('deleted', async () => !(await projects(mac)).includes('Poster final'))
  await sync(mac)
  await cloud(mac, imac)
  await sync(imac)
  await shows(imac, both.filter((n) => n !== 'Poster from the Mac'))
  await card(imac).getByRole('button', { name: 'Older copies' }).click()
  await imac.home.getByLabel('Search backed up projects').fill('final')
  await imac.home.getByText(/^Deleted /).waitFor()
  if (process.env.TEST_SHOTS) await imac.home.screenshot({ path: '/tmp/backup-restore.png' })
  await imac.home.getByRole('button', { name: 'Bring back Poster final' }).click()
  const link = imac.home.getByRole('link', { name: 'Open it' })
  await link.click()
  await photoSaved(imac.home)
  await imac.home.getByText('Poster final (restored)').first().waitFor()
  await imac.home.getByText('dot', { exact: false }).first().waitFor()
  await imac.home.goto(url)
  console.log('  restored')

  // The song opens there with its recording, exactly as it was.
  const music = await open(imac, 'Recorded')
  await music.locator('.project-name', { hasText: 'Recorded' }).waitFor()
  await music.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  assert.ok(isDeepStrictEqual(await exported(music), original), 'The song changed on its way')
  await music.close()
  if (process.env.TEST_SHOTS) await mac.home.screenshot({ path: '/tmp/backup-card.png', fullPage: true })
  assert.deepEqual(errors, [])
} catch (e) {
  for (const [i, c] of browser.contexts().entries())
    for (const [j, p] of c.pages().entries()) await p.screenshot({ path: '/tmp/backup-' + i + '-' + j + '.png' }).catch(() => {})
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
