import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { localCommand } from '../src/assistant'
import { blank } from '../src/music'
import { musicChanges } from '../src/musicChanges'
import type { Project, Selection } from '../src/model'
import { addPlayers } from '../src/players/band'
import { repeatLast, repeatRequest } from '../src/suite/assist/again'
import { findTools, followUp, plainly, respell, undoing, wanted } from '../src/suite/assist/words'
import { localPlan } from '../src/suite/assist/local'
import { cover } from '../src/photo/demo'
import { validateProject } from '../src/validate'
import { songChords } from '../src/chords'

const band = () =>
  addPlayers(blank(), {
    play: { drums: 'pop', bass: 'pocket', keys: 'pop', guitar: 'jangle' },
    length: 8,
    chords: 'Hook',
    start: 0,
  }).project
const first = (p: Project): Selection => ({ trackId: p.tracks[0].id, clipId: p.tracks[0].clips[0]?.id })
function run(text: string, p: Project, selection = first(p)) {
  const before = structuredClone(p)
  const reply = localCommand(text, p, selection, 0)
  assert.deepEqual(p, before, text + ' changed the original')
  if (reply?.project) validateProject(reply.project)
  return reply
}
function change(text: string, p: Project, selection?: Selection) {
  const reply = run(text, p, selection)
  assert.ok(reply?.project, text + ': ' + reply?.message)
  return reply.project
}
const player = (p: Project, i: number) => p.tracks[i].clips[0].player!

test('A request can bring in a band, one musician or a whole song', () => {
  const jazz = change('add a jazz band', blank())
  assert.deepEqual(
    jazz.tracks.map((t) => t.clips[0].player?.style),
    ['jazz', 'walking', 'jazz', 'jazz'],
  )
  assert.equal(jazz.bpm, 132)
  assert.equal(change('Hey, could you add a drumer please?', band()).tracks.length, 5)
  assert.equal(change('add a band without guitar', blank()).tracks.length, 3)
  const song = change('write me a whole lo-fi song', blank())
  assert.equal(song.markers?.length, 8)
  assert.equal(run('write me a whole lo-fi song', band())?.project, undefined)
  assert.equal(change('add drums and bass', band()).tracks.length, 6)
})
test('Players take direction, and only the ones named change', () => {
  const p = band()
  const busier = change('make the drummer busier', p)
  assert.ok(player(busier, 0).busy > player(p, 0).busy)
  assert.deepEqual(player(busier, 2), player(p, 2))
  assert.ok(player(change('make the bass more laid back', p), 1).feel < 0)
  assert.equal(player(change('no fills', p), 0).fills, 0)
  assert.equal(player(change('make the guitarist play funk', p), 3).style, 'funk')
  assert.notDeepEqual(
    change('give me another take', p).tracks[0].clips[0].notes.map((n) => n.velocity),
    p.tracks[0].clips[0].notes.map((n) => n.velocity),
  )
  assert.match(run('make the drummer busier', blank())!.message, /no session players/)
})
test('A section can be named, and a long region is never changed outside it', () => {
  const song = change('write me a full pop song', blank())
  const next = change('more fills in the bridge', song)
  const at = song.markers!.find((m) => m.name === 'Bridge')!.beat
  for (const [i, c] of next.tracks[0].clips.entries())
    assert.equal(c.player!.fills > song.tracks[0].clips[i].player!.fills, c.start === at)
  const long = { ...band(), markers: [{ id: 'm', beat: 16, name: 'Chorus', color: '#ffffff' }] }
  assert.match(run('make the drummer busier in the chorus', long)!.message, /Split it/)
})
test('Folders, freezing, kits, voices and names never add notes by mistake', () => {
  const p = band()
  const folder = change('put the drums and bass in a folder called Rhythm', p)
  assert.equal(folder.tracks.length, 4)
  assert.equal(folder.folders![0].name, 'Rhythm')
  assert.equal(folder.tracks.filter((t) => t.folder).length, 2)
  assert.equal(change('unpack the folder', folder).folders?.length ?? 0, 0)
  const frozen = change('put the drums and bass in a folder and freeze them', p)
  assert.deepEqual(
    frozen.tracks.map((t) => !!t.frozen),
    [true, true, false, false],
  )
  assert.equal(
    change('unfreeze everything', frozen).tracks.some((t) => t.frozen),
    false,
  )
  assert.equal(change('use the brush kit', p).tracks[0].kitName, 'Soft Brushes')
  assert.equal(change('make the piano sing', p).tracks[2].monk?.name, 'Rabten')
  assert.equal(change('rename the bass to Low End', p).tracks[1].name, 'Low End')
  assert.equal(change('delete the guitar', p).tracks.length, 3)
  const recorded = {
    ...p,
    tracks: p.tracks.map((t, i) =>
      i === 3 ? { ...t, instrument: 'audio' as const, clips: [], name: 'Drum Kit' } : t,
    ),
  }
  assert.equal(change('put the drums in a folder', recorded).tracks.filter((t) => t.folder).length, 2)
  const strings = change('change the piano to a strings sound', p)
  assert.notEqual(strings.tracks[2].program, p.tracks[2].program)
  assert.equal(strings.tracks[0].kitName, p.tracks[0].kitName)
})
test('A part loops in place until a bar, without copies', () => {
  const p = band()
  const c = change('loop this until bar 17', p).tracks[0].clips
  assert.equal(c.length, 1)
  assert.equal(c[0].duration, 64)
  assert.equal(c[0].loop, 32)
  assert.equal(change('loop this 4 times', p).tracks[0].clips[0].duration, 128)
})
test('A sadder song moves its chords and leaves players free to follow', () => {
  const p = band()
  const sad = change('make it sadder', p)
  assert.equal(sad.key, 'C minor')
  assert.equal(songChords(sad)[0].quality, 'm')
  assert.ok(sad.tracks.every((t) => t.clips.every((c) => !c.player?.edits?.length)))
  assert.match(run('make it sadder', sad)!.message, /already/)
})
test('What changed is listed in words', () => {
  const p = band()
  assert.deepEqual(musicChanges(p, p), [])
  assert.deepEqual(musicChanges(p, change('make the piano louder', p)), ['Keyboardist: volume 40% to 52%'])
  const next = change('add a bass guitar player then set tempo to 90 then mute the bass', p)
  const list = musicChanges(p, next)
  assert.ok(
    list.some((x) => /^Tempo \d+ to 90 BPM$/.test(x)),
    list.join('\n'),
  )
  assert.ok(
    list.some((x) => /^New track .*bars 1 to 8$/.test(x)),
    list.join('\n'),
  )
  assert.match(musicChanges(p, change('delete the guitar', p))[0], /Track Guitarist removed/)
})
test('Wording is forgiving without changing what was meant', () => {
  assert.equal(plainly('Could you please make it bigger, thanks'), 'make it bigger')
  assert.equal(wanted('the photo is a bit too dark'), 'make the photo a bit brighter')
  assert.equal(respell('add a compresor', ['compressor']), 'add a compressor')
  assert.equal(respell('add "compresor"', ['compressor']), 'add "compresor"')
  assert.equal(respell('make it more red', ['move']), 'make it more red')
  assert.ok(undoing.test('go back') && !undoing.test('go back to an old version'))
})
test('Follow-ups build on the last request', () => {
  assert.equal(followUp('a bit more'), 'more')
  assert.equal(followUp('too much'), 'less')
  assert.equal(followUp('do it again'), 'same')
  assert.equal(followUp('more fills'), undefined)
  assert.equal(repeatRequest('make the drums louder', 'less'), 'make the drums quieter')
  assert.equal(repeatRequest('transpose up 4 semitones', 'less'), 'transpose down 2 semitones')
  assert.equal(repeatRequest('add a compressor', 'more'), undefined)
  const look = { actions: [{ op: 'look' as const, values: { exposure: 1 }, relative: true }], selection: [] }
  assert.deepEqual(repeatLast(look, 'less'), [{ op: 'look', values: { exposure: -0.5 }, relative: true }])
})
test('A request that needs a hand is matched to its tool', () => {
  const run = () => {}
  const tools = [
    'Export…',
    'Select an object',
    'Remove and fill',
    'Remove background',
    'Replace media…',
    'Version history',
    'Cut out subject',
  ].map((name) => ({ name, run }))
  const found = (q: string) => findTools(q, tools)[0]?.name
  assert.equal(found('remove the lamp post'), 'Select an object')
  assert.equal(found('get rid of the background'), 'Remove background')
  assert.equal(found('swap the photo'), 'Replace media…')
  assert.equal(found('go back to an old version'), 'Version history')
  assert.equal(found('sing me a song'), undefined)
})

