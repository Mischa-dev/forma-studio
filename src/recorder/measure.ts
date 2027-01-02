import { agree, chirp, chirpLength, find } from './chirp'
import { longest } from './input'
import { closeInput, listen, openInput } from './mic'
import { cut } from './take'

const beeps = 6,
  gap = 0.75

/** Play a few chirps and listen for them coming back. */
export async function measureDelay(ctx: AudioContext, signal: AbortSignal) {
  await ctx.resume()
  const stream = await openInput()
  let input: Awaited<ReturnType<typeof listen>> | undefined
  const nodes: AudioBufferSourceNode[] = []
  try {
    input = await listen(ctx, stream)
    signal.throwIfAborted()
    const mark = chirp(ctx.sampleRate)
    const buffer = ctx.createBuffer(1, mark.length, ctx.sampleRate)
    buffer.copyToChannel(mark, 0)
    const volume = ctx.createGain()
    volume.gain.value = 0.5
    volume.connect(ctx.destination)
    // Starts on a whole sample, so the answer is exact.
    const first = Math.ceil((ctx.currentTime + 0.3) * ctx.sampleRate)
    const starts = Array.from({ length: beeps }, (_, i) => first + Math.round(i * gap * ctx.sampleRate))
    for (const at of starts) {
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(volume)
      node.start(at / ctx.sampleRate)
      nodes.push(node)
    }
    await input.until(starts.at(-1)! / ctx.sampleRate + longest + chirpLength)
    signal.throwIfAborted()
    const heard = starts.map((at) => {
      const { left, right } = cut(input!.pieces, at, at + (longest + chirpLength) * ctx.sampleRate)
      return find(left.map((v, i) => v + right[i]), mark)
    })
    const delay = agree(heard, ctx.sampleRate)
    if (delay === undefined)
      throw Error('The beeps didn’t come back clearly. Take off headphones, turn the speakers up and try again in a quiet room.')
    return { delay, label: stream.getAudioTracks()[0]?.label || '' }
  } finally {
    nodes.forEach((n) => n.disconnect())
    input?.close()
    closeInput(stream)
  }
}
