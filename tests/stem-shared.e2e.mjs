import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runHosted } from './hostedHarness.mjs'
import { makeStems } from './stemFixture.ts'
import { difference, offset, pcm } from './stemCheck.mjs'

// On a server a song has less room, so a long set of stems is kept as smaller
// copies. They still have to start on the same sample and play at the same level.
const { files, mix } = makeStems(24, 0.01)
const folder = await mkdtemp(join(tmpdir(), 'stems-'))
const paths = []
for (const f of files) {
  paths.push(join(folder, f.name))
  await writeFile(paths.at(-1), f.data)
}
await runHosted(37822, async ({ client, btn, click, library, url }) => {
  const p = await client('iris')
  await click(p, 'Open Music')
  await p.getByLabel('Bring in stems').setInputFiles(paths)
  const dialog = p.getByRole('dialog', { name: 'Bring in your stems' })
  const make = dialog.getByRole('button', { name: 'Make the song · 6 tracks' })
  await make.waitFor({ timeout: 90000 })
  await dialog.getByText(/high-quality smaller copies/).waitFor()
  await make.click()
  await p.getByText('Added 6 tracks, all lined up at bar 1.').waitFor({ timeout: 90000 })
  await p.getByText('Live now').waitFor({ timeout: 60000 })
  const song = (await library(p)).songs.find((x) => x.name === 'Paper Moons')
  assert.ok(song, 'The song is not in the library')
  // Someone coming back later hears the same thing.
  await p.reload()
  await btn(p, 'Save or share').waitFor()
  await click(p, 'Save or share')
  await p.getByLabel('WAV depth').selectOption('32')
  await p.getByLabel('Sample rate').selectOption('44100')
  await p.getByLabel('Range', { exact: true }).selectOption('0')
  await p.getByLabel('Loudness', { exact: true }).selectOption('0')
  const [file] = await Promise.all([
    p.waitForEvent('download', { timeout: 90000 }),
    p.getByRole('dialog').locator('button', { hasText: 'Stereo WAV' }).first().click(),
  ])
  const a = pcm(mix),
    b = pcm(await readFile(await file.path()))
  const { late, level } = offset(a, b, 700)
  console.log('late', late, 'samples · level', level.toFixed(2), 'dB · difference', difference(a, b, late).toFixed(1), 'dB')
  assert.ok(Math.abs(late) <= 2, 'The stems moved by ' + late + ' samples')
  assert.ok(Math.abs(level) < 0.2)
  assert.ok(difference(a, b, late) < -18)
  console.log('shared stems passed', url)
})