test('Adding something to a player never hires another one', () => {
  const p = band()
  const effect = change('add a compressor to the drummer', p)
  assert.equal(effect.tracks.length, 4)
  assert.equal(effect.tracks[0].fx?.length, 1)
  const fills = change('add some fills to the drummer', p)
  assert.equal(fills.tracks.length, 4)
  assert.ok(player(fills, 0).fills > player(p, 0).fills)
  assert.equal(change('add a drummer to the song', p).tracks.length, 5)
})
test('Tracks can be deleted by number', () => {
  const p = band()
  assert.deepEqual(
    change('delete track 4', p).tracks.map((t) => t.id),
    p.tracks.slice(0, 3).map((t) => t.id),
  )
  assert.equal(change('delete tracks 2 and 3', p).tracks.length, 2)
  assert.equal(run('delete track 9', p)?.project, undefined)
})
test('Removing something in a picture never removes the picture', () => {
  const d = cover()
  const photo = d.items.find((i) => i.type === 'image')!
  const removes = (q: string, ids: string[] = []) =>
    localPlan(d, ids, 0, q).actions.some((a) => a.op === 'remove')
  for (const ids of [[], [photo.id]])
    for (const q of [
      'get rid of the lamp post from the photo',
      'remove the person in the picture',
      'delete the scratch on the title',
    ])
      assert.equal(removes(q, ids), false, q)
  for (const q of [
    'remove the photo',
    'delete the title',
    'remove layer 2',
    'delete this',
    'remove all the text',
  ])
    assert.equal(removes(q, [photo.id]), true, q)
})
