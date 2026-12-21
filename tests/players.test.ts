import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import { parseChord, progression, qualities, tones } from '../src/chords'
import type { Clip, Project } from '../src/model'
import { cutAt, mergeMidi } from '../src/regions'
import { loopTo, moveStart, separateLoops, slices } from '../src/regionLoops'
import { kitRow } from '../src/rhythm'
import { validateProject } from '../src/validate'
import { applyDelta, projectDelta } from '../src/delta'
import { roles, setEdit, sliceEdits, type Role } from '../src/players/model'
import { bands, newPlayer, styleOf, styles } from '../src/players/styles'
import { refreshPlayers } from '../src/players/refresh'
import { addPlayers, chordChoices, fullBars, nearestPlayer } from '../src/players/band'
import { fretted } from '../src/players/harmony'
import { shapeBar } from '../src/players/stage'
import { Song } from '../src/players/song'

const part = (role: Role, style: string, more = {}, bars = 8): Clip => ({
  id: role,
  name: role,
  start: 0,
  duration: bars * 4,
  notes: [],
  player: { ...newPlayer(role, style, 11), ...more },
})
function band(play: Partial<Record<Role, string>>, more: Partial<Project> = {}, settings = {}) {
  const p: Project = {
    ...blank(),
    chords: progression('C G Am F C G Am F', { beats: 4, key: 'C major' }, 0),
    ...more,
  }
  p.tracks = roles
    .filter((r) => play[r])
    .map((r) => ({
      ...makeTrack(r === 'keys' ? 'piano' : r),
      id: 't-' + r,
      clips: [part(r, play[r]!, settings)],
    }))
  return refreshPlayers(p)
}
const clipOf = (p: Project, role: Role) => p.tracks.find((t) => t.id === 't-' + role)!.clips[0]
const inBar = (c: Clip, bar: number) =>
  c.notes.filter((n) => n.start >= bar * 4 - 0.08 && n.start < bar * 4 + 3.92)
const put = (p: Project, role: Role, v: Partial<Clip>): Project => ({
  ...p,
  tracks: p.tracks.map((t) => (t.id === 't-' + role ? { ...t, clips: [{ ...t.clips[0], ...v }] } : t)),
})

test('every style and groove plays valid notes in every meter', () => {
  const meters = [
    [4, 4],
    [3, 4],
    [2, 4],
    [5, 4],
    [6, 8],
    [7, 8],
    [12, 8],
    [2, 2],
    [5, 16],
    [1, 4],
  ] as const
  for (const role of roles)
    for (const style of Object.keys(styles[role]))
      for (const [beats, beatUnit] of meters)
        for (let groove = 0; groove < 4; groove++)
          for (const [energy, busy] of [
            [0, 0],
            [1, 1],
          ]) {
            const p = band(
              { [role]: style },
              { beats, beatUnit },
              { groove, energy, busy, fills: busy, human: 1 },
            )
            const c = clipOf(p, role),
              at = [role, style, groove, beats + '/' + beatUnit].join(' ')
            assert.ok(c.notes.length, at)
            assert.equal(new Set(c.notes.map((n) => n.id)).size, c.notes.length, at)
            const [low, high] = { drums: [36, 59], bass: [24, 60], keys: [28, 96], guitar: [40, 88] }[role]
            for (const n of c.notes) {
              assert.ok(n.pitch >= low && n.pitch <= high, at + ' pitch ' + n.pitch)
              assert.ok(n.start >= 0 && n.duration > 0 && n.start + n.duration <= c.duration + 1e-6, at)
              assert.ok(n.velocity > 0 && n.velocity <= 1, at)
            }
          }
})

