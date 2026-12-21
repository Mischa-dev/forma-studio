import { type Doc, type Item, type transitions, clamp } from '../suite/model'
import type { Ctx } from '../suite/render'
import { ease, local } from './timeline'

export type Transition = (typeof transitions)[number]
/**
 * How a transition uses a cut.
 * over: the second clip comes in on top of the first, so they overlap.
 * both: they overlap and both move.
 * cut: each clip does its own half and the cut is hidden, so nothing overlaps.
 */
export type Kind = 'over' | 'both' | 'cut'
export const catalog: { group: string; items: [Exclude<Transition, 'none'>, string, Kind][] }[] = [
  {
    group: 'Fades',
    items: [
      ['fade', 'Dissolve', 'over'],
      ['blur', 'Blur dissolve', 'over'],
      ['sprinkle', 'Sprinkle', 'over'],
      ['dip-black', 'Dip to black', 'cut'],
      ['dip-white', 'Dip to white', 'cut'],
      ['flash', 'Flash', 'cut'],
      ['light-leak', 'Light leak', 'cut'],
    ],
  },
  {
    group: 'Fast moves',
    items: [
      ['whip-left', 'Whip left', 'cut'],
      ['whip-right', 'Whip right', 'cut'],
      ['whip-up', 'Whip up', 'cut'],
      ['whip-down', 'Whip down', 'cut'],
      ['zoom-in', 'Zoom through', 'cut'],
      ['zoom-out', 'Zoom out', 'cut'],
      ['spin', 'Spin', 'cut'],
      ['stretch', 'Stretch', 'cut'],
    ],
  },
  {
    group: 'Slides',
    items: [
      ['push-left', 'Push left', 'both'],
      ['push-right', 'Push right', 'both'],
      ['push-up', 'Push up', 'both'],
      ['push-down', 'Push down', 'both'],
      ['slide-left', 'Slide left', 'over'],
      ['slide', 'Slide right', 'over'],
      ['slide-up', 'Slide up', 'over'],
      ['slide-down', 'Slide down', 'over'],
      ['rise', 'Rise', 'over'],
      ['drop', 'Drop', 'over'],
      ['zoom', 'Grow', 'over'],
    ],
  },
  {
    group: 'Wipes',
    items: [
      ['wipe', 'Wipe right', 'over'],
      ['wipe-left', 'Wipe left', 'over'],
      ['wipe-up', 'Wipe up', 'over'],
      ['wipe-down', 'Wipe down', 'over'],
      ['diagonal', 'Diagonal', 'over'],
      ['clock', 'Clock', 'over'],
      ['doors', 'Doors', 'over'],
      ['split', 'Split', 'over'],
      ['blinds', 'Blinds', 'over'],
      ['vertical-blinds', 'Tall blinds', 'over'],
      ['checker', 'Checker', 'over'],
    ],
  },
  {
    group: 'Shapes',
    items: [
      ['iris', 'Circle', 'over'],
      ['diamond', 'Diamond', 'over'],
      ['heart', 'Heart', 'over'],
      ['star', 'Star', 'over'],
    ],
  },
  {
    group: 'Digital',
    items: [
      ['glitch', 'Glitch', 'cut'],
      ['pixelate', 'Pixels', 'cut'],
      ['color-split', 'Color split', 'cut'],
    ],
  },
]
const rows = new Map<string, [string, Kind]>(
  catalog.flatMap((g) => g.items.map(([id, name, kind]) => [id, [name, kind]] as const)),
)
export const transitionName = (id?: Transition) => rows.get(id || '')?.[0] || 'None'
export const kindOf = (id: Transition): Kind => rows.get(id)?.[1] || 'over'
export type Side = 'in' | 'out'

