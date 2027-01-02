import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}

async function fill(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}
import { writeFile } from 'node:fs/promises'
import { story } from '../src/suite/shotPlan'
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await file.path())
}
async function noOverflow(cls: string) {
  const q = await page.locator(cls).evaluate((el) => [el.scrollWidth, el.clientWidth])
  assert.ok(q[0] <= q[1] + 1, cls + ' overflows ' + q)
}

import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
async function compact(name: string) {
  await page.setViewportSize({ width: 360, height: 740 })
  await noOverflow('dialog[open] .s-modal-body')
  await shot(name + '-mobile')
  await page.setViewportSize({ width: 1330, height: 828 })
}
const dialog = page.locator('dialog[open]')
const press = (name: string) => dialog.getByRole('button', { name, exact: true }).click()
async function media(name: string) {
  await page
    .locator('.suite>input[type=file]')
    .first()
    .setInputFiles('public/art/' + name)
  await click('Play & trim')
  await dialog.waitFor()
}
try {
  await page.addInitScript(() => {
    const Base = Audio
    window.Audio = class extends Base {
      constructor(src?: string) {
        super(src)
        Object.assign(window, { deckSound: this })
      }
    }
  })
  await page.goto(url + '/?board')
  await page.locator('.s-title').waitFor()
  await media('drift.webm')
  await label('Shot count').selectOption('3')
  await press('Play reference')
  await page.waitForFunction(() => document.querySelector('video')!.currentTime > 0.45)
  await press('Pause reference')
  await press('Set poster')
  await shot('deck-video')
  await compact('deck-video')
  await press('Create storyboard')
  await dialog.waitFor({ state: 'detached', timeout: 45000 })
  await saved()
  const stills = await archive()
  assert.equal(story(stills).length, 3)
  assert.ok((stills.items.find((i) => i.type === 'video')?.poster || 0) > 0.35)
  await shot('deck-stills')
  await click('Record voice memo')
  await label('Memo name').fill('Take two')
  await press('Start recording')
  await page.waitForFunction(() => document.querySelector('.bd-mic b')?.textContent?.startsWith('00:01'))
  await press('Stop recording')
  await label('Memo preview').waitFor()
  await shot('deck-memo')
  await press('Pin memo')
  await dialog.waitFor({ state: 'detached' })
  await saved()
  assert.ok(
    (await archive()).items.some(
      (i) => i.type === 'audio' && i.name.includes('Take two') && i.duration > 0.5,
    ),
  )
  await click('Media shelf')
  await label('Import shelf files').setInputFiles('public/art/signal.ogg')
  await page.getByText('Add credits', { exact: true }).click()
  await press('Edit credits')
  await label('Creator or credit line').fill('Studio test')
  await label('License or permission').fill('Fixture')
  await press('Save credits')
  await page.getByText('Credits saved.').waitFor()
  await press('Use in Boards')
  await dialog.waitFor({ state: 'detached' })
  await click('Play & trim')
  await dialog.waitFor()
  await fill('In', '1')
  await fill('Out', '7')
  await press('Use as soundtrack')
  await fill('Fade out', '0.4')
  await press('Play reference')
  await page.waitForFunction(() => document.querySelector('dialog audio')!.currentTime > 1.3)
  await press('Pause reference')
  await shot('deck-song')
  await compact('deck-song')
  await press('Time shots to music')
  await press('Analyze')
  await dialog.getByText(/tempo confidence/).waitFor()
  await shot('deck-timing')
  await compact('deck-timing')
  await press('Even')
  await press('Rewind music')
  await press('Play music')
  await page.waitForFunction(() => document.querySelector('dialog audio')!.currentTime > 1.6)
  await page.keyboard.press('t')
  await btn('Tap cut 2 / 2').waitFor()
  await press('Pause music')
  await press('Apply timing')
  await dialog.waitFor({ state: 'detached' })
  await saved()
  const board = await archive()
  const cards = story(board)
  assert.ok(cards[0].duration > 0.5 && cards[0].duration < 1.95)
  assert.ok(Math.abs(cards.reduce((t, q) => q.duration + t, 0) - 6) < 0.001)
  assert.equal(board.score?.fade, 0.4)
  assert.equal(board.items.find((i) => i.id === board.score?.item)?.offset, 1)
  await page.reload()
  await click('Play storyboard')
  await page.waitForFunction(() => {
    const sound = (window as any).deckSound
    return sound && !sound.paused && sound.currentTime > 1.4 && sound.volume > 0
  })
  await click('Mute soundtrack')
  await page.waitForFunction(() => (window as any).deckSound.paused)
  await click('Unmute soundtrack')
  await page.waitForFunction(() => !(window as any).deckSound.paused)
  await shot('deck-story')
  await click('Stop presenting')
  await click('Save or share')
  await click('Send to workspace')
  await dialog.getByText(/Include soundtrack/).waitFor()
  await label('Frames per second').selectOption('30')
  await click('Build animatic in Video')
  await page.waitForURL(/\?video/, { timeout: 45000 })
  await page.locator('.vm-frame').waitFor({ timeout: 45000 })
  await saved()
  await shot('deck-animatic')
  const video = await archive()
  assert.equal(video.items.filter((i) => i.type === 'image').length, 3)
  assert.equal(video.items.filter((i) => i.type === 'audio').length, 1)
  const audio = video.items.find((i) => i.type === 'audio')!
  assert.equal(video.sources.find((x) => x.id === audio.source)?.credit?.creator, 'Studio test')
  assert.equal(audio.offset, 1)
  assert.equal(audio.duration, 6)
  assert.equal(audio.audioOut, 0.4)
  assert.equal(video.lanes.find((i) => i.id === audio.lane)?.name, 'Soundtrack')
  assert.equal(video.markers[1].at, cards[0].duration)
  await click('Save or share')
  await click('WebM')
  await label('Frame size').selectOption('540p')
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), click('Export WebM')])
  const tmp = await mkdtemp(join(tmpdir(), 'forma-deck-'))
  try {
    const path = join(tmp, 'movie.webm')
    await dl.saveAs(path)
    if (process.env.TEST_SHOTS) await dl.saveAs('/tmp/deck.webm')
    const info = JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_streams',
        '-show_format',
        '-of',
        'json',
        path,
      ]).toString(),
    )
    assert.equal(info.streams.length, 2)
    assert.ok(Math.abs(+info.format.duration - 6) < 0.05)
    const pcm = (path: string, from: number, seconds: number) =>
      new Float32Array(
        Uint8Array.from(
          execFileSync('ffmpeg', [
            '-v',
            'error',
            '-i',
            path,
            '-ss',
            String(from),
            '-vn',
            '-ac',
            '1',
            '-ar',
            '12000',
            '-t',
            String(seconds),
            '-f',
            'f32le',
            '-',
          ]),
        ).buffer,
      )
    const a = pcm(path, 0, 6),
      src = pcm('public/art/signal.ogg', 1, 6)
    const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
    assert.ok(rms(a) > 0.005 && rms(a.slice(-480)) < rms(src.slice(-480)) * 0.25)
    let best = 0
    let lag = 0
    for (let n = -400; n < 600; n++) {
      let sum = 0,
        energy = 0,
        side = 0
      for (let i = 400; i < 40000; i += 3) {
        sum += a[i] * src[i + n]
        energy += a[i] * a[i]
        side += src[i + n] * src[i + n]
      }
      const corr = sum / Math.sqrt(energy * side)
      if (corr > best) {
        best = corr
        lag = n
      }
    }
    assert.ok(best > 0.95 && Math.abs(lag) <= 12, 'check source offset · ' + best + ' lag ' + lag)
    const frames = (path: string, time: number) =>
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-ss',
        time.toFixed(4),
        '-i',
        path,
        '-frames:v',
        '1',
        '-an',
        '-vf',
        'scale=96:54',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ])
    const diff = (a: Buffer, b: Buffer) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length
    for (const mark of video.markers.slice(1)) {
      const left = frames(path, mark.at - 0.1),
        right = frames(path, mark.at + 0.1)
      assert.ok(diff(left, right) > 1, 'visible cut at ' + mark.at)
    }
    console.log('Verified 6s movie, timed cuts, fade and audio correlation', best.toFixed(3))
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS · playable references, poster, video storyboard, voice memo, score, tap timing, preview and editable Video export.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/deck-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-1300))
  throw e
} finally {
  await browser.close()
}
