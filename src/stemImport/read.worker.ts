import { Recording } from '../listen/listen'
import { encodeFlac } from '../parts/flac'
import { getPeaks } from '../peaks'
import { earRate, findMix, sum, toEar } from './compare'
import type { Answer, Ask } from './read'
import { readWav } from './wav'

const reply = (answer: Answer, transfer: Transferable[] = []) => self.postMessage(answer, { transfer })

/** Look at a sound once. Whole samples are measured as they are, without a second copy. */
function look(sides: (Float32Array | Int32Array)[], rate: number, scale = 1) {
  const [a, b = a] = sides
  const mono = new Float32Array(a.length)
  let silent = true
  for (let i = 0; i < mono.length; i++) {
    mono[i] = ((a[i] + b[i]) / 2) * scale
    if (silent && Math.max(Math.abs(a[i]), Math.abs(b[i])) * scale > 3.2e-5) silent = false
  }
  return {
    ear: toEar(mono, rate),
    seconds: a.length / rate,
    silent,
    peaks: getPeaks({
      length: a.length,
      duration: a.length / rate,
      numberOfChannels: sides.length,
      getChannelData: (n) => sides[n] as unknown as Float32Array<ArrayBuffer>,
    }),
  }
}

async function answer(ask: Ask) {
  if ('file' in ask) {
    const pcm = readWav(new Uint8Array(await ask.file.arrayBuffer()))
    // The browser has to read this one. Its samples come back in another message.
    if (!pcm) return reply({ id: ask.id, decode: true })
    if (!pcm.left.length) throw Error('This file has no sound in it.')
    const scale = pcm.gain / (pcm.bits === 24 ? 8388608 : 32768)
    const heard = look(pcm.right === pcm.left ? [pcm.left] : [pcm.left, pcm.right], pcm.rate, scale)
    const audio = encodeFlac(pcm.left, pcm.right, pcm.rate, pcm.bits)
    return reply({ id: ask.id, ...heard, gain: pcm.gain, flac: audio }, [
      audio.buffer,
      heard.ear.buffer,
    ])
  }
  if ('sides' in ask)
    return reply({
      id: ask.id,
      ...look(ask.sides, ask.rate),
      // One channel in the middle plays 3 dB quieter than the same sound in two.
      gain: ask.sides.length > 1 ? 1 : Math.SQRT2,
    })
  const mix = findMix(ask.compare, ask.named)
  const song = sum(ask.compare.filter((_, i) => i !== mix))
  let speed
  if (song.some((v) => Math.abs(v) > 1e-3)) {
    const heard = new Recording(earRate, song).listen({ bar: 4 })
    const beat = 60 / heard.bpm,
      first = heard.runs[0]?.at ?? 0
    // How far the nearest beat is from the very start of the files.
    const off = Math.abs(first - Math.round(first / beat) * beat)
    speed = { bpm: heard.bpm, steady: heard.steady && heard.clear > 0.1, off, key: heard.key }
  }
  const most = song.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
  if (most > 1) for (let i = 0; i < song.length; i++) song[i] /= most
  reply({ mix, speed, song }, [song.buffer])
}
let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  queue = queue.then(() => answer(data)).catch((e) => {
    const text = e instanceof Error ? e.message : ''
    reply({
      id: 'id' in data ? data.id : -1,
      error: /memory|allocat|array length/i.test(text)
        ? 'This device ran out of memory. Close other tabs, then try again.'
        : text || 'This file couldn’t be read.',
    })
  })
}
