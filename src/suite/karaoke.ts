import { clamp, type Item, type Lyrics } from './model'

export type Word = { text: string; from: number; to: number }
export function words(text: string): Word[] {
  // Keep punctuation and contractions together in spaced scripts. A run in a
  // script without inter-word spaces can still be tapped one character at a time.
  const parts: Word[] = []
  for (const m of text.matchAll(/\S+/gu)) {
    const s = m[0],
      k = m.index
    if (/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(s)) {
      let index = k
      for (const ch of Array.from(s)) {
        if (/[\p{M}\p{P}]/u.test(ch) && parts.length && parts.at(-1)!.to === index) {
          parts.at(-1)!.text += ch
          parts.at(-1)!.to += ch.length
        } else parts.push({ text: ch, from: index, to: index + ch.length })
        index += ch.length
      }
    } else parts.push({ text: s, from: k, to: k + s.length })
  }
  return parts
}
export function fractions(parts: Word[]) {
  // Syllables aren't available without transcription. Weight longer words and
  // phrases with punctuation slightly more, then let the musician replace the grid.
  const weight = parts.map(
    (p) => Math.sqrt(Math.max(1, p.text.length)) + (/[,.!?…:;]$/.test(p.text) ? 0.8 : 0),
  )
  const length = weight.reduce((a, b) => a + b, 0)
  let n = 0
  return weight.map((w) => {
    n += w
    return (n - w) / length
  })
}
export function relativeTimes(i: Item, parts = words(i.text || '')) {
  const custom = i.lyrics?.times
  return custom?.length === parts.length && custom.every((t, k) => !k || t >= custom[k - 1])
    ? custom
    : fractions(parts)
}
export function cuePoint(i: Item, t: number) {
  const [a, b] = i.lyrics?.span || [0, 1]
  return a + (b - a) * clamp((t - i.start) / i.duration, 0, 1)
}
export function wordTimes(i: Item, parts = words(i.text || '')) {
  const [a, b] = i.lyrics?.span || [0, 1]
  return relativeTimes(i, parts).map(
    (t) => i.start + i.duration * clamp((t - a) / Math.max(0.000001, b - a), 0, 1),
  )
}
export function trimLyrics(i: Item, from: number, to: number): Lyrics | undefined {
  if (!i.lyrics) return
  const [a, b] = i.lyrics.span || [0, 1]
  const at = (t: number) => clamp(a + ((b - a) * (t - i.start)) / i.duration, 0, 1)
  return { ...i.lyrics, span: [at(from), at(to)] }
}
export function activeWord(times: number[], at: number, done = 1) {
  let k = times.length - 1
  while (k >= 0 && at < times[k]) k--
  const a = times[k] || 0,
    b = times[k + 1] ?? done
  return { index: k, progress: k < 0 ? 0 : clamp((at - a) / Math.max(0.00001, b - a), 0, 1) }
}
export function syncText(i: Item, text: string) {
  const old = i.lyrics
  const lyrics = old && old.times?.length !== words(text).length ? { ...old, times: undefined, done: undefined } : old
  return { ...i, text, name: text.split('\n')[0].slice(0, 100) || 'Subtitle', lyrics }
}

export function paintLyrics(
  ctx: CanvasRenderingContext2D,
  i: Item,
  t: number,
  lines: string[],
  size: number,
) {
  const l = i.lyrics
  if (!l || l.mode === 'Plain') return
  const partsByLine = lines.map((line) => words(line))
  const parts = partsByLine.flat()
  const times = relativeTimes(i, parts)
  const { index, progress } = activeWord(times, cuePoint(i, t), l.done)
  const at = parts[index]
  let first = 0
  return (line: string, k: number, x: number, y: number) => {
    const count = partsByLine[k].length,
      idx = index - first
    first += count
    if (idx < 0 || !count) return
    if (l.mode === 'Word' && idx >= count) return
    const width = ctx.measureText(line).width
    const left = i.align === 'left' ? x : i.align === 'right' ? x - width : x - width * 0.5
    const str = (n: number) => ctx.measureText(line.slice(0, n)).width
    const start = idx < count ? str(at.from) : width
    const end = idx < count ? str(at.to) : width
    const x1 = l.mode === 'Word' ? start : 0
    const x2 = l.mode === 'Sweep' ? start + (end - start) * progress : end
    const rightToLeft = /^[\s\p{P}0-9]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(line)
    ctx.save()
    ctx.beginPath()
    ctx.rect(left + (rightToLeft ? width - x2 : x1), y - size * 1.05, Math.max(0, x2 - x1), size * 1.45)
    ctx.clip()
    ctx.fillStyle = l.color
    if (l.mode === 'Reveal' && i.outline) ctx.strokeText(line, x, y)
    ctx.fillText(line, x, y)
    ctx.restore()
  }
}
