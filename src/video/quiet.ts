import { type Doc, type Item, docSchema } from '../suite/model'
import { editRange } from './edits'
import { timeOf, speedAt } from './speed'
import { sourceTime, end, unlocked } from './timeline'
export type Level = { start: number; end: number; db: number }
export type Gap = { start: number; end: number }
// Scan channel RMS separately. A stereo difference signal must not cancel to silence.
export function levels(
  buffer: Pick<AudioBuffer, 'numberOfChannels' | 'sampleRate' | 'getChannelData' | 'length'>,
  origin: number,
  i: Item,
  from = i.start,
  to = end(i),
) {
  const rate = buffer.sampleRate
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, j) => buffer.getChannelData(j))
  const first = Math.max(0, Math.round((sourceTime(i, from) - origin) * rate))
  const last = Math.min(buffer.length, Math.round((sourceTime(i, to) - origin) * rate))
  const time = (n: number) => timeOf(i, origin + n / rate)
  const stride = (n: number) => Math.max(1, Math.round(rate * 0.02 * speedAt(i, time(n))))
  const result: Level[] = []
  for (let j = first; j < last; ) {
    const stop = Math.min(last, j + stride(j))
    let max = 0
    for (const ch of channels) {
      let sum = 0
      for (let k = j; k < stop; k++) sum += ch[k] * ch[k]
      max = Math.max(max, sum / (stop - j))
    }
    result.push({ start: time(j), end: time(stop), db: 10 * Math.log10(Math.max(1e-12, max)) })
    j = stop
  }
  return result
}
export function quietRanges(samples: Level[], fps: number, threshold = -42, minimum = 0.45, pad = 0.08) {
  const gaps: Gap[] = []
  let start = -1,
    last = 0
  function finish() {
    if (start < 0) return
    const a = Math.ceil((start + pad) * fps - 1e-6) / fps,
      b = Math.floor((last - pad) * fps + 1e-6) / fps
    if (last - start >= minimum - 1e-7 && b - a >= 0.999 / fps) gaps.push({ start: a, end: b })
    start = -1
  }
  if (!samples.some((s) => s.db >= threshold)) return gaps
  for (const s of samples) {
    if (s.db >= threshold || s.start - last > 0.001) finish()
    if (s.db < threshold) {
      if (start < 0) start = s.start
      last = s.end
    }
  }
  finish()
  return gaps
}
export function cutQuiet(doc: Doc, clip: Item, gaps: Gap[], mode: 'Extract' | 'Lift') {
  if (!doc.items.includes(clip) || !unlocked(doc, clip)) throw Error('Choose an unlocked clip.')
  if (!gaps.length || gaps.length > 250) throw Error('Choose between 1 and 250 cuts.')
  let d = doc,
    limit = end(clip)
  for (const gap of [...gaps].sort((a, b) => b.start - a.start)) {
    if (gap.start < clip.start - 1e-6 || gap.end > limit + 1e-6) throw Error('Check the cut boundaries.')
    d = editRange(d, gap.start, gap.end, mode, undefined, mode === 'Lift' ? clip.id : undefined).doc
    limit = gap.start
  }
  if (!docSchema.safeParse(d).success)
    throw Error('The edited sequence exceeds project limits. Try fewer cuts.')
  return d
}
