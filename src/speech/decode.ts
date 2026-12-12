import * as ort from 'onnxruntime-web/wasm'
import type { RecognitionFiles, RequestSettings, Status, Transcript, Segment } from './models'
import { logMel } from './mel'
import { activity } from '../video/alignment'
import { clamp, round } from '../suite/model'
const rate = 16000
const sot = 50258,
  eot = 50257,
  stamp = 50364,
  quiet = 50362
type Config = {
  lang_to_id: Record<string, number>
  task_to_id: { transcribe: number; translate: number }
  suppress_tokens: number[]
}
const utf8 = new TextDecoder()
function table(vocabulary: Record<string, number>) {
  // Whisper's byte-level BPE represents bytes outside printable ranges with
  // Unicode codepoints from U+0100 upwards. No user text goes to a tokenizer service.
  const bytes = new Map<string, number>()
  let free = 256
  for (let v = 0; v < 256; v++) {
    const printable = (v >= 33 && v <= 126) || (v >= 161 && v <= 172) || v >= 174
    bytes.set(String.fromCodePoint(printable ? v : free++), v)
  }
  const tokens: Uint8Array[] = []
  for (const [name, k] of Object.entries(vocabulary))
    tokens[k] = Uint8Array.from(Array.from(name, (c) => bytes.get(c) ?? 63))
  return (ids: number[]) =>
    utf8.decode(Uint8Array.from(ids.flatMap((k) => Array.from(tokens[k] || [])))).trim()
}
function best(logits: Float32Array, from: number, to: number) {
  let score = -Infinity,
    index = from
  for (let k = from; k < to; k++)
    if (logits[k] > score) {
      index = k
      score = logits[k]
    }
  return { index, score }
}
function logSum(logits: Float32Array, from: number, to: number, max: number) {
  if (!Number.isFinite(max)) return -Infinity
  let total = 0
  for (let k = from; k < to; k++) total += Math.exp(logits[k] - max)
  return max + Math.log(total)
}
function next(scores: Float32Array, ids: number[], maxTime: number, suppressed: number[]) {
  for (const id of suppressed) scores[id] = -Infinity
  scores.fill(-Infinity, sot, stamp)
  const last = ids.at(-1) ?? 0
  const wasTime = last >= stamp
  const pair = wasTime && (ids.length < 2 || ids.at(-2)! >= stamp)
  const lastTime = ids.findLast((i) => i >= stamp) ?? stamp
  if (!ids.length) {
    scores.fill(-Infinity, 0, stamp)
    scores.fill(-Infinity, stamp + 51)
  } else {
    if (pair) scores.fill(-Infinity, stamp)
    else if (wasTime) scores.fill(-Infinity, 0, eot)
    else scores[eot] = -Infinity
    scores.fill(-Infinity, stamp, Math.min(scores.length, lastTime + (wasTime && !pair ? 0 : 1)))
  }
  scores.fill(-Infinity, Math.min(scores.length, stamp + Math.ceil(maxTime / 0.02) + 1))
  if (!ids.length || ids.length === 1) scores[220] = -Infinity
  const text = best(scores, 0, stamp),
    point = best(scores, stamp, scores.length)
  const shouldTime = logSum(scores, stamp, scores.length, point.score) > text.score
  const token = shouldTime ? point : text
  return Number.isFinite(token.score) ? token.index : eot
}
function runs(ids: number[], decode: (ids: number[]) => string, length: number) {
  const rows: Segment[] = []
  let a = 0,
    words: number[] = []
  function finish(b: number) {
    const text = decode(words)
    if (text && b - a > 0.05 && !/^([,.… ]+|♪+)$/.test(text)) rows.push({ start: a, end: b, text })
    words = []
    a = b
  }
  for (const id of ids) {
    if (id >= stamp) finish(round(Math.min(length, 0.02 * (id - stamp)), 3))
    else if (id < eot) words.push(id)
  }
  if (words.length) finish(length)
  return rows
}
async function chunk(
  pcm: Float32Array,
  encoder: ort.InferenceSession,
  decoder: ort.InferenceSession,
  cfg: Config,
  options: RequestSettings,
  decode: (ids: number[]) => string,
  update: (n: number) => void,
) {
  const length = pcm.length / rate
  const { last_hidden_state: hidden } = await encoder.run({
    input_features: new ort.Tensor('float32', logMel(pcm), [1, 80, 3000]),
  })
  const heads = options.size === 'tiny' ? 6 : 8
  const cache: Record<string, ort.Tensor> = {}
  for (const k of decoder.inputNames)
    if (k.startsWith('past_key_values.'))
      cache[k] = new ort.Tensor('float32', new Float32Array(0), [1, heads, 0, 64])
  let past = false
  async function step(ids: number[]) {
    const out = await decoder.run({
      encoder_hidden_states: hidden,
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      use_cache_branch: new ort.Tensor('bool', new Uint8Array([+past]), [1]),
      ...cache,
    })
    for (const name of Object.keys(cache)) {
      if (past && name.includes('.encoder.')) continue
      const value = out[name.replace('past_key_values.', 'present.')]
      if (value?.size) cache[name] = value
    }
    past = true
    const logits = out.logits
    return (logits.data as Float32Array).subarray(-logits.dims.at(-1)!)
  }
  const initial = await step([sot])
  const langTokens = Object.entries(cfg.lang_to_id)
  const [suggested, top] = langTokens.reduce((a, b) => (initial[a[1]] >= initial[b[1]] ? a : b))
  const choice = cfg.lang_to_id['<|' + options.language + '|>'] ?? top
  const language = choice === top ? suggested.slice(2, -2) : options.language
  const blank = Math.exp(
    initial[quiet] - logSum(initial, 0, initial.length, best(initial, 0, initial.length).score),
  )
  if (blank > 0.93) return { segments: [], language }
  let input = [choice, options.translate ? cfg.task_to_id.translate : cfg.task_to_id.transcribe]
  const generated: number[] = []
  let lastPoint = 0
  while (generated.length < 440) {
    const scores = await step(input)
    const id = next(scores, generated, length, cfg.suppress_tokens)
    if (id === eot) break
    if (id >= stamp) {
      if ((id - stamp) * 0.02 >= length - 0.015 && generated.at(-1)! >= stamp) break
      lastPoint = clamp(((id - stamp) * 0.02) / length, 0, 1)
      update(lastPoint)
    }
    generated.push(id)
    // Cut off a stalled decode, which can occur with non-speech/music input.
    if (
      generated.length >= 16 &&
      generated.slice(-8).every((n, k) => n === generated[generated.length - 16 + k])
    )
      break
    input = [id]
  }
  return { language, segments: runs(generated, decode, length) }
}
export function windows(pcm: Float32Array) {
  const rows: { from: number; to: number }[] = []
  const voice = activity(pcm, rate, -55)
  if (!voice.length) return rows
  let a = Math.max(0, Math.floor((voice[0].a - 0.42) * rate))
  const stop = Math.min(pcm.length, Math.ceil((voice.at(-1)!.b + 0.36) * rate))
  while (a < stop) {
    let b = Math.min(stop, a + rate * 30)
    if (b < stop) {
      // Cut long recordings in the longest nearby pause. Continuous speech
      // falls back to the lowest-energy 50 ms span near the end of the window.
      let gap = 0.12
      for (let k = 1; k < voice.length; k++) {
        const before = voice[k - 1].b,
          after = voice[k].a
        if (after < a / rate + 19 || before > a / rate + 29.5 || after - before < gap) continue
        b = Math.round(rate * clamp((before + after) * 0.5, a / rate + 19.5, a / rate + 29.5))
        gap = after - before
      }
      if (gap === 0.12) {
        let lowest = Infinity
        for (let i = a + rate * 27; i < a + rate * 29.75; i += 400) {
          let q = 0
          for (let k = i; k < i + 800; k++) q += pcm[k] ** 2
          if (q < lowest) {
            lowest = q
            b = i + 400
          }
        }
      }
    }
    if (b - a > rate * 0.09 && voice.some((s) => s.a * rate < b && s.b * rate > a))
      rows.push({ from: a, to: b })
    a = b
  }
  return rows
}
export async function recognize(
  pcm: Float32Array,
  files: RecognitionFiles,
  settings: RequestSettings,
  report: Status,
): Promise<Transcript> {
  const ranges = windows(pcm)
  if (!ranges.length) return { segments: [], language: '' }
  const cfg = JSON.parse(utf8.decode(files.config)) as Config
  const decode = table(JSON.parse(utf8.decode(files.vocab)))
  const providers = ['wasm']
  const encoder = await ort.InferenceSession.create(new Uint8Array(files.encoder), {
    executionProviders: providers,
  })
  let decoder: ort.InferenceSession | undefined
  try {
    decoder = await ort.InferenceSession.create(new Uint8Array(files.decoder), {
      executionProviders: providers,
    })
    const segments: Segment[] = []
    let language = settings.language || ''
    for (const [k, w] of ranges.entries()) {
      const title = 'Transcribing ' + (k + 1) + ' of ' + ranges.length + '…'
      report(title, k / ranges.length)
      const row = await chunk(
        pcm.subarray(w.from, w.to),
        encoder,
        decoder,
        cfg,
        { ...settings, language },
        decode,
        (n) => report(title, (k + n) / ranges.length),
      )
      if (row.segments.length) language = row.language
      for (const segment of row.segments)
        segments.push({
          text: segment.text,
          start: round(segment.start + w.from / rate, 3),
          end: round(segment.end + w.from / rate, 3),
        })
    }
    return { language, segments }
  } finally {
    await decoder?.release()
    await encoder.release()
  }
}
