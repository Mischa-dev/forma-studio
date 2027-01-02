import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/music'
import { startSong, starters } from '../src/templates'
import { validateProject } from '../src/validate'
import { appendScene, performanceProject, queue, scene } from '../src/scenes'
import { loopProject } from '../src/range'
import { readProject, writeProject } from '../src/media'
import { localCommand } from '../src/assistant'
import { boundaries, equalCuts, detectCuts, makeSampler } from '../src/samplerVoice'
import { findSounds, searchEntries, instrumentEntries, loopEntries, pitchDistance } from '../src/browse'

test('Every starter has four song sections, aligned clips and a vocal lane', () => {
  assert.equal(starters.length, 37)
  for (const pack of starters) {
    const p = validateProject(startSong(pack.pack))
    assert.equal(p.markers?.length, 4)
    assert.equal(p.bpm, pack.bpm)
    assert.equal(p.key, pack.key)
    assert.equal(p.tracks.at(-1)?.instrument, 'audio')
    for (const t of p.tracks.slice(0, -1)) {
      assert.ok(t.clips.length)
      for (const c of t.clips) {
        assert.ok(c.start + c.duration <= p.loopEnd)
        assert.ok(
          c.notes.some((n) => n.velocity > 0),
          pack.pack + ' ' + t.name,
        )
      }
    }
  }
})
test('Scene changes land on the next bar, then append in one new range', () => {
  const p = demo(),
    first = scene(p, 0),
    lead = p.tracks[0],
    next = scene(p, 1)
  const cells = queue(p, first, { [lead.id]: next[lead.id] }, 1.1, false)
  assert.equal(cells[lead.id].at, 4)
  const live = performanceProject(p, cells)
  assert.equal(live.tracks[0].clips[0].duration, 4)
  assert.equal(live.tracks[0].clips[1].start, 4)
  assert.equal(live.tracks[0].clips[1].name, lead.clips[1].name)
  assert.equal(live.tracks[1].clips[0].start, 0)
  const arrangement = validateProject(appendScene(p, cells, 4))
  assert.equal(arrangement.loopEnd - arrangement.loopStart, 16)
  assert.equal(lead.clips.length, 3)
  assert.equal(arrangement.tracks[0].clips[3].name, lead.clips[1].name)
})
test('Loop export crops a reversed source and interpolates the gain curve', () => {
  const p = demo()
  const t = p.tracks[1],
    c = t.clips[0]
  c.reverse = true
  t.automation = [
    { beat: 0, value: 0 },
    { beat: 20, value: 1 },
  ]
  p.loopStart = 10
  p.loopEnd = 14
  const x = loopProject(p).tracks[1]
  assert.deepEqual(x.automation, [
    { beat: 0, value: 0.5 },
    { beat: 4, value: 0.7 },
  ])
  assert.equal(x.clips[0].duration, 4)
  assert.equal(x.clips[0].start, 0)
  assert.ok(Math.abs(x.clips[0].offset! - ((c.duration - 6) * 60) / p.bpm) < 0.0001)
})
test('Sampler zones and audio bytes round-trip a project with shared samples', async () => {
  const p = demo(),
    c = p.tracks[1].clips[0]
  c.audio = 'data:audio/wav;base64,AAAA'
  const track = makeSampler(c, p.bpm, 6)
  track.mapping.mode = 'slice'
  track.mapping.cuts = equalCuts(8)
  p.tracks.push(track)
  assert.equal(boundaries(track.mapping).length, 9)
  const file = await writeProject(p).text()
  assert.equal(file.split('data:audio/wav').length, 2)
  assert.deepEqual(readProject(file).tracks.at(-1)?.mapping, track.mapping)
  const hits = Array.from({ length: 100 }, (_, i) => (i % 20 === 0 ? 0.9 : 0.01))
  assert.deepEqual(detectCuts(hits, 1), [0.2, 0.4, 0.6, 0.8])
})
test('Genre aliases and key transposition work with note name accidentals', () => {
  assert.ok(searchEntries(loopEntries, 'hyper pop beats').length)
  assert.ok(searchEntries(instrumentEntries, 'guitars').length >= 6)
  assert.equal(pitchDistance('F# minor', 'Ab minor'), 2)
  assert.equal(pitchDistance('B minor', 'C major'), 1)
})
test('Contextual assistant quick actions edit the selected clip and track', () => {
  const p = demo()
  const vocal = p.tracks[1]
  const selection = { trackId: vocal.id, clipId: vocal.clips[0].id }
  const result = localCommand('Hard tune this to the song key', p, selection, 0)
  assert.ok(result?.project?.tracks[1].clips[0].tuning?.enabled)
  assert.equal(
    localCommand('Add a compressor', p, selection, 0)?.project?.tracks[1].fx?.[0].type,
    'compressor',
  )
})

test('Sounds are found by how people describe them', () => {
  const all = [...loopEntries, ...instrumentEntries]
  const first = (q: string) => findSounds(all, q).list[0]
  const sad = findSounds(all, 'a sad guitar')
  assert.equal(sad.near, false)
  assert.ok(sad.list.length > 10 && sad.list.every((e) => /guitar/i.test([e.name, e.category, ...e.tags].join(' '))))
  assert.equal(first('rain').name.slice(0, 4), 'Rain')
  // An organ is not organic, and plurals don't matter.
  assert.match(first('church').name, /organ/i)
  assert.match(first('trumpets').name, /trumpet/i)
  const banjo = findSounds(all, 'banjo solo')
  assert.ok(banjo.near)
  assert.match(banjo.list[0].name, /banjo/i)
  for (const word of ['constructor', '__proto__', 'toString']) assert.deepEqual(findSounds(all, word).list, [])
  assert.deepEqual(findSounds(all, 'zzzz'), { list: [], near: false })
  assert.equal(findSounds(all, ' ').list, all)
})
