import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { runHosted } from './hostedHarness.mjs'
await runHosted(
  36619,
  async ({ client, url, post, btn, click, text, label, home, library, shot, dimensions, saved }) => {
    const a = await client('iris'),
      b = await client('luna')
    const id = () => randomBytes(16).toString('hex')
    const get = async (p, id) => (await (await post(p, 'docs', { action: 'load', id })).json()).doc
    const finish = async () => {
      await btn(a, 'Done').waitFor({ timeout: 75000 })
      await click(a, 'Done')
      await a.locator('.rel-modal').waitFor({ state: 'detached' })
    }
    const folderBar = a.locator('.lib-folders button').filter({ hasText: 'Album' })
    await click(a, 'New folder')
    await label(a, 'Folder name').fill('Album')
    await click(a, 'Create folder')
    await folderBar.click()
    await click(a, 'Folder access')
    await click(a, 'Share with luna')
    await click(a,'Confirm folder access')
    await text(a, 'Shared with luna').waitFor()
    await click(a, 'Close')
    const folder = (await library(a)).folders[0].id
    await click(a, 'Release kit')
    await click(a, 'Choose style')
    await click(a, 'Dusk')
    await click(a, 'Horizon')
    await click(a, 'Review projects')
    await a.locator('.rel-modal select[name="folder"] option').nth(1).waitFor({ state: 'attached' })
    assert.equal(await label(a, 'Save to').inputValue(), '0')
    await label(a, 'Cover size').selectOption('1024')
    await click(a, 'Create 3 projects')
    await finish()
    const first = (await library(a)).songs
    assert.equal(first.length, 3)
    assert.ok(
      first.every((row) => row.cover && row.folder && row.folder === first[0].folder),
      JSON.stringify(first.map((r) => [r.kind, r.cover, r.folder])),
    )
    // The release has a project folder of its own, which nobody else can see.
    assert.notEqual(first[0].folder, folder)
    assert.ok(!(await library(b)).folders.some((f) => f.id === first[0].folder))
    assert.equal((await library(b)).songs.length, 0)
    const cover = first.find((row) => row.kind === 'photo')
    const film = first.find((row) => row.kind === 'video')
    const board = first.find((row) => row.kind === 'board')
    const privateDoc = await get(a, cover.id),
      sequence = await get(a, film.id),
      boardDoc = await get(a, board.id)
    assert.equal(privateDoc.style.name, 'Dusk')
    assert.equal(privateDoc.width, 1024)
    assert.equal(sequence.width, 1080)
    assert.equal(sequence.height, 1920)
    assert.equal(sequence.sources[0].project.id, cover.id)
    assert.equal(boardDoc.sources[0].id, sequence.sources[0].id)
    assert.equal(boardDoc.items.filter((item) => item.type === 'frame').length, 4)
    assert.equal((await post(b, 'docs', { action: 'load', id: film.id })).status(), 403)
    // A valid first insert followed by a missing file must roll the first one back.
    const noFile = structuredClone(boardDoc)
    const replace = id()
    noFile.items = noFile.items.map((item) => (item.source ? { ...item, source: replace } : item))
    noFile.sources[0].id = replace
    const failed = await post(a, 'docs', {
      action: 'release',
      entries: [
        { id: id(), doc: privateDoc },
        { id: id(), doc: noFile },
      ],
      folder,
    })
    assert.equal(failed.status(), 400)
    assert.equal((await library(a)).songs.length, 3)
    assert.equal((await library(b)).songs.length, 0)
    await home(a)
    await click(a, 'Open Music')
    await click(a, 'Explore an example')
    await text(a, '1 live').waitFor()
    const song = (await library(a)).songs.find((x) => x.kind === 'studio')
    await click(a, 'File menu')
    await click(a, 'Release kit')
    await label(a, 'Passage').selectOption('15 sec')
    await label(a, 'Start bar').fill('2')
    await label(a, 'Artwork').selectOption(cover.id)
    await label(a, 'Release title').fill('Drifting')
    await click(a, 'Echo')
    await click(a, 'Choose style')
    await label(a, 'Style from project').selectOption(board.id)
    await a.locator('.style-presets button[aria-pressed="true"]', { hasText: 'Dusk' }).waitFor()
    await click(a, 'Review projects')
    await click(a, '16:9')
    await label(a, 'Save to').selectOption(String(folder))
    await text(a, 'Every new project and its included media will be editable by luna.').waitFor()
    await shot(a, 'release-share')
    await click(a, 'Create 3 projects')
    await finish()
    const shared = (await library(b)).songs
    assert.equal(shared.length, 3)
    assert.ok(shared.every((v) => v.folder === folder))
    const movie = shared.find((v) => v.kind === 'video')
    const video = await get(b, movie.id)
    const stereo = video.sources.find((s) => s.mime.startsWith('audio/'))
    assert.ok(Math.abs(stereo.duration - 15) < 0.0001)
    assert.equal(stereo.project.id, song.id)
    assert.equal(stereo.project.beats[0], 4)
    assert.equal(video.width, 1920)
    assert.equal(video.height, 1080)
    assert.equal(video.style.name, 'Dusk')
    assert.equal((await post(b, 'song', { id: song.id })).status(), 403)
    assert.equal((await post(b, 'docs', { action: 'load', id: cover.id })).status(), 403)
    assert.equal((await get(b, shared.find((v) => v.kind === 'photo').id)).sources[0].project.id, cover.id)
    const bytes = url + '/api/files/' + movie.id + '/' + stereo.id
    assert.equal((await b.request.get(bytes, { headers: { Range: 'bytes=0-47' } })).status(), 206)
    await b.goto(url + '/?video#video=' + movie.id)
    await saved(b)
    await click(b, 'File menu')
    await click(b, 'Style kits')
    await click(b, 'Signal')
    await click(b, 'Restyle')
    await click(b, 'Apply style')
    await saved(b)
    assert.equal((await get(a, movie.id)).style.name, 'Signal')
    await home(a)
    await folderBar.click()
    await click(a, 'Folder access')
    await click(a, 'Stop sharing')
    await text(a, 'Private · Only you').waitFor()
    assert.equal((await library(b)).songs.length, 0)
    assert.equal((await b.request.get(bytes)).status(), 403)
    await click(a, 'Close')
    await a.setViewportSize({ width: 360, height: 780 })
    await shot(a, 'release-home-360')
    await click(a, 'Release kit')
    await click(a, 'Review projects')
    assert.ok(await dimensions(a))
    await shot(a, 'release-mobile-360')
    console.log(
      'PASS · Private and shared release projects, atomic rollback, trimmed audio + private source, shared style kit, revocation, mobile.',
    )
  },
)
