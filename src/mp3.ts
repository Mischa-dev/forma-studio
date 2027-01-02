import { AudioSample, AudioSampleSource, BufferTarget, Mp3OutputFormat, Output, canEncodeAudio } from 'mediabunny'
import { gainReport, type MasterOptions, type Signal } from './mastering'

export const mp3Bitrate = 320000
let ready: Promise<void> | undefined
async function encoder(sampleRate: number, numberOfChannels: number) {
  const options = { sampleRate, numberOfChannels, bitrate: mp3Bitrate }
  // No browser makes MP3 by itself yet, so this is where the encoder loads.
  if (!(await canEncodeAudio('mp3', options)))
    ready ??= import('@mediabunny/mp3-encoder')
      .then((m) => m.registerMp3Encoder())
      .catch((e) => {
        // The next try loads it again.
        ready = undefined
        throw e
      })
    await ready
  return new AudioSampleSource({ codec: 'mp3', bitrate: mp3Bitrate })
}

/** A stereo mix as an MP3 that plays anywhere. Peaks that would distort are turned down with the whole mix. */
export async function masterMp3(
  buffer: Signal,
  { target, onReport, title, signal, onProgress }: MasterOptions & { title?: string; signal?: AbortSignal; onProgress?: (done: number) => void } = {},
) {
  if (!buffer.length || ![1, 2].includes(buffer.numberOfChannels)) throw Error('Choose mono or stereo audio to export.')
  const report = await gainReport(buffer, target)
  if (target == null && report.outputPeakDb > 0) {
    report.gainDb = -1.002 - report.inputPeakDb
    report.outputPeakDb += report.gainDb
    report.outputLufs += report.gainDb
    report.limited = true
  }
  onReport?.(report)
  const gain = 10 ** (report.gainDb / 20)
  const count = buffer.numberOfChannels,
    channels = Array.from({ length: count }, (_, k) => buffer.getChannelData(k))
  const source = await encoder(buffer.sampleRate, count)
  const output = new Output({ format: new Mp3OutputFormat(), target: new BufferTarget() })
  output.addAudioTrack(source)
  if (title) output.setMetadataTags({ title })
  await output.start()
  try {
    const size = buffer.sampleRate
    for (let first = 0; first < buffer.length; first += size) {
      signal?.throwIfAborted()
      const frames = Math.min(size, buffer.length - first),
        data = new Float32Array(frames * count)
      for (const [k, channel] of channels.entries())
        for (let n = 0; n < frames; n++) {
          const v = channel[first + n] * gain
          if (!Number.isFinite(v))
            throw Error('Something in this mix produced broken sound. Turn off effects one at a time to find it, then export again.')
          data[k * frames + n] = v
        }
      const sample = new AudioSample({
        data,
        format: 'f32-planar',
        numberOfChannels: count,
        sampleRate: buffer.sampleRate,
        timestamp: first / buffer.sampleRate,
      })
      try {
        await source.add(sample)
      } finally {
        sample.close()
      }
      onProgress?.((first + frames) / buffer.length)
    }
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  }
  return new Blob([output.target.buffer!], { type: 'audio/mpeg' })
}
