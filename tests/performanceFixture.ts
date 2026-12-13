import { blank } from '../src/music'
import { defaultMap } from '../src/samplerVoice'
import { zoneFrom } from '../src/performanceMap'
import type { SampleSource } from '../src/model'
export function tone(hz: number) {
  const rate = 24000,
    b = Buffer.alloc(44 + rate * 2)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(rate * 2, 40)
  for (let i = 0; i < rate; i++)
    b.writeInt16LE(Math.round(10000 * Math.sin((i * hz * Math.PI * 2) / rate)), 44 + i * 2)
  return b
}
export const sample = (hz: number): SampleSource => ({
  name: 'Tone ' + hz,
  length: 1,
  offset: 0,
  audio: 'data:audio/wav;base64,' + tone(hz).toString('base64'),
  peaks: [0.2, 0.9, 1, 0.3],
  origin: 'Synthetic reference',
})
export function instrument(zones = true) {
  const p = blank(),
    t = p.tracks[0]
  Object.assign(t, {
    name: 'Timbres',
    sampler: sample(220),
    mapping: defaultMap(),
    sustain: 1,
    pan: -1,
    detune: 0,
    attack: 0.002,
    release: 0.02,
    drive: 0,
    delay: 0,
    reverb: 0,
  })
  if (zones) t.zones = [zoneFrom(sample(440), t)]
  t.clips = [
    {
      id: 'phrase',
      name: 'A/B',
      start: 0,
      duration: 2,
      gain: 0.6,
      notes: [0.4, 0.9].map((velocity, i) => ({ id: 'n' + i, start: i, duration: 0.8, pitch: 60, velocity })),
    },
  ]
  p.loopEnd = 2
  return p
}
