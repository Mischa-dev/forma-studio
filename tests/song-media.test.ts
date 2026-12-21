import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attach, detach, unreadable } from '../src/songMedia'
import { blank, makeTrack } from '../src/music'
import type { Project } from '../src/model'

const sound = (text: string) => 'data:audio/wav;base64,' + Buffer.from(text).toString('base64')
function song(): Project {
  const p = blank()
  const clip = { start: 0, duration: 1, notes: [], peaks: [0.1, 0.2] }
  p.tracks = [
    {
      ...makeTrack('audio', 0),
      clips: [
        { ...clip, id: 'a', name: 'A', audio: sound('one') },
        { ...clip, id: 'b', name: 'B', audio: sound('one') },
        { ...clip, id: 'c', name: 'C', audio: '/loops/drums.wav' },
      ],
    },
    { ...makeTrack('piano', 1), sampler: { audio: sound('two') } as never },
  ]
  return p
}
test('Recordings leave the song once each, with stable ids, and return exactly', async () => {
  const project = song()
  const before = structuredClone(project)
  const { song: small, media } = detach(project)
  assert.deepEqual(project, before)
  assert.equal(media.size, 2)
  assert.ok(!JSON.stringify(small).includes('data:'))
  assert.equal(small.tracks[0].clips[2].audio, '/loops/drums.wav')
  assert.deepEqual([...detach(project).media.keys()], [...media.keys()])
  const rows = new Map([...media].map(([id, text]) => [id, { text }]))
  assert.deepEqual(await attach(small, rows), before)
})
test('Unreadable audio opens as silence and still saves as the original reference', async () => {
  const { song: small, media } = detach(song())
  const [first, second] = [...media.keys()]
  const opened = await attach(
    small,
    new Map([
      [first, undefined],
      [second, { text: media.get(second)! }],
    ]),
  )
  assert.equal(unreadable(opened), 1)
  assert.match(opened.tracks[0].clips[0].audio!, /^data:audio\/wav;base64,UklGR/)
  assert.equal(opened.tracks[1].sampler!.audio, sound('two'))
  assert.deepEqual(detach(opened).song, small)
})
