import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { runHosted } from './hostedHarness.mjs'
await runHosted(
  36614,
  async ({ client, url, post, btn, click, text, label, home, library, shot, dimensions, saved, restart }) => {
    const a = await client('iris'),
      b = await client('luna')
    const account = (p) => p.request.get(url + '/api/shelf').then((r) => r.json())
    const send = (p, o) => post(p, 'shelf', o)
    const select = (p) => p.locator('.lib-folders button').filter({ hasText: 'Album' })
    const importFile = async (p, file) => {
      await label(p, 'Import shelf files').setInputFiles('public/art/' + file)
      await p.locator('.s-sample strong', { hasText: file }).waitFor()
    }
    await click(a, 'New folder')
    await label(a, 'Folder name').fill('Album')
    await click(a, 'Create folder')
    await select(a).click()
    await click(a, 'Media shelf')
    await click(a, 'This device')
    await importFile(a, 'photo.png')
    assert.equal((await account(a)).items.length, 0)
    await click(a, 'Save to account')
    await text(a, 'Saved privately to your account.').waitFor()
    assert.equal((await account(a)).items[0].credit, undefined)
    await click(a, 'This device')
    await a.getByText('Add credits', { exact: true }).click()
    await click(a, 'Edit credits')
    await label(a, 'Creator or credit line').fill('Original by Iris')
    await label(a, 'License or permission').fill('Household only')
    await label(a, 'Public source URL').fill('https://example.org/work')
    await click(a, 'Save credits')
    await text(a, 'Credits saved.').waitFor()
    await click(a, 'Save to account')
    await text(a, 'Saved privately to your account.').waitFor()
    const info = await account(a),
      id = info.items[0].id,
      folder = info.folders[0].id
    const credit = info.items[0].credit
    assert.deepEqual(credit, {
      title: 'photo.png',
      creator: 'Original by Iris',
      license: 'Household only',
      source: 'https://example.org/work',
    })
    assert.equal((await send(a, { action: 'credit', id, credit })).status(), 409)
    assert.equal(
      (
        await send(a, {
          action: 'credit',
          id,
          expected: credit,
          credit: { ...credit, source: 'https://example.org/asset?key=private' },
        })
      ).status(),
      400,
    )
    const image = url + '/api/files/shelf/' + id
    assert.equal((await b.request.get(image)).status(), 404)
    assert.equal((await account(b)).items.length, 0)
    assert.equal((await send(b, { action: 'rename', id, name: 'Other' })).status(), 403)
    assert.equal((await send(b, { action: 'add', id, app: 'photo', name: 'Other', folder: 0 })).status(), 403)
    await click(a, 'Rename account file')
    await label(a, 'File name').fill('Chrome camera.png')
    await click(a, 'Save')
    await text(a, 'Chrome camera.png').waitFor()
    await click(a, 'Favorite file')
    await label(a, 'Move shelf file').selectOption(String(folder))
    await label(a, 'Filter shelf folder').selectOption('-2')
    await a.locator('.s-sample strong', { hasText: 'Chrome camera' }).waitFor()
    await click(a, 'Close')
    await click(a, 'Folder access')
    await click(a, 'Share with luna')
    await a.getByRole('region',{name:'Included projects and files'}).getByText(/Chrome camera/).waitFor()
    assert.equal((await account(b)).items.length,0)
    await click(a, 'Confirm folder access')
    await text(a, 'Shared with luna').waitFor()
    await click(a, 'Close')
    assert.equal((await send(a, { action: 'move', id, folder, peer: null })).status(), 409)
    assert.equal((await send(b, { action: 'remove', id })).status(), 403)
    assert.equal((await account(b)).items[0].pinned, 0)
    assert.deepEqual((await account(b)).items[0].credit, credit)
    assert.equal(
      (
        await send(a, {
          action: 'add',
          app: 'photo',
          name: 'Same',
          id,
          folder: 0,
          credit: { ...credit, license: 'New' },
        })
      ).status(),
      409,
    )
    assert.deepEqual((await account(b)).items[0].credit, credit)
    assert.equal(
      (
        await send(b, { action: 'credit', id, credit: { ...credit, license: 'Public' }, expected: credit })
      ).status(),
      403,
    )
    assert.equal((await b.request.head(image)).status(), 200)
    const bytes = await readFile('public/art/photo.png')
    assert.ok((await (await b.request.get(image)).body()).equals(bytes))
    await b.reload()
    await select(b).click()
    await click(b, 'Folder media')
    await b.locator('.s-sample img').waitFor()
    await b.waitForFunction(() => document.querySelector('.s-sample img').naturalWidth > 0)
    assert.equal(await btn(b, 'Remove from shelf').count(), 0)
    await label(b, 'Search shelf').fill('Household only')
    await b.locator('summary').filter({ hasText: 'Original by Iris' }).click()
    assert.equal(await btn(b, 'Edit credits').count(), 0)
    const [notice] = await Promise.all([b.waitForEvent('download'), click(b, 'Download credit')])
    assert.match(
      await readFile(await notice.path(), 'utf8'),
      /photo.png · Original by Iris · Household only · https:\/\/example.org\/work/,
    )
    await label(b, 'Search shelf').fill('')
    await shot(b, 'cloud-file')
    b.once('dialog', (d) => d.accept())
    await importFile(b, 'drift.webm')
    const second = (await account(b)).items.find((x) => x.name === 'drift.webm')
    assert.equal(second.folder, folder)
    const film = url + '/api/files/shelf/' + second.id
    assert.equal((await a.request.get(film, { headers: { Range: 'bytes=1000-4000' } })).status(), 206)
    await b.setViewportSize({ width: 360, height: 780 })
    assert.ok(await dimensions(b))
    await shot(b, 'cloud-phone')
    await b.setViewportSize({ width: 1440, height: 900 })
    await b.locator('.s-shelf-rows button').filter({ hasText: 'Chrome camera' }).click()
    await b.getByRole('dialog').getByRole('button', { name: 'Photo', exact: true }).click()
    await saved(b)
    const p = (await library(b)).songs[0]
    assert.equal(p.kind, 'photo')
    assert.equal(p.owner, 'luna')
    const file = (await (await post(b, 'docs', { action: 'load', id: p.id })).json()).doc.sources[0]
    await click(a, 'Folder access')
    assert.deepEqual(file.credit, credit)
    await click(a, 'Stop sharing')
    await text(a, 'Private · Only you').waitFor()
    assert.equal((await account(b)).items.length, 1)
    assert.equal((await account(b)).items[0].folder, 0)
    assert.equal((await b.request.get(image)).status(), 404)
    assert.equal((await a.request.get(film)).status(), 404)
    const local = url + '/api/files/' + p.id + '/' + file.id
    assert.ok((await (await b.request.get(local)).body()).equals(bytes))
    await Promise.all([a.close(), b.close()])
    await restart()
    const fresh = await client('iris', false)
    await click(fresh, 'Media shelf')
    await fresh.locator('.s-sample img').waitFor()
    assert.deepEqual((await account(fresh)).items[0].credit, credit)
    await shot(fresh, 'cloud-private')
    fresh.once('dialog', (d) => d.accept())
    await click(fresh, 'Remove from shelf')
    await text(fresh, 'Your shelf is empty').waitFor()
    assert.equal((await fresh.request.get(image)).status(), 404)
    console.log(
      'PASS · Personal account media, scoped folders, account restart, byte ranges, contributions, revoke and project copies.',
    )
  },
)
