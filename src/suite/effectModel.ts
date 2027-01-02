import { faded, isWide } from './paper'
import { type Effects, type EffectName, type Item, effectNames, clamp } from './model'

// Layer effects are drawn from the finished pixels of a layer each time, so
// the layer underneath stays editable and nothing is baked in.
export const effectLabels: Record<EffectName, string> = {
  outline: 'Outline',
  glow: 'Outer glow',
  innerGlow: 'Inner glow',
  innerShadow: 'Inner shadow',
  bevel: 'Bevel',
  gradient: 'Gradient overlay',
}
/** An effect that is switched on, or nothing. */
export function effect<K extends EffectName>(e: Effects | undefined, key: K) {
  const value = e?.hidden ? undefined : e?.[key]
  return value && !value.off ? value : undefined
}
export function shadowPaint(i: Item) {
  const color = i.shadowColor || '#000000',
    a = Math.round(clamp(i.shadowOpacity ?? 1, 0, 1) * 255)
  return a === 255 ? color : isWide(color) ? faded(color, a / 255) : color + a.toString(16).padStart(2, '0')
}
export const fillOf = (i: Item) => (i.effects?.hidden ? 1 : (i.effects?.fill ?? 1))
export const hasEffects = (i: Item) =>
  !!i.effects && i.type !== 'adjust' && (fillOf(i) < 1 || effectNames.some((key) => effect(i.effects, key)))

/** Light letters or a light shape, where a white outline couldn't be seen. */
const pale = (i: Item) => ['text', 'shape', 'path'].includes(i.type) && isPale(i.color)
export function isPale(color = '') {
  const hex = /^#([0-9a-f]{6})/i.exec(color)?.[1]
  if (!hex) return false
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6
}
/** Starting values that suit the size of a layer. */
export function newEffect<K extends EffectName>(key: K, i: Item): NonNullable<Effects[K]> {
  const n = i.type === 'text' ? (i.size || 48) * 0.9 : Math.min(i.w, i.h) * 0.6
  const size = (part: number) => clamp(Math.round(n * part), 1, 200)
  const all: { [N in EffectName]: NonNullable<Effects[N]> } = {
    outline: { color: pale(i) ? '#000000' : '#ffffff', opacity: 1, size: size(0.05), position: 'Outside' },
    glow: { color: '#ffd27a', opacity: 0.85, size: size(0.3), spread: 0.1 },
    innerGlow: { color: '#fff1c4', opacity: 0.8, size: size(0.15) },
    innerShadow: { color: '#000000', opacity: 0.6, size: size(0.08), x: size(0.03), y: size(0.05) },
    bevel: {
      size: size(0.07),
      soften: size(0.01),
      depth: 1,
      angle: 120,
      altitude: 35,
      light: '#ffffff',
      lightOpacity: 0.7,
      shade: '#000000',
      shadeOpacity: 0.55,
    },
    gradient: {
      kind: 'Linear',
      angle: 90,
      opacity: 1,
      blend: 'source-over',
      stops: [
        { pos: 0, color: '#ffb36b', alpha: 1 },
        { pos: 1, color: '#e0457b', alpha: 1 },
      ],
    },
  }
  return all[key] as NonNullable<Effects[K]>
}
/** Effects for a layer whose contents were scaled. */
export function scaleEffects(e: Effects | undefined, k: number): Effects | undefined {
  if (!e || k === 1) return e
  const size = (n: number) => clamp(n * k, 0, 1000),
    at = (n: number) => clamp(n * k, -10000, 10000)
  const out = { ...e }
  if (e.outline) out.outline = { ...e.outline, size: size(e.outline.size) }
  if (e.glow) out.glow = { ...e.glow, size: size(e.glow.size) }
  if (e.innerGlow) out.innerGlow = { ...e.innerGlow, size: size(e.innerGlow.size) }
  if (e.innerShadow)
    out.innerShadow = {
      ...e.innerShadow,
      size: size(e.innerShadow.size),
      x: at(e.innerShadow.x),
      y: at(e.innerShadow.y),
    }
  if (e.bevel) out.bevel = { ...e.bevel, size: size(e.bevel.size), soften: size(e.bevel.soften) }
  return out
}
/** How far an outline reaches past the edge and into the layer. */
export function outlineReach(e: Effects | undefined) {
  const o = effect(e, 'outline')
  if (!o) return { out: 0, in: 0 }
  const part = o.position === 'Center' ? 0.5 : 1
  return { out: o.position === 'Inside' ? 0 : o.size * part, in: o.position === 'Outside' ? 0 : o.size * part }
}
/** Room that effects and the drop shadow need around a layer, in its own units. */
export function effectReach(i: Item) {
  // Plain shadows keep the room they always had.
  const shift = Math.max(Math.abs(i.shadowX || 0), Math.abs(i.shadowY || 0))
  const shadow = i.shadow ? i.shadow * 2 + shift : 0
  if (!hasEffects(i)) return shadow
  const { out } = outlineReach(i.effects),
    glow = effect(i.effects, 'glow')
  return Math.max(shadow ? shadow + out : 0, out, glow ? glow.size * 1.6 : 0)
}
/** How much of a layer around a point can change that point. */
export function effectSpread(i: Item) {
  if (!hasEffects(i)) return effectReach(i)
  const { innerGlow, innerShadow, bevel } = {
    innerGlow: effect(i.effects, 'innerGlow'),
    innerShadow: effect(i.effects, 'innerShadow'),
    bevel: effect(i.effects, 'bevel'),
  }
  return Math.max(
    effectReach(i),
    outlineReach(i.effects).in,
    innerGlow ? innerGlow.size * 1.6 : 0,
    innerShadow ? innerShadow.size * 1.6 + Math.max(Math.abs(innerShadow.x), Math.abs(innerShadow.y)) : 0,
    bevel ? bevel.size + bevel.soften * 2 : 0,
  )
}
