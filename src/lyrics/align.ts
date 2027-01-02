// Finds when each word of known lyrics is sung. A speech network scores every
// letter 50 times a second, and the best path through the lyrics gives the times.
export const frameTime = 0.02
/** The network's own alphabet, in the order of its outputs. */
const alphabet = '_   |ETAONIHSRDLUMWCFGYPBVK\'XJQZ'
const blank = 0,
  gap = 4
const letterOf = new Map(Array.from(alphabet, (c, k) => [c, k] as const).filter(([c]) => /[A-Z']/.test(c)))
export const outputs = 32

/** What the network would hear for a word. Empty when it has no letters it knows. */
export function letters(word: string) {
  const plain = word
    .replace(/[’‘`]/g, "'")
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .replace(/&/g, 'and')
    .replace(/\d+/g, spoken)
    .normalize('NFD')
    .toUpperCase()
  return Array.from(plain)
    .map((c) => letterOf.get(c))
    .filter((k) => k !== undefined)
}
const small =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  )
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
/** English words for a number. Years are read in pairs, as people sing them. */
function spoken(digits: string): string {
  const n = Number(digits)
  if (digits.length > 4 || (digits.length > 1 && digits[0] === '0'))
    return Array.from(digits, (d) => small[+d]).join('')
  if (n < 20) return small[n]
  if (n < 100) return tens[Math.floor(n / 10) - 2] + (n % 10 ? small[n % 10] : '')
  if (n < 1000) return small[Math.floor(n / 100)] + 'hundred' + (n % 100 ? spoken(String(n % 100)) : '')
  if (n % 1000 === 0) return small[n / 1000] + 'thousand'
  if (n % 100 === 0) return spoken(String(n / 100)) + 'hundred'
  return n >= 2000 && n < 2010
    ? 'twothousand' + small[n % 10]
    : spoken(String(Math.floor(n / 100))) + (n % 100 < 10 ? 'o' : '') + spoken(String(n % 100))
}

/** Scores from the network: one row of log probabilities for each 20 ms. */
export type Hearing = { scores: Float32Array; frames: number }
/** Nobody sings a letter while the voice is silent, whatever the network makes of the hiss. */
export function hush({ scores, frames }: Hearing, voice: Float32Array, rate: number) {
  const hop = rate * frameTime
  const level = new Float32Array(frames)
  for (let t = 0; t < frames; t++) {
    let sum = 0
    for (let i = t * hop; i < (t + 1) * hop; i++) sum += voice[i] ** 2
    level[t] = Math.sqrt(sum / hop)
  }
  const quiet = (level.slice().sort()[Math.floor(frames * 0.92)] || 0) * 0.04
  for (let t = 0; t < frames; t++)
    if (level.subarray(Math.max(0, t - 2), t + 4).every((v) => v < quiet))
      for (let k = gap + 1; k < outputs; k++) scores[t * outputs + k] -= 8
}
export type Heard = { start: number; end: number; /** 0 to 1, how well the sound fits the word. */ fit: number }
/** A word somebody placed by hand. Word numbers count through the whole song. */
export type Pin = { word: number; at: number }

type Stretch = { from: number; to: number; first: number; last: number }
/**
 * Place every word. Pinned words start exactly where they were put, and
 * everything between two pins is fitted only to the sound between them.
 */
export function align(h: Hearing, all: string[], pins: Pin[] = []): Heard[] {
  const n = all.length
  const fixed = pins
    .filter((p) => p.word >= 0 && p.word < n)
    .sort((a, b) => a.word - b.word)
    // Two words can't swap places, so a word put before an earlier one is fitted freely instead.
    .reduce<Pin[]>((kept, p) => (kept.length && p.at <= kept.at(-1)!.at ? kept : [...kept, p]), [])
  const pieces: Stretch[] = []
  let from = 0,
    first = 0
  for (const p of fixed) {
    const at = Math.max(from, Math.min(h.frames, Math.round(p.at / frameTime)))
    if (p.word > first) pieces.push({ from, to: at, first, last: p.word })
    from = at
    first = p.word
  }
  if (first < n) pieces.push({ from, to: h.frames, first, last: n })
  const out: Heard[] = []
  for (const piece of pieces) out.push(...fit(h, all, piece))
  for (const p of fixed) out[p.word] = { ...out[p.word], start: p.at, end: Math.max(out[p.word].end, p.at + 0.04), fit: 1 }
  return out
}

/** No sound for these words, or too little: share the time by length. */
function share(words: string[], { from, to }: Stretch): Heard[] {
  const size = words.map((w) => Math.max(1, Math.sqrt(w.length)))
  const total = size.reduce((a, b) => a + b, 0)
  let t = from * frameTime
  return size.map((s) => {
    const start = t
    t += ((to - from) * frameTime * s) / total
    return { start, end: t, fit: 0 }
  })
}

function fit(h: Hearing, all: string[], piece: Stretch): Heard[] {
  const words = all.slice(piece.first, piece.last)
  const T = piece.to - piece.from
  // Between two words the network may or may not hear a break, so that one is optional.
  const tokens: number[] = [],
    owner: number[] = []
  for (const [k, word] of words.entries()) {
    if (k) {
      tokens.push(gap)
      owner.push(-1)
    }
    const ids = letters(word)
    for (const id of ids.length ? ids : [gap]) {
      tokens.push(id)
      owner.push(k)
    }
  }
  const S = tokens.length * 2 + 1
  const needed = tokens.filter((t, k) => owner[k] >= 0 || t !== gap).length
  if (T < needed + 2) return share(words, piece)
  // States alternate: silence, letter, silence, letter, … silence.
  // Each step stays, moves on, skips a silence, or skips a silence and an unheard break.
  const skip = new Uint8Array(S),
    leap = new Uint8Array(S)
  for (let s = 2; s < S; s++) {
    const k = s >> 1
    if (s % 2) {
      skip[s] = +(tokens[k] !== tokens[k - 1])
      leap[s] = +(s >= 5 && owner[k - 1] < 0 && tokens[k] !== tokens[k - 2])
    } else skip[s] = +(owner[k - 1] < 0)
  }
  // Keep only a band of states near where the song could be, which bounds memory on long songs.
  const back = new Uint8Array(Math.ceil((T * S) / 4))
  let now = new Float32Array(S).fill(-Infinity),
    next = new Float32Array(S)
  const row = (t: number) => (piece.from + t) * outputs
  now[0] = h.scores[row(0) + blank]
  now[1] = h.scores[row(0) + tokens[0]]
  for (let t = 1; t < T; t++) {
    const at = row(t),
      quiet = h.scores[at + blank]
    // A state this far along can't be reached yet, or could no longer finish.
    const low = Math.max(0, S - 1 - (T - t) * 4 - 4),
      high = Math.min(S - 1, t * 4 + 1)
    next.fill(-Infinity)
    for (let s = low; s <= high; s++) {
      let best = now[s],
        move = 0
      if (s >= 1 && now[s - 1] > best) {
        best = now[s - 1]
        move = 1
      }
      if (skip[s] && now[s - 2] > best) {
        best = now[s - 2]
        move = 2
      }
      if (leap[s] && now[s - 4] > best) {
        best = now[s - 4]
        move = 3
      }
      next[s] = best + (s % 2 ? h.scores[at + tokens[s >> 1]] : quiet)
      const cell = t * S + s
      back[cell >> 2] |= move << ((cell & 3) * 2)
    }
    const spare = now
    now = next
    next = spare
  }
  let s = now[S - 1] >= now[S - 2] ? S - 1 : S - 2
  if (!Number.isFinite(now[s])) return share(words, piece)
  const seen = words.map(() => ({ from: -1, to: -1, sum: 0, count: 0 }))
  for (let t = T - 1; t >= 0; t--) {
    const k = s % 2 ? owner[s >> 1] : -1
    if (k >= 0) {
      const w = seen[k]
      if (w.to < 0) w.to = t + 1
      w.from = t
      w.sum += h.scores[row(t) + tokens[s >> 1]]
      w.count++
    }
    const cell = t * S + s
    s -= [0, 1, 2, 4][(back[cell >> 2] >> ((cell & 3) * 2)) & 3]
  }
  return seen.map((w) => ({
    // The network marks a letter a little after it begins.
    start: Math.max(piece.from, piece.from + w.from - lead) * frameTime,
    end: (piece.from + w.to) * frameTime,
    fit: w.count ? Math.exp(w.sum / w.count) : 0,
  }))
}
const lead = 1.5

/** Nobody leaves a longer silence than this inside one line. */
const pause = 8
/**
 * Place every line. Nothing after the last line holds its words back, so a
 * word that isn't sung clearly could land far into the outro. Look again closer by.
 */
export function placeLines(h: Hearing, lines: string[][], pins: Pin[] = []): Heard[] {
  const words = lines.flat()
  let placed = align(h, words, pins)
  const first = words.length - (lines.at(-1)?.length || 0)
  for (let k = first + 1; k < words.length; k++) {
    const limit = placed[k - 1].end + pause
    if (placed[k].start <= limit || pins.some((p) => p.word >= k)) continue
    const frames = Math.min(h.frames, Math.ceil(limit / frameTime))
    placed = align({ scores: h.scores.subarray(0, frames * outputs), frames }, words, pins)
  }
  return placed
}

const logFit = (rows: Heard[]) => rows.reduce((n, w) => n + Math.log(w.fit + 1e-4), 0) / Math.max(1, rows.length)
/**
 * Lines worth a second look: the sound fits them badly, or two other ways of
 * weighing the same sound would put a word somewhere else, or the first word
 * stands alone, which often means it was heard in the end of the line before.
 */
export function unsure(h: Hearing, lines: string[][], placed: Heard[], pins: Pin[] = []) {
  const words = lines.flat()
  const others = [0, 1].map((quieter) => {
    const scores = h.scores.map((v) => Math.max(v, quieter ? -7 : -5))
    if (quieter) for (let k = blank; k < scores.length; k += outputs) scores[k] -= 1
    return align({ ...h, scores }, words, pins)
  })
  const fixed = new Set(pins.map((p) => p.word))
  let n = 0
  return lines.map((line) => {
    const from = n
    n += line.length
    const free = line.map((_, k) => from + k).filter((k) => !fixed.has(k))
    if (!free.length) return false
    return (
      logFit(free.map((k) => placed[k])) < -2.5 ||
      (line.length > 1 && free[0] === from && placed[from + 1].start - placed[from].end > 0.8) ||
      free.some((k) => others.some((rows) => Math.abs(rows[k].start - placed[k].start) > 0.2))
    )
  })
}
