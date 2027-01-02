import test from 'node:test'
import assert from 'node:assert/strict'
import { masterMp3 } from '../src/mp3'
import type { MasterReport } from '../src/mastering'

const tone = (level: number) => {
  const data = Float32Array.from({ length: 44100 }, (_, n) => level * Math.sin(n / 20))
  return { sampleRate: 44100, length: data.length, numberOfChannels: 2, getChannelData: () => data }
}
test('An MP3 keeps the level of a mix, and turns down one that would distort', async () => {
  let report: MasterReport | undefined
  const onReport = (r: MasterReport) => (report = r)
  const quiet = await masterMp3(tone(0.5), { onReport, title: 'Quiet' })
  assert.equal(report!.gainDb, 0)
  assert.equal(quiet.type, 'audio/mpeg')
  // One second at 320 kbps.
  assert.ok(quiet.size > 38000 && quiet.size < 46000)
  await masterMp3(tone(2), { onReport })
  assert.ok(report!.gainDb < -6.9 && report!.outputPeakDb <= -1, 'peaks end below full scale')
  await assert.rejects(masterMp3(tone(NaN)))
})
