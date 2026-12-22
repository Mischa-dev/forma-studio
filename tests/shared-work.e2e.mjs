import { strict as assert } from 'node:assert'
import { runHosted } from './hostedHarness.mjs'
// Project folders, the library and tidying replaced renders, for people with accounts.
await runHosted(36641, async ({ client, post, btn, click, label, home, library, shot, saved, url }) => {
  const a = await client('iris'),
    b = await client('luna')
  const folders = async (p) => (await library(p)).folders
  const start = async (p, name) => {
    await label(p, 'Project name').fill(name)
    await click(p, 'Create project')
    await saved(p)
  }
  // A folder made from a project, with a second project started inside it.
  await click(a, 'Open Photo')
  await start(a, 'Cover')
  await click(a, 'Switch workspace')
  await click(a, 'Keep in a project folder…')
  await label(a, 'Folder name').fill('Night Drive')
  await click(a, 'Make folder')
  const dialog = a.getByRole('dialog', { name: 'Project folder' })
  await dialog.getByRole('listitem').first().waitFor()
  await click(a, 'New video')
  await start(a, 'Clip')
  const mine = await library(a)
  const folder = mine.folders.find((f) => f.title === 'Night Drive')
  assert.equal(mine.songs.filter((s) => s.folder === folder.id).length, 2)
  assert.ok(!(await folders(b)).some((f) => f.title === 'Night Drive'))
  await click(a, 'Switch workspace')
  await a.locator('.switch-piece').nth(1).waitFor()
  await shot(a, 'hosted-folder')
  await a.keyboard.press('Escape')

  // The whole folder as one file, opened by someone else.
  await a.goto(url + '/#folder=' + folder.id)
  await a.reload()
  await click(a, 'Open project folder')
  await btn(a, 'Download everything').waitFor()
  const [file] = await Promise.all([a.waitForEvent('download'), click(a, 'Download everything')])
  const path = await file.path()
  await b.goto(url + '/?photo&new')
  await start(b, 'Mine')
  await b.locator('.suite>input[type=file]').first().setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: await (await import('node:fs/promises')).readFile(path),
  })
  await b.waitForURL(/#folder=/)
  await b.getByText('Clip', { exact: true }).first().waitFor()
  const theirs = await library(b)
  assert.deepEqual(theirs.songs.map((s) => s.name).sort(), ['Clip', 'Cover', 'Mine'])
  assert.ok(theirs.songs.every((s) => !mine.songs.some((m) => m.id === s.id)))

  // Only the person's own unused uploads are tidied away.
  await a.goto(url + '/?photo&new')
  await start(a, 'Tidy')
  const load = async () => (await (await post(a, 'docs', { id, action: 'load' })).json()).doc
  const id = (await library(a)).songs.find((s) => s.name === 'Tidy').id
  await a.locator('.suite>input[type=file]').first().setInputFiles('public/art/photo.png')
  await a.waitForFunction(() => document.querySelector('.s-title small')?.textContent?.includes('Saved'))
  let doc
  for (let n = 0; n < 40 && !doc?.sources.length; n++) {
    await a.waitForTimeout(250)
    doc = await load()
  }
  const source = doc.sources[0].id
  const retire = async (p) => post(p, 'docs', { id, action: 'retire', sources: [source] })
  assert.equal((await retire(b)).status(), 403)
  assert.equal((await (await retire(a)).json()).freed, 0)
  assert.equal((await load()).sources[0].id, source)

  // A file on the account shows in the library, and its star is kept with the account.
  await click(a, 'Media shelf')
  await click(a, 'Account')
  await a.locator('dialog[open] input[type=file]').first().setInputFiles('public/art/photo.png')
  await a.waitForFunction(async () => {
    const r = await fetch('/api/shelf', { headers: { 'X-Forma': 'studio' } })
    return r.ok && (await r.json()).items.length > 0
  })
  await click(a, 'Close')
  await click(a, 'Library')
  await a.getByText('Your account', { exact: true }).first().waitFor()
  await click(a, 'Add to favorites: photo.png')
  await btn(a, 'Remove from favorites: photo.png').waitFor()
  await a.reload()
  await saved(a)
  await click(a, 'Library')
  await click(a, 'Favorites')
  await btn(a, 'Remove from favorites: photo.png').waitFor()
  await shot(a, 'hosted-library')
  console.log('PASS accounts: folders, whole-folder file, tidy renders and library favorites')
})
