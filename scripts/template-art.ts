// Redraws the thumbnails on the start screen from the templates themselves.
// npm run template-art
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'

const port = '34719',
  url = 'http://127.0.0.1:' + port
const env: NodeJS.ProcessEnv = { ...process.env, PORT: port, HOST: '127.0.0.1', FORMA_DATA: '' }
delete env.FORMA_INVITE_CODE
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--dev'], {
  env,
  stdio: 'ignore',
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok).catch(() => false)) break
    await new Promise((r) => setTimeout(r, 150))
  }
  const page = await browser.newPage()
  await page.goto(url + '/?photo&demo') // Loads the fonts that the templates use.
  await page.locator('.s-stage').waitFor({ timeout: 60000 })
  const art = await page.evaluate(async () => {
    const [{ templates }, { Session }, { Workbench }, { snapshot }, { docSchema }] = await Promise.all(
      ['start/visual', 'suite/session', 'suite/workbench', 'sdk/capture', 'suite/model'].map(
        (name) => import('/src/' + name + '.ts'),
      ),
    )
    await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})))
    const result: [string, string][] = []
    for (const template of Object.values(templates).flat() as import('../src/start/visual').Template[]) {
      const doc = docSchema.parse(template.make())
      const w = new Workbench(new Session(doc))
      const picture: HTMLCanvasElement = await snapshot(w, doc, template.at || 0)
      const small = document.createElement('canvas')
      const scale = Math.min(1, 480 / picture.width, 420 / picture.height)
      small.width = Math.round(picture.width * scale)
      small.height = Math.round(picture.height * scale)
      const c = small.getContext('2d')!
      c.imageSmoothingQuality = 'high'
      c.drawImage(picture, 0, 0, small.width, small.height)
      result.push([template.id, small.toDataURL('image/webp', 0.86).split(',')[1]])
      w.s.dispose()
    }
    return result
  })
  await mkdir('public/art/templates', { recursive: true })
  for (const [id, data] of art) await writeFile('public/art/templates/' + id + '.webp', Buffer.from(data, 'base64'))
  console.log('Drew ' + art.length + ' template thumbnails')
} finally {
  await browser.close()
  server.kill()
}
