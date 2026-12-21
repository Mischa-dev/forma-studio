import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { button, region, save, openPhrase } from './phraseSession'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })

try {
  const { one, two, errors, lead, drums, original } = await openPhrase(browser)

  const modal = one.getByRole('dialog', { name: 'Octave layer' }),
    apply = button(one, 'Apply layer')
  const ask = async (text: string) => {
    if (!(await one.getByLabel('Ask assistant').isVisible()))
      await one
        .getByRole('button', { name: /^(Show assistant|Assistant)$/ })
        .first()
        .click()
    const input = one.getByLabel('Ask assistant')
    await input.fill(text)
    await input.press('Enter')
  }
  await button(one, 'Assistant').click()
  await button(one, 'Layer an octave below').click()
  await modal.waitFor()
  assert.equal(await one.getByLabel('Phrase timing').inputValue(), '0')
  assert.equal(await one.getByLabel('Octave direction').inputValue(), '-12')
  // Someone may start typing the moment the window closes. The piano roll must not take that away.
  const kept = await button(one, 'Cancel').evaluate(async (cancel: HTMLElement) => {
    cancel.click()
    await new Promise((done) => setTimeout(done))
    const input = document.querySelector<HTMLElement>('[aria-label="Ask assistant"]')!
    input.focus()
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    return document.activeElement === input
  })
  assert.ok(kept, 'Closing the octave window must not take focus from the assistant')

  // Explicit model routing remains opt-in. Substitute a local stub for the
  // host's Ollama endpoint and assert the prefixed request reaches it once.
  const sent: string[] = []
  await one.route('**/api/assistant', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } })
    sent.push(route.request().postDataJSON().prompt)
    return route.fulfill({ json: { answer: 'Routed request ' + sent.length } })
  })
  for (const [i, prefix] of ['/ai ', 'AI: '].entries()) {
    await ask(prefix + 'Double these notes an octave down')
    await one.getByText('Routed request ' + (i + 1)).waitFor()
    assert.equal(await modal.count(), 0)
  }
  assert.deepEqual(sent, Array(2).fill('Double these notes an octave down'))
  await one.unroute('**/api/assistant')

  for (const prompt of [
    'Copy this down an octave on another beat',
    'Double these, then transpose down an octave',
    'Transpose these notes down an octave onto a new track',
    'Move them down an octave, then double them',
    'Add a marker called Chorus then add one octave below',
    'Copy this onto a new track and double it an octave down',
  ]) {
    await ask(prompt)
    await one
      .locator('.messages .entry')
      .last()
      .getByText(/Ask for other edits separately/)
      .waitFor()
    const unchanged = await save(one)
    assert.deepEqual(unchanged.tracks, [lead, drums])
    assert.equal(unchanged.markers?.length ?? 0, 0)
  }
  for (const prompt of [
    'Copy this to another octave below',
    'Double the selected notes, then move them down an octave',
  ]) {
    await ask(prompt)
    await modal.getByText(/2 copies/).waitFor()
    await button(one, 'Cancel').click()
    assert.deepEqual((await save(one)).tracks, [lead, drums])
  }

  const request = 'Move these notes onto the beat and layer a copy one octave lower'
  await ask(request)
  await modal.or(one.getByText('Undo edit')).first().waitFor()
  assert.ok(await modal.isVisible(), 'An octave copy must not transpose the source')
  await modal.getByText(/2 copies/).waitFor()
  assert.equal(await one.getByLabel('Octave direction').inputValue(), '-12')
  assert.equal(await one.getByLabel('Phrase timing').locator('option:checked').textContent(), '1/4 · 100%')
  for (const label of ['Original', 'Layered']) {
    await button(one, label).click()
    await one.waitForFunction(
      () => parseFloat(document.querySelector<HTMLElement>('.oct-graph div')!.style.left) > 3,
    )
  }
  assert.deepEqual((await save(two)).tracks, [lead, drums])
  await one.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert.deepEqual((await save(one)).tracks, [lead, drums])

  await ask(request)
  await modal.waitFor()
  await button(two, 'Mute Kit').click()
  await region(two, 'Loose phrase').dblclick()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor({ state: 'attached' })
  await one.setViewportSize({ width: 390, height: 844 })
  await apply.tap()
  await modal.waitFor({ state: 'detached' })
  await two.locator('.pr-note').nth(4).waitFor()
  const changed = (await save(two)).tracks
  assert.deepEqual(changed[1], { ...drums, mute: true })
  const notes = changed[0].clips[0].notes
  assert.deepEqual(notes.slice(0, 4), [
    { ...original[0], start: 0 },
    { ...original[1], start: 1 },
    ...original.slice(2),
  ])
  assert.deepEqual(
    notes.slice(4).map((n) => [n.pitch, n.start, n.duration]),
    [
      [48, 0, 0.75],
      [51, 1, 0.25],
    ],
  )
  await one.setViewportSize({ width: 1280, height: 720 })
  await button(one, 'Undo (Ctrl / ⌘ Z)').click()
  await two.locator('.pr-note').nth(3).waitFor({ state: 'detached' })
  assert.deepEqual((await save(two)).tracks, [lead, { ...drums, mute: true }])

  await ask('Double the selected notes an octave up')
  await modal.waitFor()
  assert.equal(await one.getByLabel('Octave direction').inputValue(), '12')
  assert.equal(await one.getByLabel('Phrase timing').inputValue(), '0')
  await two.locator('.pr-note').first().click()
  await two.keyboard.press('ArrowUp')
  await modal.getByText(/phrase changed/).waitFor()
  assert.ok(await apply.isDisabled())
  await button(one, 'Cancel').click()
  await one.reload()
  await region(one, 'Loose phrase').dblclick()
  await ask(request)
  await one
    .getByText(/Select notes in the piano roll/i)
    .last()
    .waitFor()
  assert.equal(await modal.count(), 0)
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...original[0], pitch: 61 },
    ...original.slice(1),
  ])
  await ask('Transpose down one octave')
  await one.getByText('Undo edit').waitFor()
  assert.deepEqual(
    (await save(one)).tracks[0].clips[0].notes.map((n) => n.pitch),
    [49, 51, 55, 53],
  )
  await one.getByText('Undo edit').click()
  assert.deepEqual((await save(one)).tracks[0].clips[0].notes, [
    { ...original[0], pitch: 61 },
    ...original.slice(1),
  ])
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Built-in assistant → selected beat-aligned layer, private audition, cancellation, peer-safe undo and stale or empty selection.',
  )
} finally {
  await browser.close()
}
