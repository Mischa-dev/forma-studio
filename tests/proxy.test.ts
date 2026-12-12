import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import {
  proxyBudget,
  proxyDimensions,
  proxyFingerprint,
  PreviewTarget,
  maxProxyBytes,
} from '../src/video/proxyData'
import type { Source } from '../src/suite/model'
const clip: Source = {
  id: 'source',
  name: 'Winter',
  width: 1920,
  height: 1080,
  bytes: 9000000,
  mime: 'video/webm',
  duration: 40,
  hasAudio: true,
}

test('Proxy sizes keep portrait/square footage oriented and give codecs even dimensions', () => {
  assert.deepEqual(proxyDimensions(clip, 426), { width: 426, height: 240 })
  assert.deepEqual(proxyDimensions({ width: 2160, height: 3840 }, 640), { width: 360, height: 640 })
  assert.deepEqual(proxyDimensions({ width: 300, height: 300 }, 960), { width: 300, height: 300 })
  assert.deepEqual(proxyDimensions({ width: 1, height: 12000 }, 1280), { width: 2, height: 1280 })
  assert.equal(proxyBudget(clip, 640).width, 640)
  assert.ok(proxyBudget({ ...clip, hasAudio: false }, 640).bytes < proxyBudget(clip, 640).bytes)
  assert.ok(proxyBudget(clip, 1280).bytes > proxyBudget(clip, 426).bytes)
})
test('Preview cache survives a label change but invalidates on replacement, timing or geometry', () => {
  assert.equal(proxyFingerprint(clip), proxyFingerprint({ ...clip, name: 'Reel 5' }))
  for (const patch of [
    { id: 'new' },
    { duration: 2 },
    { bytes: clip.bytes + 1 },
    { width: 1320 },
    { mime: 'video/mp4' },
  ]) {
    assert.notEqual(proxyFingerprint(clip), proxyFingerprint({ ...clip, ...patch }))
  }
})
test('A muxer can append data, seek, overwrite headers and fill a small index gap in a proxy', async () => {
  const target = new PreviewTarget()
  const write = (position: number, ...data: number[]) =>
    target.write({ position, data: new Uint8Array(data) })
  write(0, 0, 0, 0, 4)
  write(4, 5, 6)
  write(0, 1, 2, 3)
  const first = target.file('video/webm')
  write(9, 10, 11)
  write(6, 7, 8)
  write(10, 0, 12)
  assert.equal(first.type, 'video/webm')
  assert.deepEqual([...new Uint8Array(await first.arrayBuffer())], [1, 2, 3, 4, 5, 6])
  assert.deepEqual(
    [...new Uint8Array(await target.file('video/webm').arrayBuffer())],
    [1, 2, 3, 4, 5, 6, 7, 8, 0, 10, 0, 12],
  )
  assert.throws(() => write(-1, 2))
  assert.throws(() => write(maxProxyBytes, 0))
  assert.throws(() => write(17 * 1024 ** 2, 1))
})
