import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVisual, searchLibrary, createMusic, projectCatalog } from '../src/sdk'
import { placeAsset } from '../src/suite/creative'
import { buildTrack } from '../src/browse'
import { factory } from '../src/orbit/presets'
import { active } from '../src/orbit/schema'
test('Catalog has pageable built-ins, licensed samples, textures and typefaces', () => {
  const first = searchLibrary('all')
  assert.equal(first.items.length, 24)
  assert.ok(first.total > 100)
  assert.notDeepEqual(first.items, searchLibrary('all', '', 24).items)
  assert.ok(searchLibrary('sample', 'FluidR3').items.every((x) => 'credit' in x && x.credit))
  assert.equal(searchLibrary('font', 'Bodoni').total, 1)
  const doc = createVisual('photo')
  const paper = placeAsset(doc, 0, { id: 'paper-grid' })
  assert.equal(paper.rows.length, 34)
  const title = placeAsset(paper.doc, 0, {
    id: 'signal',
    title: 'Private words',
    font: 'Bodoni Moda Variable',
  })
  assert.ok(title.rows.some((i) => i.font === 'Bodoni Moda Variable' && i.text === 'Private words'))
  title.doc.items[1] = { ...title.doc.items[1], hidden: true, name: 'Private layer' }
  assert.equal(searchLibrary('project', 'Private', 0, undefined, title.doc).total, 0)
  assert.equal(projectCatalog().length, 0)
  assert.ok(projectCatalog(title.doc).every((row) => row.item !== 2))
  assert.equal(doc.items.length, 0)
})
test('Orbit library adds an editable independent voice, not a shared factory or user patch pointer', async () => {
  const song = createMusic()
  const { preset, category, tags } = factory[0]
  const track = await buildTrack(
    {
      kind: 'Instruments',
      name: preset.orbit.name,
      voice: preset,
      category,
      tags,
      id: 'patch',
      pack: 'Orbit',
    },
    song,
    0,
    true,
  )
  assert.ok(active(track))
  assert.notEqual(track.orbit, preset.orbit)
  assert.deepEqual(track.orbit, preset.orbit)
  assert.ok(projectCatalog({ ...song, tracks: [track] }).some((x) => x.category === 'Orbit' && x.track === 1))
})
