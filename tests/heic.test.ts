import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { decodeHeic, profiled, type Photo } from '../src/heic/decode'
import { whole } from '../src/heic/whole'

const open = async (name: string) => new Uint8Array(await readFile(new URL('fixtures/' + name, import.meta.url)))
const at = (p: Photo, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
const near = (a: number[], b: number[]) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 12), a + ' is not ' + b)

test('A phone photo opens upright, with its own colors', async () => {
  // Saved as 320 × 240 and turned a quarter to the right, as a phone held upright does.
  const p = await decodeHeic(await open('phone.heic'))
  assert.deepEqual([p.width, p.height, p.alpha, p.wide], [240, 320, false, true])
  near(at(p, 60, 80), [0, 0, 255, 255])
  near(at(p, 180, 80), [255, 0, 0, 255])
  near(at(p, 60, 240), [200, 200, 200, 255])
  near(at(p, 180, 240), [0, 255, 0, 255])
  assert.equal(new TextDecoder().decode(p.profile!.subarray(36, 40)), 'acsp')
})
test('A photo with no profile opens as ordinary color, and damaged ones say so', async () => {
  const file = await open('plain.heic')
  const p = await decodeHeic(file)
  assert.deepEqual([p.width, p.height, p.wide, p.profile], [320, 240, false, undefined])
  near(at(p, 80, 60), [255, 0, 0, 255])
  await assert.rejects(decodeHeic(file.slice(0, file.length / 2)), /damaged or incomplete/)
  await assert.rejects(decodeHeic(new Uint8Array(40)), /damaged or incomplete/)
  // One bad file doesn't spoil the next.
  assert.equal((await decodeHeic(file)).width, 320)
})
test('A photo in tiles that stopped downloading is refused, not opened half blank', async () => {
  // Phones save a photo as many tiles. This one has four, each holding the plain photo.
  const file = await open('tiled.heic')
  const p = await decodeHeic(file)
  assert.deepEqual([p.width, p.height], [640, 480])
  near(at(p, 400, 300), [255, 0, 0, 255])
  assert.ok(await whole(new Blob([file])))
  for (const part of [0.3, 0.6, 0.9, 0.999]) {
    const cut = file.slice(0, file.length * part)
    assert.ok(!(await whole(new Blob([cut]))))
  }
  await assert.rejects(decodeHeic(file.slice(0, file.length / 2)), /damaged or incomplete/)
  // A full-length file with a tile that never arrived.
  await assert.rejects(decodeHeic(file.slice().fill(0, file.length / 2)), /damaged or incomplete/)
  // Notes a phone adds after the photo are fine.
  assert.ok(await whole(new Blob([file, new Uint8Array([0, 0, 0, 3, 1, 2, 3, 4, 5])])))
  assert.ok(await whole(new Blob([file, 'SEFH0000 a note'])))
})
test('The color profile goes into the JPEG once, in pieces when it is long', () => {
  const icc = [...new TextEncoder().encode('ICC_PROFILE\0'), 1, 1]
  const jpeg = new Uint8Array([255, 0xd8, 255, 0xe0, 0, 4, 7, 7, 255, 0xe2, 0, 2 + icc.length + 1, ...icc, 9, 255, 0xdb, 0, 3, 5, 255, 0xda, 1, 2, 3])
  const long = new Uint8Array(70000).fill(3)
  const out = Buffer.concat(profiled(jpeg, long))
  assert.equal(out.toString('latin1').split('ICC_PROFILE').length, 3)
  assert.equal(out.length, jpeg.length - icc.length - 5 + long.length + 36)
  assert.deepEqual([...out.subarray(0, 10)], [255, 0xd8, 255, 0xe0, 0, 4, 7, 7, 255, 0xe2])
  assert.deepEqual([...out.subarray(-10)], [255, 0xdb, 0, 3, 5, 255, 0xda, 1, 2, 3])
})
