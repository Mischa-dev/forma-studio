import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publicationList, browserFile } from '../scripts/distribution.mjs'
import { verify } from '../scripts/verify-release.mjs'

test('The same public list excludes handoffs and personal notes from both archives', () => {
  const included = publicationList([
    'README.md',
    'DEPLOY-HANDOFF.md',
    'DEPLOY-HANDOFF-local.md',
    'weekend.md',
    'private/recording.ogg',
    'scripts/DEPLOY-HANDOFF.md',
    'src/a.ts',
    'CREDITS.txt',
    'third-party/a/LICENSE',
    'public/art/photo.png',
    'Front-Porch.wav',
    'public/../scratch/draft.json',
  ])
  assert.deepEqual(
    [...included],
    [
      'README.md',
      'src/a.ts',
      'CREDITS.txt',
      'third-party/a/LICENSE',
      'public/art/photo.png',
      'Front-Porch.wav',
    ],
  )
  for (const file of [
    'art/photo.png',
    'index.html',
    'forma-pack.json',
    'assets/Board-cQ_T38-1.js',
    'assets/font-12345678.woff2',
  ])
    assert.ok(browserFile(file, included), file)
  for (const file of [
    'art/private.png',
    'speech/model.onnx',
    'music.wav',
    'assets/draft.md',
    'assets/custom.js',
  ])
    assert.ok(!browserFile(file, included), file)
})

test('An unpacked copy verifies without starting the server and identifies changed or missing files', () => {
  const folder = mkdtempSync(join(tmpdir(), 'forma-distribution-'))
  mkdirSync(join(folder, 'dist'))
  mkdirSync(join(folder, 'Source'))
  const names = ['studio.mjs', 'sdk.mjs', 'mcp.mjs', 'dist/index.html', 'Source/Forma-source.zip']
  const files = Object.fromEntries(
    names.map((name) => [name, createHash('sha256').update(name).digest('hex')]),
  )
  writeFileSync(join(folder, 'release-checksums.json'), JSON.stringify(files))
  for (const name of names.slice(0, -1)) writeFileSync(join(folder, name), name)
  assert.throws(() => verify(folder), /Forma-source.zip/)
  writeFileSync(join(folder, names[4]), names[4])
  assert.equal(verify(folder), 5)
  const script = join(folder, 'verify-release.mjs'),
    launcher = join(folder, 'check.mjs')
  copyFileSync(new URL('../scripts/verify-release.mjs', import.meta.url), script)
  if (process.platform === 'win32') copyFileSync(script, launcher)
  else symlinkSync(script, launcher)
  const cli = () => spawnSync(process.execPath, [launcher], { encoding: 'utf8' })
  const valid = cli()
  assert.equal(valid.status, 0)
  assert.match(valid.stdout, /Verified 5 packaged files/)
  writeFileSync(join(folder, names[0]), 'old copy')
  assert.throws(() => verify(folder), /Not the packaged file: studio.mjs/)
  const stale = cli()
  assert.notEqual(stale.status, 0)
  assert.match(stale.stderr, /Not the packaged file: studio.mjs/)
})
