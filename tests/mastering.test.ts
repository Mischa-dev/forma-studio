import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { masterWav, type MasterOptions, type MasterReport } from '../src/mastering'

function signal(
  fn: (time: number, channel: number, index: number) => number,
  sec = 1,
  sampleRate = 48000,
  numberOfChannels = 2,
) {
  const length = Math.round(sec * sampleRate)
  const data = Array.from({ length: numberOfChannels }, (_, ch) =>
    Float32Array.from({ length }, (_, i) => fn(i / sampleRate, ch, i)),
  )
  return { length, sampleRate, numberOfChannels, getChannelData: (ch: number) => data[ch] }
}
async function render(audio: ReturnType<typeof signal>, options: MasterOptions = {}) {
  let report!: MasterReport
  const wave = await masterWav(audio, { ...options, onReport: (r) => (report = r) })
  assert.equal(wave.type, 'audio/wav')
  const bytes = Buffer.from(await wave.arrayBuffer())
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
  assert.equal(bytes.readUInt16LE(22), audio.numberOfChannels)
  assert.equal(bytes.readUInt32LE(24), audio.sampleRate)
  const bits = options.bits ?? 16
  const offset = bits === 32 ? 58 : 44
  assert.equal(bytes.readUInt16LE(34), bits)
  assert.equal(bytes.readUInt16LE(20), bits === 32 ? 3 : 1)
  assert.equal(bytes.toString('ascii', offset - 8, offset - 4), 'data')
  assert.equal(bytes.readUInt32LE(offset - 4), (audio.length * audio.numberOfChannels * bits) / 8)
  return { bytes, report }
}

test('K-weighted stereo sine, silence gate, gain and untouched float samples', async () => {
  const sine = (t: number) => 0.1 * Math.sin(2 * Math.PI * 1000 * t)
  const tone = signal(sine, 1.5)
  const { report, bytes } = await render(tone, { bits: 32 })
  assert.ok(Math.abs(report.inputLufs + 20) < 0.1)
  assert.ok(Math.abs(report.inputPeakDb + 20) < 0.1)
  assert.equal(report.gainDb, 0)
  assert.equal(bytes.toString('ascii', 38, 42), 'fact')
  assert.equal(bytes.readUInt32LE(46), tone.length)
  assert.equal(bytes.readFloatLE(58 + 4 + 8 * 2334), tone.getChannelData(1)[2334])
  const gated = await render(
    signal((t) => (t < 1.5 ? sine(t) : 0), 5, 44100),
    { target: -16, bits: 24 },
  )
  assert.ok(Math.abs(report.inputLufs - gated.report.inputLufs) < 0.6)
  assert.ok(Math.abs(gated.report.outputLufs + 16) < 0.01)
  assert.equal(gated.report.limited, false)
  const loud = await render(tone, { target: -10 })
  assert.ok(Math.abs(loud.report.outputLufs + 10) < 0.01)
})

test('4× peak estimate detects hidden peaks and prevents excess gain', async () => {
  // Each sample of this quarter-rate tone is only 0.707 of the peak.
  const audio = signal(
    (t, _ch, i) => 0.96 * Math.sin(Math.PI * (i / 2 + 0.25)) * Math.min(1, t * 10, (1 - t) * 10),
    1,
  )
  const { report } = await render(audio)
  assert.ok(report.inputPeakDb > -0.55 && report.inputPeakDb < -0.25)
  const kick = signal((_t, _ch, i) => (i === 32000 ? 0.99 : 0), 1)
  const { report: cap } = await render(kick, { target: -14 })
  assert.ok(cap.limited && cap.gainDb < 0)
  assert.ok(cap.outputPeakDb <= -1 && cap.outputPeakDb > -1.01)
  assert.ok(cap.outputLufs < -14)
})

test('Integer WAV output uses repeatable dither, signed interleaving and zero-preserving silence', async () => {
  const pair = signal((_t, ch) => (ch ? -0.25 : 0.25), 0.5)
  for (const bits of [16, 24] as const) {
    const { bytes } = await render(pair, { bits })
    assert.deepEqual(bytes, Buffer.from(await (await masterWav(pair, { bits })).arrayBuffer()))
    const width = bits / 8
    const samples = new Set<number>()
    for (let i = 44; i < bytes.length; i += 2 * width) {
      const l = bytes.readIntLE(i, width),
        r = bytes.readIntLE(i + width, width)
      assert.ok(Math.abs(l - 2 ** (bits - 3)) <= 1)
      assert.ok(Math.abs(r + 2 ** (bits - 3)) <= 1)
      samples.add(l)
    }
    assert.equal(samples.size, 3)
    const quiet = await render(
      signal(() => 0, 0.25, 44100, 1),
      { bits, target: -14 },
    )
    assert.equal(quiet.report.inputLufs, -Infinity)
    assert.equal(quiet.report.gainDb, 0)
    assert.ok(quiet.bytes.subarray(44).every((b) => b === 0))
  }
})

test('Float WAV retains headroom and invalid samples are rejected', async () => {
  const { bytes } = await render(
    signal(() => 1.25, 0.02),
    { bits: 32 },
  )
  assert.equal(bytes.readFloatLE(58), 1.25)
  await assert.rejects(masterWav(signal(() => NaN, 0.1)), /invalid sample/)
})
