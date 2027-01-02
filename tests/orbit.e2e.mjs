import { runHosted } from './hostedHarness.mjs'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

await runHosted(36639, async ({ client, btn, click, text, label, shot, restart }) => {
  let a = await client('night'),
    b = await client('day')
  await click(a, 'New project')
  await click(a, 'Create in Music')
  await click(a, 'Create project')
  await text(a, '1 live').waitFor()
  await click(a, 'Add track')
  await a.getByText('Start with a four-bar MIDI pattern').click()
  await click(a, 'More instruments')
  await a.locator('.option', { hasText: 'Orbit' }).click()
  await label(a, 'Orbit patch').selectOption({ label: 'Tidal Bloom' })
  await click(a, 'Save Orbit patch')
  await label(a, 'Patch name').fill('Cloud cover')
  await click(a, 'Save patch')
  await btn(a, 'Load Cloud cover').waitFor()
  await click(a, 'Close')
  const url = a.url()
  await click(a, 'Share')
  await click(a, 'Share with day')
  await text(a, 'Shared with day').waitFor()
  await click(a, 'Close dialog')
  await b.goto(url)
  const open = async (p) => {
    await p
      .locator('.track-name strong')
      .filter({ hasText: /^Orbit$/ })
      .last()
      .click()
    await click(p, 'Instrument')
    await click(p, 'Open Orbit')
    await label(p, 'Orbit patch').waitFor()
  }
  await open(a)
  await open(b)
  await click(b, 'Presets')
  await click(b, 'Saved')
  assert.equal(await btn(b, 'Load Cloud cover').count(), 0)
  await click(b, 'Synth')
  const set = async (p, name, value) => {
    await click(p, 'Enter ' + name)
    const inp = label(p, name + ' value')
    await inp.fill(String(value))
    await inp.press('Enter')
  }
  // Repeat with roles reversed. A peer's edit can arrive between rendering
  // the dial and committing the locally typed value.
  for (const [i, [cutoff, tune]] of [[321, -4], [842, 2], [717, 11], [490, 7]].entries()) {
    await Promise.all([set(i % 2 ? b : a, 'Synth cutoff', cutoff), set(i % 2 ? a : b, 'Tune A', tune)])
    for (const p of [a, b]) {
      await p.waitForFunction(
        ([hz, pitch]) =>
          document.querySelector('[aria-label="Tune A"]')?.getAttribute('aria-valuenow') === String(pitch) &&
          document.querySelector('[aria-label="Synth cutoff"]')?.getAttribute('aria-valuenow') === String(hz),
        [cutoff, tune],
      )
    }
  }
  await click(a, 'Edit wave A')
  await click(a, 'Invert')
  await b.waitForFunction(() => document.querySelector('[aria-label="Oscillator A"]')?.value === 'Custom')
  await shot(b, 'orbit-shared')
  for (const p of [a, b]) await click(p, 'Close')
  const bounce = async (p) => {
    await click(p, 'Save or share')
    await p.locator('label', { hasText: 'WAV depth' }).locator('select').selectOption('32')
    const [dl] = await Promise.all([
      p.waitForEvent('download', { timeout: 60000 }),
      p.locator('button', { hasText: 'Stereo WAV' }).first().click(),
    ])
    const samples = await readFile(await dl.path())
    assert.equal(samples.readUint16LE(20), 3)
    const pos = samples.indexOf('data') + 8
    const pcm = new Float32Array(Uint8Array.from(samples.subarray(pos)).buffer)
    const signal = Math.sqrt(pcm.reduce((ss, n) => ss + n * n, 0) / pcm.length)
    assert.ok(signal > 0.001 && signal < 1, 'Orbit render ' + signal)
    return pcm
  }
  const original = await bounce(a)
  await restart()
  b = await client('day', false)
  await b.goto(url)
  await open(b)
  assert.equal(await label(b, 'Oscillator A').inputValue(), 'Custom')
  assert.equal(await label(b, 'Synth cutoff').getAttribute('aria-valuenow'), '490')
  assert.equal(await label(b, 'Tune A').getAttribute('aria-valuenow'), '7')
  await click(b, 'Close')
  const copy = await bounce(b)
  assert.equal(original.length, copy.length)
  let peak = 0,
    total = 0,
    first = -1,
    last = 0
  for (let i = 0; i < copy.length; i++) {
    const delta = Math.abs(original[i] - copy[i])
    if (delta) {
      if (first < 0) first = i
      last = i
    }
    peak = Math.max(delta, peak)
    total += delta * delta
  }
  const rms = Math.sqrt(total / copy.length)
  console.log({ peak, rms, first, last })
  assert.ok(rms < 0.000001 && peak < 0.0001, 'Different PCM')
  console.log(
    'PASS · hosted Orbit, two editors adjust independent controls, private presets, matching WAVs after restart.',
  )
})
