import { opusFile } from '../stemImport/shrink'
import type { Sound } from './take'

/** Songs on a server have little room for sound, so takes there stay small. */
export async function opus({ left, right, rate }: Sound) {
  const buffer = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate: rate })
  buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0)
  buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1)
  if (rate === 48000) return opusFile(buffer, 192000)
  const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * 48000), 48000)
  const node = ctx.createBufferSource()
  node.buffer = buffer
  node.connect(ctx.destination)
  node.start()
  return opusFile(await ctx.startRendering(), 192000)
}
