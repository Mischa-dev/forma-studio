import { tone } from '../suite/paper'
import type { BlendMode, Color, EffectSolidGradient, Layer, LayerEffectsInfo, LayerEffectShadow } from 'ag-psd'
import { type Effects, type Item, blends, clamp, layerBlends } from '../suite/model'
import { colorHex } from '../suite/media'
import { effect, fillOf, hasEffects } from '../suite/effectModel'
import { rotate } from '../suite/geometry'

export const psdBlend = (blend: Item['blend']): BlendMode =>
  blend === 'source-over'
    ? 'normal'
    : blend === 'lighter'
      ? 'linear dodge'
      : (blend.replaceAll('-', ' ') as BlendMode)
export function formaBlend(psd?: string): Item['blend'] {
  if (psd === 'linear dodge') return 'lighter'
  return layerBlends.find((m) => m.replaceAll('-', ' ') === psd) || 'source-over'
}
/** Effects blend inside their layer, in the modes that browsers have. */
const effectBlend = (psd?: string) => blends.find((m) => m === formaBlend(psd)) || 'source-over'
const px = (value: number) => ({ units: 'Pixels' as const, value })
const paint = (hex: string) => {
  const [r, g, b] = tone(hex).map(Math.round)
  return { r, g, b }
}
/** The same effects as Photoshop settings, so they can still be changed there. */
export function writeEffects(i: Item): Pick<Layer, 'effects' | 'fillOpacity'> {
  const live = hasEffects(i)
  if (!live && !i.shadow) return {}
  const e = live ? i.effects : undefined,
    k = i.scale
  const on = { enabled: true, present: true, showInDialog: true }
  // Photoshop stores where the light comes from. Forma stores where the shadow falls.
  const cast = (x: number, y: number, size: number, color: string, opacity: number): LayerEffectShadow => ({
    ...on,
    color: paint(color),
    opacity,
    blendMode: 'normal',
    size: px(size * k),
    distance: px(Math.hypot(x, y) * k),
    angle: x || y ? (Math.atan2(y, -x) * 180) / Math.PI : 120,
    useGlobalLight: false,
    choke: px(0),
  })
  const out: LayerEffectsInfo = { disabled: false, scale: 1 }
  if (i.shadow)
    out.dropShadow = [
      {
        ...cast(i.shadowX || 0, i.shadowY || 0, i.shadow, i.shadowColor || '#000000', i.shadowOpacity ?? 1),
        layerConceals: true,
      },
    ]
  const inner = effect(e, 'innerShadow')
  if (inner) out.innerShadow = [cast(inner.x, inner.y, inner.size, inner.color, inner.opacity)]
  const glow = effect(e, 'glow')
  if (glow)
    out.outerGlow = {
      ...on,
      color: paint(glow.color),
      opacity: glow.opacity,
      blendMode: 'normal',
      size: px(glow.size * k),
      choke: px(glow.spread * 100),
      technique: 'softer',
      range: 0.5,
    }
  const inside = effect(e, 'innerGlow')
  if (inside)
    out.innerGlow = {
      ...on,
      color: paint(inside.color),
      opacity: inside.opacity,
      blendMode: 'normal',
      size: px(inside.size * k),
      choke: px(0),
      source: 'edge',
      technique: 'softer',
      range: 0.5,
    }
  const outline = effect(e, 'outline')
  if (outline)
    out.stroke = [
      {
        ...on,
        color: paint(outline.color),
        opacity: outline.opacity,
        blendMode: 'normal',
        fillType: 'color',
        size: px(outline.size * k),
        position: outline.position.toLowerCase() as 'inside' | 'center' | 'outside',
      },
    ]
  const bevel = effect(e, 'bevel')
  if (bevel)
    out.bevel = {
      ...on,
      style: 'inner bevel',
      technique: 'smooth',
      direction: bevel.sunken ? 'down' : 'up',
      size: px(bevel.size * k),
      soften: px(bevel.soften * k),
      strength: Math.round(bevel.depth * 100),
      angle: bevel.angle,
      altitude: bevel.altitude,
      useGlobalLight: false,
      highlightColor: paint(bevel.light),
      highlightOpacity: bevel.lightOpacity,
      highlightBlendMode: 'normal',
      shadowColor: paint(bevel.shade),
      shadowOpacity: bevel.shadeOpacity,
      shadowBlendMode: 'normal',
    }
  const gradient = effect(e, 'gradient')
  if (gradient) {
    const stops = [...gradient.stops].sort((a, b) => a.pos - b.pos)
    out.gradientOverlay = [
      {
        ...on,
        blendMode: psdBlend(gradient.blend),
        opacity: gradient.opacity,
        type: gradient.kind === 'Radial' ? 'radial' : 'linear',
        angle: turn(gradient.angle, i, false),
        align: true,
        scale: 1,
        reverse: false,
        dither: false,
        offset: { x: 0, y: 0 },
        gradient: {
          name: 'Forma',
          type: 'solid',
          smoothness: 0,
          colorStops: stops.map((s) => ({ color: paint(s.color), location: s.pos, midpoint: 0.5 })),
          opacityStops: stops.map((s) => ({ opacity: s.alpha, location: s.pos, midpoint: 0.5 })),
        },
      },
    ]
  }
  return { effects: out, ...(live && fillOf(i) < 1 ? { fillOpacity: fillOf(i) } : {}) }
}
/** Gradients turn with a layer in Forma, and stay with the canvas in Photoshop. */
function turn(angle: number, i: Item, read: boolean) {
  let a = read ? angle + i.rotation : angle
  if (i.flipX) a = 180 - a
  if (i.flipY) a = -a
  if (!read) a -= i.rotation
  a %= 360
  return a > 180 ? a - 360 : a <= -180 ? a + 360 : a
}
export function hex(c: Color | undefined, fallback: string) {
  return c && 'r' in c ? colorHex(c.r, c.g, c.b) : fallback
}
const between = (n: number | undefined, fallback: number, min = 0, max = 1) =>
  clamp(Number.isFinite(n) ? n! : fallback, min, max)
