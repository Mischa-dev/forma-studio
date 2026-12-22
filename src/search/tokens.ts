/**
 * Turns words into the numbers CLIP was taught with: common pieces of words,
 * joined step by step in the order of its `merges` list.
 */
export type Tokenizer = (text: string) => number[]
const longest = 77,
  begin = 49406,
  finish = 49407
// The model spells bytes with printable letters. Most stand for themselves.
function letters() {
  const map: string[] = []
  let spare = 256
  for (let b = 0; b < 256; b++) {
    const plain = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255)
    map.push(String.fromCharCode(plain ? b : spare++))
  }
  return map
}
export function tokenizer(vocab: Record<string, number>, merges: string): Tokenizer {
  const ranks = new Map(
    merges
      .split('\n')
      .filter((l) => l && !l.startsWith('#version'))
      .map((l, k) => [l.trim(), k]),
  )
  const spell = letters(),
    utf8 = new TextEncoder()
  function pieces(word: string) {
    const parts = Array.from(utf8.encode(word), (b) => spell[b])
    parts[parts.length - 1] += '</w>'
    while (parts.length > 1) {
      let best = Infinity,
        at = -1
      for (let k = 0; k + 1 < parts.length; k++) {
        const rank = ranks.get(parts[k] + ' ' + parts[k + 1]) ?? Infinity
        if (rank < best) {
          best = rank
          at = k
        }
      }
      if (at < 0) break
      parts.splice(at, 2, parts[at] + parts[at + 1])
    }
    return parts
  }
  return (text) => {
    const words =
      text
        .normalize('NFC')
        .toLowerCase()
        .match(/'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu) || []
    const ids = words.flatMap(pieces).map((p) => vocab[p] ?? finish)
    return [begin, ...ids.slice(0, longest - 2), finish]
  }
}
