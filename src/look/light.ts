// The light theme is worked out from the dark one. Every color keeps its hue and the contrast it
// has against the background, so text that is easy to read in the dark stays easy to read in the
// light, and a new color in a stylesheet never needs a second value.
type RGB = [number, number, number]
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const luminance = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** The usual dark background and the light one that takes its place. */
const dark = 0.0076,
  paper = 0.93
/** Strong colors stop here, where white text on them and they on white both read well. */
const strongest = 0.088

function toLab([r, g, b]: RGB) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return {
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  }
}
function fromLab(light: number, a: number, b: number): RGB {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}
const fits = (c: RGB) => c.every((v) => v > -0.0005 && v < 1.0005)
/** The most colorful shade of a hue at one lightness that a screen can show. */
function shade(light: number, a: number, b: number) {
  let low = 0,
    high = 1
  if (fits(fromLab(light, a, b))) return fromLab(light, a, b)
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2
    if (fits(fromLab(light, a * mid, b * mid))) low = mid
    else high = mid
  }
  return fromLab(light, a * low, b * low)
}
function parse(hex: string) {
  let h = hex.slice(1)
  if (h.length < 5) h = [...h].map((x) => x + x).join('')
  return {
    rgb: [0, 2, 4].map((i) => linear(parseInt(h.slice(i, i + 2), 16) / 255)) as RGB,
    alpha: h.slice(6),
  }
}
const cache = new Map<string, string>()
/** The light theme's version of a hex color. Transparency is kept. */
export function lightOf(hex: string): string {
  const known = cache.get(hex)
  if (known) return known
  const { rgb, alpha } = parse(hex)
  const { a, b } = toLab(rgb)
  const y = luminance(rgb),
    strength = Math.min(1, Math.max(0, (Math.hypot(a, b) - 0.045) / 0.05))
  let target = Math.min(1, ((paper + 0.05) * (dark + 0.05)) / (y + 0.05) - 0.05)
  target = Math.max(target, 0.004)
  if (target < strongest) target += (strongest - target) * strength
  let low = 0,
    high = 1
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2
    if (luminance(shade(mid, a, b)) < target) low = mid
    else high = mid
  }
  const out =
    '#' +
    shade((low + high) / 2, a, b)
      .map((v) =>
        Math.round(Math.min(1, Math.max(0, gamma(Math.max(0, v)))) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('') +
    alpha
  cache.set(hex, out)
  return out
}
const color = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b/gi
/** A shadow stays black on paper, only softer. */
const shadow = (hex: string) => {
  const { alpha } = parse(hex)
  const strength = alpha ? parseInt(alpha, 16) : 255
  return (
    '#1c2030' +
    Math.round(strength * 0.32)
      .toString(16)
      .padStart(2, '0')
  )
}
const dim = (hex: string) => {
  const { rgb, alpha } = parse(hex)
  return luminance(rgb) < 0.02 && !!alpha
}
// Colors that come from someone's own tracks, clips and scenes, handed to the styles as variables.
const own = '(?:color|track|tone|band|hue|fx|ink|pad|take|ci|channel|axis|live|kind|hero-accent)'
const ownColor = new RegExp(`var\\(--${own}(?:, ?[^()]*(?:\\([^()]*\\))?)?\\)`, 'g')
const ownFill = new RegExp(`^var\\(--${own}\\)$|, ?var\\(--${own}\\)$`)
/** True where a block is filled with someone's own color, which is bright in either theme. What is
 * written on it stays dark. */
export const isOwnFill = (property: string, value: string) =>
  /^background(-color)?$/.test(property) && ownFill.test(value)
/** Give one CSS value both of its themes. */
export function bothThemes(property: string, value: string) {
  if (value.includes('light-dark(') || /url\(/i.test(value)) return value
  const shadows = /shadow|^filter$/.test(property)
  let out = value
    .replace(/(?<![\w-])(white|black)(?![\w-])/g, (name) => (name === 'white' ? '#ffffff' : '#000000'))
    .replace(color, (hex) => {
      // A dark line drawn inside a control is a shadow too.
      const light = shadows && dim(hex) ? shadow(hex) : lightOf(hex)
      return light.toLowerCase() === hex.toLowerCase() ? hex : `light-dark(${light}, ${hex})`
    })
  // Text, icons and outlines in someone's own color are deepened until they read on white.
  if (/^(color|fill|stroke|border|outline|box-shadow|text-shadow|filter|text-decoration|caret|accent)/.test(property))
    out = out.replace(ownColor, (name) => `light-dark(oklch(from ${name} min(l, 0.48) c h), ${name})`)
  return out
}