/** Forma's version of a Photoshop layer's effects, and how many have no match. */
export function readEffects(l: Layer, i: Item): { patch: Partial<Item>; count: number; skipped: number } {
  const info = l.effects,
    patch: Partial<Item> = {},
    e: Effects = {}
  let count = 0,
    skipped = 0
  const k = (info?.scale || 1) / i.scale
  const size = (v: { value: number } | undefined, fallback = 0) => clamp((v?.value ?? fallback) * k, 0, 1000)
  const offset = (v: LayerEffectShadow) => {
    const p = rotate((v.distance?.value || 0) * k, 0, -(v.angle ?? 120))
    return { x: clamp(-p.x, -10000, 10000), y: clamp(-p.y, -10000, 10000) }
  }
  // Photoshop allows several of some effects. The first one that is on is kept.
  const first = <T extends { enabled?: boolean }>(rows: T | T[] | undefined) => {
    const on = (Array.isArray(rows) ? rows : rows ? [rows] : []).filter((v) => v.enabled)
    skipped += Math.max(0, on.length - 1)
    if (on.length) count++
    return on[0]
  }
  if (info && !info.disabled) {
    const drop = first(info.dropShadow)
    if (drop) {
      const { x, y } = offset(drop)
      Object.assign(patch, {
        shadow: Math.max(0.01, size(drop.size)),
        shadowColor: hex(drop.color, '#000000'),
        shadowOpacity: between(drop.opacity, 1),
        shadowX: x,
        shadowY: y,
      })
    }
    const inner = first(info.innerShadow)
    if (inner)
      e.innerShadow = {
        color: hex(inner.color, '#000000'),
        opacity: between(inner.opacity, 1),
        size: size(inner.size),
        ...offset(inner),
      }
    const glow = first(info.outerGlow)
    if (glow)
      e.glow = {
        color: hex(glow.color, '#ffffff'),
        opacity: between(glow.opacity, 1),
        size: size(glow.size),
        spread: between((glow.choke?.value || 0) / 100, 0),
      }
    const inside = first(info.innerGlow)
    if (inside)
      e.innerGlow = {
        color: hex(inside.color, '#ffffff'),
        opacity: between(inside.opacity, 1),
        size: size(inside.size),
      }
    const stroke = first(info.stroke)
    if (stroke) {
      const from = stroke.gradient?.type === 'solid' ? stroke.gradient.colorStops[0]?.color : undefined
      e.outline = {
        color: hex(stroke.color || from, '#000000'),
        opacity: between(stroke.opacity, 1),
        size: size(stroke.size, 1),
        position: stroke.position === 'inside' ? 'Inside' : stroke.position === 'center' ? 'Center' : 'Outside',
      }
    }
    const bevel = first(info.bevel)
    if (bevel)
      e.bevel = {
        size: size(bevel.size),
        soften: size(bevel.soften),
        depth: between((bevel.strength ?? 100) / 100, 1, 0.01, 10),
        angle: between(bevel.angle, 120, -360, 360),
        altitude: between(bevel.altitude, 30, 0, 90),
        ...(bevel.direction === 'down' ? { sunken: true } : {}),
        light: hex(bevel.highlightColor, '#ffffff'),
        lightOpacity: between(bevel.highlightOpacity, 0.75),
        shade: hex(bevel.shadowColor, '#000000'),
        shadeOpacity: between(bevel.shadowOpacity, 0.75),
      }
    const ramp = first(info.gradientOverlay),
      solid = first(info.solidFill)
    if (ramp && ramp.gradient?.type === 'solid' && ramp.gradient.colorStops.length) {
      const stops = gradientStops(ramp.gradient, !!ramp.reverse)
      e.gradient = {
        kind: ramp.type === 'radial' ? 'Radial' : 'Linear',
        angle: turn(ramp.angle ?? 90, i, true),
        opacity: between(ramp.opacity, 1),
        blend: effectBlend(ramp.blendMode),
        stops,
      }
      // One overlay covers both, and a color overlay sits on top in Photoshop.
      if (solid) skipped++
    } else if (ramp) skipped++
    if (solid && (!e.gradient || (solid.opacity ?? 1) === 1)) {
      const color = hex(solid.color, '#000000')
      e.gradient = {
        kind: 'Linear',
        angle: 90,
        opacity: between(solid.opacity, 1),
        blend: effectBlend(solid.blendMode),
        stops: [
          { pos: 0, color, alpha: 1 },
          { pos: 1, color, alpha: 1 },
        ],
      }
    }
    for (const other of [info.satin, info.patternOverlay]) if (other?.enabled) skipped++
  }
  if (l.fillOpacity !== undefined && l.fillOpacity < 1) e.fill = clamp(l.fillOpacity, 0, 1)
  if (Object.keys(e).length) patch.effects = e
  return { patch, count, skipped }
}
function gradientStops(g: EffectSolidGradient, reverse: boolean) {
  const alphas = [...g.opacityStops].sort((a, b) => a.location - b.location)
  const alphaAt = (at: number) => {
    const n = alphas.findIndex((s) => s.location >= at)
    if (n < 0) return alphas.at(-1)?.opacity ?? 1
    if (!n) return alphas[0].opacity
    const a = alphas[n - 1],
      b = alphas[n]
    return a.opacity + ((b.opacity - a.opacity) * (at - a.location)) / (b.location - a.location || 1)
  }
  const stops = g.colorStops
    .slice(0, 32)
    .map((s) => ({
      pos: clamp(reverse ? 1 - s.location : s.location, 0, 1),
      color: hex(s.color, '#000000'),
      alpha: clamp(alphaAt(s.location), 0, 1),
    }))
    .sort((a, b) => a.pos - b.pos)
  return stops.length > 1 ? stops : [stops[0], { ...stops[0], pos: 1 }]
}
