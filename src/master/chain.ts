import { makeFx, type Fx, type FxType } from '../fx'
import type { Project } from '../model'

// Mastering is a few ordinary effects at the end of the Master rack, so every
// setting can be seen, changed and undone there. Their names say what was
// chosen, and how the song was set before, so it can be changed or taken off.

export const styles = {
  balanced: { name: 'Balanced', about: 'Your mix, a little fuller and more even.' },
  warm: { name: 'Warm', about: 'Softer highs and rounder lows.' },
  bright: { name: 'Bright', about: 'More air and detail on top.' },
  punchy: { name: 'Punchy', about: 'Firm lows, and drums that cut through.' },
  wide: { name: 'Wide', about: 'Opens up toward the sides.' },
} as const
export type Style = keyof typeof styles
export const styleNames = Object.keys(styles) as Style[]

export const strengths = {
  light: { name: 'Light', tone: 0.5, squeeze: 1, most: 3 },
  normal: { name: 'Normal', tone: 1, squeeze: 2, most: 5 },
  strong: { name: 'Strong', tone: 1.6, squeeze: 3.5, most: 8 },
} as const
export type Strength = keyof typeof strengths
export const strengthNames = Object.keys(strengths) as Strength[]

export const targets = [-14, -11, -9] as const
export type Target = (typeof targets)[number]
export type Choice = { style: Style; strength: Strength; target: Target }
export const usual: Choice = { style: 'balanced', strength: 'normal', target: -14 }

/** Loudness the song is brought to before anything else, so that every song meets the same settings. */
export const working = -20
export const ceiling = -1

type Shape = {
  tilt: number
  low: number
  high: number
  air?: number
  width?: number
  ratio: number
  attack: number
  release: number
}
const shapes: Record<Style, Shape> = {
  balanced: { tilt: 0, low: 0.8, high: 0.8, ratio: 1.6, attack: 25, release: 200 },
  warm: { tilt: -0.9, low: 0.8, high: 0, ratio: 1.8, attack: 15, release: 260 },
  bright: { tilt: 0.5, low: 0, high: 0.8, air: 1.6, ratio: 1.6, attack: 20, release: 180 },
  punchy: { tilt: 0, low: 1.5, high: 1, ratio: 2.4, attack: 40, release: 110 },
  wide: { tilt: 0, low: 0.5, high: 0.6, air: 0.8, width: 22, ratio: 1.5, attack: 25, release: 220 },
}
const round = (v: number) => Math.round(v * 100) / 100

/** What a mix measures at, before mastering. */
export type Levels = {
  lufs: number
  /** How high all but the very loudest moments reach, in dB. */
  peaks: number
}

/** Everything ahead of the limiter. */
export function shaping({ style, strength }: Choice, mix: Levels): Fx[] {
  const s = shapes[style],
    { tone, squeeze } = strengths[strength]
  const level = Math.max(-24, Math.min(24, working - mix.lufs))
  // One effect adds 12 dB at most. A very quiet song needs the next one too.
  const first = Math.min(12, level)
  // Far enough down that the loudest moments are turned down by this much.
  const threshold = mix.peaks + level - squeeze / (1 - 1 / s.ratio)
  const list: [string, FxType, Record<string, number>][] = [
    ['tone', 'tilt', { tilt: round(s.tilt * tone), pivot: 850, level: round(first) }],
    ['shape', 'contour', { low: round(s.low * tone), high: round(s.high * tone), level: round(level - first) }],
  ]
  if (s.air) list.push(['air', 'airBand', { freq: 9000, gain: round(s.air * tone) }])
  list.push([
    'glue',
    'compressor',
    { threshold: round(threshold), ratio: s.ratio, attack: s.attack, release: s.release, makeup: 0 },
  ])
  if (s.width) list.push(['width', 'stereo', { width: round(100 + s.width * tone), haas: 0, balance: 0 }])
  return list.map(([part, type, params]) => ({ ...makeFx(type, params, 1), id: part }))
}
export const limiting = (input: number): Fx => ({
  ...makeFx('limiter', { input: round(input), ceiling, release: 120 }, 1),
  id: 'limit',
})

/** How much louder the shaped song may get before the limiter takes too much off its peaks. */
export const headroom = (strength: Strength, peaks: number) => ceiling + strengths[strength].most - peaks

const mark = 'mastering'
const form = new RegExp(
  '^' + mark + '-(' + styleNames.join('|') + ')-(' + strengthNames.join('|') + ')-(\\d+)-(studio|clean)-([\\d_]+)-[a-z]+$',
)
type Before = Pick<Project, 'masterMode' | 'master'>
export const isMastering = (id: string) => form.test(id)

/** What a song was mastered with, if it was. */
export function mastering(p: Pick<Project, 'fx'>): (Choice & { before: Before; off: boolean }) | undefined {
  const own = (p.fx || []).filter((f) => isMastering(f.id))
  if (!own.length) return
  const [, style, strength, target, mode, fader] = form.exec(own[0].id)!
  const near = targets.find((t) => t === -target) ?? usual.target
  return {
    style: style as Style,
    strength: strength as Strength,
    target: near,
    before: { masterMode: mode as 'studio' | 'clean', master: Math.min(1, +fader.replace('_', '.') || 0) },
    off: own.every((f) => f.bypass),
  }
}

/** What the song's mastering is called where it can be opened, if it has any. */
export function masterLabel(p: Pick<Project, 'fx'>) {
  const made = mastering(p)
  return made && (made.off ? 'Mastering is bypassed' : 'Mastered · ' + styles[made.style].name)
}

type Parts = Pick<Project, 'fx' | 'masterMode' | 'master'>
/** A song's own Master settings, without the mastering. */
export function unmastered(p: Parts): Parts {
  const made = mastering(p)
  if (!made) return { fx: p.fx, masterMode: p.masterMode, master: p.master }
  return { fx: p.fx!.filter((f) => !isMastering(f.id)), ...made.before }
}
/** When the last mastering effect is removed by hand, the Master goes back to how it was set before. */
export function restored<P extends Parts>(now: P, previous: Parts): P {
  if (now.fx === previous.fx || now.masterMode !== 'clean' || now.master !== 1) return now
  const made = mastering(previous)
  return made && previous.masterMode === 'clean' && previous.master === 1 && !mastering(now) ? { ...now, ...made.before } : now
}
/** The same song with this mastering in place of any it had. */
export function mastered(p: Parts, choice: Choice, chain: Fx[]): Parts {
  const own = unmastered(p)
  const fx = own.fx || []
  if (fx.length + chain.length > 16)
    throw Error('The Master rack is full. Remove ' + (fx.length + chain.length - 16) + ' of its effects to make room for mastering.')
  const fader = String(Math.round(own.master * 1e6) / 1e6).replace('.', '_')
  const name = [mark, choice.style, choice.strength, -choice.target, own.masterMode ?? 'studio', fader].join('-')
  return {
    fx: [...fx, ...chain.map((f) => ({ ...f, id: name + '-' + f.id }))],
    // Nothing may come after the limiter, or its ceiling no longer holds.
    masterMode: 'clean',
    master: 1,
  }
}
