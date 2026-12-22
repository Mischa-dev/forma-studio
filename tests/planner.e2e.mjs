import { runHosted } from './hostedHarness.mjs'
import { strict as assert } from 'node:assert'
await runHosted(
  36645,
  async ({ client, btn, click, post, saved, label, home, library, restart, shot, dimensions }) => {
    const a = await client('alice'),
      b = await client('bob')
    const check = async (p, route, data) => {
      const r = await post(p, route, data)
      assert.ok(r.ok(), await r.text())
      return r.json()
    }
    const board = async (p, name, owner) => {
      await home(p)
      await click(p, 'Open Boards')
      await click(p, 'Explore an example')
      await click(p, 'Production planner')
      await click(p, 'Edit Cut a 15-second teaser')
      await label(p, 'Task name').fill(name)
      await label(p, 'Assigned to').fill(owner)
      await label(p, 'Due date').fill('2032-03-07')
      await label(p, 'Notes').fill('production notes on ' + name)
      await click(p, 'Save changes')
      await p.locator('.p-planner').getByRole('button', { name: 'Close', exact: true }).click()
      await saved(p)
      return p.url().split('=').pop()
    }
    const mine = 'Private track',
      ours = 'Shared cut'
    const privateId = await board(a, mine, 'bob')
    const id = await board(a, ours, 'bob')
    const url = a.url()
    const schedule = async (p) =>
      (await check(p, 'docs', { action: 'agenda', ids: [privateId, id] })).entries.flatMap((e) => e.rows)
    const change = async (data) => check(a, 'library', data)
    const read = async (p) =>
      (await check(p, 'docs', { action: 'load', id })).doc.items.find((i) => i.type === 'tasks')
    assert.deepEqual(
      (await schedule(a)).map((e) => e.name),
      [mine, ours],
    )
    assert.deepEqual(await schedule(b), [])
    assert.equal((await post(b, 'docs', { action: 'agenda', ids: Array(65).fill(id) })).status(), 400)
    await click(b, 'Schedule')
    await b.getByText('Your schedule is clear').waitFor()
    await click(b, 'Close')
    const folder = (await change({ action: 'create', text: 'Collab' })).folders[0].id
    await change({ action: 'move', folder, id })
    const { version } = await change({ action: 'reviewFolder', folder, text: 'bob' })
    await change({ action: 'shareFolder', folder, text: 'bob', version })
    // A destination that looked private when selected is now shared. Never
    // move someone else's draft into that folder without a fresh choice.
    assert.equal((await post(a, 'library', { action: 'move', folder, id: privateId, peer: null })).status(), 409)
    const known = await schedule(b)
    assert.equal(known.length, 1)
    assert.equal(known[0].name, ours)
    assert.ok(!('notes' in known[0]))
    await home(b)
    await b.setViewportSize({ width: 320, height: 765 })
    await btn(b, 'Schedule').waitFor()
    assert.ok(await dimensions(b))
    await shot(b, 'plan-home-320')
    await click(b, 'Schedule')
    await b.locator('.p-go', { hasText: ours }).waitFor()
    assert.ok(!(await b.locator('body').innerText()).includes(mine))
    await label(b, 'Filter by person').selectOption('@bob')
    await shot(b, 'plan-account')
    await b.locator('.p-go', { hasText: ours }).click()
    await label(b, 'Task name').waitFor()
    assert.equal(await label(b, 'Task name').inputValue(), ours)
    await b.setViewportSize({ width: 1366, height: 917 })
    await label(b, 'Notes').fill('Change from bob')
    await click(a, 'Production planner')
    await click(a, 'Edit ' + ours)
    await label(a, 'Priority').selectOption('High')
    await click(a, 'Save changes')
    await saved(a)
    await b.locator('.p-planner .p-flag').waitFor({ state: 'attached' })
    await click(b, 'Save changes')
    await saved(b)
    const merged = (await read(a)).jobs[2]
    assert.equal(merged.notes, 'Change from bob')
    assert.equal(merged.priority, 'High')
    // Different tasks on the same old canvas card.
    await Promise.all([
      click(a, 'Complete Make the vertical version'),
      click(b, 'Complete Listen on headphones'),
    ])
    await Promise.all([saved(a), saved(b)])
    await btn(b, 'Reopen Make the vertical version').waitFor()
    await btn(a, 'Reopen Listen on headphones').waitFor()
    assert.deepEqual((await read(a)).checks, [true, true, false, true, true])
    // Drafting a field another participant edits must not silently overwrite it.
    await click(a, 'Edit ' + ours)
    await click(b, 'Edit ' + ours)
    await label(a, 'Notes').fill('Latest from alice')
    await label(b, 'Notes').fill('Older from bob')
    await label(b, 'Due date').fill('2032-04-01')
    await click(a, 'Save changes')
    await saved(a)
    await btn(b, 'Load their changes').waitFor()
    await click(b, 'Load their changes')
    assert.equal(await label(b, 'Notes').inputValue(), 'Latest from alice')
    assert.equal(await label(b, 'Due date').inputValue(), '2032-04-01')
    await click(b, 'Save changes')
    await saved(b)
    await home(b)
    await click(b, 'Schedule')
    await b.locator('.p-go', { hasText: ours }).waitFor()
    await change({ action: 'shareFolder', folder, text: '' })
    assert.deepEqual(await schedule(b), [])
    await b.evaluate(() => window.dispatchEvent(new Event('focus')))
    await b.getByText('Your schedule is clear').waitFor()
    await change({ action: 'shareSong', id, text: 'bob' })
    assert.equal((await schedule(b))[0].due, '2032-04-01')
    await b.goto(url)
    await click(b, 'Production planner')
    await btn(b, 'Edit ' + ours).waitFor()
    await change({ action: 'shareSong', id, text: '' })
    await btn(b, 'New project').waitFor()
    assert.equal((await library(b)).songs.length, 0)
    await a.close()
    await b.close()
    await restart()
    const owner = await client('alice', false),
      guest = await client('bob', false)
    assert.equal((await read(owner)).jobs[2].notes, 'Latest from alice')
    assert.equal((await schedule(owner))[1].due, '2032-04-01')
    assert.deepEqual(await schedule(guest), [])
    console.log(
      'PASS · assignments do not grant access, board/folder grants, private schedules, concurrent planning, stale field warning, live revocation and persistence.',
    )
  },
)
