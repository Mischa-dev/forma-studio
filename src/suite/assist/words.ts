// Everyday wording that every workspace's helper shares: small typing slips,
// complaints such as “too dark”, how much to change, and finding a tool whose
// name matches a request.

/** Politeness and hedging that don't change what is being asked for. */
export const plainly = (s: string) =>
  s
    .trim()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/^(?:(?:hey|hi|ok|okay|so|now|please|just|maybe),?\s+)+/i, '')
    .replace(/^(?:could|can|would|will) (?:you|we) (?:please |just |maybe )*/i, '')
    .replace(/^(?:i(?:'d| would) (?:like|love)(?: you)? to|i want(?: you)? to|let's|help me(?: to)?)\s+/i, '')
    .replace(/^(?:i(?:'d| would) (?:like|love)|i want|i need)\s+(?=(?:a|an|some|the|more|less)\b)/i, 'add ')
    .replace(/,?\s+(?:please|thanks|thank you)(?=[.!?]*$)/i, '')
    .trim()

const complaints: [RegExp, string][] = [
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:dark|dim)\b/,
    ' brighter',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:bright|light)\b/,
    ' darker',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:small|tiny)\b/,
    ' bigger',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:big|large|huge)\b/,
    ' smaller',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:cold|cool|blue)\b/,
    ' warmer',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:warm|orange|yellow)\b/,
    ' cooler',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:blurry|soft)\b/,
    ' sharpen',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:dull|flat|gr[ae]y|washed out)\b/,
    ' more vivid',
  ],
  [
    /\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too (?:colou?rful|vivid|saturated)\b/,
    ' less saturation',
  ],
  [/\b(?:is|are|sounds?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too loud\b/, ' quieter'],
  [/\b(?:is|are|sounds?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too quiet\b/, ' louder'],
  [/\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too slow\b/, ' faster'],
  [/\b(?:is|are|looks?|feels?|seems?|it's)?\s*(?:way |far |a bit |a little )?too fast\b/, ' slower'],
]
/** Turn “the title is too small” into “the title bigger”. */
export function wanted(q: string) {
  for (const [re, fix] of complaints)
    if (re.test(q)) {
      const some = /\ba (?:bit|little) too\b/.test(q)
        ? ' a bit'
        : /\b(?:way|far) too\b/.test(q)
          ? ' a lot'
          : ''
      return ('make ' + q.replace(re, some + fix)).replace(/\s+/g, ' ').trim()
    }
  return q
}
/** How strongly someone asked, when they gave no number. */
export const strength = (q: string) =>
  /\b(?:slight(?:ly)?|subtle|subtly|gently|a (?:little|bit|touch|tad|hint)|somewhat)\b/.test(q)
    ? 0.5
    : /\b(?:a lot|lots|much|way|really|very|super|heavily|strong(?:ly)?|huge(?:ly)?)\b/.test(q)
      ? 2
      : 1

// Real words that are one letter away from something else the helper knows.
const ordinary = new Set(
  'more most less least some same than then like just only have here there where when what which while them they your mine also both even again later start stop time times share place light size part parts side sides high higher line lines lots live love last long loud soon show slow snow stay step take talk tall tell test turn type want warm wave wide wild will wind word words work year glass grass great green grey group grow plain plan play point pose post press pretty print shame sharp sheet shift ship shop shore short shoulder shout sound south space spare speak spell spend spice stage stair stand state steal steel stick still stone store storm story stream street strong style such suit sweet table taste thing think thin thick third those though three through tight today touch tower town trade train tree trip true trust under until upon upper usual water week well went were west wheel white whole wish wood world write wrong young bass beach beat bend best blow board boat body bone book both bowl brand bread break bring broad brown build burn cable cake call calm came camp case cast chair change cheap check chest child choir chord class clean clear climb clock close cloud coat coast cold cook cool copy corn cost could count cover crash cream crown dance dark date dear deep door down draw dream dress drink drive drop drum drums dust each earth east edge else empty face fact fail fall fast feel feet fill find fine fire firm fish five flash floor flow food foot force form four free fresh full game gate gift girl gold good hall hand hard head hear heart heat help hill hold hole home hope hour huge idea inch iron join jump keep kick kind king knee know lake lamp land lead leaf lean leave lift list look lose main make many mark match mean meet mild mile milk mind miss mode moon move much name near neck need nice nose note once open over pack page paint pair pale paper park pass past path peak piano pick piece pink pipe pull pure push race rain raise reach read real rest ride ring rise road rock role roll roof room root rope rose rough'.split(
    ' ',
  ),
)
function near(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return false
  let before: number[] = [],
    row = Array.from({ length: b.length + 1 }, (_, n) => n)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      // Two letters the wrong way round is one slip, not two.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    before = row
    row = next
  }
  return row[b.length] <= most
}
/**
 * Correct small slips in words the helper knows. Only used after a request was
 * not understood as typed. Words in quotes are never touched.
 */
export function respell(input: string, known: Iterable<string>) {
  const list = [...new Set(known)].filter((k) => k.length > 3)
  const set = new Set(list)
  return input
    .split(/("[^"]*")/)
    .map((part) =>
      part.startsWith('"')
        ? part
        : part.replace(/[a-z]{4,}/gi, (word, at: number) => {
            const w = word.toLowerCase()
            // A capital inside a sentence is someone’s name or a title.
            if (at && word[0] !== w[0]) return word
            if (ordinary.has(w) || set.has(w) || set.has(w.replace(/e?s$/, ''))) return word
            const fits = list.filter((k) => k[0] === w[0] && near(w, k, w.length > 7 ? 2 : 1))
            const best = fits.find((k) => near(w, k, 1))
            return best ?? (fits.length === 1 ? fits[0] : word)
          }),
    )
    .join('')
}

const skip = new Set(
  'a an the this that these those it its my me i you to of on in at for from with and or then into out up is are be do does can could would please make add put open show use get give want need some all every how what where let lets help selected layer clip track card item image photo picture video song music project new'.split(
    ' ',
  ),
)
const stem = (w: string) => w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '')
// What people call a tool, and words from the name it has here.
const alike: [RegExp, string][] = [
  [/\bmemes?\b/, 'add meme text'],
  [/\b(?:swap|replace)\b.*\b(?:photo|picture|image|video|clip|footage)\b/, 'replace media'],
  [/\b(?:old|older|earlier|previous|yesterday\S*) version\b|\bbackup\b/, 'version history'],
  [
    /\b(?:remove|erase|get rid of|delete) (?:the|that|this|those|these) (?!background)\w+/,
    'select object remove repair',
  ],
  [
    /\b(?:remove|erase|cut out|delete|get rid of|without)\b.*\bbackground\b|\bbackground\b.*\b(?:gone|out|off)\b|\bcut ?out\b/,
    'remove background cut subject',
  ],
  [/\b(?:silences?|pauses?|dead air|quiet parts|gaps in)\b/, 'remove silence'],
  [/\b(?:subtitles?|captions?|transcri\w+|lyrics)\b/, 'lyrics captions'],
  [
    /\b(?:stems?|separate|isolate|split)\b.*\b(?:vocals?|drums?|parts?|song|instruments?|stems?)\b/,
    'split parts vocals',
  ],
  [/\b(?:what|which|find|detect|work out|figure out)\b.*\bchords?\b/, 'find chords recording'],
  [/\b(?:reduce|remove|clean)\b.*\b(?:noise|hiss|hum|clicks?|pops?)\b/, 'audio repair'],
  [/\b(?:liquify|bend|stretch part|slimmer|reshape)\b/, 'warp liquify'],
  [/\braw\b/, 'develop raw'],
  [/\b(?:rough cut|animatic|turn (?:this|the) (?:board|storyboard) into)\b/, 'rough cut'],
  [/\b(?:blur|hide|follow|track)\b.*\b(?:face|plate|person|object|logo)\b/, 'mask object'],
  [/\b(?:green ?screen|chroma)\b/, 'chroma key'],
  [/\b(?:slideshow|present)\b/, 'present board'],
  [/\bcolou?rs? from\b|\bpalette from\b/, 'extract palette'],
  [/\b(?:record)\b.*\b(?:screen|camera|webcam)\b/, 'record screen camera'],
  [/\b(?:plug-?ins?|vst|audio units?)\b/, 'plugins'],
  [/\b(?:post (?:it|this)|upload|tiktok|instagram|youtube|reels?|export|download as)\b/, 'export'],
]
type Tool = {
  name: string
  run: () => void
  disabled?: boolean
  group?: string
  hint?: string
}
/** Tools whose names fit a request, best first. For work that needs a hand or a choice. */
export function findTools<T extends Tool>(request: string, tools: T[], most = 3): T[] {
  const q = request.toLowerCase()
  const terms = (s: string) => (s.match(/[a-z]{2,}/g) || []).filter((w) => !skip.has(w)).map(stem)
  const asked = new Set(terms(q)),
    meant = new Set(alike.filter(([re]) => re.test(q)).flatMap(([, s]) => terms(s)))
  if (!asked.size && !meant.size) return []
  const seen = new Set<string>()
  return tools
    .map((tool) => {
      const title = [...new Set(terms(tool.name.toLowerCase()))]
      if (tool.disabled || !title.length || seen.has(tool.name)) return { tool, score: 0 }
      seen.add(tool.name)
      const hits = title.filter((w) => asked.has(w)).length,
        hints = title.filter((w) => meant.has(w)).length
      // Most of a tool's name has to be there. One shared word in a long name is chance.
      const share =
        title.length < 2 && !hits && meant.size > 1 ? 0 : Math.max(hits, hints) / Math.min(3, title.length)
      return {
        tool,
        score: share >= 0.6 ? share + 0.4 * hints + 0.1 * hits - title.length * 0.01 : 0,
      }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map((r) => r.tool)
}

export const undoing =
  /^(?:undo|revert|take (?:that|it) back|put (?:it|that) back|go back|never ?mind)(?: (?:that|it|this|the last (?:edit|change|one)|last (?:edit|change)))?$/
export const redoing = /^redo(?: (?:that|it|this|the last (?:edit|change)))?$/
export type Again = 'more' | 'less' | 'same'
/** Whether a request only makes sense together with the one before it. */
export function followUp(request: string): Again | undefined {
  const q = plainly(request)
    .toLowerCase()
    .replace(/[.!?]+$/, '')
  if (/^(?:do (?:it|that) again|again|once more|same again|one more time)$/.test(q)) return 'same'
  if (
    /^(?:a (?:bit|little|lot) |even |much |some |make it |go )*(?:more|further|stronger)(?: (?:of that|please|like that))?$/.test(
      q,
    )
  )
    return 'more'
  if (
    /^(?:a (?:bit|little|lot) |even |much |make it |that's |thats |it's )*(?:less|weaker|too much|too strong|not so (?:much|strong)|half (?:that|as much)|tone (?:it|that) down)(?: (?:of that|please))?$/.test(
      q,
    )
  )
    return 'less'
}
