import { stored, type Part } from './song'

const rate = 48000
/** A minute of stereo sound at this many bits a second still sounds like the original. */
const best = 256000,
  least = 72000

export async function opusFile(buffer: AudioBuffer, bitrate: number) {
  const { AudioBufferSource, BufferTarget, OggOutputFormat, Output, canEncodeAudio } = await import('mediabunny')
  if (!(await canEncodeAudio('opus', { sampleRate: rate, numberOfChannels: 2, bitrate })))
    throw Error('This browser can’t make smaller copies. Use Chrome or Edge, or choose fewer stems.')
  const target = new BufferTarget()
  const output = new Output({ format: new OggOutputFormat(), target })
  const source = new AudioBufferSource({ codec: 'opus', bitrate, bitrateMode: 'variable' })
  output.addAudioTrack(source)
  await output.start()
  await source.add(buffer)
  source.close()
  await output.finalize()
  return new Blob([target.buffer!], { type: 'audio/ogg' })
}
const decode = async (file: Blob) =>
  new OfflineAudioContext(2, 1, rate).decodeAudioData(await file.arrayBuffer())

export const fits = (parts: Part[], room: number) => parts.reduce((n, p) => n + stored(p.file.size), 0) <= room

/** Bits a second each stem can have if all of them have to fit. */
export function shareOf(parts: Part[], room: number) {
  const seconds = parts.reduce((n, p) => n + (p.silent ? 0 : p.seconds), 0)
  return Math.min(best, Math.floor((room * 0.75 * 8 * 0.94) / Math.max(1, seconds)))
}
export const canShrink = (parts: Part[], room: number) => shareOf(parts, room) >= least

/** Smaller copies, as good as the space allows. Files that are already small stay as they are. */
export async function shrink(parts: Part[], room: number, progress: (text: string) => void, signal: AbortSignal) {
  let bitrate = shareOf(parts, room)
  for (let attempt = 0; attempt < 3; attempt++, bitrate = Math.floor(bitrate * 0.85)) {
    if (bitrate < least) break
    const out: Part[] = []
    for (const [i, part] of parts.entries()) {
      signal.throwIfAborted()
      progress('Making a smaller copy of ' + part.name + ' · ' + (i + 1) + ' of ' + parts.length)
      if ((part.file.size * 8) / part.seconds <= bitrate) {
        out.push(part)
        continue
      }
      const file = await opusFile(await decode(part.file), bitrate)
      out.push({ ...part, file: new File([file], part.file.name.replace(/\.[^.]+$/, '') + '.ogg', { type: 'audio/ogg' }) })
    }
    if (fits(out, room)) return out
  }
  throw Error('These stems don’t fit in this song. Choose fewer of them.')
}
