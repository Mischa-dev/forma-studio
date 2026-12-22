// Keep the lightweight piano-roll preview and the lazily loaded interpreter
// in agreement about number words and command boundaries.
export const forceModel = /^\s*(?:\/ai\s+|ai:\s*)/i
const words =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(
    ' ',
  )
export const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/’/g, "'")
    .replace(/\b[a-z]+\b/g, (word) => (words.includes(word) ? String(words.indexOf(word)) : word))
    .replace(/(\d)-(?=bar|beat|semitone)/g, '$1 ')
    .replace(/[.!?]+$/, '')
    .trim()

export function splitCommands(line: string) {
  return line
    .trim()
    .split(
      /\s*(?:[;\n]|,?\s+(?:and\s+)?then\s+|(?:,| and)\s+(?=add |apply |use |switch |insert |load |set |make |create |tune |auto[ -]?tune |compress |enable |bypass |remove |boost |cut |transpose |mute |unmute |solo |pan |turn |duplicate |harmoni[sz]e |put |freeze |unfreeze |rename |loop |quantiz|humani[sz]e ))\s*/i,
    )
    .filter(Boolean)
}
