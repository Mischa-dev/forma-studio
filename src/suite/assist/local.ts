import { type Doc, type Grade, type Item, clamp, round } from '../model'
import { presets } from '../../video/animation/keys'
import { looks } from '../grade'
import { transitions } from '../model'
import { catalog as transitionCatalog } from '../../video/transitions'
import { effectChoices, rampChoices, titleStyles } from './protocol'
import type { EffectChoice, Operation, Target, Plan, Props } from './protocol'
import { plainly, respell, strength, wanted } from './words'

export const prompts = {
  photo: [
    'Give it a warm film look',
    'Add a title "Side A"',
    'Make it black and white',
    'Crop to a square',
    'Give the title an outline and a soft glow',
    'Make the title bigger',
  ],
  video: [
    'Add a slow zoom in',
    'Fade in and out over 1 second',
    'Split at the playhead',
    'Add a title "Afterglow"',
    'Add a slow moment to this clip',
    'Dissolve between all the clips',
    'Give this an old tape look',
  ],
  board: [
    'Build a 4 shot storyboard',
    'Brainstorm from this card',
    'Create a release checklist',
    'Add a sunset palette',
    'Add a note "Try alternate artwork"',
    'Arrange these in a grid',
    'Connect these cards',
  ],
} as const
const shades: Record<string, string> = {
  black: '#101115',
  white: '#ffffff',
  red: '#f65357',
  pink: '#ff93ba',
  orange: '#ff985f',
  blue: '#578bff',
  turquoise: '#44c8bb',
  cyan: '#73d9f6',
  purple: '#aa92fb',
  lavender: '#c5b7ff',
  violet: '#9464fa',
  green: '#72dda4',
  lime: '#bbed68',
  yellow: '#ffdc6a',
  gold: '#e8b64f',
  gray: '#7b8190',
  grey: '#7b8190',
  navy: '#172343',
  cream: '#fff1d6',
  teal: '#178c94',
  coral: '#ff826e',
}
const palettes = {
  sunset: ['#242234', '#704265', '#ba6068', '#fc9866', '#ffe19a'],
  ocean: ['#0b1931', '#0d476e', '#148bb0', '#59dfce', '#dcfff2'],
  pastel: ['#f7cacc', '#ffdfad', '#d5efae', '#ade8ed', '#c5b9ec'],
  hyperpop: ['#22134c', '#6a47ff', '#f369ff', '#27e3ff', '#d3ff4c'],
  earth: ['#252a22', '#808349', '#ad734e', '#daab80', '#fff0cb'],
  mono: ['#09090a', '#424449', '#82858c', '#c7cacf', '#f4f5f6'],
}
function shade(q: string) {
  const hex = q.match(/#[a-f0-9]{6}\b/)?.[0]
  return hex || shades[q.match(new RegExp('\\b(' + Object.keys(shades).join('|') + ')\\b'))?.[1] || '']
}
function seconds(v: string) {
  return v.split(':').reduce((s, p) => s * 60 + Number(p), 0)
}
function what(d: Doc, q: string, ids: string[]): Target {
  const number = q.match(/\b(?:layer|clip|card|item)\s*#?(\d+)\b/)
  if (number) return Number(number[1])
  if (/\b(?:all|every) (?:the )?(?:text|titles?|caption)/.test(q)) return 'text'
  if (/\b(?:all|every) (?:the )?(?:photos?|images?)/.test(q)) return 'images'
  if (/\b(?:all|every) (?:the )?(?:video|footage)/.test(q)) return 'footage'
  if (/\b(?:all|every) (?:the )?(?:audio|sound)/.test(q)) return 'audio'
  if (/\b(?:everything|all layers|all clips|all cards|all items)\b/.test(q)) return 'all'
  const exact = q.match(/(?:layer|clip|card|item) (?:named |called )?["“]([^"”]+)["”]/)?.[1]
  if (exact) {
    const index = d.items.findIndex((i) => i.name.toLowerCase() === exact.trim())
    if (index < 0) throw Error('I could not find that layer. Click the item you mean and ask again.')
    return index + 1
  }
  return named(d, q, ids)
}
const nouns: [RegExp, (i: Item) => boolean][] = [
  [/\b(?:the|my) (?:main )?(?:title|headline|heading|text|words|lettering)\b/, (i) => i.type === 'text'],
  [/^(?!.*\b(?:add|insert|create|write|new)\b).*\b(?:text|letters)\b/, (i) => i.type === 'text'],
  [/\b(?:the|my) (?:caption|subtitle)s?\b/, (i) => i.type === 'caption'],
  [/\b(?:the|my) (?:photo|picture|image)\b/, (i) => i.type === 'image'],
  [/\b(?:the|my) (?:video|footage)\b/, (i) => i.type === 'video'],
  [/\b(?:the|my) (?:music|song|soundtrack|audio|sound)\b/, (i) => i.type === 'audio'],
  [/\b(?:the|my) (?:shape|box|circle)\b/, (i) => i.type === 'shape'],
  [/\b(?:the|my) (?:checklist|to-?do list)\b/, (i) => i.type === 'tasks'],
  [/\b(?:the|my) note\b/, (i) => i.type === 'note'],
]
/** The layer someone names, when they don't say “this” or a number. */
function named(d: Doc, q: string, ids: string[]): Target {
  const said = q.replace(/"[^"]*"/g, '')
  const open = d.items.map((i, k) => ({ i, k })).filter(({ i }) => !i.hidden && !i.from)
  const byName = open
    .filter(({ i }) => {
      const name = i.name.toLowerCase().trim()
      return (
        name.length > 2 &&
        new RegExp('\\b(?:the|my) ' + name.replace(/[^a-z0-9 ]/g, '.') + '(?![a-z0-9])').test(said)
      )
    })
    .sort((a, b) => b.i.name.length - a.i.name.length)[0]
  if (byName) return byName.k + 1
  for (const [re, fits] of nouns) {
    if (!re.test(said)) continue
    const list = open.filter(({ i }) => fits(i))
    if (!list.length) continue
    // Something of that kind is already selected, so that is the one.
    if (list.some(({ i }) => ids.includes(i.id))) return undefined
    // The biggest one is what people mean by “the title” or “the photo”.
    const size = (i: Item) => (i.type === 'text' ? (i.size || 0) * i.scale : i.w * i.h * i.scale ** 2)
    return list.reduce((a, b) => (size(b.i) > size(a.i) ? b : a)).k + 1
  }
}
/** Whether these words are only a way to point at layers, with nothing else in them. */
function isLayer(d: Doc, words: string) {
  const said = words.replace(
    /^(?:(?:the|my|this|that|these|those|all|every|of|selected|current|main)\s+)+/,
    '',
  )
  return (
    /^(?:it|this|that|these|those|them|everything|selection)$/.test(said) ||
    /^(?:layer|clip|card|item)s?(?: #?\d+| (?:named |called )?["“][^"”]+["”])?$/.test(said) ||
    /^(?:title|headline|heading|text|words|lettering|letters|caption|subtitle|photo|picture|image|video|footage|music|song|soundtrack|audio|sound|shape|box|circle|checklist|to-?do list|note)s?(?: (?:layer|clip|card)s?)?$/.test(
      said,
    ) ||
    d.items.some((i) => [said, words].includes(i.name.toLowerCase().trim()))
  )
}
const colorsIn = (q: string) =>
  [...q.matchAll(new RegExp('#[a-f0-9]{6}\\b|\\b(?:' + Object.keys(shades).join('|') + ')\\b', 'g'))].map(
    ([c]) => shades[c] || c,
  )
const transitionWords = transitionCatalog
  .flatMap((g) => g.items.map(([id, name]) => [name.toLowerCase(), id] as const))
  .concat([
    ['cross dissolve', 'fade'],
    ['crossfade', 'fade'],
    ['cross fade', 'fade'],
    ['fade to black', 'dip-black'],
    ['fade to white', 'dip-white'],
    ['fade through black', 'dip-black'],
    ['whip pan', 'whip-left'],
    ['whip', 'whip-left'],
    ['push', 'push-left'],
    ['slide', 'slide-left'],
    ['swipe', 'slide-left'],
    ['wipe', 'wipe'],
    ['rgb split', 'color-split'],
  ])
  .sort((a, b) => b[0].length - a[0].length)
const videoEffects: [RegExp, EffectChoice][] = [
  [/\b(?:zoom|punch|pump)\w*\b.*\b(?:on|to|with) (?:the |every )?beats?\b|\bbeat zoom\b/, 'beat-zoom'],
  [/\bflash\w*\b.*\b(?:on|to|with) (?:the |every )?beats?\b|\bbeat flash\b/, 'beat-flash'],
  [/\bhand ?held\b/, 'handheld'],
  [/\b(?:camera )?shak(?:e|y|ing)\b/, 'shake'],
  [/\b(?:colou?r split|rgb split|chromatic)\b/, 'color-split'],
  [/\bglitch\w*\b/, 'glitch'],
  [/\b(?:vhs|(?:old |video )tape|camcorder)\b/, 'tape'],
  [/\b(?:old film|film (?:effect|grain|dust|scratches)|8 ?mm)\b/, 'film'],
  [/\bglow\w*\b/, 'glow'],
  [/\blight leaks?\b/, 'light-leak'],
  [/\bpixel(?:s|ate|ated|ation)?\b/, 'pixelate'],
  [/\bmirror (?:effect|look)\b|\bkaleidoscope\b/, 'mirror'],
]
const pictureEffects: [RegExp, EffectChoice][] = [
  [/\binner glow\b|\bglow\w* (?:from )?(?:the )?inside\b/, 'innerGlow'],
  [/\binner shadow\b|\b(?:carved|engraved|pressed in)\b/, 'innerShadow'],
  [/\b(?:outline|stroke|border)\b/, 'outline'],
  [/\b(?:glow\w*|neon)\b/, 'glow'],
  [/\b(?:bevel\w*|emboss\w*|3d|raised)\b/, 'bevel'],
  [/\bgradient\b/, 'gradient'],
]
/** Effects, transitions, speed ramps, titles and smart objects. */
function dress(d: Doc, input: string, q: string, target: Target, at: number, when: boolean): Operation[] {
  const take = /\b(?:remove|delete|clear|get rid of|take (?:off|away)|turn off|without|no more)\b/.test(q)
  const said = q.replace(/"[^"]*"/g, '')
  const colors = colorsIn(said)
  const quotes = [...input.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  const much = strength(said)
  const percent = said.match(/(\d+(?:\.\d+)?)\s*%/)
  const amount = percent
    ? clamp(+percent[1] / 100, 0, 1)
    : much === 0.5
      ? 0.3
      : /\bsoft\b/.test(said)
        ? 0.45
        : much === 2
          ? 0.9
          : undefined
  if (/\b(?:all|every|the) effects\b|\beffects off\b/.test(said) && take)
    return [{ op: 'effect', target, name: 'all', remove: true }]
  if (d.kind === 'video') {
    const length = said.match(/(\d+(?:\.\d+)?|half a|a)\s*-?\s*(?:s|secs?|seconds?)\b/)
    const seconds = length ? (length[1] === 'half a' ? 0.5 : length[1] === 'a' ? 1 : +length[1]) : undefined
    const join = transitionWords.find(([name]) =>
      (' ' + said.replace(/[^a-z ]/g, ' ') + ' ').includes(' ' + name + ' '),
    )
    const between =
      /\btransitions?\b|\b(?:between|on (?:every|each|all)(?: the)? cuts?)\b|\bcross ?(?:fade|dissolve)\b|\bdissolve\b/.test(
        said,
      )
    if (between && (take || join || /\btransitions?\b/.test(said))) {
      const style = take ? 'none' : (join?.[1] ?? 'fade')
      const all = /\b(?:all|every|each|everywhere)\b/.test(said) || undefined
      return [
        {
          op: 'transition',
          target: all ? undefined : target,
          style,
          all,
          ...(seconds && !take ? { seconds: clamp(seconds, 0.05, 10) } : {}),
        },
      ]
    }
    const title = titleStyles.find(
      (name) => said.includes(name.toLowerCase()) && name !== 'Label' && name !== 'Place',
    )
    if (
      (title &&
        /\b(?:add|make|create|insert|put|give|need|want)\b/.test(said) &&
        (/\b(?:title|text|words|credits|lower third|quote|chapter|headline)\b/.test(said) ||
          quotes.length)) ||
      /\b(?:end |closing )credits\b/.test(said) ||
      /\bname tag\b/.test(said)
    )
      return [
        {
          op: 'title',
          style: title ?? (said.includes('credits') ? 'Credits' : 'Lower third'),
          ...(quotes[0] ? { text: quotes[0] } : {}),
          ...(quotes[1] ? { subtitle: quotes[1].slice(0, 120) } : {}),
          ...(when ? { at } : {}),
        },
      ]
    const shape =
      /\bramp\b/.test(said) && take
        ? 'None'
        : /\bslow (?:moment|bit|part)\b|\bslow (?:mo|motion) (?:in|for) (?:the )?middle\b/.test(said)
          ? 'Slow moment'
          : /\bhero\b/.test(said) && /\b(?:speed|ramp|moment)\b/.test(said)
            ? 'Hero'
            : /\bjump in\b/.test(said)
              ? 'Jump in'
              : /\brush out\b/.test(said)
                ? 'Rush out'
                : /\b(?:gradual\w*|slowly|ramp\w*)\b.*\b(?:speeds? up|faster)\b|\bspeeds? up (?:gradual|slow|over)|\bstart slow\b/.test(
                      said,
                    )
                  ? 'Speed up'
                  : /\b(?:gradual\w*|ramp\w*)\b.*\b(?:slows? down|slower)\b|\bslows? (?:it )?down (?:gradual|over|at the end)/.test(
                        said,
                      )
                    ? 'Slow down'
                    : /\b(?:speed ramp|ramp the speed)\b/.test(said)
                      ? 'Slow moment'
                      : undefined
    if (shape) return [{ op: 'ramp', target, shape: shape as (typeof rampChoices)[number] }]
    const name = videoEffects.find(([re]) => re.test(said))?.[1]
    if (name)
      return [
        {
          op: 'effect',
          target,
          name,
          ...(take ? { remove: true } : amount ? { amount } : {}),
        },
      ]
    return []
  }
  if (d.kind !== 'photo') return []
  if (/\bsmart object\b/.test(said))
    return [
      {
        op: 'smart',
        target,
        release: /\b(?:release|unpack|undo|break|remove|open up)\b/.test(said) || undefined,
      },
    ]
  const found = pictureEffects.filter(([re]) => re.test(said)).map(([, name]) => name)
  const names = found.includes('innerGlow') ? found.filter((n) => n !== 'glow') : found
  // “Add a gradient” on its own is a new shape.
  const onLayer =
    target !== undefined ||
    take ||
    /\b(?:give|it|this|these|selected|text|letters)\b/.test(said) ||
    colors.length > 1
  if (!names.length || (names.length === 1 && names[0] === 'gradient' && !onLayer)) return []
  const size = said.match(/(\d+(?:\.\d+)?)\s*(?:px|pixels?)\b/)
  const ops = names.map((name, n): Operation => ({
    op: 'effect',
    ...(n ? {} : { target }),
    name,
    ...(take
      ? { remove: true }
      : {
          ...(name === 'gradient'
            ? colors.length > 1
              ? { colors: colors.slice(0, 8) }
              : colors[0]
                ? { color: colors[0] }
                : {}
            : colors[n] || colors[0]
              ? { color: colors[n] || colors[0] }
              : {}),
          ...(size
            ? { size: clamp(+size[1], 0, 1000) }
            : /\b(?:thick|big|wide)\b/.test(said) && name === 'outline'
              ? { size: 18 }
              : /\bthin\b/.test(said) && name === 'outline'
                ? { size: 3 }
                : {}),
          ...(amount !== undefined && !size ? { amount } : {}),
        }),
  }))
  // A shadow asked for in the same breath.
  if (/\b(?:drop )?shadow\b/.test(said) && !names.includes('innerShadow'))
    ops.push({
      op: 'set',
      props: take ? { shadow: 0 } : { shadow: 24, shadowColor: '#050609', shadowX: 0, shadowY: 6 },
    })
  return ops
}
// Feelings rather than settings. Each is a small, balanced change that stays adjustable.
const feelings: [RegExp, Grade][] = [
  [
    /\b(?:pops?|stand out|eye[- ]?catching|bold(?:er)? colou?rs?|lively|livelier|exciting)\b/,
    { contrast: 14, vibrance: 24, sharpen: 12 },
  ],
  [
    /\b(?:moody|dramatic|gritty|darker mood|brooding)\b/,
    { contrast: 24, brightness: -8, saturation: -14, vignette: 26 },
  ],
  [
    /\b(?:dreamy|hazy|ethereal|romantic|soft and light)\b/,
    { fade: 16, contrast: -10, highlights: 14, warmth: 8 },
  ],
  [/\b(?:cozy|cosy|autumn\w*|homely)\b/, { warmth: 24, contrast: 6, fade: 8 }],
  [
    /\b(?:summer\w*|golden hour|sunny|sunset (?:look|feel|light))\b/,
    { warmth: 28, exposure: 0.2, vibrance: 18 },
  ],
  [/\b(?:icy|winter\w*|frosty|clinical)\b/, { warmth: -26, contrast: 10, saturation: -10 }],
  [/\b(?:night|nighttime|midnight)\b/, { exposure: -0.7, warmth: -22, contrast: 14 }],
  [
    /\b(?:faded|washed[- ]out look|old photo|nostalgic)\b/,
    { fade: 28, saturation: -14, warmth: 12, grain: 12 },
  ],
  [/\b(?:dull|flat|boring|lifeless|bland)\b/, { contrast: 16, vibrance: 26, exposure: 0.1 }],
  [/\b(?:harsh|too contrasty)\b/, { contrast: -16, highlights: -20, shadows: 16 }],
  [
    /\b(?:clean|fresh|crisp and clean|professional)\b/,
    { exposure: 0.15, contrast: 10, sharpen: 16, vibrance: 8 },
  ],
]
const vocabulary = new Set(
  [
    ...Object.keys(shades),
    ...Object.keys(palettes),
    ...Object.keys(looks).join(' ').toLowerCase().split(' '),
    ...transitions.join(' ').split(/[ -]/),
    ...effectChoices.join(' ').toLowerCase().split(/[ -]/),
    ...rampChoices.join(' ').toLowerCase().split(' '),
    ...titleStyles.join(' ').toLowerCase().split(' '),
    ...'this that these those with from into onto over under between after before every everything make give create apply insert change remove delete duplicate repeat rotate mirror flip move nudge left right down bigger smaller larger brighter darker warmer cooler contrast saturation brightness exposure vibrance vignette sharpen blur grain sepia invert black white film look vintage retro cinematic title headline caption subtitle text note checklist tasks palette storyboard shot frame connect group ungroup align center distribute background canvas square portrait landscape vertical widescreen crop resize fade zoom spin pulse bounce drift slide split trim speed slow slower faster half double motion ramp gradual gradually moment marker called credits lower third transition transitions dissolve crossfade wipe effect effects outline stroke border glow shadow inner bevel emboss gradient smart object release opacity transparent opaque bold italic underline round corners shape circle rectangle triangle star arrow diamond hide show unhide mute unmute volume louder quieter silence clip clips layer layers card cards item photo picture image video footage music song selected second seconds beat beats camera shake handheld glitch tape pixelate slightly little soft gently dreamy moody dramatic cozy summer winter night faded nostalgic behind front back forward backward bring send grid columns arrange assign finish progress review'.split(
      ' ',
    ),
  ].filter(Boolean),
)
function one(d: Doc, ids: string[], at: number, input: string): Operation[] {
  const q = wanted(
    input
      .trim()
      .toLowerCase()
      .replace(/[.!?]$/, ''),
  )
  const much = strength(q)
  const value = q
    .match(/[-+]?\d*\.?\d+/g)
    ?.map(Number)
    .at(-1)
  const quoted = input.match(/["“]([^"”]+)["”]/)?.[1]
  const content = (
    quoted ||
    input.replace(
      /^.*?\b(?:called|saying|with the words|reads?|that says|named|to say|titled|says)\s+|^.*?(?:caption|note|title|heading|text)\s*[:\-]?\s*/i,
      '',
    )
  )
    .trim()
    .slice(0, 2600)
  const target = what(d, q, ids)
  const set = (props: Props): Operation => ({ op: 'set', target, props })
  const look = (values: Grade, relative = false): Operation => ({
    op: 'look',
    target,
    values,
    relative,
  })
  const when = q.match(/\bat\s+(\d+(?::\d+){0,2}(?:\.\d+)?)/)
  const start = when ? seconds(when[1]) : at
  const color = shade(q)
  if (/\b(undo|redo|publish|share|download|export|save)\b/.test(q) && !quoted) return []
  const repeat = q.match(/\b(?:repeat|duplicate)(?: this| it| selected)?\s+(\d+)\s*(?:times|copies|x)?\b/)
  if (repeat) {
    const columns = Number(q.match(/(\d+) columns?/)?.[1]) || undefined
    const delay = q.match(/(\d+(?:\.\d+)?)\s*(?:s|seconds?)\b/)
    const spacing = q.match(/(-?\d+)\s*px\b/)
    const step = spacing ? +spacing[1] : d.kind === 'board' ? 300 : d.kind === 'video' ? 0 : 50
    return [
      {
        op: 'repeat',
        target,
        copies: +repeat[1],
        columns,
        dx: q.includes('down') ? 0 : step,
        dy: columns || q.includes('down') ? step : 0,
        delay: delay ? +delay[1] : undefined,
      },
    ]
  }
  if (d.kind === 'video' && /\b(?:easing|curve)\b/.test(q)) {
    const style = presets.findLast((p) => q.includes(p.toLowerCase()))
    const channel = q.includes('opacity')
      ? 'opacity'
      : q.includes('volume')
        ? 'volume'
        : q.includes('rotation')
          ? 'rotation'
          : q.includes('position x')
            ? 'x'
            : q.includes('position y')
              ? 'y'
              : q.includes('scale') || q.includes('zoom')
                ? 'scale'
                : undefined
    if (style && channel) return [{ op: 'ease', channel, style, target }]
  }
  const dressed = dress(d, input, q, target, start, !!when)
  if (dressed.length) return dressed
  if (d.kind === 'board') {
    if (/^brainstorm\b/.test(q)) {
      const source = d.items.findIndex((i) => ids.includes(i.id) && !i.hidden && !i.from)
      if (source < 0) throw Error('Select a source card to brainstorm from first.')
      const card = d.items[source]
      const prompt =
        card.type === 'audio'
          ? 'Strip the rhythm back to a single pulse before the hook. Which sound should we bring back first?'
          : card.type === 'image'
            ? 'Use a tight crop as the opener. Pull back only when the full scene changes what we think we saw.'
            : card.type === 'video'
              ? 'Begin with the reaction, hold the sound, then cut to the cause. Try it again in reverse.'
              : 'Turn the central idea into a question. Show two opposing answers and keep the one that changes the ending.'
      return [{ op: 'idea', from: source + 1, name: 'Alternate take', text: prompt }]
    }
    const task = q.match(/\b(?:task|line)\s*#?(\d+)/)
    if (task || /\b(?:shot|frame)\b/.test(q)) {
      const owner = input.match(/\bassign\b.*?\bto\s+@?([\w-]+)/i)?.[1]
      const due = q.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
      const stage = /\b(?:complete|done|finish)\b/.test(q)
        ? 'Done'
        : q.includes('in progress')
          ? 'In progress'
          : q.includes('for review')
            ? 'Review'
            : undefined
      if (owner || due || stage)
        return [
          {
            op: 'schedule',
            target,
            line: task ? Number(task[1]) : undefined,
            ...(owner && { owner }),
            ...(due && { due }),
            ...(stage && { stage }),
          },
        ]
    }
    if (
      /\b(?:storyboard|shot list|shots?|frames?)\b/.test(q) &&
      /\b(?:build|add|make|plan|create|storyboard|generate)\b/.test(q)
    ) {
      const list = input.includes(':')
        ? input
            .slice(input.indexOf(':') + 1)
            .split(/,|\||\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : []
      const samples = [
        'Wide shot · Set the scene',
        'Close-up · First detail',
        'Movement · Follow the beat',
        'Title · Reveal the name',
        'Change perspective',
        'Performance · The hook',
        'Cutaway · One color',
        'Final frame · Fade to black',
      ]
      const n = clamp(Math.round(value || 4), 1, 18)
      const shots =
        list.length > 1 ? list.slice(0, 18) : Array.from({ length: n }, (_, k) => samples[k] || 'Next shot')
      return [{ op: 'story', shots }]
    }
    if (/\b(?:checklist|tasks?|to-?do list)\b/.test(q) && !/\bhide|delete|duplicate\b/.test(q)) {
      const title = q.includes('video')
        ? 'Video checklist'
        : input.includes(':')
          ? 'Checklist'
          : 'Release checklist'
      const text = input.includes(':')
        ? input
            .slice(input.indexOf(':') + 1)
            .trim()
            .replace(/\s*[,|]\s*/g, '\n')
        : q.includes('video')
          ? 'Pick selects\nLock the edit\nMix dialog and score\nGrade the shots\nReview captions\nCheck the export'
          : 'Finish the arrangement\nCheck the mix on headphones\nExport master and stems\nChoose cover art\nCut a short visualizer\nReview together'
      return [{ op: 'add', type: 'tasks', props: { name: title, text } }]
    }
    if (/\b(?:palette|swatches?|colou?r scheme)\b/.test(q)) {
      const key = (Object.keys(palettes).find((key) => q.includes(key)) as keyof typeof palettes) || 'sunset'
      const colors = q.match(/#[a-f0-9]{6}\b/g)
      return [
        {
          op: 'add',
          type: 'palette',
          props: {
            colors: colors?.length ? colors : palettes[key],
            name: colors?.length ? 'Custom palette' : key + ' palette',
          },
        },
      ]
    }
    if (/\b(?:connect|link these|draw an arrow)\b/.test(q)) {
      const both = d.items.map((i, j) => (ids.includes(i.id) ? j + 1 : 0)).filter(Boolean)
      if (both.length !== 2) throw Error('Select two cards to connect them.')
      return [{ op: 'connect', from: both[0], to: both[1], color }]
    }
  }
  // “The title” is already there. “A title” is a new one.
  const existing =
    target !== undefined ||
    /\b(?:the|my|this) (?:\w+ )?(?:title|headline|heading|text|caption|note|subtitle)\b/.test(q)
  const reads = quoted || input.match(/\b(?:says?|reads?)\s+(?!in\b)(.+?)[.!]?$/i)?.[1]
  if (existing && reads && /\b(?:says?|reads?|to|change|replace|rewrite|make|set)\b/.test(q))
    return [set({ text: reads.trim().slice(0, 2600) })]
  if (
    /\b(?:add|insert|make|write|create|place|put|give)\b/.test(q) &&
    /\b(?:title|headline|heading|text|caption|note|subtitle)\b/.test(q) &&
    !/\b(?:larger|bigger|smaller|bold|opacity)\b/.test(q) &&
    !existing
  ) {
    // Captions for what is being said come from the captions tool.
    if (d.kind === 'video' && !quoted && /\b(?:captions|subtitles)\b/.test(q)) return []
    const type = q.includes('note') ? 'note' : /caption|subtitle/.test(q) ? 'caption' : 'text'
    const props: Props = { text: content || 'Untitled' }
    if (color && !quoted?.toLowerCase().includes(q.split(' ').at(-1)!)) props.color = color
    if (q.includes('bold')) props.weight = 800
    if (d.kind === 'video') {
      const duration = q.match(/for (\d+(?:\.\d+)?) ?s/)
      if (duration) props.duration = +duration[1]
      if (when) props.start = start
    }
    return [{ op: 'add', type, props }]
  }
  if (/\b(?:change|replace|edit|rewrite|set)\b.*\b(?:text|title|say|read|caption)\b/.test(q) && quoted)
    return [set({ text: quoted })]
  if (
    /\b(?:add|insert|draw|create)\b.*\b(?:circle|ellipse|rectangle|square|triangle|star|arrow|diamond|gradient|box)\b/.test(
      q,
    )
  ) {
    const match = q.match(
      /\b(circle|ellipse|rectangle|square|triangle|star|arrow|diamond|gradient|box)\b/,
    )![0]
    const shape =
      match === 'circle'
        ? 'ellipse'
        : ['rectangle', 'square'].includes(match)
          ? 'box'
          : (match as Item['shape'])
    const r = 0.32 * Math.min(d.width, d.height)
    return [
      {
        op: 'add',
        type: 'shape',
        props: {
          shape,
          ...(color ? { color } : {}),
          ...(match === 'circle' || match === 'square' ? { w: r, h: r } : {}),
        },
      },
    ]
  }
  if (/\b(background|canvas)\b/.test(q) && (color || q.includes('transparent')))
    return [
      {
        op: 'background',
        color: q.includes('transparent') ? 'transparent' : color!,
      },
    ]
  if (/\b(?:format|crop|resize|canvas|square|portrait|vertical|widescreen|16:9|9:16)\b/.test(q)) {
    const dims = q.match(/(\d+)\s*[x×]\s*(\d+)/)
    const fit = q.includes('crop') || q.includes('fill') ? ('cover' as const) : ('contain' as const)
    const small = Math.min(d.width, d.height)
    const portrait = /portrait|vertical|9:16/.test(q),
      landscape = /wide|16:9|landscape/.test(q)
    const [width, height] = dims
      ? [Number(dims[1]), Number(dims[2])]
      : portrait
        ? [1080, 1920]
        : landscape
          ? [1920, 1080]
          : q.includes('square')
            ? [small, small]
            : [0, 0]
    if (width && height) return [{ op: 'resize', width, height, fit }]
  }
  if (d.kind === 'video') {
    if (/\bmarker|cue point\b/.test(q)) {
      const name = (
        quoted ||
        input.match(/(?:named|called)\s+(.+?)(?:\s+at\s+[\d.:]+.*)?$/i)?.[1] ||
        'Marker'
      ).slice(0, 100)
      return [{ op: 'marker', name, at: start, color }]
    }
    if (/\b(?:bpm|tempo)\b/.test(q) && value != null) return [{ op: 'sequence', bpm: value }]
    if (/\bfps\b/.test(q) && value != null) return [{ op: 'sequence', fps: value }]
    const titleMotion = q.match(
      /\b(spectrum|particles|orbit|timecode|bars|waveform|countdown|ribbon|visualizer)\b/,
    )?.[1]
    if (titleMotion && /\b(add|make|create|insert)\b/.test(q))
      return [
        {
          op: 'add',
          type: 'motion',
          props: {
            motion:
              titleMotion === 'visualizer'
                ? 'spectrum'
                : titleMotion === 'waveform'
                  ? 'wave'
                  : (titleMotion as Item['motion']),
            ...(color ? { color } : {}),
          },
        },
      ]
    if (/\bsplit\b|\bcut (?:at|this|the clip)/.test(q)) return [{ op: 'split', target, at: start }]
    if (/\btrim\b/.test(q)) {
      const range = q.match(/(?:from\s+)?([\d.:]+)\s*(?:s|seconds?)?\s*(?:to|-|until)\s*([\d.:]+)/)
      if (range)
        return [
          {
            op: 'trim',
            target,
            from: seconds(range[1]),
            to: seconds(range[2]),
          },
        ]
      return [
        {
          op: 'trim',
          target,
          ...(/\bstart|left|before\b/.test(q)
            ? { from: when ? start : (value ?? at) }
            : { to: when ? start : (value ?? at) }),
        },
      ]
    }
    if (/\b(?:speed|slower|slow motion|faster|double speed)\b/.test(q))
      return [
        {
          op: 'speed',
          target,
          value:
            /slow|half/.test(q) && !value?.toString()
              ? 0.5
              : value != null
                ? value / (q.includes('%') ? 100 : 1)
                : 2,
        },
      ]
    if (/\bfade\b/.test(q)) {
      const t = value ?? 0.65,
        fadeIn = !q.includes('out') || q.includes('in '),
        fadeOut = !q.includes('in ') || q.includes('out')
      return [
        set({
          ...(fadeIn ? { fadeIn: t, transitionIn: 'fade', audioIn: t } : {}),
          ...(fadeOut ? { fadeOut: t, transitionOut: 'fade', audioOut: t } : {}),
        }),
      ]
    }
    const motion = q.match(/\b(zoom in|zoom out|pan right|pan left|spin|pulse|slide up|drift|bounce)\b/)?.[1]
    if (motion)
      return [
        {
          op: 'animate',
          target,
          style: motion as Extract<Operation, { op: 'animate' }>['style'],
          amount: value ? value / (q.includes('%') ? 100 : 1) : q.includes('slow') ? 0.12 : undefined,
        },
      ]
    if (/\b(?:mute|silence|unmute)\b/.test(q)) return [set({ muted: !q.includes('unmute') })]
    if (/\b(?:louder|quieter|volume|gain)\b/.test(q)) {
      const gain = q.includes('db')
        ? 10 ** ((value || 0) / 20)
        : value != null
          ? value / (q.includes('%') || value > 4 ? 100 : 1)
          : q.includes('louder')
            ? 1.25
            : 0.55
      return [set({ volume: round(clamp(gain, 0, 4), 3) })]
    }
  }
  if (/\b(?:arrange|grid|columns?|tidy)\b/.test(q) && !/\bbring|send\b/.test(q))
    return [{ op: 'grid', target, columns: value ? Math.round(value) : undefined }]
  if (/\bduplicate|\bmake a copy|copy this\b/.test(q)) return [{ op: 'duplicate', target }]
  const gone = q
    .match(/^(?:delete|remove|get rid of) (.+)$/)?.[1]
    .replace(/\s+(?:and )?(?:ripple.*|close the gap)$/, '')
  // “Remove the lamp post from the photo” is about something in the photo, so
  // the whole request has to be the name of a layer.
  if (gone && isLayer(d, gone)) return [{ op: 'remove', target, ripple: /ripple|close the gap/.test(q) }]
  if (/\b(?:ungroup|group (?:this|these|the|my|selection|them))\b/.test(q))
    return [{ op: 'group', target, release: q.includes('ungroup') }]
  if (/\b(?:hide|show|unhide)\b/.test(q)) return [set({ hidden: /\bhide\b/.test(q) })]
  if (/\b(?:behind|bring|send|forward|backward)\b/.test(q) && !/\bshadow\b/.test(q)) {
    const how = q.includes('front')
      ? 'front'
      : q.includes('backward')
        ? 'down'
        : q.includes('forward')
          ? 'up'
          : 'back'
    return [{ op: 'order', target, how }]
  }
  const spot = q.match(
    /\b(?:put|move|place|bring|stick|set|pin)\b.*\b(?:(?:at|to|in|into|on) the (?:very )?(top|bottom|middle|cent(?:er|re))|(?:in|into|to|at|on) the (?:(top|bottom)[ -])?(left|right)(?:[ -]hand)? (?:side|edge|corner))(?: (left|right))?\b/,
  )
  if (spot && d.kind !== 'board') {
    const [, first, up, side, beside] = spot
    const ways = [
      first?.startsWith('cent') || first === 'middle' ? 'both' : first,
      up,
      side ?? beside,
    ].filter(Boolean) as Extract<Operation, { op: 'align' }>['how'][]
    return ways.map((how, n) => ({ op: 'align', ...(n ? {} : { target }), how }))
  }
  if (/\b(?:distribute|space evenly)\b/.test(q))
    return [
      {
        op: 'align',
        target,
        how: /vertically|top/.test(q) ? 'spaceY' : 'spaceX',
      },
    ]
  if (/\b(?:cent[er]+|align)\b/.test(q)) {
    const how = (q.match(/\b(left|right|top|bottom)\b/)?.[1] ||
      (/vertic/.test(q) ? 'middle' : /horiz/.test(q) ? 'center' : 'both')) as Extract<
      Operation,
      { op: 'align' }
    >['how']
    return [{ op: 'align', target, how }]
  }
  if (/\bflip|mirror\b/.test(q)) return [set(q.includes('vertical') ? { flipY: true } : { flipX: true })]
  if (/\brotate|turn .*degrees\b/.test(q))
    return [
      {
        op: 'move',
        target,
        rotate: (value ?? (much === 0.5 ? 5 : 90)) * (/left|counter|anti/.test(q) ? -1 : 1),
      },
    ]
  if (/\b(?:move|nudge|shift)\b/.test(q)) {
    const by = value || 20
    return [
      {
        op: 'move',
        target,
        x: q.includes('left') ? -by : q.includes('right') ? by : 0,
        y: q.includes('up') ? -by : q.includes('down') ? by : 0,
      },
    ]
  }
  if (/\b(?:bigger|larger|smaller|scale|shrink|enlarge)\b/.test(q)) {
    const ratio = value === undefined ? 0.2 * much : value / 100
    const scale = /smaller|shrink/.test(q) ? 1 - ratio : q.includes('scale') && value ? ratio : 1 + ratio
    return [{ op: 'move', target, scale }]
  }
  if (/opacity|opaque|transparent/.test(q)) {
    const ratio = value === undefined ? 0.5 : value / (q.includes('%') || value > 1 ? 100 : 1)
    return [set({ opacity: q.includes('transparent') ? 1 - ratio : ratio })]
  }
  if (/\b(?:bold|italic|underlin\w+)\b/.test(q))
    return [
      set({
        ...(q.includes('bold') ? { weight: 820 } : {}),
        ...(q.includes('italic') ? { italic: true } : {}),
        ...(q.includes('underlin') ? { underline: true } : {}),
      }),
    ]
  if (/\bshadow\b/.test(q) && /\b(?:remove|no|without|delete|off)\b/.test(q)) return [set({ shadow: 0 })]
  if (/\b(?:outline|stroke|border)\b/.test(q))
    return [
      set(
        /\b(?:remove|no|without|delete|off)\b/.test(q)
          ? { outline: 0 }
          : { outline: value ?? 6, strokeColor: color || '#ffffff' },
      ),
    ]
  if (/\bshadow\b/.test(q))
    return [
      set({
        shadow: value ?? 24,
        shadowColor: '#050609',
        shadowX: 0,
        shadowY: 6,
      }),
    ]
  if (/round.*corners/.test(q)) return [set({ radius: value ?? 30 })]
  if (/\b(?:black and white|black & white|b&w|mono(?:chrome)?|greyscale|grayscale)\b/.test(q))
    return [look({ mono: 100 })]
  if (
    /\b(?:soft|warm|vintage|analog|old|retro)\b.*\b(?:film|analog|vintage|retro)\b/.test(q) ||
    q.includes('cinematic')
  )
    return [{ op: 'look', target, preset: 'Super 8' }]
  if (/clean grade|reset (?:the )?(?:look|grade|color)/.test(q))
    return [{ op: 'look', target, preset: 'Original' }]
  const preset = Object.keys(looks).find((k) => q.includes(k.toLowerCase()))
  if (preset) return [{ op: 'look', target, preset }]
  const tweaks: Grade = {}
  const n = q.includes('less') || q.includes('decrease') || q.includes('reduce') ? -1 : 1
  if (/\bfade\b/.test(q)) tweaks.fade = n * (value ?? 26 * much)
  if (/warm|orangey/.test(q)) tweaks.warmth = n * (value ?? 18 * much)
  if (/cooler|colder|cool down/.test(q)) tweaks.warmth = -(value ?? 18 * much)
  if (/grain|texture/.test(q)) tweaks.grain = n * (value ?? 14 * much)
  if (/brighter|brightness|lighten/.test(q)) tweaks.brightness = n * (value ?? 12 * much)
  if (/darker|darken/.test(q)) tweaks.brightness = -(value ?? 12 * much)
  if (/exposure/.test(q)) tweaks.exposure = n * (value ?? 0.33 * much)
  if (/contrast|punchier|punchy/.test(q)) tweaks.contrast = n * (value ?? 16 * much)
  if (/saturat/.test(q)) tweaks.saturation = n * (value ?? 20 * much) * (q.includes('desaturat') ? -1 : 1)
  if (/vivid|vibran|pop of colou?r/.test(q)) tweaks.vibrance = n * (value ?? 25 * much)
  if (/sharpen|crisp/.test(q)) tweaks.sharpen = n * (value ?? 28 * much)
  if (/vignette/.test(q)) tweaks.vignette = n * (value ?? 27 * much)
  if (/blur|soften/.test(q)) tweaks.blur = n * (value ?? 6 * much)
  if (/invert|negative/.test(q)) tweaks.invert = 100
  if (/pixelat/.test(q)) tweaks.pixelate = value ?? 12
  if (/sepia/.test(q)) tweaks.sepia = value ?? 75
  if (/glitch|chromatic/.test(q)) tweaks.split = value ?? 8
  if (Object.keys(tweaks).length) return [look(tweaks, !/\b(?:set|to)\b/.test(q))]
  if (color) return [set({ color })]
  const feeling = feelings.find(([re]) => re.test(q))
  if (feeling && d.kind !== 'board')
    return [
      look(Object.fromEntries(Object.entries(feeling[1]).map(([k, v]) => [k, (v as number) * much])), true),
    ]
  return []
}
const abilities = {
  photo:
    'I can change colors and light, add and restyle text and shapes, add outlines, glows, shadows and gradients, move and line things up, and crop. Say it your way, such as “the title is too small” or “make it look like summer”. For cutting out a background or retouching, I’ll take you to the right tool.',
  video:
    'I can cut and trim clips, change speed, add transitions, titles, zooms and effects, and change colors and volume. Say it your way, such as “dissolve between all the clips” or “the music is too loud”. For captions, silences and masks, I’ll take you to the right tool.',
  board:
    'I can add notes, checklists, palettes and storyboards, connect and arrange cards, and assign tasks. Say it your way, such as “make a checklist: film, edit, post”. For rough cuts and presenting, I’ll take you to the right tool.',
}
export function localPlan(d: Doc, selection: string[], at: number, prompt: string): Plan {
  const input = plainly(prompt)
  if (/^(?:help|what can (?:you|i|this|it)\b.*|what (?:do|should) i (?:say|type|ask)\b.*)\??$/i.test(input))
    return { answer: abilities[d.kind], actions: [] }
  if (/^(?:how|what|where|why|help|teach)\b/i.test(input)) {
    const guide = {
      photo:
        'Choose an image or an adjustment layer in Layers. Open Color for curves, light, and detail. Use a mask to limit a change to part of the picture. Export a PNG for a finished cover or a project to keep editing.',
      video:
        'Click a clip to select it. Use S to split at the playhead and Q or W to trim to it. The diamond adds a keyframe. Move to another frame and change position, scale or opacity to build motion.',
      board:
        'Add notes and references, then group related ideas inside numbered frames. Open Frames to set the order. Send a storyboard to Video for an editable sequence.',
    }
    return { answer: guide[d.kind], actions: [] }
  }
  const parts = input
    .split(
      /\s+(?:and then|then)\s+|;\s*|(?:,\s*|\s+and\s+)(?=(?:add|make|give|create|apply|set|rotate|fade|move|split|cut|crop|center|align|duplicate|flip|turn|animate|trim|hide|change)\b)/i,
    )
    .filter(Boolean)
  const actions: Operation[] = []
  for (const part of parts) {
    let step = one(d, selection, at, part)
    // A stray color word can hide a slip, as in “make it blck and white”.
    const only = step.length === 1 && step[0].op === 'set' && Object.keys(step[0].props).join() === 'color'
    // “Make the titel bigger” names something, but not anything that is there.
    const lost =
      !selection.length &&
      step.some((a) => 'target' in a && a.target === undefined && a.op !== 'look' && a.op !== 'transition')
    if (!step.length || only || lost) {
      const fixed = respell(part, vocabulary)
      const better = fixed === part ? [] : one(d, selection, at, fixed)
      if (better.length) step = better
    }
    if (!step.length)
      return {
        actions: [],
        answer:
          'I couldn’t match “' +
          part.slice(0, 96) +
          '” to an edit. Try naming one thing to change, like “' +
          prompts[d.kind][0] +
          '”.',
      }
    actions.push(...step)
  }
  return { answer: '', actions }
}
