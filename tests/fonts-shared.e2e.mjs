import { strict as assert } from 'node:assert'
import { runHosted } from './hostedHarness.mjs'

// On a shared studio, a collaborator sees a font that only its owner added.
await runHosted(36317, async ({ client, post, click, text, label, saved, url }) => {
  const a = await client('north'),
    b = await client('south')
  const doc = async (p, id) => (await (await post(p, 'docs', { id, action: 'load' })).json()).doc
  const face = (p) => p.locator('.s-font-value').first()
  const drawn = (p) =>
    p.waitForFunction(() =>
      [...document.fonts].some((f) => f.family.includes('Forma Blocks') && f.status === 'loaded'),
    )
  await click(a, 'Open Photo')
  await click(a, 'Explore an example')
  await a.locator('.s-layer').first().waitFor()
  await a.keyboard.press('t')
  await a
    .locator('.s-stage')
    .first()
    .click({ position: { x: 300, y: 300 } })
  await face(a).click()
  await label(a, 'Font files').setInputFiles(['tests/fixtures/fonts/FormaBlocks-Regular.ttf'])
  await a.waitForFunction(() => document.querySelector('.s-font-value')?.textContent === 'Forma Blocks')
  await a.waitForFunction(() => document.querySelector('.s-title small').textContent === 'Saved')
  const id = a.url().split('=').pop()
  const [font] = (await doc(a, id)).fonts
  assert.equal(font.family, 'Forma Blocks')
  const file = url + '/api/files/' + id + '/' + font.id
  assert.equal((await b.request.get(file)).status(), 403)
  await click(a, 'Share project')
  await click(a, 'Share with south')
  await text(a, 'Shared with south').waitFor()
  await b.goto(a.url())
  await saved(b)
  await drawn(b)
  assert.equal(await b.locator('.s-font-missing').count(), 0)
  assert.equal((await b.request.get(file)).headers()['content-type'], 'font/ttf')
  const big = await b.request.post(url + '/api/files/' + 'a'.repeat(32), {
    headers: {
      'X-Forma': 'studio',
      Origin: url,
      'X-File-Size': String(40 * 1024 * 1024),
      'X-File-Offset': '0',
      'X-File-Mime': 'font/ttf',
    },
    data: Buffer.from('x'),
  })
  assert.equal(big.status(), 400)
  console.log('PASS · a shared studio stores, protects and serves project fonts.')
})
