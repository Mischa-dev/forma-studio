import test from 'node:test'
import assert from 'node:assert/strict'
import { loopTrack, loops, presetTrack, presets } from '../src/packs'
import { parts, suites } from '../src/scores'
import { blank } from '../src/music'
import { validateProject } from '../src/validate'

test('all packs resolve to distinct, searchable parts and complete score data', () => {
  assert.ok(loops.length >= 400)
  assert.ok(suites.length >= 30)
  assert.ok(presets.length >= 90)
  const all = [...loops, ...presets]
  assert.equal(new Set(all.map((entry) => entry.id)).size, all.length)
  assert.equal(new Set(all.map((entry) => entry.name)).size, all.length)
  for (const entry of all) {
    assert.match(entry.id, /^[\w-]+$/)
    assert.ok(entry.name?.trim() && entry.pack.trim() && entry.tags[0])
  }
  for (const s of suites) {
    assert.equal(s.titles.length, parts.length)
    assert.equal(s.patch.length, parts.length)
    assert.equal(loops.filter((loop) => loop.pack === s.name).length, parts.length)
    assert.match(s.chords, /^[1-7]{4}([1-7]{4})?$/)
    assert.match(s.hook, /^[0-9abcpn.-]{16}\/[0-9abcpn.-]{16}$/)
    for (const line of [s.answer, s.low, s.high, s.arp, s.pick]) assert.match(line, /^[0-9abcpn.-]{16}$/)
    for (const line of [s.guitar, s.keys, s.pad]) assert.match(line, /^[012x.-]{16}$/)
    for (const beat of [s.beat, s.alt]) {
      assert.equal(beat.length, 4)
      assert.match(beat[1], /^[srph][0-9a-f]+$/)
      for (const line of [beat[0], beat[2], beat[3], ...s.perc]) assert.match(line, /^[0-9a-f]+$/)
    }
  }
})

test('presets produce distinct, validated, editable sounds with independent track IDs', () => {
  const unique = new Set()
  for (const preset of presets) {
    const { id, name, ...sound } = presetTrack(preset)
    assert.equal(name, preset.name)
    assert.equal(sound.instrument, preset.instrument)
    assert.equal(sound.clips.length, 0)
    assert.notEqual(presetTrack(preset).id, id)
    unique.add(JSON.stringify(sound))
  }
  assert.equal(unique.size, presets.length)
  // A song holds 128 tracks, and the library has more presets than that.
  for (let i = 0; i < presets.length; i += 128)
    validateProject({ ...blank(), tracks: presets.slice(i, i + 128).map(presetTrack) })
})

test('all MIDI phrases differ after normalizing pitch, tempo, microtiming, velocity, and timbre', () => {
  const fingerprints = new Map<string, string>()
  const p = blank()
  for (const loop of loops) {
    const { notes } = loopTrack(loop, p, 0).clips[0]
    assert.ok(notes.length >= 4)
    const fingerprint = notes
      .map((n) => [n.pitch - notes[0].pitch, Math.round(n.start * 4), Math.round(n.duration * 4)])
      .join(';')
    assert.equal(
      fingerprints.has(fingerprint),
      false,
      loop.name + ' duplicates ' + fingerprints.get(fingerprint),
    )
    fingerprints.set(fingerprint, loop.name)
  }
})

test('every phrase fits the song meter and key, preserves GM drums, and survives validation', () => {
  const p = blank()
  const cases = [
    ['C major', 4, [0, 2, 4, 5, 7, 9, 11]],
    ['F# minor', 3, [6, 8, 9, 11, 1, 2, 4]],
    ['Bb major', 7, [10, 0, 2, 3, 5, 7, 9]],
    ['D minor', 1, [2, 4, 5, 7, 9, 10, 0]],
    ['A major', 16, [9, 11, 1, 2, 4, 6, 8]],
  ] as const
  for (const loop of loops) {
    const baseline = loopTrack(loop, p, 0)
    const source = baseline.clips[0]
    for (const [key, beats, scale] of cases) {
      const song = { ...p, key, beats, bpm: loop.bpm }
      const t = loopTrack(loop, song, 1.75)
      const c = t.clips[0]
      assert.equal(c.start, 1.75)
      assert.equal(c.duration, beats * loop.bars)
      assert.equal(t.instrument, loop.instrument)
      assert.notEqual(c.id, source.id)
      assert.notEqual(t.id, baseline.id)
      const last = new Map<number, number>()
      for (const n of c.notes) {
        assert.ok(n.start + n.duration <= c.duration, loop.name)
        assert.ok(n.start >= (last.get(n.pitch) ?? 0), loop.name + ' overlaps itself on pitch ' + n.pitch)
        last.set(n.pitch, n.start + n.duration)
        if (t.instrument !== 'drums')
          assert.ok((scale as readonly number[]).includes(n.pitch % 12), loop.name + ' at ' + key)
      }
      if (t.instrument === 'drums')
        assert.deepEqual(
          c.notes.map((n) => n.pitch),
          source.notes.map((n) => n.pitch),
        )
      validateProject({ ...song, tracks: [t] })
    }
  }
})
