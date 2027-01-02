import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const midi = Buffer.from(
  '4d54686400000006000000010060' + '4d54726b0000000c' + '00903c4060803c4000ff2f00',
  'hex',
)
function tone(aiff: boolean) {
  const count = 22050
  const b = Buffer.alloc((aiff ? 54 : 44) + count * 2)
  if (aiff) {
    b.write('FORM')
    b.writeUInt32BE(b.length - 8, 4)
    b.write('AIFFCOMM', 8)
    b.writeUInt32BE(18, 16)
    b.writeUInt16BE(1, 20)
    b.writeUInt32BE(count, 22)
    b.writeUInt16BE(16, 26)
    b.writeUInt16BE(0x400e, 28)
    b.writeUInt32BE(0xac440000, 30)
    b.write('SSND', 38)
    b.writeUInt32BE(count * 2 + 8, 42)
  } else {
    b.write('RIFF')
    b.writeUInt32LE(b.length - 8, 4)
    b.write('WAVEfmt ', 8)
    b.writeUInt32LE(16, 16)
    b.writeUInt16LE(1, 20)
    b.writeUInt16LE(1, 22)
    b.writeUInt32LE(44100, 24)
    b.writeUInt32LE(88200, 28)
    b.writeUInt16LE(2, 32)
    b.writeUInt16LE(16, 34)
    b.write('data', 36)
    b.writeUInt32LE(count * 2, 40)
  }
  for (let i = 0; i < count; i++) {
    const v = Math.round(Math.sin(i / 16) * 12000)
    if (aiff) b.writeInt16BE(v, 54 + i * 2)
    else b.writeInt16LE(v, 44 + i * 2)
  }
  return b
}
/** Drop files the way a desktop does, with whatever name and type they have. */
async function drop(p: Page, target: string, files: { name: string; type?: string; data: Buffer }[]) {
  const transfer = await p.evaluateHandle(
    (rows) => {
      const dt = new DataTransfer()
      for (const { name, type, data } of rows)
        dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }))
      return dt
    },
    files.map((f) => ({ name: f.name, type: f.type || '', data: f.data.toString('base64') })),
  )
  const box = (await p.locator(target).first().boundingBox())!
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
  for (const type of ['dragover', 'drop'])
    await p.locator(target).first().dispatchEvent(type, { dataTransfer: transfer, bubbles: true, ...at })
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const saved = (p: Page) => p.locator('.s-title small', { hasText: /^Saved/ }).waitFor()
async function open(app: string) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(app + ': ' + e.message))
  await p.goto(url + '/?' + app + (app === 'photo' ? '&demo' : ''))
  return p
}
try {
  // The File menu reads the same in all four workspaces.
  const menus: string[][] = []
  for (const app of ['studio', 'photo', 'video', 'board']) {
    const p = await open(app)
    await button(p, 'File menu').click()
    const menu = p.getByRole('group', { name: 'File menu', exact: true })
    assert.deepEqual(await menu.locator('.s-command-group').allTextContents(), [
      'Project',
      'Save',
      'Share',
      'Tools',
      'Settings and help',
    ])
    menus.push(await menu.locator('.s-command').evaluateAll((rows) => rows.map((r) => r.ariaLabel!)))
    await p.close()
  }
  const shared = menus[0].filter((name) => menus.every((m) => m.includes(name)))
  for (const m of menus) assert.deepEqual(m.filter((name) => shared.includes(name)), shared)
  for (const name of ['Studio home', 'New project', 'Open project…', 'Import files…', 'Save', 'Download project', 'Version history', 'Rename…', 'Share…', 'Export…'])
    assert.ok(shared.includes(name), name)
  console.log('PASS · one File menu order with ' + shared.length + ' shared commands')

  // Pictures without a name or type land in Photo, Video and Boards.
  for (const [app, target, item] of [
    ['photo', '.s-stage', '.s-layer'],
    ['video', '.vb-bin', '.vb-media button'],
    ['board', '.s-stage', '.s-layer'],
  ]) {
    const p = await open(app)
    await p.locator(item).first().waitFor()
    await drop(p, target, [{ name: 'scan', data: png }])
    await p.getByText('scan.png').first().waitFor()
    await saved(p)
    await p.close()
  }
  console.log('PASS · an unnamed picture is recognized in Photo, Video and Boards')

  // Several sounds at once, with an AIFF from Logic, each become audio in Music.
  const music = await open('studio')
  await music.locator('.region').first().waitFor()
  await drop(music, '.shell', [
    { name: 'Logic take', data: tone(true) },
    { name: 'Bass', data: tone(false) },
  ])
  await music.locator('.region', { hasText: 'Logic take' }).first().waitFor()
  await music.locator('.region', { hasText: 'Bass' }).first().waitFor()
  await music.keyboard.press('Control+s')
  await music.getByText('Saved on this device', { exact: true }).first().waitFor()
  // A font without its extension is still a font, even where there is no text to set.
  await drop(music, '.shell', [{ name: 'type', data: readFileSync('tests/fixtures/fonts/FormaBlocks-Bold.ttf') }])
  await music.getByText(/Added Forma Blocks.*Fonts work in Photo/).waitFor()
  await drop(music, '.shell', [{ name: 'menu', data: Buffer.from('%PDF-1.7 test') }])
  await music.getByText(/“menu” is a PDF\. Save the page you need/).waitFor()
  await drop(music, '.shell', [{ name: 'cover', data: png }])
  await button(music, 'Open in Photo').click()
  await music.waitForURL(/photo=/)
  await music.getByText('cover.png').first().waitFor()
  await music.close()
  console.log('PASS · Music takes several files, says what to do with a PDF and sends a picture to Photo')

  // A sound or MIDI file dropped on Photo starts a new song with it.
  for (const [name, data] of [
    ['Hum', tone(false)],
    ['Melody', midi],
  ] as const) {
    const p = await open('photo')
    await p.locator('.s-layer').first().waitFor()
    await drop(p, '.s-stage', [{ name, data }])
    await button(p, 'Open in Music').click()
    if (name === 'Hum') await button(p, 'Create new song').click()
    // The new song holds only what was dropped, not the demo that was open.
    await p.waitForFunction(() => document.querySelectorAll('.region').length === 1)
    await p.close()
  }
  console.log('PASS · Photo hands a sound and a MIDI file to a new song')

  // A project file opens in its own workspace from anywhere.
  const p = await open('photo')
  await p.locator('.s-layer').first().waitFor()
  await p.locator('.s-title').click()
  await p.getByLabel('Project name').fill('Poster: one')
  await p.getByLabel('Project name').press('Enter')
  await saved(p)
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+Shift+s')])
  assert.equal(file.suggestedFilename(), 'Poster- one.forma')
  const project = readFileSync(await file.path())
  await drop(p, '.s-stage', [{ name: 'Candy', data: readFileSync('Front-Porch.forma') }])
  await p.waitForURL(/studio#song=/)
  await p.locator('.region').first().waitFor()
  assert.match(await p.title(), /Front Porch/)
  await drop(p, '.shell', [{ name: 'download', data: project }])
  await p.waitForURL(/photo#photo=/)
  await p.locator('.s-title', { hasText: 'Poster: one' }).waitFor()
  await p.close()
  console.log('PASS · songs and visual projects open in the right workspace, with one kind of file name')

  // Features that used to hide in menus are on screen.
  const photo = await open('photo')
  await photo.locator('.s-layer-tools').getByText('Artboards').click()
  await photo.getByRole('dialog', { name: 'Artboards' }).waitFor()
  await button(photo, 'Close').click()
  await photo.locator('.s-layer-tools').getByText('Linked components').click()
  await photo.getByRole('dialog', { name: 'Linked components' }).waitFor()
  await photo.close()
  const video = await open('video')
  await video.locator('.vt-bar').getByRole('button', { name: 'Remove silence' }).click()
  await video.getByRole('dialog', { name: 'Remove silence' }).waitFor()
  console.log('PASS · artboards, linked components and silence removal open from the screen')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
