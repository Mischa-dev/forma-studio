// Downloaded stems carry the song's name, a number, or both. Tracks read better without.
const extension = /\.(wav|wave|mp3|aac|flac|oga|ogg|opus|m4a|mp4|aiff?|caf|midi?|zip)$/i
const tidy = (s: string) =>
  s
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—.,·|]+|[\s\-–—.,·|]+$/g, '')
export const bare = (file: string) => tidy(file.replace(extension, ''))

/** Words that say what a part is. "Lead Vocal" and "Backing Vocal" both need theirs. */
const parts =
  /^(vocals?|vox|voices?|guitars?|gtr|drums?|bass|keys|keyboards?|pianos?|synths?|strings|pads?|lead|brass|horns?|organ|percussion|perc|takes?|808|left|right)$/i

/** Words every name starts or ends with. */
function shared(names: string[][], end = false) {
  const rows = end ? names.map((n) => [...n].reverse()) : names
  let n = 0
  // Leave each name at least one word of its own.
  while (rows.every((r) => r.length > n + 1 && r[n].toLowerCase() === rows[0][n].toLowerCase())) {
    if (end && parts.test(rows[0][n])) return n
    n++
  }
  return !end && rows[0].slice(0, n).every((w) => parts.test(w)) ? 0 : n
}
export type Named = {
  /** One for each file, in the order given. */
  names: string[]
  /** The song's own name, when the files share it. */
  song: string
  bpm?: number
  /** The files in the order the tracks had. */
  order: number[]
}
/** `holder` is the folder or ZIP they came in. */
export function nameStems(files: string[], holder = ''): Named {
  const plain = files.map(bare)
  const speeds = [holder, ...plain].map((n) => /(?:^|[^\d.])(\d{2,3}(?:\.\d+)?) ?bpm\b/i.exec(n)?.[1])
  const bpm = speeds.map(Number).find((n) => n >= 40 && n <= 300)
  const words = plain.map((n) => n.split(' ').filter((w) => !/^[-–—]+$/.test(w)))
  const many = files.length > 1
  const start = many ? shared(words) : 0
  const cut = words.map((w) => w.slice(start))
  const last = many ? shared(cut, true) : 0
  const rest = cut.map((w) => w.slice(0, w.length - last))
  // "01 Drums" and "2. Bass" are in the order of the song. "808" alone is a name.
  const number = (w: string[]) => (w.length > 1 && /^\(?\d{1,3}[.)]?$/.test(w[0]) ? parseInt(w[0].replace('(', '')) : NaN)
  const numbers = rest.map(number)
  const numbered =
    numbers.every((n) => n >= 0) && new Set(numbers).size === numbers.length && (many || numbers[0] < 100)
  const order = files.map((_, i) => i)
  if (numbered) order.sort((a, b) => numbers[a] - numbers[b])
  const seen = new Map<string, number>()
  const names = rest.map((w, i) => {
    let name = tidy((numbered ? w.slice(1) : w).join(' ').replace(/\(\d+\)$/, '')) || plain[i] || 'Track'
    if (/^[a-z]/.test(name) && name === name.toLowerCase()) name = name[0].toUpperCase() + name.slice(1)
    const times = (seen.get(name.toLowerCase()) ?? 0) + 1
    seen.set(name.toLowerCase(), times)
    return (times > 1 ? name.slice(0, 120) + ' ' + times : name).slice(0, 128)
  })
  const clean = (s: string) =>
    tidy(
      tidy(s)
        .replace(/\(\d+\)$/, '')
        .replace(/\b(bandlab|stems?|tracks?|multitracks?|wavs?|audio|export|\d+(\.\d+)? ?bpm)\b/gi, ' '),
    )
  const song = clean(words[0]?.slice(0, start).join(' ') ?? '') || clean(bare(holder))
  return { names, song: song.slice(0, 48), bpm, order }
}
/** Several sounds, each long enough to be a part of a song and not a single hit or loop. */
export function looksLikeStems(files: { file: File; kind: string }[]) {
  const sounds = files.filter((f) => f.kind === 'audio')
  // About ten seconds of a WAV or an MP3.
  const long = sounds.filter(({ file }) => file.size > (/wav|aiff|caf/.test(file.type) ? 1e6 : 160000))
  return sounds.length > 1 && long.length > 1 && long.length >= sounds.length / 2
}
/** Whether a name says that this is the finished song and not one part of it. */
export const soundsLikeMix = (name: string) =>
  /\b(mix ?down|full mix|final mix|rough mix|stereo mix|master(ed)?|full song|reference)\b|^mix$/i.test(name)
