import { strict as assert } from 'node:assert'
import { runHosted } from './hostedHarness.mjs'

// With accounts, the server keeps devices in step. The folder is a second copy,
// favorites follow the account, and the server backs itself up.
process.env.FORMA_BACKUP_DELAY = '500'
await runHosted(36641, async ({ client, click, home, library, saved, text, shot, url, post }) => {
  const a = await client('iris')
  await a.addInitScript({ content: 'window.showDirectoryPicker = () => navigator.storage.getDirectory()' })
  await click(a, 'Open Photo')
  await click(a, 'Explore an example')
  await a.locator('.s-hist').waitFor()
  await a.keyboard.press('Control+s')
  await saved(a)
  await home(a)
  await click(a, 'Open Music')
  await click(a, 'Explore an example')
  await text(a, '1 live').waitFor()
  await a.evaluate(() => {
    localStorage.setItem('forma-hearts', '["kept-sound"]')
    localStorage.setItem('forma-palettes', '[{"id":"p1","name":"Dusk","colors":["#112233"]}]')
  })
  await home(a)
  const before = (await library(a)).songs
  assert.equal(before.length, 2)
  const card = a.locator('section[aria-label=Backup]')
  await card.getByRole('button', { name: 'Choose folder' }).click()
  await a.locator('.backup-card.is-on').waitFor({ timeout: 40000 })
  const heads = () =>
    a.evaluate(async () => {
      let dir = await navigator.storage.getDirectory()
      for (const step of ['Forma Backup', 'account-iris', 'heads']) dir = await dir.getDirectoryHandle(step)
      const found = []
      for await (const handle of dir.values()) {
        const file = await handle.getFile()
        found.push([file.lastModified, JSON.parse(await file.text())])
      }
      return found.sort((x, y) => (x[1].id < y[1].id ? -1 : 1))
    })
  const first = await heads()
  assert.deepEqual(first.map(([, h]) => h.id).sort(), before.map((s) => s.id).sort())
  assert.ok(first.every(([, h]) => h.content && h.media.every((m) => !m.lost)))

  // Nothing is copied again until it changes.
  await card.getByRole('button', { name: 'Settings' }).click()
  await click(a, 'Back up now')
  await a.locator('dialog[open]').waitFor({ state: 'detached' })
  await a.locator('.backup-card.is-on').waitFor()
  assert.deepEqual(await heads(), first)

  // Both kinds come back as new projects on the account.
  for (const song of before) {
    await card.getByRole('button', { name: 'Older copies' }).click()
    await a.getByRole('button', { name: 'Bring back ' + song.name }).click()
    await a.getByRole('link', { name: 'Open it' }).waitFor({ timeout: 40000 })
    await shot(a, 'backup-account')
    await a.keyboard.press('Escape')
  }
  const after = (await library(a)).songs
  assert.equal(after.length, 4)
  for (const song of before) assert.ok(after.some((x) => x.kind === song.kind && x.name === song.name + ' (restored)'))
  const photo = after.find((x) => x.kind === 'photo' && / \(restored\)$/.test(x.name))
  const { doc } = await (await post(a, 'docs', { id: photo.id, action: 'load' })).json()
  for (const s of doc.sources)
    if (!s.builtin) assert.ok((await a.request.get(url + '/api/files/' + photo.id + '/' + s.id)).ok())

  // The same account in another browser has the same favorites. Another account doesn't.
  const lists = (p) => p.evaluate(() => [localStorage.getItem('forma-hearts'), localStorage.getItem('forma-palettes')])
  const b = await client('iris', false)
  await b.waitForFunction(() => localStorage.getItem('forma-hearts')?.includes('kept-sound'))
  assert.deepEqual(await lists(b), ['["kept-sound"]', '[{"id":"p1","name":"Dusk","colors":["#112233"]}]'])
  await b.evaluate(() => localStorage.setItem('forma-hearts', '["kept-sound","second"]'))
  await home(b)
  await b.waitForTimeout(600)
  await home(a)
  await a.waitForFunction(() => localStorage.getItem('forma-hearts')?.includes('second'))
  const c = await client('luna')
  await c.waitForTimeout(800)
  assert.deepEqual(await lists(c), [null, null])

  const { backup } = await (await a.request.get(url + '/api/home')).json()
  assert.ok(backup.at > Date.now() - 600000)
  assert.equal(backup.error, '')
  await a.getByText('The server backed itself up').waitFor()
})
