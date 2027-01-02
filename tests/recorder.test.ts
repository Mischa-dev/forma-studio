import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agree, chirp, find } from '../src/recorder/chirp'
import { cleanInput } from '../src/recorder/input'
import { choose, cut, takeName } from '../src/recorder/take'

const ramp = (n: number, from = 1) => Float32Array.from({ length: n }, (_, i) => from + i)
test('A take is cut on the exact sample, and missing sound stays silent', () => {
  const pieces = [0, 4, 12].map((from) => ({ from, left: ramp(4, from + 1), right: ramp(4, from + 101) }))
  assert.deepEqual([...cut(pieces, 2, 14).left], [3, 4, 5, 6, 7, 8, 0, 0, 0, 0, 13, 14])
  assert.deepEqual([...cut(pieces, -2, 2).right], [0, 0, 101, 102])
  assert.equal(cut(pieces, 9, 3).left.length, 0)
})
test('Automatic keeps the side with something plugged in', () => {
  const voice = ramp(50),
    quiet = new Float32Array(50).fill(1e-4),
    other = ramp(50, -20)
  const one = choose(voice, quiet, 'auto')
  assert.ok(one.left === voice && one.right === voice)
  const two = choose(quiet, voice, 'auto')
  assert.ok(two.left === voice && two.right === voice)
  const both = choose(voice, voice.slice(), 'auto')
  assert.equal(both.left, both.right)
  assert.deepEqual(choose(voice, other, 'auto'), { left: voice, right: other })
  assert.equal(choose(voice, other, '2').left, other)
  assert.equal(choose(voice, other, '1').right, voice)
})
test('Takes are named after their track and counted up', () => {
  const t = (name: string, ...clips: string[]) => ({ name, clips: clips.map((name) => ({ name })) })
  assert.equal(takeName(t('Lead Vocal'), [t('Lead Vocal')]), 'Lead Vocal take 1')
  // A second pass lands on its own track, and still counts on.
  const song = [t('Lead Vocal', 'Lead Vocal take 1', 'Verse'), t('Lead Vocal take', 'Lead Vocal take 2')]
  assert.equal(takeName(song[0], song), 'Lead Vocal take 3')
  assert.equal(takeName(song[1], song), 'Lead Vocal take 3')
  assert.equal(takeName(t('Keys'), song), 'Keys take 1')
  assert.equal(takeName(t('  '), []), 'Recording take 1')
  assert.ok(takeName(t('x'.repeat(250)), []).length <= 128)
})
test('The delay is found in a noisy room, and not guessed without one', () => {
  const rate = 48000,
    mark = chirp(rate)
  let seed = 5
  const noise = (level: number) =>
    Float32Array.from({ length: 12000 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * level)
  const heard = [0, 1, 2, 3, 4, 5].map(() => {
    const room = noise(0.1)
    mark.forEach((v, i) => (room[3111 + i] -= v * 0.1))
    return find(room, mark)
  })
  assert.ok(Math.abs(agree(heard, rate)! - 3111 / rate) < 0.0002)
  assert.equal(agree([0, 1, 2, 3, 4, 5].map(() => find(noise(0.1), mark)), rate), undefined)
})
test('Saved input settings survive nonsense', () => {
  assert.deepEqual(cleanInput(null), { device: '', label: '', channels: 'auto', punch: false, delays: {} })
  assert.deepEqual(cleanInput({ channels: '9', delays: { a: 0.03, b: -1, c: 9, d: 'x' }, device: 4 }).delays, { a: 0.03 })
})
