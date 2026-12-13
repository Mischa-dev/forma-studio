import { type Doc, type Grade, type Item, clamp, round } from '../model'
import { presets } from '../../video/animation/keys'
import { looks } from '../grade'
import type { Operation, Target, Plan, Props } from './protocol'

export const prompts = {
  photo: [
    'Give it a warm film look',
    'Add a title "Side A"',
    'Make it black and white',
    'Crop to a square',
    'Add some grain',
    'Make this 70% opaque',
  ],
  video: [
    'Add a slow zoom in',
    'Fade in and out over 1 second',
    'Split at the playhead',
    'Add a title "Afterglow"',
    'Make this half speed',
    'Add a marker called Drop',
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
function what(d: Doc, q: string): Target {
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
  return undefined
}
function one(d: Doc, ids: string[], at: number, input: string): Operation[] {
  const q = input
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, '')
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
  const target = what(d, q)
  const set = (props: Props): Operation => ({ op: 'set', target, props })
  const look = (values: Grade, relative = false): Operation => ({ op: 'look', target, values, relative })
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
      const title = q.includes('video') ? 'Video checklist' : 'Release checklist'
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
  if (
    /\b(?:add|insert|make|write|create|place|put|give)\b/.test(q) &&
    /\b(?:title|headline|heading|text|caption|note|subtitle)\b/.test(q) &&
    !/\b(?:larger|bigger|smaller|bold|opacity)\b/.test(q)
  ) {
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
    return [{ op: 'background', color: q.includes('transparent') ? 'transparent' : color! }]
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
      if (range) return [{ op: 'trim', target, from: seconds(range[1]), to: seconds(range[2]) }]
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
  if (
    /^(?:please )?(?:delete|remove) (?:the |this |these |selected |all |it|layer|clip|card)/.test(q) &&
    !q.includes('background')
  )
    return [{ op: 'remove', target, ripple: q.includes('ripple') }]
  if (/\b(?:ungroup|group (?:this|these|the|my|selection|them))\b/.test(q))
    return [{ op: 'group', target, release: q.includes('ungroup') }]
  if (/\b(?:hide|show|unhide)\b/.test(q)) return [set({ hidden: /\bhide\b/.test(q) })]
  if (/\b(?:behind|bring|send|forward|backward)\b/.test(q)) {
    const how = q.includes('front')
      ? 'front'
      : q.includes('backward')
        ? 'down'
        : q.includes('forward')
          ? 'up'
          : 'back'
    return [{ op: 'order', target, how }]
  }
  if (/\b(?:distribute|space evenly)\b/.test(q))
    return [{ op: 'align', target, how: /vertically|top/.test(q) ? 'spaceY' : 'spaceX' }]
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
    return [{ op: 'move', target, rotate: (value ?? 90) * (/left|counter|anti/.test(q) ? -1 : 1) }]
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
    const ratio = value === undefined ? 0.2 : value / 100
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
  if (/\bshadow\b/.test(q))
    return [set({ shadow: value ?? 24, shadowColor: '#050609', shadowX: 0, shadowY: 6 })]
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
  if (/warm|orangey/.test(q)) tweaks.warmth = n * (value ?? 18)
  if (/cooler|colder|cool down/.test(q)) tweaks.warmth = -(value ?? 18)
  if (/grain|texture/.test(q)) tweaks.grain = n * (value ?? 14)
  if (/brighter|brightness|lighten/.test(q)) tweaks.brightness = n * (value ?? 12)
  if (/darker|darken/.test(q)) tweaks.brightness = -(value ?? 12)
  if (/exposure/.test(q)) tweaks.exposure = n * (value ?? 0.33)
  if (/contrast|punchier|punchy/.test(q)) tweaks.contrast = n * (value ?? 16)
  if (/saturat/.test(q)) tweaks.saturation = n * (value ?? 20) * (q.includes('desaturat') ? -1 : 1)
  if (/vivid|vibran|pop of colou?r/.test(q)) tweaks.vibrance = n * (value ?? 25)
  if (/sharpen|crisp/.test(q)) tweaks.sharpen = n * (value ?? 28)
  if (/vignette/.test(q)) tweaks.vignette = n * (value ?? 27)
  if (/blur|soften/.test(q)) tweaks.blur = n * (value ?? 6)
  if (/invert|negative/.test(q)) tweaks.invert = 100
  if (/pixelat/.test(q)) tweaks.pixelate = value ?? 12
  if (/sepia/.test(q)) tweaks.sepia = value ?? 75
  if (/glitch|chromatic/.test(q)) tweaks.split = value ?? 8
  if (Object.keys(tweaks).length) return [look(tweaks, !/\b(?:set|to)\b/.test(q))]
  if (color) return [set({ color })]
  return []
}
export function localPlan(d: Doc, selection: string[], at: number, prompt: string): Plan {
  const input = prompt
    .replace(/^please\s+|^(?:could|can|would) you (?:please )?/i, '')
    .replace(/[“”]/g, '"')
    .trim()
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
    const step = one(d, selection, at, part)
    if (!step.length)
      return {
        actions: [],
        answer:
          'I couldn’t match “' +
          part.slice(0, 96) +
          '” to a local edit. Try “' +
          prompts[d.kind][0] +
          '” or choose a configured model for more open-ended requests.',
      }
    actions.push(...step)
  }
  return { answer: '', actions }
}
