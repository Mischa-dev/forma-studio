import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Browser, type Page } from 'playwright-core'
import { strToU8, zipSync } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'

// Times the heaviest everyday work in real browser sessions. Computers differ too
// much for fixed limits to catch slowdowns, so pass --base with another built copy
// of Forma. Both run here in turn, and the check fails if this copy is slower.
//
//   npm run test:speed                       report this copy
//   npm run test:speed -- --base ../before   compare with another copy
//   npm run test:speed -- song paint         choose tests
const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf('--' + name)
  return at < 0 ? undefined : args.splice(at, 2)[1]
}
const base = option('base')
const json = option('json')
const rounds = Number(option('rounds') || 3)
// A real slowdown must be clear both as a share and in time a person can feel.
const slower = 1.5
const noticeable = 12

const projectFile = (d: Doc, files: Record<string, Uint8Array> = {}) => ({
  name: d.name + '.forma.zip',
  mimeType: 'application/zip',
  buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ...files }, { level: 0 })),
})
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]

/** Wait until the page has drawn the result of whatever just happened. */
const drawn = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
async function time(page: Page, act: () => Promise<unknown>) {
  const start = performance.now()
  await act()
  await drawn(page)
  return performance.now() - start
}
/**
 * Time until the page stops drawing. Large pictures are drawn once right away
 * and again a moment later, sharper. Both count, or the result would depend on
 * whether the second one happened to start before the clock stopped.
 */
