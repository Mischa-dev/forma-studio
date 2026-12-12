import { normalize, splitCommands } from './assistantSyntax'
import type { Clip, Project } from './model'
import { meter } from './conductor'
import type { LayerOptions } from './octave'

export type OctaveRequest = { interval: -12 | 12; timing: 'played' | 'beat' | 'grid' | number }
export const selectNotes = 'Select notes in the piano roll on a melodic clip, then ask again.'
const hint = 'Try “Double the selected notes one octave below”. Ask for other edits separately.'
const allowed = new Set(
  [
    'can could would you please the my this these those them it a an another one 1 and then with of on to onto by over',
    'midi phrase selected selection note notes octave up down lower higher above below',
    'layer double copy duplicate add make create quantize quantise snap align move put shift nearest beat beats grid',
    '1/4 1/8 1/16 1/32',
  ]
    .join(' ')
    .split(' '),
)

// Clip transfers predate the note assistant. Use the same destination check
// here and in the interpreter so an explicit copy to a track still works.
export function clipDestination(s: string) {
  if (!/^(?:(?:please|can you|could you)\s+)*(transpose|copy|duplicate|layer|transfer)\b/.test(s)) return null
  return s.match(
    /\b(?:onto|to|on|into)\s+(?:a |the )?(track\s*#?\d+|new track|another(?: track|$)|different track|bass|lead|piano|guitar|pad|pluck|drums)\b/,
  )
}

const copyVerb = /\b(layer|layers|layering|copy|copies|double|doubling|duplicate|clone|add)\b/

function requestsLayer(text: string) {
  if (!/\boctaves?\b/.test(text) || !copyVerb.test(text)) return false
  // Preserve marker titles and explicit transfers of a whole clip. The
  // interpreter doesn't split every conjunction: "and double it..." must
  // not become part of a marker name or a transposition of the copied clip.
  const marker =
    /^(?:(?:please|can you|could you) )*(?:add|set|create|put|insert|mark|place)\b.*\bmarker\b/.test(text)
  if (!marker && !clipDestination(text)) return true
  if (!marker && /\b(notes?|selection|double|doubling|copies)\b/.test(text)) return true
  return text
    .split(/[,;:\n.!?]|\b(?:and|then)\b/)
    .slice(1)
    .some((part) => copyVerb.test(part))
}

// Examine each command for intent, then interpret the request as a whole.
// Never run one part if a second part needs a selection or a preview.
export function octaveRequest(prompt: string): OctaveRequest | string | undefined {
  if (!/\boctaves?\b/i.test(prompt) || !splitCommands(prompt).some((part) => requestsLayer(normalize(part))))
    return
  const s = normalize(prompt).replace(/[,\s]+/g, ' ')

  const up = /\b(up|above|higher)\b/.test(s)
  const down = /\b(down|below|lower)\b/.test(s)
  if (up === down || s.match(/\boctaves?\b/g)?.length !== 1 || !/\boctave\b/.test(s)) return hint
  if (
    !/^(?:(?:can|could|would) you )?(?:please )?(?:layer|double|copy|duplicate|add|make|create|quantize|quantise|snap|align|move|put|shift)\b/.test(
      s,
    )
  )
    return hint

  // Only offer a preview for a target we can bind to the current selection.
  const words = s.split(' ')
  if (!words.every((w) => allowed.has(w))) return hint
  const grids = words.filter((w) => w.startsWith('1/'))
  const beat = /\bbeats?\b/.test(s)
  if (grids.length > 1 || (beat && grids.length)) return hint
  if (grids.length) {
    if (!/\b(?:on|onto|to|at) (?:the )?1\/\d+|quanti[sz]e 1\/\d+/.test(s)) return hint
    return { interval: up ? 12 : -12, timing: 4 / Number(grids[0].slice(2)) }
  }
  if (beat) {
    // “By one beat” is a relative offset, not a request to quantize.
    if (
      !/\b(?:on|onto|to) (?:(?:the|a) )?(?:nearest )?beats?\b/.test(s) ||
      s.match(/\bbeats?\b/g)?.length !== 1
    )
      return hint
    return { interval: up ? 12 : -12, timing: 'beat' }
  }
  if (/\b(grid|quanti[sz]e|snap|align)\b/.test(s)) return { interval: up ? 12 : -12, timing: 'grid' }
  if (/\b(move|put|shift)\b/.test(s)) return hint
  return { interval: up ? 12 : -12, timing: 'played' }
}

export function layerOptions(
  request: OctaveRequest,
  project: Project,
  clip: Clip,
  grid: number,
): LayerOptions | string {
  const { interval, timing } = request
  let step = typeof timing === 'number' ? timing : grid
  if (timing === 'grid' && grid === 0.01)
    return 'Choose a piano roll grid first, or ask for a division like 1/16.'
  if (timing === 'beat') {
    const m = meter(project)
    const bar = m.at(clip.start)
    // The layer tool snaps relative to the clip. Only call that “the beat”
    // when the local grid really coincides with the conductor.
    const offset = (clip.start - bar.beat) / bar.tick
    if (
      Math.abs(offset - Math.round(offset)) > 1e-8 ||
      m.bars.some((x) => x.beat > clip.start && x.beat < clip.start + clip.duration)
    )
      return 'The song beats and clip grid differ here. Choose a clip grid such as 1/8 instead.'
    step = bar.tick
  }
  return { interval, step, velocity: 70, strength: timing === 'played' ? 0 : 1 }
}