test('a band survives a saved project and gives the same performance again', () => {
  const p = band({ drums: 'funk', bass: 'funk', keys: 'soul', guitar: 'funk' })
  const saved = validateProject(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(clipOf(saved, 'keys').player, clipOf(p, 'keys').player)
  assert.equal(refreshPlayers(saved), saved)
})

test('bass and chords follow the chord track', () => {
  const p = band({ bass: 'simple', keys: 'chords', guitar: 'strum' })
  const roots = [0, 7, 9, 5]
  for (let bar = 0; bar < 8; bar++) {
    const down = inBar(clipOf(p, 'bass'), bar)[0]
    assert.equal(down.pitch % 12, roots[bar % 4])
    const chord = tones(p.chords![bar])
    for (const role of ['keys', 'guitar'] as const)
      for (const n of inBar(clipOf(p, role), bar))
        assert.ok(chord.includes(n.pitch % 12), role + ' bar ' + bar)
  }
  const next = refreshPlayers({ ...p, chords: progression('Dm G C C', { beats: 4, key: 'C major' }, 0) }, p)
  assert.equal(inBar(clipOf(next, 'bass'), 0)[0].pitch % 12, 2)
  const slash = refreshPlayers({ ...p, chords: progression('C/E', { beats: 4, key: 'C major' }, 0) }, p)
  assert.equal(inBar(clipOf(slash, 'bass'), 0)[0].pitch % 12, 4)
})

test('a chord that changes inside a bar is played where it changes', () => {
  const chords = progression('C F', { beats: 4, key: 'C major' }, 0).map((c, i) => ({
    ...c,
    beat: i * 2.5,
    duration: 2.5,
  }))
  const p = band({ bass: 'pocket', keys: 'pop' }, { chords })
  for (const role of ['bass', 'keys'] as const) {
    const near = clipOf(p, role).notes.filter((n) => Math.abs(n.start - 2.5) < 0.1)
    assert.ok(
      near.some((n) => n.pitch % 12 === 5),
      role,
    )
    for (const n of clipOf(p, role).notes)
      if (role === 'keys' && n.start < 2.4) assert.ok(n.start + n.duration < 2.62)
  }
})

test('the bass lands with the kick drum and shares its swing', () => {
  const p = band({ drums: 'soul', bass: 'pocket' }, {}, { human: 1, swing: 0.6 })
  const kicks = clipOf(p, 'drums').notes.filter((n) => kitRow(n.pitch) === 36)
  const bass = clipOf(p, 'bass').notes
  const matched = kicks.filter((k) => bass.some((n) => Math.abs(n.start - k.start) < 0.03))
  assert.ok(matched.length / kicks.length > 0.9, matched.length + ' of ' + kicks.length)
  const other = refreshPlayers(put(p, 'drums', { player: { ...clipOf(p, 'drums').player!, groove: 2 } }), p)
  assert.notDeepEqual(clipOf(other, 'bass').notes, bass)
})

test('sections shape the energy, and a fill leads into the next one', () => {
  const markers = [
    { id: 'a', beat: 0, name: 'Verse', color: '#ffffff' },
    { id: 'b', beat: 16, name: 'Chorus', color: '#ffffff' },
  ]
  const p = band({ drums: 'rock', keys: 'pop' }, { markers })
  const loud = (bar: number) =>
    Math.max(
      ...inBar(clipOf(p, 'drums'), bar)
        .filter((n) => n.pitch === 38)
        .map((n) => n.velocity),
    )
  assert.ok(loud(5) > loud(1) + 0.08)
  const drums = clipOf(p, 'drums')
  assert.ok(
    inBar(drums, 4).some((n) => [49, 57].includes(n.pitch) && n.start < 16.1),
    'crash on the chorus',
  )
  assert.ok(inBar(drums, 3).filter((n) => ![36, 42].includes(n.pitch) && n.start > 14).length >= 2, 'fill')
  const flat = refreshPlayers(put(p, 'drums', { player: { ...drums.player!, sections: false } }), p)
  const song = new Song(flat)
  assert.equal(shapeBar(song, clipOf(flat, 'drums').player!, 5).energy, clipOf(flat, 'drums').player!.energy)
})

test('keys make room when somebody sings', () => {
  const p = band({ keys: 'pop' }, {}, { busy: 0.6 })
  const vocal = {
    ...makeTrack('audio'),
    name: 'Lead vocal',
    clips: [{ id: 'v', name: 'v', start: 0, duration: 16, notes: [], audio: '/loops/voice-0.wav' }],
  }
  const next = refreshPlayers({ ...p, tracks: [...p.tracks, vocal] }, p)
  const weight = (q: Project, a: number, b: number) =>
    clipOf(q, 'keys')
      .notes.filter((n) => n.start >= a && n.start < b)
      .reduce((s, n) => s + n.velocity, 0)
  assert.ok(weight(next, 0, 15) < weight(p, 0, 15))
  assert.ok(Math.max(...clipOf(next, 'keys').notes.map((n) => n.pitch)) <= 84)
})

test('bars changed by hand are kept while the rest keeps following', () => {
  const p = band({ bass: 'pocket' })
  const c = clipOf(p, 'bass')
  const mine = inBar(c, 2)[0]
  const edited = refreshPlayers(
    put(p, 'bass', { notes: c.notes.map((n) => (n === mine ? { ...n, pitch: 50 } : n)) }),
    p,
  )
  assert.deepEqual(clipOf(edited, 'bass').player!.edits, [{ at: 8, length: 4 }])
  const next = refreshPlayers(
    { ...edited, chords: progression('E B', { beats: 4, key: 'E major' }, 0) },
    edited,
  )
  assert.deepEqual(inBar(clipOf(next, 'bass'), 2), inBar(clipOf(edited, 'bass'), 2))
  assert.equal(inBar(clipOf(next, 'bass'), 0)[0].pitch % 12, 4)
  // Deleting every note in a bar is an edit too.
  const silent = refreshPlayers(put(p, 'bass', { notes: c.notes.filter((n) => !inBar(c, 5).includes(n)) }), p)
  assert.equal(inBar(clipOf(refreshPlayers({ ...silent, key: 'G major' }, silent), 'bass'), 5).length, 0)
  // Giving it back restores the player's own notes.
  const back = refreshPlayers(
    put(edited, 'bass', { player: setEdit(clipOf(edited, 'bass').player!, 8, 4) }),
    edited,
  )
  assert.deepEqual(clipOf(back, 'bass').notes, c.notes)
})

test('one bar can be played again without touching the others', () => {
  const p = band({ drums: 'funk' }, {}, { busy: 0.8 })
  const c = clipOf(p, 'drums')
  const next = refreshPlayers(put(p, 'drums', { player: setEdit(c.player!, 4, 4, { take: 5 }) }), p)
  const d = clipOf(next, 'drums')
  assert.notDeepEqual(inBar(d, 1), inBar(c, 1))
  for (const bar of [0, 2, 3, 4, 5, 6, 7]) assert.deepEqual(inBar(d, bar), inBar(c, bar))
})

test('cutting a region leaves the performance alone, and lengthening continues it', () => {
  const p = band({ drums: 'pop', bass: 'motown', keys: 'pop' })
  const before = clipOf(p, 'bass').notes
  const edited = refreshPlayers(
    put(p, 'bass', { player: setEdit(clipOf(p, 'bass').player!, 20, 4, { take: 3 }) }),
    p,
  )
  const t = edited.tracks[1]
  const cut = refreshPlayers(cutAt(edited, [{ track: t, clip: t.clips[0] }], 16), edited)
  const [a, b] = cut.tracks[1].clips
  assert.deepEqual(b.player!.edits, [{ at: 4, length: 4, take: 3 }])
  const near = (list: Clip['notes'], shift = 0) =>
    list.map((n) => [n.pitch, (n.start + shift + 0.001).toFixed(2)].join())
  assert.deepEqual(near(a.notes), near(before.filter((n) => n.start < 15.92)).slice(0, a.notes.length))
  assert.equal(
    near(b.notes, 16).join(' ').slice(12),
    near(clipOf(edited, 'bass').notes.filter((n) => n.start > 15.92))
      .join(' ')
      .slice(12),
  )
  const longer = refreshPlayers(put(p, 'bass', { duration: 48 }), p)
  assert.ok(clipOf(longer, 'bass').notes.some((n) => n.start > 44))
  assert.equal(clipOf(longer, 'bass').player!.edits, undefined)
  const joined = mergeMidi(
    cut,
    cut.tracks[1].clips.map((clip) => ({ track: cut.tracks[1], clip })),
  )
  assert.equal(joined.project.tracks[1].clips[0].player, undefined)
  assert.deepEqual(sliceEdits(edited.tracks[1].clips[0].player!, 0, 8).edits, undefined)
})

test('unrelated edits leave the parts untouched', () => {
  const p = band({ drums: 'rock', bass: 'drive', keys: 'pop', guitar: 'power' })
  const next = { ...p, tracks: p.tracks.map((t) => ({ ...t, volume: 0.3 })) }
  assert.equal(refreshPlayers(next, p), next)
  assert.equal(refreshPlayers({ ...p, master: 0.4 }, p).tracks, p.tracks)
})

test('a collaborator receives the same notes', () => {
  const p = band({ drums: 'pop', bass: 'pocket', keys: 'pop' })
  const next = refreshPlayers({ ...p, chords: progression('Dm A', { beats: 4, key: 'D minor' }, 0) }, p)
  assert.deepEqual(applyDelta(p, projectDelta(p, next)), next)
})

test('guitar shapes fit a hand', () => {
  const strings = [40, 45, 50, 55, 59, 64]
  const show = (name: string, where: 'open' | 'mid') => {
    const c = parseChord(name)!
    return fretted(c, [...qualities[c.quality]], where)
      .map((n, i) => (n === null ? 'x' : n - strings[i]))
      .join('')
  }
  assert.equal(show('C', 'open'), 'x32010')
  assert.equal(show('G', 'open'), '320003')
  assert.equal(show('Am', 'open'), 'x02210')
  assert.equal(show('D', 'open'), 'xx0232')
  assert.equal(show('F', 'open'), '133211')
  assert.equal(show('Em', 'open'), '022000')
  for (const quality of Object.keys(qualities) as (keyof typeof qualities)[])
    for (let root = 0; root < 12; root++)
      for (const where of ['open', 'mid', 'top', 'power'] as const) {
        const shape = fretted({ root, quality }, [...qualities[quality]], where)
        const frets = shape.map((n, i) => (n === null ? null : n - strings[i]))
        const held = frets.filter((f): f is number => !!f)
        assert.equal(shape.length, 6)
        assert.ok(shape.filter((n) => n !== null).length >= 2, quality + root + where)
        assert.ok(!held.length || Math.max(...held) - Math.min(...held) <= 3, quality + root + where + frets)
        assert.ok(held.every((f) => f > 0 && f < 15))
      }
})

test('adding a band brings chords, tempo and sections', () => {
  for (const b of bands) {
    for (const role of roles) assert.ok(Object.hasOwn(styles[role], b.play[role]), b.name + ' ' + role)
    const { project, tracks } = addPlayers(blank(), {
      play: b.play,
      length: 'full',
      chords: b.chords,
      bpm: b.bpm,
      start: 0,
    })
    validateProject(JSON.parse(JSON.stringify(project)))
    assert.equal(project.tracks.length, 4)
    assert.deepEqual(
      project.tracks.map((t) => t.id),
      tracks,
    )
    assert.equal(project.bpm, b.bpm)
    assert.equal(project.markers!.length, 8)
    assert.equal(project.loopEnd, fullBars * 4)
    for (const t of project.tracks) for (const c of t.clips) assert.ok(c.notes.length, b.name + ' ' + c.name)
  }
  const song = blank()
  song.tracks[0].clips = [
    {
      id: 'c',
      name: 'c',
      start: 0,
      duration: 8,
      notes: [60, 64, 67, 65, 69, 72].map((pitch, i) => ({
        id: 'n' + i,
        pitch,
        start: i < 3 ? 0 : 4,
        duration: 4,
        velocity: 0.8,
      })),
    },
  ]
  assert.equal(chordChoices(song)[0].id, 'heard')
  const heard = addPlayers(song, { play: { bass: 'simple' }, length: 16, chords: 'heard', start: 0 })
  assert.equal(heard.project.tracks.length, 2)
  assert.deepEqual(
    heard.project.chords!.slice(0, 4).map((c) => c.root),
    [0, 5, 0, 5],
  )
  assert.equal(heard.project.chords!.at(-1)!.beat, 60)
  const again = nearestPlayer(heard.project.tracks[1], 80)!
  assert.equal(styleOf(again).name, 'Simple')
})

test('a long song refreshes quickly', () => {
  const { project } = addPlayers(blank(), { play: bands[7].play, length: 32, chords: 'Hook', start: 0 })
  const long = {
    ...project,
    tracks: project.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, duration: 800 })) })),
  }
  const full = refreshPlayers(long, project)
  const start = performance.now()
  refreshPlayers({ ...full, key: 'D major' }, full)
  const took = performance.now() - start
  console.log('200 bars, four players: ' + Math.round(took) + ' ms')
  assert.ok(took < 1500)
})

