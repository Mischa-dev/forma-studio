import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import { mixFolders } from '../src/folderMix'
import {
  folderView,
  makeFolder,
  members,
  mixTogether,
  moveFolder,
  moveTracks,
  placeAt,
  setFolder,
  shownTracks,
  stepTrack,
  tidyFolders,
  trackRows,
  unpack,
} from '../src/folders'
import { applyDelta, projectDelta } from '../src/delta'
import { isolate } from '../src/stemPlan'
import { validateProject } from '../src/validate'
import type { Project } from '../src/model'

const song = (): Project => ({
  ...blank(),
  tracks: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ ...makeTrack('piano', i), id, name: id, volume: 0.8 })),
})
const order = (p: Project) => p.tracks.map((t) => t.id).join('')
const rows = (p: Project) => trackRows(p).map((r) => ('track' in r ? r.track.id : r.folder.name))

test('A folder gathers its tracks where the first one is', () => {
  const p = makeFolder(song(), ['b', 'e'])
  assert.equal(order(p), 'abecd')
  assert.deepEqual(rows(p), ['a', 'Folder 1', 'b', 'e', 'c', 'd'])
  const id = p.folders![0].id
  const closed = setFolder(p, id, { closed: true })
  assert.deepEqual(rows(closed), ['a', 'Folder 1', 'c', 'd'])
  assert.deepEqual(
    shownTracks(closed).map((t) => t.id),
    ['a', 'c', 'd'],
  )
  assert.throws(() => makeFolder(p, []), /Choose the tracks/)
})
test('Folder mute, solo and level act on its tracks and leave their own settings alone', () => {
  let p = makeFolder(song(), ['b', 'c'])
  const id = p.folders![0].id
  assert.equal(mixFolders(p), p, 'A folder that changes nothing costs nothing')
  p = setFolder({ ...p, tracks: p.tracks.map((t) => (t.id === 'c' ? { ...t, mute: true } : t)) }, id, {
    volume: 0.5,
    mute: true,
  })
  const heard = mixFolders(p).tracks
  assert.deepEqual(
    heard.map((t) => [t.volume, t.mute]),
    [
      [0.8, false],
      [0.4, true],
      [0.4, true],
      [0.8, false],
      [0.8, false],
    ],
  )
  p = setFolder(p, id, { mute: false, solo: true })
  assert.deepEqual(
    mixFolders(p).tracks.map((t) => [t.mute, t.solo]),
    [
      [false, false],
      [false, true],
      [true, true],
      [false, false],
      [false, false],
    ],
  )
  // Taking the folder away keeps the sound.
  const loose = unpack(p, id)
  assert.ok(!loose.folders?.length)
  assert.deepEqual(
    loose.tracks.map((t) => [t.volume, t.mute, t.solo]),
    mixFolders(p).tracks.map((t) => [t.volume, t.mute, t.solo]),
  )
})
test('A folder that mixes together routes its tracks through one bus', () => {
  let p = makeFolder(song(), ['b', 'c'])
  const id = p.folders![0].id
  p = mixTogether(setFolder(p, id, { volume: 0.5, name: 'Band' }), id, true)
  const [bus] = p.buses!
  assert.deepEqual([bus.kind, bus.name, bus.volume], ['group', 'Band', 0.5])
  assert.deepEqual(
    p.tracks.map((t) => t.output),
    [undefined, bus.id, bus.id, undefined, undefined],
  )
  assert.equal(mixFolders(p), p, 'The bus does the work')
  p = setFolder(p, id, { volume: 0.7 })
  assert.equal(p.buses![0].volume, 0.7)
  // A track sent past the bus still follows the folder.
  const past = setFolder(
    { ...p, tracks: p.tracks.map((t) => (t.id === 'c' ? { ...t, output: undefined } : t)) },
    id,
    { volume: 0.5, mute: true },
  )
  assert.deepEqual(
    mixFolders(past).tracks.map((t) => [t.volume, t.mute]),
    [0.8, 0.8, 0.4, 0.8, 0.8].map((v, i) => [v, i === 2]),
  )
  assert.ok(unpack(past, id).tracks.find((t) => t.id === 'c')!.mute)
  // Tracks that move in and out change their route.
  p = moveTracks(p, ['e'], { before: 'c', folder: id })
  assert.equal(p.tracks.find((t) => t.id === 'e')!.output, bus.id)
  p = moveTracks(p, ['b'], { before: 'a' })
  assert.equal(p.tracks.find((t) => t.id === 'b')!.output, undefined)
  const apart = mixTogether(p, id, false)
  assert.equal(apart.buses?.length || 0, 0)
  assert.equal(folderView(apart, apart.folders![0]).volume, 0.7)
  assert.ok(apart.tracks.every((t) => !t.output))
})
test('Tracks and folders move around each other', () => {
  const p = makeFolder(song(), ['b', 'c'])
  const id = p.folders![0].id
  const at = (n: number) => trackRows(p)[n] // a, folder, b, c, d, e
  assert.equal(order(moveTracks(p, ['e'], placeAt(p, at(2), false))), 'aebcd')
  assert.equal(members(moveTracks(p, ['e'], placeAt(p, at(2), false)), id).length, 3)
  assert.equal(members(moveTracks(p, ['a'], placeAt(p, at(1), true)), id)[0].id, 'a')
  assert.equal(order(moveTracks(p, ['e'], placeAt(p, at(1), false))), 'aebcd')
  assert.equal(members(moveTracks(p, ['e'], placeAt(p, at(1), false)), id).length, 2)
  assert.equal(moveTracks(p, ['a'], placeAt(p, at(0), true)), p, 'Dropped where it was')
  assert.equal(order(moveFolder(p, id, at(5), true)), 'adebc')
  assert.equal(moveFolder(p, id, at(2), true), p, 'A folder does not go into itself')
  // Step by step: into the open past a folder, and out of a folder at its edge.
  assert.equal(order(stepTrack(p, p.tracks[0], 1)), 'bcade')
  const out = stepTrack(p, p.tracks[2], 1)
  assert.equal(order(out), 'abcde')
  assert.equal(members(out, id).length, 1)
})
test('Empty folders go away, and moving the last track out takes a plain bus with it', () => {
  const p = makeFolder(song(), ['b'], true)
  assert.equal(p.buses!.length, 1)
  const next = moveTracks(p, ['b'], {})
  assert.equal(next.folders, undefined)
  assert.equal(next.buses?.length || 0, 0)
  const used = { ...p, buses: p.buses!.map((b) => ({ ...b, volume: 0.5 })) }
  assert.equal(moveTracks(used, ['b'], {}).buses!.length, 1, 'Mixing work is kept')
  assert.equal(order(tidyFolders({ ...p, tracks: p.tracks })), order(p))
  // Deleting a soloed folder must not leave the rest of the song silent.
  for (const volume of [1, 0.5]) {
    const solo = setFolder(p, p.folders![0].id, { solo: true, volume })
    const rest = tidyFolders({ ...solo, tracks: solo.tracks.filter((t) => !t.folder) })
    assert.ok(!rest.folders?.length && !rest.buses?.some((b) => b.solo))
  }
})
test('Folders are saved, repaired and merged', () => {
  const p = makeFolder(song(), ['b', 'c'])
  const saved = validateProject(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(saved.folders, p.folders)
  assert.equal(members(saved, p.folders![0].id).length, 2)
  const lost = validateProject(JSON.parse(JSON.stringify({ ...p, folders: undefined })))
  assert.ok(lost.tracks.every((t) => !t.folder))
  // Two people edit at once: one renames the folder while the other mutes a track.
  const mine = setFolder(p, p.folders![0].id, { name: 'Keys' })
  const theirs = { ...p, tracks: p.tracks.map((t) => (t.id === 'c' ? { ...t, mute: true } : t)) }
  const both = applyDelta(theirs, projectDelta(p, mine))
  assert.equal(both.folders![0].name, 'Keys')
  assert.ok(both.tracks.find((t) => t.id === 'c')!.mute)
})
test('A track stem keeps its folder level but not its mute, or the level of a shared channel', () => {
  const plain = makeFolder(song(), ['b', 'c'])
  const id = plain.folders![0].id
  const stem = (p: Project) => {
    const part = isolate(p, { tap: 'b', kind: 'track', name: 'b', color: '', members: ['b'] })
    const [t] = mixFolders(part).tracks
    return [t.volume, t.mute]
  }
  assert.deepEqual(stem(setFolder(plain, id, { volume: 0.5, mute: true })), [0.4, false])
  assert.deepEqual(stem(setFolder(mixTogether(plain, id, true), id, { volume: 0.5, mute: true })), [
    0.8,
    false,
  ])
})
