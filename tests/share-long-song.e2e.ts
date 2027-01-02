// A song with more sound than a session holds is shared as smaller copies. Recording
// says which input it uses, and what was kept when the input disappears.
import { strict as assert } from 'node:assert'
import { chromium, type Page } from 'playwright-core'
import { blank, makeTrack } from '../src/music'
import { masterWav } from '../src/mastering'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
async function open(song: object, ready: string, before?: (p: Page) => Promise<unknown>) {
  const p = await browser.newPage()
  await before?.(p)
  p.setDefaultTimeout(40000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?studio')
  await button(p, 'Save or share').waitFor()
  await p.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Long.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button(p, ready).waitFor()
  return p
}
try {
  const rate = 44100,
    seconds = 200
  let seed = 7
  const noise = Float32Array.from({ length: rate * seconds }, (_, i) => {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647 - 0.5) * 0.3 * Math.abs(Math.sin(i / 9000))
  })
  const wav = await masterWav({ length: noise.length, sampleRate: rate, numberOfChannels: 2, getChannelData: () => noise })
  const audio = 'data:audio/wav;base64,' + Buffer.from(await wav.arrayBuffer()).toString('base64')
  assert.ok(audio.length > 33 * 1024 * 1024)
  const song = blank()
  song.tracks = [{ ...makeTrack('audio'), name: 'Long take', clips: [{ id: 'long', name: 'Long take', start: 0, duration: 400, notes: [], audio }] }]
  const one = await open(song, 'Arm Long take for recording')
  await one.locator('.region', { hasText: 'Long take' }).first().waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await one.getByText('The originals are in Version history').waitFor()
  const two = await browser.newPage()
  two.setDefaultTimeout(40000)
  await two.goto(one.url())
  await two.locator('.region', { hasText: 'Long take' }).first().waitFor()
  await one.getByText('2 connected').waitFor()
  await one.keyboard.press('Escape')
  await button(one, 'Close dialog').click({ timeout: 2000 }).catch(() => {})
  await button(one, 'File menu').click()
  await button(one, 'Version history').click()
  await one.getByText(/Before sharing/).first().waitFor()
  await two.close()
  await one.close()

  const short = blank()
  short.tracks = [{ ...makeTrack('audio'), name: 'Voice' }]
  // The saved input is read once, so it has to be there before the page opens.
  const p = await open(short, 'Arm Voice for recording', (p) =>
    p.addInitScript(() => {
      localStorage.setItem('forma-recording-input', JSON.stringify({ device: 'unplugged', label: 'My interface' }))
      const media = navigator.mediaDevices
      const real = media.getUserMedia.bind(media)
      media.getUserMedia = async (c) => {
        const stream = await real(c)
        Reflect.set(window, 'mic', stream.getAudioTracks()[0])
        return stream
      }
    }),
  )
  await button(p, 'Arm Voice for recording').click()
  await button(p, 'Record (R)').click({ button: 'right' })
  const pick = button(p, 'Choose and test an input')
  const gone = p.getByText(/The input you chose isn’t connected/)
  await pick.or(gone).first().waitFor()
  if (await pick.isVisible()) await pick.click()
  await gone.first().waitFor()
  await p.getByLabel('Count-in').selectOption('2')
  await p.locator('.dialog .option').filter({ hasText: 'Microphone' }).click()
  await p.locator('.counter').filter({ hasText: 'IN' }).waitFor()
  await p.evaluate(() => (Reflect.get(window, 'mic') as MediaStreamTrack).dispatchEvent(new Event('ended')))
  await p.getByText(/during the count-in, so nothing was recorded/).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS long songs fit in a session, and recording says what it used and kept')
} finally {
  await browser.close()
}