test('a looped part is written once and repeats', () => {
  const p = band({ drums: 'pop', bass: 'pop' })
  const looped = refreshPlayers(put(p, 'drums', { ...loopTo({ ...clipOf(p, 'drums'), duration: 8 }, 32) }))
  const drums = clipOf(looped, 'drums')
  assert.equal(drums.loop, 8)
  assert.ok(drums.notes.length && drums.notes.every((n) => n.start < 8))
  assert.deepEqual(refreshPlayers(looped), looped)
  // Later passes keep the notes that were heard when the loops are separated or cut.
  const passes = separateLoops(drums, p.bpm)
  assert.deepEqual(
    passes.map((c) => !!c.player),
    [true, false, false, false],
  )
  assert.deepEqual(
    slices(drums, 4, 28, p.bpm).map((c) => !!c.player),
    [true, false],
  )
  assert.deepEqual(passes[2].notes, drums.notes)
})
test('bass follows the kick through looped drum regions', () => {
  const p = band({ drums: 'pop', bass: 'pop' })
  const kick = { id: 'k', pitch: 36, start: 0, duration: 0.25, velocity: 1 }
  const beat = { player: undefined, notes: [kick, { ...kick, id: 'k2', start: 2.5 }], duration: 32 }
  const song = (clip: Partial<Clip>) => {
    const s = new Song(p)
    s.hearDrums(put(p, 'drums', clip).tracks)
    return Array.from({ length: 8 }, (_, i) => s.kicksIn(i).map((k) => k.step + 0))
  }
  assert.deepEqual(
    song({ ...beat, loop: 4 }),
    Array.from({ length: 8 }, () => [0, 10]),
  )
})
test('an edit inside a looped part is kept', () => {
  const p = band({ drums: 'pop' })
  const looped = refreshPlayers(put(p, 'drums', { duration: 32, loop: 8 }))
  const c = clipOf(looped, 'drums')
  const next = refreshPlayers(put(looped, 'drums', { notes: c.notes.slice(1) }), looped)
  assert.deepEqual(clipOf(next, 'drums').player!.edits, [{ at: 0, length: 4 }])
  assert.equal(clipOf(next, 'drums').notes.length, c.notes.length - 1)
})
test('trimming the start and dragging it back loses nothing', () => {
  const p = band({ drums: 'pop' })
  const c = clipOf(p, 'drums')
  const edited = refreshPlayers(
    put(p, 'drums', { notes: c.notes.map((n) => (n.start > 5 && n.start < 7 ? { ...n, pitch: 39 } : n)) }),
    p,
  )
  const whole = clipOf(edited, 'drums')
  assert.deepEqual(whole.player!.edits, [{ at: 4, length: 4 }])
  const move = (song: Project, by: number) =>
    refreshPlayers(put(song, 'drums', moveStart(clipOf(song, 'drums'), by, song.bpm)), song)
  const trimmed = move(edited, 12)
  assert.deepEqual(clipOf(trimmed, 'drums').player!.edits, [{ at: -8, length: 4 }])
  validateProject(trimmed)
  const heard = (clip: Clip) =>
    clip.notes
      .map((n) => [n.pitch, +n.start.toFixed(4), n.velocity])
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
  const back = clipOf(move(trimmed, -12), 'drums')
  assert.deepEqual(heard(back), heard(whole))
  assert.equal(back.head, undefined)
  assert.deepEqual(back.player, whole.player)
})