const tau = 2 * Math.PI
// Repeatable noise, so a frame looks the same on every pass and in the export.
export const noise = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return v - Math.floor(v)
}
const cells = Array.from({ length: 48 * 27 }, (_, n) => noise(n))
function shape(ctx: Ctx, name: 'heart' | 'star' | 'diamond', x: number, y: number, r: number) {
  if (name === 'diamond') {
    for (const [u, v] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ])
      ctx.lineTo(x + u * r, y + v * r)
  } else if (name === 'star')
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * tau - Math.PI / 2,
        q = k % 2 ? r * 0.45 : r
      ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q)
    }
  else {
    ctx.moveTo(x, y + r)
    ctx.bezierCurveTo(x - r * 1.5, y - r * 0.05, x - r * 0.85, y - r * 1.15, x, y - r * 0.42)
    ctx.bezierCurveTo(x + r * 0.85, y - r * 1.15, x + r * 1.5, y - r * 0.05, x, y + r)
  }
  ctx.closePath()
}
const moves: Partial<Record<Transition, [number, number]>> = {
  slide: [1, 0],
  'slide-left': [-1, 0],
  'slide-up': [0, -1],
  'slide-down': [0, 1],
  'push-right': [1, 0],
  'push-left': [-1, 0],
  'push-up': [0, -1],
  'push-down': [0, 1],
}
/** Where a clip is in its own transition, from 0 (gone) to 1 (fully there). */
function progress(i: Item, t: number, side: Side) {
  const name = side === 'in' ? i.transitionIn : i.transitionOut,
    length = side === 'in' ? i.fadeIn : i.fadeOut
  if (!name || name === 'none' || !length) return
  const at = local(i, t),
    raw = clamp((side === 'in' ? at : i.duration - at) / length, 0, 1)
  return raw < 1 ? { name, raw } : undefined
}
/** Transitions that only move, fade or clip a layer as it is drawn. */
export function transition(ctx: Ctx, d: Pick<Doc, 'width' | 'height'>, i: Item, t: number) {
  const { width: w, height: h } = d
  for (const side of ['in', 'out'] as const) {
    const now = progress(i, t, side)
    if (!now || kindOf(now.name) === 'cut') continue
    const { name } = now,
      amount = ease(now.raw, 'smooth'),
      input = side === 'in'
    if (amount >= 1) continue
    const dir = input ? 1 : -1
    const move = moves[name]
    if (move) ctx.translate(dir * (amount - 1) * w * move[0], dir * (amount - 1) * h * move[1])
    if (name === 'fade') ctx.globalAlpha *= amount
    if (name === 'rise' || name === 'drop') {
      ctx.translate(0, (name === 'rise' ? 1 : -1) * dir * (1 - amount) * i.h * 0.67)
      ctx.globalAlpha *= amount
    }
    if (name === 'zoom') {
      const scale = 0.6 + 0.4 * amount
      ctx.globalAlpha *= amount
      ctx.translate(i.x, i.y)
      ctx.scale(scale, scale)
      ctx.translate(-i.x, -i.y)
    }
    if (name === 'blur') {
      ctx.globalAlpha *= amount
      ctx.filter = 'blur(' + (1 - amount) * 18 + 'px)'
    }
    const path = () => {
      const r = Math.hypot(w, h) / 2
      // A wipe out leaves in the direction that a wipe in arrives.
      const start = (size: number, flip: boolean) => (input !== flip ? 0 : (1 - amount) * size)
      switch (name) {
        case 'doors':
          return ctx.rect((w * (1 - amount)) / 2, 0, w * amount, h)
        case 'split':
          return ctx.rect(0, (h * (1 - amount)) / 2, w, h * amount)
        case 'blinds':
          for (let row = 0; row < 12; row++) ctx.rect(0, (row * h) / 12, w, (h * amount) / 12)
          return
        case 'vertical-blinds':
          for (let row = 0; row < 16; row++) ctx.rect((row * w) / 16, 0, (w * amount) / 16, h)
          return
        case 'wipe':
          return ctx.rect(start(w, false), 0, w * amount, h)
        case 'wipe-left':
          return ctx.rect(start(w, true), 0, w * amount, h)
        case 'wipe-down':
          return ctx.rect(0, start(h, false), w, h * amount)
        case 'wipe-up':
          return ctx.rect(0, start(h, true), w, h * amount)
        case 'diagonal': {
          const x = input ? (w + h) * amount : (w + h) * (1 - amount),
            far = input ? -h : 2 * w + h
          ctx.moveTo(x, 0)
          ctx.lineTo(x - h, h)
          ctx.lineTo(far, h)
          ctx.lineTo(far, 0)
          return
        }
        case 'clock':
          ctx.moveTo(w / 2, h / 2)
          ctx.arc(w / 2, h / 2, r, -Math.PI / 2, -Math.PI / 2 + tau * amount)
          return
        case 'iris':
          return ctx.arc(w / 2, h / 2, r * amount, 0, tau)
        case 'diamond':
        case 'heart':
        case 'star': {
          // Large enough to clear the corners at the end.
          const size = name === 'diamond' ? (w + h) / 2 : r * (name === 'star' ? 2.5 : 2.4)
          return shape(ctx, name, w / 2, h / 2, size * amount)
        }
        case 'checker': {
          const n = Math.max(2, Math.round((w / h) * 5)),
            a = w / n,
            b = h / 5
          for (let y = 0; y < 5; y++)
            for (let x = 0; x < n; x++) {
              const k = clamp(amount * 2 - ((x + y) % 2), 0, 1)
              if (k) ctx.rect(x * a, y * b, a * k, b)
            }
          return
        }
        case 'sprinkle':
          for (let n = 0; n < cells.length; n++)
            if (cells[n] < amount)
              ctx.rect(((n % 48) * w) / 48, (Math.floor(n / 48) * h) / 27, w / 48 + 0.6, h / 27 + 0.6)
          return
        default:
          return false
      }
    }
    ctx.beginPath()
    if (path() !== false) ctx.clip()
  }
}
/** The half of a hidden-cut transition that this clip is in, if any. */
export function cutting(i: Item, t: number) {
  for (const side of ['out', 'in'] as const) {
    const now = progress(i, t, side)
    // Strength rises to 1 at the cut.
    if (now && kindOf(now.name) === 'cut') return { name: now.name, side, k: 1 - now.raw }
  }
}
