import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readProject } from '../src/media'
import { blank, canvasFor, docSchema, getTime, movieFor, unshaped } from '../src/suite/model'
import { songTemplates, styleTemplates } from '../src/start/songs'
import { templates } from '../src/start/visual'

test('Every design template is a valid, separate project with a thumbnail', () => {
  for (const [kind, list] of Object.entries(templates))
    for (const t of list) {
      const a = docSchema.parse(t.make()),
        b = t.make()
      assert.equal(a.kind, kind)
      assert.ok(a.items.length, t.id)
      assert.ok(existsSync('public/art/templates/' + t.id + '.webp'), 'Run npm run template-art for ' + t.id)
      const ids = new Set(a.items.map((i) => i.id))
      assert.ok(!b.items.some((i) => ids.has(i.id)), t.id + ' shares layers between projects')
    }
})
test('Nothing overlaps on one video track, and media never runs past its end', () => {
  for (const t of templates.video) {
    const d = t.make()
    assert.ok(getTime(d) >= 6, t.id)
    for (const lane of d.lanes) {
      const row = d.items.filter((i) => i.lane === lane.id).sort((a, b) => a.start - b.start)
      row.forEach((i, k) => {
        if (k) assert.ok(row[k - 1].start + row[k - 1].duration <= i.start + 1e-6, t.id + ' · ' + i.name)
        const media = d.sources.find((s) => s.id === i.source)
        if (media?.duration) assert.ok(i.offset + i.duration <= media.duration + 1e-6, t.id + ' · ' + i.name)
      })
    }
  }
})
test('Every song template opens, and vocal templates are ready to sing on', () => {
  for (const t of [...songTemplates, ...styleTemplates]) {
    const p = readProject(JSON.stringify(t.make()))
    assert.ok(p.tracks.some((t) => t.clips.some((c) => c.notes.length)), t.id)
  }
  const sing = songTemplates.find((t) => t.id === 'sing')!.make()
  assert.equal(sing.tracks[0].instrument, 'audio')
  assert.equal(new Set(styleTemplates.map((t) => t.id)).size, styleTemplates.length)
})
test('A blank page takes its first picture’s shape only while nobody has chosen one', () => {
  const page = blank('photo')
  assert.ok(unshaped(page))
  assert.ok(unshaped({ ...page, background: '#ffffff' }))
  assert.ok(!unshaped({ ...page, width: 1080 }))
  assert.ok(!unshaped({ ...page, artboards: [{ id: 'a', name: 'Square', x: 0, y: 0, w: 1600, h: 1600 }] }))
  assert.deepEqual(canvasFor(900, 600), { width: 900, height: 600 })
  assert.deepEqual(movieFor(2160, 3840), { width: 1080, height: 1920 })
  assert.deepEqual(movieFor(720, 1280), { width: 1080, height: 1920 })
  const wide = movieFor(6000, 600)
  assert.ok(wide.width <= 3840 && wide.height % 2 === 0)
  const big = canvasFor(20000, 5000)
  assert.ok(big.width <= 16384 && big.width * big.height <= 64 * 1024 * 1024)
})
