import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { headroom, limiting, mastered, mastering, restored, shaping, strengthNames, styleNames, targets, unmastered } from '../src/master/chain'
import { fxSchema } from '../src/fxSchema'
import { makeFx } from '../src/fx'
import { apply, codeOf, type Files } from '../src/code'
import { blank } from '../src/music'

const chain = (style = styleNames[0], strength = strengthNames[1]) => [
  ...shaping({ style, strength, target: -14 }, { lufs: -23.4, peaks: -8 }),
  limiting(7.3),
]

test('Every style makes valid effects that differ from each other, ending in the corrected limiter', () => {
  const seen = new Set<string>()
  for (const style of styleNames)
    for (const strength of strengthNames) {
      const fx = mastered({ fx: [], master: 0.9 }, { style, strength, target: -14 }, chain(style, strength)).fx!
      fx.forEach((f) => fxSchema.parse(f))
      assert.equal(new Set(fx.map((f) => f.id)).size, fx.length)
      assert.equal(fx.at(-1)!.type, 'limiter')
      assert.ok(fx.filter((f) => f.type === 'limiter' || f.type === 'compressor').every((f) => f.exact))
      seen.add(JSON.stringify(fx.map((f) => f.params)))
    }
  assert.equal(seen.size, styleNames.length * strengthNames.length)
  // Extremes stay inside what each effect allows.
  for (const lufs of [-60, 3])
    for (const strength of strengthNames)
      mastered({ master: 1 }, { style: 'punchy', strength, target: -9 }, shaping({ style: 'punchy', strength, target: -9 }, { lufs, peaks: lufs + 30 })).fx!.forEach(
        (f) => fxSchema.parse(f),
      )
  assert.ok(headroom('strong', -6) > headroom('light', -6))
})

test('A very quiet song is brought up to the same level as any other', () => {
  const gain = (lufs: number) =>
    shaping({ style: 'balanced', strength: 'normal', target: -14 }, { lufs, peaks: lufs + 14 }).reduce((a, f) => a + (f.params.level || 0), 0)
  for (const lufs of [-8, -20, -32, -40, -44]) assert.ok(Math.abs(lufs + gain(lufs) + 20) < 0.02, String(lufs))
  assert.equal(gain(-60), 24)
})

test('Removing the mastering effects by hand gives back the Master mode and fader', () => {
  const own = makeFx('eq')
  let song = mastered({ fx: [own], masterMode: 'studio', master: 0.8 }, { style: 'warm', strength: 'normal', target: -14 }, chain('warm'))
  while (song.fx!.length > 2) {
    song = restored({ ...song, fx: song.fx!.slice(0, -1) }, song)
    assert.deepEqual([song.masterMode, song.master], ['clean', 1])
  }
  assert.deepEqual(restored({ ...song, fx: [own] }, song), { fx: [own], masterMode: 'studio', master: 0.8 })
  // A setting changed since then is kept.
  const turned = { ...song, master: 0.5 }
  assert.equal(restored({ ...turned, fx: [own] }, turned).master, 0.5)
})

test('Mastering keeps your own effects, is replaced rather than stacked, and comes off exactly', () => {
  const own = [makeFx('reverb'), makeFx('compressor')]
  for (const masterMode of ['studio', 'clean', undefined] as const)
    for (const master of [0.9, 1, 0, 0.123457]) {
      const song = { fx: own, masterMode, master }
      let now = mastered(song, { style: 'warm', strength: 'strong', target: -9 }, chain('warm', 'strong'))
      assert.deepEqual(now.fx!.slice(0, 2), own)
      assert.equal(now.masterMode, 'clean')
      assert.equal(now.master, 1)
      const { before, off, ...choice } = mastering(now)!
      assert.deepEqual(choice, { style: 'warm', strength: 'strong', target: -9 })
      assert.equal(off, false)
      // Added after the limiter. Mastering again puts it back in front.
      const late = makeFx('eq')
      now = mastered({ ...now, fx: [...now.fx!, late] }, { style: 'wide', strength: 'light', target: -14 }, chain('wide', 'light'))
      assert.equal(mastering(now)!.style, 'wide')
      assert.deepEqual(now.fx!.slice(0, 3), [...own, late])
      assert.equal(now.fx!.filter((f) => f.type === 'limiter').length, 1)
      assert.deepEqual(unmastered(now), { fx: [...own, late], masterMode: masterMode ?? 'studio', master })
    }
  assert.equal(mastering({ fx: own }), undefined)
  assert.ok(targets.every((t) => t < 0))
})

test('A full Master rack says how many effects to remove', () => {
  const fx = Array.from({ length: 14 }, () => makeFx('eq'))
  assert.throws(() => mastered({ fx, master: 1 }, { style: 'balanced', strength: 'normal', target: -14 }, chain()), /Remove 2 of its effects/)
})

test('Mastering is still known as mastering after the song was edited as code', async () => {
  const files: Files = { kit: async () => assert.fail(), sound: async () => assert.fail() }
  const song = { ...blank(), ...mastered({ fx: [makeFx('eq')], master: 0.8 }, { style: 'warm', strength: 'normal', target: -11 }, chain('warm')) }
  const { code } = codeOf(song)
  const { project } = await apply({ ...blank(), name: 'Copy' }, { source: code }, files)
  assert.equal(mastering(project)!.style, 'warm')
  assert.equal(unmastered(project).fx!.length, 1)
  assert.equal(unmastered(project).master, 0.8)
})
