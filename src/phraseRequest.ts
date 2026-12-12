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

const transfer = /^(?:(?:please|can you|could you)\s+)*(transpose|copy|duplicate|layer|transfer)\b/
const noteTarget = /\b(notes?|selection|selected phrase|these|those|them)\b/
// “Onto another [track], one octave down” names a destination. “On another
// beat” does not. Never fall through to transposing the source on ambiguity.
export function clipDestination(s: string) {
  if (!transfer.test(s)) return null
  const target = s.match(
    /\b(?:onto|to|on|into)\s+(?:a |the )?(track\s*#?\d+|new track|another(?: track)?|different track|bass|lead|piano|guitar|pad|pluck|drums)\b/,
  )
  if (target?.[1] === 'another') {
    const rest = s.slice(target.index! + target[0].length).trimStart()
    if (
      rest &&
      !/^(?:,|(?:up|down|transpose)\b|(?:by )?(?:an?|\d+) (?:octaves?|semitones?|half steps?|fifth|third)\b)/.test(
        rest,
      )
    )
      return 'Name a destination, e.g. “Copy this down an octave onto a new track”.'
  }
  return target
}

const copyVerb = /\b(layer|layers|layering|copy|copies|double|doubling|duplicate|clone)\b/
const octave = /\boctaves?\b/

// Inspect just the editing language, not names or an explicit clip transfer.
// Keep any further instruction, including conjunctions like "and double it"
// that aren't command boundaries in the general-purpose interpreter.
function editWords(raw: string, index: number, commands: string[]) {
  const text = normalize(raw).replace(/\boctave[ -]fuzz\b/g, 'fuzz')
  if (
    /^(?:(?:please|can you|could you) )*(?:add|set|create|put|insert|mark|place)\b.*\bmarker\b/.test(text)
  ) {
    return text
      .replace(/"[^"]*"|“[^”]*”/g, '')
      .split(/[,;:\n.!?]|\b(?:and|then)\b/)
      .slice(1)
      .join(' ')
  }
  const next = normalize(commands[index + 1] || '')
  const transpose = /^transpose\b/.test(next)
  if (!noteTarget.test(text) && !(transpose && noteTarget.test(next))) {
    const target = clipDestination(text)
    if (target && typeof target !== 'string') return text.replace(transfer, '')
    // A clip copy selects the copy for a separate, explicit transpose.
    // "Copy to bar 5 then transpose down an octave" is not a layer.
    if (!octave.test(text) && transpose)
      return text.replace(/^(?:(?:please|can you|could you)\s+)*(copy|duplicate|clone|double)\b/, '')
  }
  return text
}

// "Double these notes, then move them down an octave" expresses the copy and
// pitch in different commands. Detect both before either command can run.
export function octaveRequest(prompt: string): OctaveRequest | string | undefined {
  if (!/\boctaves?\b/i.test(prompt)) return
  const parts = splitCommands(prompt).map(editWords)
  if (!parts.some((part) => octave.test(part))) return
  if (parts.some((part) => noteTarget.test(part) && clipDestination(part))) return hint
  if (!parts.some((part) => copyVerb.test(part) || (/\badd\b/.test(part) && octave.test(part)))) return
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
  // A pitch move applies to a copy only when the copy comes first.
  // A leading timing move ("move these onto the beat") is different.
  const moves = [...s.matchAll(/\b(move|put|shift)\b/g)]
  if (moves.length > 1) return hint
  if (moves.length) {
    const start = moves[0].index
    const move = s.slice(start)
    const copiesFirst = copyVerb.test(s.slice(0, start))
    if (!(
      (copiesFirst &&
        /^(?:move|shift|put) (?:it|them|the copy) (?:up|down) (?:an |1 )?octave\b/.test(move)) ||
      /^(?:move|shift|put) (?:(?:this|these|those|them|it|the|my|selected|notes?|selection|phrase|midi) )*(?:on|onto|to) (?:(?:the|a) )?(?:nearest )?(?:beats?|grid|1\/\d+)\b/.test(
        move,
      )
    ))
      return hint
  }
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
