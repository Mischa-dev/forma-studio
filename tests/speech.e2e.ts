// Run against a local, built server with the Base files installed. No model
// is downloaded by this test. FFmpeg with the Flite filter supplies synthetic speech.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item } from '../src/suite/model'
const audio = execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  "flite=text='A quiet song begins at night. Leave the window open and play the music. Listen, and sing with me.':voice=slt",
  '-ar',
  '16000',
  '-ac',
  '1',
  '-f',
  'wav',
  'pipe:1',
])
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
const errors: string[] = [],
  fetches: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log(msg.text().slice(0, 190))
})
page.on('request', (req) => {
  if (req.url().startsWith('http')) fetches.push(req.url())
})
page.setDefaultTimeout(15000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).last()
const click = (name: string) => btn(name).click()
const shot = async (id: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/sub-speech-' + id + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).last()
const d = blank('video', 640, 360)
d.name = 'At night'
const id = nano()
d.sources.push({
  id,
  mime: 'audio/wav',
  name: 'Narration.wav',
  duration: 5.975,
  width: 0,
  height: 0,
  bytes: audio.length,
  hasAudio: true,
})
d.items.push(item('audio', 'Narration', { lane: d.lanes.at(-1)!.id, duration: 5.975, source: id }))
const buffer = Buffer.from(
  zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: audio }, { level: 0 }),
)
try {
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'At night.forma.zip', mimeType: 'application/zip', buffer })
  await page.locator('.s-title', { hasText: d.name }).waitFor()
  await page.keyboard.press('Shift+c')
  await click('Speech')
  await shot('main')
  assert.equal(fetches.filter((url) => url.includes('.wasm') || url.includes('/speech/')).length, 0)
  for (let n = 0; n < 2; n++) {
    await click('Transcribe on device')
    await Promise.race([
      btn('Add caption track').waitFor({ timeout: 70000 }),
      page
        .locator('.sub-right [role=alert]')
        .waitFor({ timeout: 70000 })
        .then(async () => {
          throw Error(await page.locator('.sub-right [role=alert]').innerText())
        }),
    ])
    const decoded = await page
      .locator('.sub-phrase textarea')
      .evaluateAll((arr) => arr.map((el) => (el as HTMLTextAreaElement).value).join(' '))
    console.log('Browser transcript', decoded)
    assert.match(decoded, /song begins at night/i)
    assert.match(decoded, /window open/i)
    assert.match(decoded, /sing with me/i)
    assert.equal(fetches.filter((v) => v.includes('/speech/')).length, 4)
    assert.ok(fetches.every((v) => new URL(v).origin === new URL(url).origin))
    if (n === 0) {
      await shot('review')
      await click('Start over')
      await btn('Remove saved speech model').waitFor()
    }
  }
  await label('Transcript line 1').fill('A quiet song begins at night.')
  await click('Add caption track')
  await label('Line text').waitFor()
  assert.equal(await label('Line text').inputValue(), 'A quiet song begins at night.')
  await click('Speech')
  await click('Remove saved speech model')
  await label('Load from').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · On-device multilingual model, real speech, cache reuse, correction, track placement and removal.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/sub-speech-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
}
