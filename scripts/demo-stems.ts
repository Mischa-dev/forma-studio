// Records the demo's example stems from one of Forma's own songs. Needs ffmpeg.
// npm run demo-stems
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { exampleSong, stemNames } from '../src/demo/stems'

const port = '34723',
  url = 'http://127.0.0.1:' + port
const env: NodeJS.ProcessEnv = { ...process.env, PORT: port, HOST: '127.0.0.1', FORMA_DATA: '' }
delete env.FORMA_INVITE_CODE
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--dev'], { env, stdio: 'ignore' })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const work = mkdtempSync(join(tmpdir(), 'forma-stems-'))
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok).catch(() => false)) break
    await new Promise((r) => setTimeout(r, 150))
  }
  const page = await browser.newPage()
  page.setDefaultTimeout(600000)
  await page.goto(url)
  const zip = await page.evaluate(async (pack) => {
    const [{ startSong }, { stems }] = await Promise.all(
      ['templates', 'stems'].map((name) => import('/src/' + name + '.ts')),
    )
    const song = startSong(pack)
    song.tracks = song.tracks.filter((t: { clips: unknown[] }) => t.clips.length)
    const file: Blob = await stems(song, () => {})
    return new Promise<string>((done) => {
      const reader = new FileReader()
      reader.onload = () => done(String(reader.result).split(',')[1])
      reader.readAsDataURL(file)
    })
  }, exampleSong)
  const files = Object.entries(unzipSync(Buffer.from(zip, 'base64')))
  rmSync('demo', { recursive: true, force: true })
  mkdirSync('demo')
  for (const name of stemNames) {
    const wave = files.find(([file]) => file.includes(name))
    if (!wave) throw Error('No stem called ' + name + ' in ' + files.map(([file]) => file).join(', '))
    writeFileSync(join(work, 'stem.wav'), wave[1])
    // The song's own title goes in the name, as in a download from another studio.
    const to = join('demo', exampleSong + ' - ' + name + '.mp3')
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(work, 'stem.wav'), '-map_metadata', '-1', '-b:a', '128k', to])
  }
  console.log('Saved ' + stemNames.length + ' stems in demo/')
} finally {
  await browser.close()
  server.kill()
  rmSync(work, { recursive: true, force: true })
}
