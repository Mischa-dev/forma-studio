import { test } from 'node:test'
import assert from 'node:assert/strict'
import { logMel } from '../src/speech/mel'
import { windows } from '../src/speech/decode'

const rate = 16000
const tone = (hz: number) =>
  Float32Array.from({ length: rate }, (_, k) => Math.sin((2 * Math.PI * k * hz) / rate) * 0.3)
test('Local transcription sees silence, low and high tones in the 80 by 3000 mel input', () => {
  const silence = logMel(new Float32Array(rate))
  assert.equal(silence.length, 240000)
  assert.ok(silence.every((n) => n === -1.5))
  function peak(freq: number) {
    const data = logMel(tone(freq))
    const power = Array.from({ length: 80 }, (_, i) => data[3000 * i + 44])
    assert.ok(power.every(Number.isFinite))
    assert.ok(Math.max(...power) - Math.min(...power) > 1)
    return power.indexOf(Math.max(...power))
  }
  assert.ok(peak(300) < peak(2200))
})
test('Transcription skips silence and separates long passages near a pause', () => {
  const input = new Float32Array(rate * 40)
  assert.deepEqual(windows(input), [])
  const voice = tone(400)
  for (let j = 1; j < 39; j++) if (j !== 25 && j !== 26) input.set(voice, j * rate)
  const chunks = windows(input)
  assert.equal(chunks.length, 2)
  assert.ok(chunks.every((row) => row.to - row.from <= 30 * rate))
  assert.ok(chunks[0].to >= 25 * rate && chunks[0].to <= 27 * rate)
  assert.equal(chunks[0].to, chunks[1].from)
})
