import { strict as assert } from 'node:assert'
import { runHosted } from './hostedHarness.mjs'
await runHosted(
  36615,
  async ({ client, url, post, btn, click, text, label, home, library, shot, dimensions, saved }) => {
    const owner = await client('iris'),
      other = await client('luna')
    async function cover(kind) {
      let item
      for (let i = 0; i < 48 && !item; i++) {
        const info = await library(owner)
        item = info.songs.find((x) => x.kind === kind && x.cover)
        if (!item) await owner.waitForTimeout(240)
      }
      assert.ok(item, 'Expected preview for ' + kind)
      const src = url + '/api/covers/' + item.id
      const res = await owner.request.get(src)
      assert.equal(res.status(), 200)
      assert.ok((await res.body()).length > 1000)
      assert.equal((await other.request.get(src)).status(), 403)
      console.log('PASS · protected ' + kind + ' cover · ' + (await res.body()).length + ' bytes')
      return item
    }
    await click(owner, 'Try Neon Drift')
    await click(owner, 'Open demo')
    await text(owner, '1 live').waitFor()
    const song = await cover('studio')
    await home(owner)
    for (const [kind, name] of [
      ['video', 'Video'],
      ['photo', 'Photo'],
      ['board', 'Boards'],
    ]) {
      await click(owner, 'Open ' + name)
      await click(owner, 'Explore an example')
      await owner.locator('.s-stage,.vm-frame').first().waitFor()
      if (kind === 'video') {
        await owner.locator('.vt-film').first().waitFor()
        await owner.locator('.vt-wave').waitFor()
        await click(owner, 'Play Space')
        await owner.waitForFunction(() =>
          document.querySelector('.vm-time')?.textContent?.startsWith('00:01:'),
        )
        await click(owner, 'Pause Space')
      }
      if (kind === 'photo') await owner.locator('.s-hist').waitFor()
      await owner.keyboard.press('Control+s')
      await saved(owner)
      await cover(kind)
      await home(owner)
    }
    const cards = owner.locator('.lib-cards article')
    await owner.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('.lib-song i.lib-preview img')).filter((x) => x.naturalWidth > 0)
          .length === 4,
    )
    assert.equal(await cards.count(), 4)
    await owner.setViewportSize({ width: 1440, height: 1100 })
    await shot(owner, 'gallery')
    await click(owner, 'List view')
    await owner.reload()
    await owner.locator('.lib-rows article').first().waitFor()
    await label(owner, 'Sort projects').selectOption('Name')
    await shot(owner, 'gallery-list')
    await click(owner, 'Grid view')
    await click(owner, 'Options for Neon Drift')
    await label(owner, 'Project cover image').setInputFiles('public/art/afterglow.png')
    await owner.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0)
    let updated = (await library(owner)).songs.find((x) => x.id === song.id)
    assert.equal(updated.customCover, 1)
    assert.notEqual(updated.cover, song.cover)
    const src = url + '/api/covers/' + song.id
    assert.equal((await other.request.get(src)).status(), 403)
    await click(owner, 'Access for Neon Drift')
    await click(owner, 'Share with luna')
    await text(owner, 'Shared with luna').waitFor()
    await click(owner, 'Close')
    assert.equal((await other.request.get(src)).status(), 200)
    await home(other)
    await other.locator('.lib-song .lib-preview img').waitFor()
    await click(other, 'Options for Neon Drift')
    assert.equal(await label(other, 'Project cover image').count(), 0)
    await click(other, 'Close')
    await owner.getByText('Shared projects', { exact: true }).click()
    assert.equal(await cards.count(), 1)
    await owner.getByText('All projects', { exact: true }).click()
    await click(owner, 'New folder')
    await label(owner, 'Folder name').fill('Long folder name for collaborations and artwork reviews')
    await click(owner, 'Create folder')
    await owner.locator('.lib-folders button').filter({ hasText: 'Long folder name' }).click()
    await click(owner, 'New project')
    await shot(owner, 'gallery-new')
    await click(owner, 'Create in Photo')
    const name = 'A photo project with an intentionally long title and a date — 2026'
    await label(owner, 'Project name').fill(name)
    await click(owner, 'Create project')
    await saved(owner)
    await home(owner)
    await owner.locator('.lib-song').filter({ hasText: 'A photo project' }).first().waitFor()
    for (const width of [1280, 960, 780, 610, 420, 360, 320]) {
      await owner.setViewportSize({ width, height: 830 })
      assert.ok(await dimensions(owner))
      const size = await owner.evaluate(() => [document.querySelector('.library').scrollWidth, innerWidth])
      assert.equal(size[0], size[1])
      if (width === 360 || width === 960) {
        await owner.locator('.lib-cards').scrollIntoViewIfNeeded()
        await shot(owner, 'gallery-' + width)
      }
    }
    await click(owner, 'Access for Neon Drift')
    await click(owner, 'Stop sharing')
    await text(owner, 'Private · Only you').waitFor()
    assert.equal((await other.request.get(src)).status(), 403)
    console.log(
      'PASS · Studio gallery, home filters, preview privacy, custom artwork, shared access, new project wizard and responsive widths.',
    )
  },
)
