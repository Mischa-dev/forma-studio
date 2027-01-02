import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'
import * as Tone from '@tonejs/midi'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const region = (p: Page, name: string) => p.locator('.region', { hasText: name }).first()
async function save(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
async function recover(kind: 'audio' | 'decode' | 'midi') {
  const mic = kind !== 'midi'
  const p = await browser.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?studio')
  await button(p, 'Save or share').waitFor()
  const song = blank()
  song.tracks = Array.from({ length: kind === 'decode' ? 2 : 128 }, (_, i) => makeTrack('piano', i))
  song.tracks[0].clips = [{ id: 'used', name: 'Occupied', start: 0, duration: 4, notes: [] }]
  await p.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Empty lanes.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(p, 'Occupied').waitFor()
  await p.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  const original = await save(p)
  if (mic)
    await p.evaluate((decode) => {
      // Keep an independent copy of what the fake input actually recorded.
      const bytes: Uint8Array<ArrayBuffer>[] = []
      const Real = Worker
      window.Worker = class extends Real {
        constructor(file: string | URL, options?: WorkerOptions) {
          super(file, options)
          if (/encode/.test(String(file))) this.addEventListener('message', (e) => bytes.push(e.data.slice()))
        }
      }
      Reflect.set(window, 'captured', bytes)
      if (decode)
        OfflineAudioContext.prototype.decodeAudioData = async () => {
          throw Error('Synthetic decode failure')
        }
    }, kind === 'decode')
  await button(p, 'Record (R)').click()
  await p.getByLabel('Count-in').selectOption('0')
  await p.getByLabel('Record range').selectOption('0')
  await p
    .locator('.dialog .option')
    .filter({ hasText: mic ? 'Microphone' : 'MIDI or computer' })
    .click()
  await button(p, 'Stop recording').waitFor()
  await p.waitForTimeout(600)
  if (!mic) await p.keyboard.press('a', { delay: 100 })
  await button(p, 'Stop recording').click()
  const dialog = p.getByRole('dialog', { name: 'Save this take' })
  await dialog.getByText(kind === 'decode' ? /can’t read this sound/ : /needs its own track/).waitFor()
  if (kind === 'decode') {
    const pending = p.waitForEvent('dialog')
    await p.evaluate(() => {
      setTimeout(() => location.reload(), 0)
    })
    const warning = await pending
    assert.equal(warning.type(), 'beforeunload')
    await warning.dismiss()
    await p.setViewportSize({ width: 320, height: 568 })
    await p.keyboard.press('Escape')
    await dialog.getByText('Discard permanently').waitFor()
    await button(p, 'Keep this take').click()
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth))
    const download = await button(p, 'Download original audio').boundingBox()
    assert.ok(download && download.height >= 40)
  }
  const get = async () => {
    const [file] = await Promise.all([
      p.waitForEvent('download'),
      button(p, mic ? 'Download original audio' : 'Download MIDI').click(),
    ])
    return readFile(await file.path())
  }
  const bytes = await get()
  assert.ok(bytes.length > 0)
  if (mic) {
    const expected = await p.evaluate(async () =>
      Array.from(new Uint8Array(await new Blob(Reflect.get(window, 'captured')).arrayBuffer())),
    )
    assert.deepEqual(bytes, Buffer.from(expected))
    // A download request is not a receipt. The user could have cancelled
    // their browser's Save As prompt. Escape must still keep the only copy.
    await p.keyboard.press('Escape')
    await dialog.getByText('Discard permanently').waitFor({ timeout: 2500 })
    await button(p, 'Keep this take').click()
    assert.deepEqual(await get(), bytes)
  } else {
    const data = new Midi(bytes)
    assert.deepEqual(
      data.tracks.flatMap((t) => t.notes.map((n) => n.midi)),
      [60],
    )
  }
  await button(p, 'I saved this take').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual((await save(p)).tracks, original.tracks)
  assert.deepEqual(errors, [])
  await p.close()
}
try {
  await recover('audio')
  await recover('decode')
  await recover('midi')
  console.log(
    'PASS · Full-track and decode failures preserve original audio bytes, MIDI and the unchanged project.',
  )
} finally {
  await browser.close()
}