async function timeSettled(page: Page, act: () => Promise<unknown>) {
  const start = performance.now()
  await act()
  const quiet = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let busy = performance.now(),
          last = busy
        const step = () => {
          const now = performance.now()
          if (now - last > 40) busy = now
          last = now
          if (now - busy > 400) done(now - busy)
          else requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }),
  )
  return performance.now() - start - quiet
}
async function repeat(count: number, run: (index: number) => Promise<number>) {
  const values: number[] = []
  // The first turn warms caches and compiled code, so it is not counted.
  for (let i = 0; i <= count; i++) values.push(await run(i))
  return median(values.slice(1))
}
/** Average time between drawn frames. */
const frameTime = (page: Page, ms: number) =>
  page.evaluate(
    (length) =>
      new Promise<number>((done) => {
        let first = 0,
          frames = 0
        const tick = (now: number) => {
          first ||= now
          if (now - first >= length) return done((now - first) / frames)
          frames++
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first()

async function openSong(page: Page, url: string, count: number) {
  const song = JSON.parse(readFileSync('Candy-Circuit.forma', 'utf8'))
  const parts = song.tracks.filter((t: { clips: unknown[] }) => t.clips.length)
  song.name = 'Speed ' + count
  song.tracks = Array.from({ length: count }, (_, i) => ({
    ...parts[i % parts.length],
    id: 'speed-' + i,
    name: 'Part ' + (i + 1),
  }))
  await page.goto(url + '/?studio')
  // The version before may still call it Share.
  await page.getByRole('button', { name: /^(Share|Save or share)$/ }).first().waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: song.name + '.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button(page, 'Mute Part 1').waitFor()
}
async function openDoc(page: Page, url: string, d: Doc, files?: Record<string, Uint8Array>) {
  await page.goto(url + '/?' + d.kind + (d.kind === 'photo' ? '&demo' : ''))
  await page.locator(d.kind === 'video' ? '.vm-frame' : '.s-stage').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles(projectFile(d, files))
  await page.locator('.s-title', { hasText: d.name }).waitFor()
}

const song = (count: number) => async (page: Page, url: string) => {
  await openSong(page, url, count)
  const edit = await repeat(4, () => time(page, () => button(page, 'Mute Part 1').click()))
  await button(page, 'Play (Space)').click()
  await button(page, 'Pause (Space)').waitFor()
  await delay(1500)
  const play = await frameTime(page, 4000)
  await button(page, 'Stop and rewind').click()
  return {
    ['Playing a song with ' + count + ' tracks, per frame']: play,
    ['Muting a track in a song with ' + count + ' tracks']: edit,
  }
}
async function paint(page: Page, url: string) {
  const d = blank('photo', 1600, 1600)
  d.name = 'Speed painting'
  const layer = item('draw', 'Paint', { x: 800, y: 800, w: 1600, h: 1600 })
  layer.strokes = Array.from({ length: 200 }, (_, n) => ({
    id: nano(),
    mode: 'paint' as const,
    color: ['#ff8055', '#79d4f6', '#c0fa69', '#af9aff'][n % 4],
    size: 24 + (n % 5) * 12,
    softness: 0.35,
    opacity: 0.85,
    points: Array.from({ length: 40 }, (_, k) => ({
      x: 100 + k * 35,
      y: 100 + ((n * 137) % 1400) + Math.sin(k / 4 + n) * 60,
    })),
  }))
  d.items = [layer]
  await openDoc(page, url, d)
  await button(page, 'Paint').click()
  await page.keyboard.press('b')
  const stage = (await page.locator('.s-stage').boundingBox())!
  const x = stage.x + stage.width / 2,
    y = stage.y + stage.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  const move = await repeat(3, (i) => time(page, () => page.mouse.move(x + 12 * (i + 1), y + 8 * (i + 1))))
  await page.mouse.up()
  return { 'One brush move on a layer with 200 strokes': move }
}
const pictures: Record<number, [number, number]> = { 1080: [1920, 1080], 2160: [3840, 2160] }
const color = (height: number) => async (page: Page, url: string) => {
  const [w, h] = pictures[height]
  // A page this large is shown at full size, so every pixel really is colored.
  await page.setViewportSize({ width: w + 700, height: h + 300 })
  const d = blank('photo', w, h)
  d.name = 'Speed color'
  d.items = [
    item('shape', 'Sky', {
      x: w / 2,
      y: h / 2,
      w,
      h,
      shape: 'gradient',
      colors: ['#102030', '#e08050', '#f0e0c0'],
      grade: { exposure: 0.2, contrast: 12, saturation: 10, warmth: 8 },
    }),
  ]
  await openDoc(page, url, d)
  await button(page, 'Sky').click()
  await button(page, 'Adjust').click()
  const field = page.getByLabel('Exposure', { exact: true }).last()
  const change = await repeat(4, async (i) => {
    await field.fill(String(0.3 + i / 10))
    return timeSettled(page, () => field.press('Enter'))
  })
  return { ['Changing color on a ' + height + 'p picture']: change }
}
async function video(page: Page, url: string) {
  const footage = new Uint8Array(readFileSync('public/art/drift.webm'))
  const d = blank('video', 1280, 720)
  d.name = 'Speed film'
  const movie = {
    id: nano(),
    name: 'Drift.webm',
    mime: 'video/webm',
    width: 1280,
    height: 720,
    duration: 160 / 24,
    bytes: footage.length,
    hasAudio: false,
  }
  d.sources = [movie]
  const [titles, , picture] = d.lanes
  // A half-hour edit with a cut every three seconds and a title over each shot.
  const frame = { x: 640, y: 360, w: 1280, h: 720 }
  for (let n = 0; n < 600; n++) {
    const at = { start: n * 3, duration: 3 }
    d.items.push(
      item('video', 'Shot ' + (n + 1), {
        ...frame,
        ...at,
        source: movie.id,
        lane: picture.id,
        offset: n % 3,
        grade: { exposure: 0.2, contrast: 8 },
      }),
      item('text', 'Title ' + (n + 1), {
        ...frame,
        ...at,
        lane: titles.id,
        text: 'Shot ' + (n + 1),
        size: 60,
      }),
    )
  }
  await openDoc(page, url, d, { ['media/' + movie.id]: footage })
  await delay(1500)
  const step = await repeat(6, () => time(page, () => page.keyboard.press('ArrowRight')))
  await page.keyboard.press('Space')
  await delay(1500)
  const play = await frameTime(page, 4000)
  await page.keyboard.press('Space')
  return {
    'Playing a half-hour film with 600 shots, per frame': play,
    'Stepping one frame in a half-hour film': step,
  }
}
const tests: Record<string, (page: Page, url: string) => Promise<Record<string, number>>> = {
  'song-32': song(32),
  'song-100': song(100),
  paint,
  'color-1080': color(1080),
  'color-4k': color(2160),
  video,
}

const chosen = Object.keys(tests).filter((name) => !args.length || args.some((a) => name.startsWith(a)))
if (!chosen.length) throw Error('No matching speed test. Choose from ' + Object.keys(tests).join(', ') + '.')

async function serve(folder: string, port: number) {
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: folder,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      FORMA_DATA: '',
      FORMA_HOME_CONFIG: '',
      PUBLIC_ORIGIN: '',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const url = 'http://127.0.0.1:' + port
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('Forma did not start from ' + folder)
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      return { url, server }
    await delay(150)
  }
  throw Error('Forma did not become ready from ' + folder)
}
type Samples = Map<string, number[]>
async function measure(browser: Browser, url: string, name: string, into: Samples) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(20000)
  // tsx wraps named functions in a helper that the page doesn't have.
  await page.addInitScript('globalThis.__name ??= (fn) => fn')
  try {
    for (const [label, value] of Object.entries(await tests[name](page, url)))
      into.set(label, [...(into.get(label) || []), value])
    if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/speed-' + name + '.png' })
  } catch (e) {
    await page.screenshot({ path: '/tmp/speed-fail.png' }).catch(() => {})
    throw e
  } finally {
    await page.close()
  }
}

/** The best round is the one least disturbed by whatever else the computer was doing. */
function results() {
  return [...now].map(([label, values]) => {
    const after = Math.min(...values)
    const earlier = before.get(label)
    const was = earlier && Math.min(...earlier)
    const slow = was !== undefined && after > was * slower && after - was > noticeable
    return { label, was, now: after, slow }
  })
}

const servers: ChildProcess[] = []
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const now: Samples = new Map(),
  before: Samples = new Map()
try {
  const port = Number(process.env.TEST_PORT || 34700)
  const here = await serve(process.cwd(), port)
  servers.push(here.server)
  const there = base ? await serve(resolve(base), port + 1) : undefined
  if (there) servers.push(there.server)
  const run = async (name: string) => {
    for (let round = 0; round < rounds; round++) {
      console.log(name + ' · round ' + (round + 1) + ' of ' + rounds)
      // Swap who goes first, so a computer that warms up or slows down favors neither.
      const turns = [async () => measure(browser, here.url, name, now)]
      if (there)
        turns.push(async () => {
          // An older copy may lack something this test needs. That is not a slowdown.
          await measure(browser, there.url, name, before).catch((e) => {
            console.log('Could not measure the earlier copy: ' + (e as Error).message.split('\n')[0])
          })
        })
      for (const turn of round % 2 ? turns.reverse() : turns) await turn()
    }
  }
  for (const name of chosen) {
    const labels = new Set(now.keys())
    await run(name)
    // One busy moment on the computer can look like a slowdown, so measure again before saying so.
    if (results().some((r) => r.slow && !labels.has(r.label))) await run(name)
  }
} finally {
  await browser.close()
  for (const server of servers)
    if (server.exitCode === null) {
      server.kill()
      await once(server, 'exit')
    }
}

const rows = results()
const ms = (n?: number) => (n === undefined ? '–' : n.toFixed(n < 100 ? 1 : 0) + ' ms')
const table = [
  '| Test | ' + (base ? 'Before | ' : '') + 'Now | |',
  '| --- | ' + (base ? '--- | ' : '') + '--- | --- |',
  ...rows.map(
    (r) =>
      '| ' +
      r.label +
      ' | ' +
      (base ? ms(r.was) + ' | ' : '') +
      ms(r.now) +
      ' | ' +
      (r.slow ? 'Slower' : r.was && r.was > r.now * slower && r.was - r.now > noticeable ? 'Faster' : '') +
      ' |',
  ),
].join('\n')
console.log('\n' + table)
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Speed\n\n' + table + '\n')
if (json) writeFileSync(json, JSON.stringify(rows, null, 2) + '\n')
const slow = rows.filter((r) => r.slow)
if (slow.length) throw Error('Slower than before · ' + slow.map((r) => r.label).join(', '))
