// Master a real song, and check the exported file against what the window promised.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { analyze } from '../src/mastering'
import { pcm } from './stemCheck.mjs'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(60000)
  await page.goto(url + '/?studio')
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).first()
  await button('Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles('Candy-Circuit.forma')
  await button('Mute Chords').waitFor()

  async function wav() {
    await button('Save or share').click()
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Stereo WAV/ }).click()])
    const sound = pcm(await readFile((await file.path())!))
    const found = await analyze({
      sampleRate: sound.rate,
      length: sound.sides[0].length,
      numberOfChannels: 2,
      getChannelData: (ch) => Float32Array.from(sound.sides[ch]),
    })
    return { lufs: found.loudness(), peak: found.peakDb }
  }
  const before = await wav()

  await button('Save or share').click()
  await page.getByRole('button', { name: /^Master the song first/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Master your song' })
  const choose = (name: string | RegExp) => dialog.getByRole('button', { name }).first()
  const apply = choose('Use this master')
  const ready = () => page.waitForFunction(() => [...document.querySelectorAll('.mastering button')].some((b) => b.textContent === 'Use this master' && !(b as HTMLButtonElement).disabled))
  const numbers = async (row: number) => (await dialog.locator('tbody tr').nth(row).locator('td').allInnerTexts()).map((t) => parseFloat(t.replace('−', '-')))
  const began = Date.now()
  await ready()
  console.log('first master took', Date.now() - began, 'ms')
  // What it calls "before" is the song exactly as it exported.
  assert.ok(Math.abs((await numbers(0))[0] - before.lufs) < 0.15, 'before ' + (await numbers(0)) + ' / ' + before.lufs)
  assert.ok(Math.abs((await numbers(1))[0] - before.peak) < 0.3, 'before peak ' + (await numbers(1)) + ' / ' + before.peak)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-1.png' })

  await choose('Listen').click()
  const position = async () => +(await dialog.getByRole('slider', { name: 'Position' }).inputValue())
  const start = await position()
  await choose('Before').click()
  await page.waitForTimeout(700)
  await choose('Mastered').click()
  await dialog.getByRole('checkbox').uncheck()
  assert.ok((await position()) > start, 'the song plays')
  for (const [style, strength, loud, target] of [
    ['Warm', 'Strong', 'Loud', -11],
    ['Wide', 'Light', 'Streaming', -14],
    ['Punchy', 'Normal', 'Streaming', -14],
  ] as const) {
    await choose(new RegExp('^' + style)).click()
    await choose(strength).click()
    await dialog.getByRole('button', { name: loud, exact: true }).click()
    await page.waitForTimeout(200)
    await ready()
    const [, lufs] = await numbers(0),
      [, peak] = await numbers(1)
    console.log(style, strength, target, '->', lufs, 'LUFS', peak, 'dB')
    const short = (await dialog.locator('.mastering-note').innerText()).includes('as loud as it gets')
    assert.ok(short ? lufs < target : Math.abs(lufs - target) <= 0.35, style + ' ' + lufs)
    assert.ok(peak <= -1)
  }
  const promised = [(await numbers(0))[1], (await numbers(1))[1]]
  await apply.click()
  await choose('Export the song').waitFor()
  await choose('Close').click()
  const after = await wav()
  assert.ok(Math.abs(after.lufs - promised[0]) < 0.15, 'exported ' + after.lufs + ', promised ' + promised[0])
  assert.ok(after.peak <= -0.95, 'peak ' + after.peak)

  // The MP3 is the same finished song.
  await button('Save or share').click()
  const [small] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^MP3/ }).click()])
  const sides = await page.evaluate(async (file) => {
    const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0))
    const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes.buffer)
    return [0, 1].map((ch) => {
      const raw = new Uint8Array(b.getChannelData(ch).buffer)
      let text = ''
      for (let n = 0; n < raw.length; n += 32768) text += String.fromCharCode(...raw.subarray(n, n + 32768))
      return btoa(text)
    })
  }, (await readFile((await small.path())!)).toString('base64'))
  const heard = sides.map((side) => new Float32Array(Uint8Array.from(Buffer.from(side, 'base64')).buffer))
  const mp3 = await analyze({ sampleRate: 44100, length: heard[0].length, numberOfChannels: 2, getChannelData: (ch) => heard[ch] })
  console.log('mastered WAV', after.lufs, 'LUFS, MP3', mp3.loudness(), 'LUFS,', mp3.peakDb, 'dB')
  assert.ok(Math.abs(mp3.loudness() - after.lufs) < 0.2, 'MP3 ' + mp3.loudness() + ', WAV ' + after.lufs)

  // Nothing is stacked, and it can come off again.
  await button('Save or share').click()
  await page.getByRole('button', { name: /^Mastered · Punchy/ }).click()
  await ready()
  assert.ok(Math.abs((await numbers(0))[0] - before.lufs) < 0.15)
  await choose('Take mastering off').click()
  const again = await wav()
  assert.ok(Math.abs(again.lufs - before.lufs) < 0.05 && Math.abs(again.peak - before.peak) < 0.1)
  await button(/^Undo/).click()
  assert.ok(Math.abs((await wav()).lufs - after.lufs) < 0.05)
  assert.deepEqual(errors, [])
  console.log('PASS mastering matches what it promised, and comes off again')
} finally {
  await browser.close()
}
