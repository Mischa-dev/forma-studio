import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demo } from '../src/music'
import { commitComp, compSections, compTrack, positionTakes, projectTakes } from '../src/takeComp'
import { validateProject } from '../src/validate'

test('overlapping swipes keep the latest phrase and join adjacent pieces from one take', () => {
  const lanes = positionTakes(projectTakes(demo()).slice(0, 3), true)
  const [a, b, c] = lanes
  const sections = compSections(lanes, [
    { key: b.key, from: 1, to: 6 },
    { key: c.key, from: 5, to: 3 },
    { key: b.key, from: 6, to: 7 },
  ])
  assert.deepEqual(
    sections.map((s) => [s.lane.key, s.start - a.start, s.end - a.start]),
    [
      [a.key, 0, 1],
      [b.key, 1, 3],
      [c.key, 3, 5],
      [b.key, 5, 7],
      [a.key, 7, 16],
    ],
  )
  const restored = compSections(lanes, [
    { key: b.key, from: 1, to: 6 },
    { key: a.key, from: 0, to: 12 },
  ])
  assert.deepEqual(restored, [{ lane: a, start: a.start, end: a.end }])
})

test('aligned comp trims reversed audio in its own tempo and preserves tuning, trim and fades', () => {
  const p = demo()
  const takes = projectTakes(p).slice(0, 2)
  Object.assign(takes[1].clip, {
    offset: 1,
    sourceBpm: 120,
    pitch: 2,
    reverse: true,
    peaks: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
    tuning: { enabled: true, root: 6, scale: 'minor', strength: 1, speed: 0 },
  })
  takes[0].clip.fadeIn = 0.5
  takes[0].clip.fadeOut = 0.75
  const lanes = positionTakes(takes, true)
  const sections = compSections(lanes, [{ key: lanes[1].key, from: 1, to: 4 }])
  const t = compTrack(p, lanes, sections)
  const [left, middle, right] = t.clips
  assert.equal(middle.start, 9)
  assert.equal(middle.offset, 3)
  assert.deepEqual(middle.peaks, [0.4, 0.5, 0.6])
  assert.equal(middle.pitch, 2)
  assert.equal(middle.tuning?.root, 6)
  assert.equal(left.fadeIn, 0.5)
  assert.equal(right.fadeOut, 0.75)
  assert.ok(left.fadeOut! > 0 && left.fadeOut! < 0.02)
  assert.notEqual(left.id, right.id)
  assert.notEqual(left.id, takes[0].clip.id)
  assert.equal(takes[1].clip.start, 32)
})

test('unaligned takes retain timeline positions, clip mutes preserve unrelated regions and all edits are immutable', () => {
  const p = demo()
  const before = structuredClone(p)
  const lanes = positionTakes(projectTakes(p).slice(0, 2), false)
  const sections = compSections(lanes, [{ key: lanes[1].key, from: -3, to: 120 }])
  const { project, track } = commitComp(p, lanes, sections, true)
  validateProject(project)
  assert.deepEqual(p, before)
  assert.deepEqual(
    track.clips.map((c) => [c.start, c.duration]),
    [
      [8, 16],
      [32, 8],
    ],
  )
  assert.equal(project.tracks.length, p.tracks.length + 1)
  assert.equal(project.tracks[1].mute, false)
  assert.deepEqual(
    project.tracks[1].clips.map((c) => !!c.muted),
    [true, true, false],
  )
  assert.equal(project.tracks[2].id, track.id)
  assert.equal(commitComp(p, lanes, sections, false).project.tracks[1], p.tracks[1])
})

test('whole take tracks mute once and hand off solo to the new comp', () => {
  const p = demo()
  p.tracks[1].clips = p.tracks[1].clips.slice(0, 1)
  p.tracks[1].solo = true
  p.tracks[3].clips = p.tracks[3].clips.slice(0, 1)
  const lanes = positionTakes(projectTakes(p).slice(0, 2), true)
  const sections = compSections(lanes, [{ key: lanes[1].key, from: 2, to: 5 }])
  const { project, track } = commitComp(p, lanes, sections, true)
  assert.ok(project.tracks[1].mute)
  assert.ok(project.tracks[4].mute)
  assert.ok(!project.tracks[1].solo)
  assert.ok(track.solo && !track.mute)
  assert.equal(project.tracks[1].clips[0].muted, undefined)
})
