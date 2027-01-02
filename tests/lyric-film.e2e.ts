import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { type Doc, blank, item, nano } from '../src/suite/model'
import { wordTimes } from '../src/suite/karaoke'
import { addCues } from '../src/video/cues'
import { caption } from '../src/video/timeline'
import { setLine } from '../src/lyrics/timing'
import { button } from './phraseSession'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
// Nothing here may reach for the real model.
await page.route(/huggingface|\/speech\//, (r) => r.abort())
const click = (n: string) => button(page, n).click()
const read = async () => {
  await click('File menu')
  const [file] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  return JSON.parse(strFromU8(unzipSync(await readFile(await file.path()))['project.json'])) as Doc
}
const load = async (d: Doc, media: Record<string, Uint8Array>) => {
  const buffer = Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ...media }, { level: 0 }))
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Song.forma', mimeType: 'application/zip', buffer })
  await page.locator('.s-title', { hasText: d.name }).waitFor()
}

// A song of 12 seconds: one tone for each word.
const words = [
  ['Paper boats on silver water', 1, 0.4],
  ['Carry every word I wrote', 4, 0.45],
  ['Paper boats on silver water', 7.5, 0.5],
] as const
const rate = 16000
const sound = new Uint8Array(44 + 12 * rate * 2),
  view = new DataView(sound.buffer)
sound.set(strToU8('RIFF'), 0)
view.setUint32(4, sound.length - 8, true)
sound.set(strToU8('WAVEfmt '), 8)
view.setUint32(16, 16, true)
view.setUint16(20, 1, true)
view.setUint16(22, 1, true)
view.setUint32(24, rate, true)
view.setUint32(28, rate * 2, true)
view.setUint16(32, 2, true)
view.setUint16(34, 16, true)
sound.set(strToU8('data'), 36)
view.setUint32(40, sound.length - 44, true)
for (const [text, from, step] of words)
  text.split(' ').forEach((_, k) => {
    for (let i = 0; i < 0.3 * rate; i++)
      view.setInt16(44 + (Math.round((from + k * step) * rate) + i) * 2, 9000 * Math.sin(i * 0.17) * (1 - i / 4800), true)
  })
const id = nano()
const song = blank('video')
song.name = 'Silver water'
song.sources.push({
  id,
  mime: 'audio/wav',
  name: 'Silver water.wav',
  duration: 12,
  width: 0,
  height: 0,
  bytes: sound.length,
  hasAudio: true,
})
song.items.push(item('audio', 'Silver water', { lane: song.lanes.at(-1)!.id, duration: 12, source: id }))
const media = { ['media/' + id]: sound }
const lines = words.map(([text, from, step]) => {
  const times = text.split(' ').map((_, k) => from + k * step)
  return setLine(caption(song, 'x', text, from, 2), times, times.at(-1)! + 0.5, song.fps)
})
const timed = { ...addCues(song, lines, undefined, 'Lyric timing').doc, name: 'Silver water timed' }
const film = (d: Doc) => d.items.filter((i) => d.lanes.find((l) => l.id === i.lane)!.name.includes(' · '))
const timing = (d: Doc) =>
  d.items
    .filter((i) => d.lanes.find((l) => l.id === i.lane)!.name === 'Lyric timing')
    .sort((a, b) => a.start - b.start)

