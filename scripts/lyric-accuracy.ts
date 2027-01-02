// How close the lyric timing lands on real singing. Not part of the tests: it needs songs that aren't ours to share.
//
//   npx tsx scripts/lyric-accuracy.ts <model.onnx> <folder>
//
// The model is the file named in src/lyrics/model.ts. For each song the folder holds
//   name.wav  the voice alone, from Forma's Split into parts, 16,000 samples a second, one channel, 16-bit or float
//   name.txt  the lyrics, one sung line on each line
//   name.csv  a header, then one row for each word that begins with the second it is sung
// The numbers in VIDEO-EDITING.md come from nine English songs in JamendoLyrics MultiLang
// (https://github.com/f90/jamendolyrics), the ones whose licence allows commercial use:
//   Cortez - Feel (Stripped), HILA - Give Me the Same, Kinematic - Peyote, Lower Loveday - Is It Right?,
//   Ridgway - Fire Inside, Rxbyn - Bad Side, Songwriterz - Back In Time,
//   Tom Orlando - The One (feat. Tina G), Wordsmith - The Statement
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { placeLines, unsure } from '../src/lyrics/align'
import { hear } from '../src/lyrics/hear'

const [model, folder] = process.argv.slice(2)
if (!folder) throw Error('Example: npx tsx scripts/lyric-accuracy.ts model.onnx songs')

/** The samples of a plain WAV file. */
function samples(path: string) {
  const b = readFileSync(path)
  let at = 12,
    float = false
  while (at < b.length) {
    const name = b.toString('latin1', at, at + 4),
      size = b.readUInt32LE(at + 4)
    if (name === 'fmt ') {
      float = b.readUInt16LE(at + 8) === 3
      if (b.readUInt16LE(at + 10) !== 1 || b.readUInt32LE(at + 12) !== 16000)
        throw Error(path + ' must have one channel and 16,000 samples a second.')
    }
    if (name === 'data') {
      const bytes = float ? 4 : 2
      return Float32Array.from({ length: Math.floor(Math.min(size, b.length - at - 8) / bytes) }, (_, k) =>
        float ? b.readFloatLE(at + 8 + k * 4) : b.readInt16LE(at + 8 + k * 2) / 32768,
      )
    }
    at += 8 + size + (size % 2)
  }
  throw Error(path + ' has no sound.')
}
ort.env.wasm.wasmBinary = new Uint8Array(readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')).buffer
ort.env.wasm.numThreads = 1
const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(model)), { executionProviders: ['wasm'] })
const percent = (n: number, all: number) => ((100 * n) / Math.max(1, all)).toFixed(1) + '%'
const report = (name: string, off: number[]) => {
  const far = off.map(Math.abs).sort((a, b) => a - b)
  const within = (t: number) => percent(far.filter((v) => v < t).length, far.length)
  console.log(
    name.padEnd(34).slice(0, 34),
    String(far.length).padStart(5) + ' words',
    'median ' + far[far.length >> 1].toFixed(3) + ' s',
    'within 0.1 s ' + within(0.1),
    '0.2 s ' + within(0.2),
    '1 s ' + within(1),
  )
}
const every: number[] = [],
  lines: { far: number; dot: boolean }[] = []
for (const file of readdirSync(folder).filter((f) => f.endsWith('.wav')).sort()) {
  const name = file.slice(0, -4)
  const text = readFileSync(join(folder, name + '.txt'), 'utf8')
    .split('\n')
    .map((l) => l.split(/\s+/).filter(Boolean))
    .filter((l) => l.length)
  const truth = readFileSync(join(folder, name + '.csv'), 'utf8').trim().split('\n').slice(1).map((l) => parseFloat(l))
  if (truth.length !== text.flat().length) throw Error(name + ': the lyrics and the times have different numbers of words.')
  const heard = await hear(async (input) => {
    const answer = await session.run({ input_values: new ort.Tensor('float32', input, [1, input.length]) })
    return answer.logits.data as Float32Array
  }, samples(join(folder, file)))
  const placed = placeLines(heard, text),
    dots = unsure(heard, text, placed)
  const off = placed.map((w, k) => w.start - truth[k])
  every.push(...off)
  let n = 0
  text.forEach((l, k) => {
    lines.push({ far: Math.max(...l.map(() => Math.abs(off[n++]))), dot: dots[k] })
  })
  report(name, off)
}
report('All songs', every)
for (const limit of [0.3, 1]) {
  const bad = lines.filter((l) => l.far > limit)
  console.log('Lines over ' + limit + ' s off: ' + bad.length + ' of ' + lines.length + ', with a dot ' + percent(bad.filter((l) => l.dot).length, bad.length))
}
console.log('Lines with a dot: ' + percent(lines.filter((l) => l.dot).length, lines.length))
