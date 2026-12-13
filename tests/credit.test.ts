import { test } from 'node:test'
import { commonsLicense } from '../src/suite/credit'
test('Commons preserves a public deed URL, never query strings or fragments', () => {
  assert.equal(
    commonsLicense('http://creativecommons.org/licenses/by/4.0/?language=en#deed'),
    'https://creativecommons.org/licenses/by/4.0/',
  )
  assert.equal(commonsLicense('https://example.org/licenses/by/4.0/'), undefined)
})
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { creditSchema, creditText, originOf, attachCredit } from '../src/suite/credit'
import { addMedia, createVisual, packVisual, unpackVisual } from '../src/sdk'
import { percussion } from '../src/percussion'
import type { Sound } from '../src/soundSources'
const credit = {
  title: 'Seed',
  creator: 'Example',
  license: 'CC BY 4.0',
  source: 'https://commons.wikimedia.org/?curid=5',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  changes: 'Cropped to square',
}
test('The same named credit fits all bundled sounds and survives the audio handoff', async () => {
  const sounds: Sound[] = JSON.parse(await readFile('public/sounds/catalog.json', 'utf8'))
  for (const s of [...sounds, ...percussion]) {
    const data = creditSchema.parse({
      title: s.name,
      creator: s.credit,
      license: s.license,
      source: s.source,
    })
    assert.ok(creditText(data).length <= 2048)
  }
  const worst = {
    title: 't'.repeat(256),
    creator: 'a'.repeat(300),
    license: 'N'.repeat(80),
    source: 'https://example.org/'.padEnd(480, 'x'),
    licenseUrl: 'https://example.org/'.padEnd(480, 'y'),
    changes: 'Z'.repeat(300),
  }
  assert.ok(originOf(attachCredit(new Blob(), worst)).origin!.length <= 2048)
  assert.deepEqual(originOf(new Blob()), {})
})
test('Public credits only: private query strings, local paths and control characters are rejected', () => {
  for (const source of [
    'https://example.org/?private=value',
    'https://user@example.org',
    '/media/file',
    'file:///tmp/one',
    'http://example.org',
    'https://example.org/#section',
  ])
    assert.ok(!creditSchema.safeParse({ ...credit, source }).success)
  assert.ok(!creditSchema.safeParse({ ...credit, creator: 'One\nTwo' }).success)
})
test('Editable portable files preserve terms separately from the file name and media ID', async () => {
  const files = new Map<string, Blob>()
  const blob = new Blob([await readFile('public/art/photo.png')], { type: 'image/png' })
  const { doc, source } = addMedia(createVisual('photo'), files, blob, {
    name: 'Renamed.png',
    width: 300,
    height: 300,
    duration: 0,
    credit,
  })
  const pack = await packVisual(doc, files)
  const bytes = unzipSync(new Uint8Array(await pack.arrayBuffer()))
  assert.equal(strFromU8(bytes['CREDITS.txt']), 'Renamed.png\n' + creditText(credit))
  const next = await unpackVisual(pack)
  assert.deepEqual(next.doc.sources[0].credit, credit)
  assert.notEqual(next.doc.sources[0].id, source.id)
  assert.deepEqual([...next.files.keys()], [next.doc.sources[0].id])
  const noCredit = unzipSync(new Uint8Array(await (await packVisual(createVisual('board'))).arrayBuffer()))
  assert.ok(!noCredit['CREDITS.txt'])
})
