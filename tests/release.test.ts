import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { docSchema, nano, blank, item } from '../src/suite/model'
import { chooseStyle, kits, restyle, swatches } from '../src/suite/identity'
import { designs, coverArt, type Brief } from '../src/release/art'
import { visualizer, plan } from '../src/release/layouts'
import { sample, selection } from '../src/release/produce'
import { demo } from '../src/music'
import { afterglow } from '../src/photo/demo'
import { timing } from '../src/conductor'
import { loopProject } from '../src/range'

const brief: Brief = {
  artist: 'The Satellites and the Blue Mountain Orchestra',
  title: 'The Last Full Moon of September (Live Recording at the Park)',
  key: 'C# minor',
  catalog: 'GS-3031',
  style: kits[0],
  bpm: 144,
  design: 'Orbit',
}
test('The layouts create layered, valid documents at every cover resolution and orientation', () => {
  const photo = afterglow(),
    mix = sample()
  for (const design of designs) {
    const b = { ...brief, design }
    for (const size of [1024, 2048, 3000, 4096]) {
      const cover = docSchema.parse(coverArt(b, design === 'Orbit' ? undefined : photo, size))
      assert.equal(cover.width, size)
      assert.equal(cover.height, size)
      assert.equal(cover.items.find((i) => i.name === 'Title')!.text?.toLowerCase(), b.title.toLowerCase())
      assert.ok(cover.items.filter((i) => i.type === 'text').every((i) => i.size && i.size > 1))
      if (design === 'Orbit') assert.equal(cover.items.filter((i) => i.type === 'path').length, 58)
      if (design === 'Echo') assert.equal(cover.items.filter((i) => i.type === 'image').length, 7)
    }
    for (const ratio of ['9:16', '16:9', '1:1'] as const) {
      const film = docSchema.parse(visualizer(b, photo, mix, mix.duration, [], ratio))
      assert.ok(film.items.every((i) => i.duration === mix.duration))
      assert.deepEqual(film.sources, [photo, mix])
      const [x, y] = ratio.split(':').map(Number)
      assert.equal(film.width / film.height, x / y)
    }
  }
})
test('Visualizer credits retain long names without spending the line on letter spacing', () => {
  const artist = 'The Once and Future Celestial Orchestra with Afterimage & Friends'
  const catalog = 'FMA-0607-SIDE-A'
  for (const ratio of ['1:1', '9:16', '16:9'] as const) {
    const label = (artist + '    /    ' + catalog).toUpperCase()
    const line = visualizer({ ...brief, artist, catalog }, afterglow(), undefined, 20, [], ratio).items.find(
      (i) => i.name === 'Artist',
    )!
    assert.equal(line.text, label)
    assert.ok(line.tracking! > 0 && line.tracking! * label.length <= line.w * 0.18 + 0.001)
    const short = visualizer(
      { ...brief, artist: 'A', catalog: '' },
      afterglow(),
      undefined,
      20,
      [],
      ratio,
    ).items.find((i) => i.name === 'Artist')!
    assert.equal(short.tracking, 3.5)
  }
})

test('Shot planning follows four musical sections and preserves the full span', () => {
  const marks = [0, 1.5, 5, 9].map((at, i) => ({
    id: nano(),
    at,
    name: 'Section ' + (i + 1),
    color: '#36e3f2',
  }))
  const board = docSchema.parse(plan(brief, afterglow(), 10, marks))
  assert.deepEqual(
    board.items.filter((i) => i.type === 'frame').map((i) => i.duration),
    [1.5, 3.5, 4, 1],
  )
  assert.deepEqual(
    board.items.filter((i) => i.type === 'frame').map((i) => i.name),
    marks.map((m) => m.name),
  )
  assert.deepEqual(board.items.find((i) => i.type === 'palette')?.colors, swatches(brief.style))
})
test('Teasers resolve start bars, tempo ramps and section markers in the same clock as a Music bounce', () => {
  const music = demo()
  music.bpm = 108
  music.tempos = [{ beat: 24, bpm: 172, id: 't', ramp: true }]
  music.meters = [{ beat: 4, beats: 5, unit: 4, id: 'm' }]
  music.markers = [2, 13, 50].map((beat) => ({ id: nano(), beat, name: 'At ' + beat, color: '#237af8' }))
  const teaser = selection({ music }, '15 sec', 3)
  assert.equal(teaser.beats![0], 9)
  assert.ok(Math.abs(teaser.duration - 15) < 1e-6)
  const [loopStart, loopEnd] = teaser.beats!
  const clip = loopProject({ ...music, loopStart, loopEnd })
  assert.ok(Math.abs(timing(clip).seconds(clip.loopEnd) - 15) < 1e-6)
  assert.equal(teaser.marks.length, 1)
  assert.ok(Math.abs(teaser.marks[0].at - timing(music).span(9, 13)) < 1e-5)
  assert.deepEqual(selection({ music }, 'Loop', 1).beats, [music.loopStart, music.loopEnd])
  assert.equal(selection({ music }, 'Full mix', 8).beats, undefined)
})
test('Style changes preserve locks and selection, with a non-destructive save-only option', () => {
  const d = blank('video')
  const initial = kits[0],
    to = kits[2]
  d.style = initial
  d.background = initial.paper
  d.lanes[0].locked = true
  d.items = [
    item('text', 'Title', { lane: d.lanes[1].id, color: initial.ink, font: initial.display, size: 88 }),
    item('text', 'Caption', { lane: d.lanes[0].id, color: initial.accent }),
    item('path', 'Sketch', { locked: true, lane: d.lanes[1].id, color: initial.secondary }),
    item('shape', 'Highlight', { lane: d.lanes[1].id, color: initial.accent }),
  ]
  const saved = restyle(d, to, 'Save only')
  assert.equal(saved.items, d.items)
  assert.deepEqual(chooseStyle(saved), to)
  const colors = restyle(d, to, 'Match colors')
  assert.equal(colors.items[0].font, initial.display)
  assert.equal(colors.items[0].color, to.ink)
  assert.equal(colors.items[1], d.items[1])
  assert.equal(colors.items[2], d.items[2])
  assert.equal(colors.items[3].color, to.accent)
  assert.equal(colors.background, to.paper)
  const all = restyle(d, to, 'Restyle', [d.items[0].id])
  assert.equal(all.items[0].font, to.display)
  assert.equal(all.items[3], d.items[3])
  assert.equal(all.background, d.background)
  assert.equal(d.items[0].font, initial.display)
})