try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video')
  await page.locator('.vm-frame').waitFor()
  await load(song, media)
  const box = page.getByRole('dialog', { name: 'Lyric film' })
  await click('Lyric film')
  // A song alone: the words come first.
  const start = box.getByRole('button', { name: 'Time the lyrics' })
  assert(await start.isDisabled())
  assert(await box.getByRole('button', { name: '2 Timing' }).isDisabled())
  await box.getByLabel('Lyrics', { exact: true }).fill('Бумажный кораблик\nПлывёт по воде')
  await box.getByText('can’t hear words in this alphabet').waitFor()
  assert(await start.isDisabled())
  await box
    .getByLabel('Open lyrics file')
    .setInputFiles({ name: 'words.txt', mimeType: 'text/plain', buffer: Buffer.from(words.map((w) => w[0]).join('\n')) })
  await box.getByText('3 lines').waitFor()
  // Without the model, a plain message and nothing changed.
  await start.click()
  await box.getByRole('alert').filter({ hasText: 'couldn’t download' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await read()).items.length, 1)

  await load(timed, media)
  await click('Lyric film')
  await box.getByRole('status').filter({ hasText: /^3 lines$/ }).waitFor()
  await box.getByRole('button', { name: /Carry every word/ }).click()
  const word = box.getByRole('slider', { name: 'Start of “every”' })
  const at = async () => Number(await word.getAttribute('aria-valuenow'))
  assert(Math.abs((await at()) - 4.45) < 0.002)
  await word.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert(Math.abs((await at()) - 4.49) < 0.002, 'Arrow keys must move a word')
  const spot = (await word.boundingBox())!
  await page.mouse.move(spot.x + 2, spot.y + 12)
  await page.mouse.down()
  await page.mouse.move(spot.x + 32, spot.y + 12, { steps: 4 })
  await page.mouse.up()
  const dragged = await at()
  assert(dragged > 4.55 && dragged < 4.9, 'Dragging must move a word, got ' + dragged)
  await box.getByText('2 words here').waitFor({ state: 'detached' })
  await box.getByText('1 word here is where you put it').waitFor()
  // One drag is one step back.
  await box.getByRole('button', { name: 'Undo' }).click()
  assert(Math.abs((await at()) - 4.49) < 0.002)

  // The last word and the end of the line move past where the line ended.
  const tail = box.getByRole('slider', { name: 'End of the line' })
  const ended = Number(await tail.getAttribute('aria-valuenow'))
  await tail.focus()
  for (let k = 0; k < 3; k++) await page.keyboard.press('Shift+ArrowRight')
  assert(Math.abs(Number(await tail.getAttribute('aria-valuenow')) - ended - 0.3) < 0.05, 'The end of a line must move')

  // A word added and taken away again costs the others nothing.
  const typed = box.getByLabel('Words of the line')
  const places = () => box.locator('.lf-word').evaluateAll((all) => all.map((e) => Number(e.getAttribute('aria-valuenow'))))
  const was = await places()
  await typed.fill('Carry every single word I wrote')
  assert.equal((await places()).length, 6)
  assert.equal((await places())[1], was[1])
  await typed.fill('Carry every word I wrote')
  assert.deepEqual(await places(), was)

  // Tap a whole line in time.
  await box.getByRole('button', { name: 'Tap the words' }).click()
  for (const w of ['Carry', 'every', 'word', 'I', 'wrote']) {
    await box.getByRole('button', { name: 'Tap “' + w + '”' }).waitFor()
    await page.waitForTimeout(180)
    await page.keyboard.press('Space')
  }
  await box.getByRole('button', { name: 'Tap the words' }).waitFor()
  await box.getByText('5 words here are where you put them').waitFor()

  // Three looks, each made of clips that stay editable.
  const counts: Record<string, number> = {}
  for (const style of ['Poster', 'Love letter', 'Night drive']) {
    if (style !== 'Poster') await click('Lyric film')
    await box.getByRole('button', { name: '3 Look' }).click()
    assert.equal(await box.getByLabel('Song name').inputValue(), 'Silver water timed')
    await box.getByRole('radio', { name: style }).click()
    await box.getByRole('button', { name: /^Make (the film|it again)$/ }).click()
    await box.waitFor({ state: 'detached' })
    const d = await read(),
      clips = film(d)
    counts[style] = clips.length
    assert(clips.length > 10)
    assert(d.lanes.filter((l) => l.name.includes(' · ')).every((l) => l.name.startsWith(style + ' · ')))
    assert(d.lanes.find((l) => l.name === 'Lyric timing')!.mute, 'The timing track must be hidden')
    assert(clips.every((i) => i.start >= 0 && i.start + i.duration <= 12.001))
    const colors = await page.locator('canvas.vm-frame').evaluate((c: HTMLCanvasElement) => {
      const p = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      const seen = new Set<number>()
      for (let k = 0; k < p.length; k += 4 * 97) seen.add((p[k] >> 4) * 256 + (p[k + 1] >> 4) * 16 + (p[k + 2] >> 4))
      return seen.size
    })
    assert(colors > 1 || style === 'Poster', style + ' must draw something')
  }
  assert(counts.Poster > 15)

  // Moving a word afterwards carries the finished film along.
  const before = await read()
  await click('Lyric film')
  await box.getByRole('button', { name: '2 Timing' }).click()
  await box.getByRole('button', { name: /Carry every word/ }).click()
  await box.getByRole('slider', { name: 'Start of “wrote”' }).focus()
  await page.keyboard.press('Shift+ArrowRight')
  await box.getByLabel('Words of the line').fill('Carry every word I sang')
  await page.keyboard.press('Escape')
  const after = await read()
  const line = timing(after)[1],
    shown = film(after).find((i) => i.group === line.id && i.type === 'caption')!
  assert.equal(shown.text, 'Carry every word I sang')
  assert.equal(film(after).length, film(before).length)
  const a = wordTimes(line),
    b = wordTimes(shown)
  assert(a.every((t, k) => Math.abs(t - b[k]) < 0.01), 'The film must follow the timing')
  assert(a[4] - wordTimes(timing(before)[1])[4] > 0.05)
  assert.deepEqual(errors, [])
  console.log('Lyric film passed')
} catch (e) {
  await page.screenshot({ path: '/tmp/lyric-film-failure.png' }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
