import { type Doc, type Identity } from './model'
import { rgb, colorHex } from './media'
export const kits: Identity[] = [
  {
    name: 'Pulse',
    paper: '#10121b',
    ink: '#eeefe8',
    accent: '#ccff61',
    secondary: '#8067ff',
    display: 'Space Grotesk Variable',
    detail: 'IBM Plex Mono',
    weight: 670,
  },
  {
    name: 'Dusk',
    paper: '#221f29',
    ink: '#fff1dd',
    accent: '#ff9b7e',
    secondary: '#9282b7',
    display: 'Bodoni Moda Variable',
    detail: 'IBM Plex Mono',
    weight: 430,
  },
  {
    name: 'Press',
    paper: '#eee9dc',
    ink: '#17201d',
    accent: '#e94420',
    secondary: '#556584',
    display: 'Anton',
    detail: 'Space Grotesk Variable',
    weight: 400,
  },
  {
    name: 'Iris',
    paper: '#120d21',
    ink: '#fcf0ed',
    accent: '#b4a5fc',
    secondary: '#fe623d',
    display: 'Inter Variable',
    detail: 'IBM Plex Mono',
    weight: 760,
  },
  {
    name: 'Current',
    paper: '#d4e6fc',
    ink: '#073044',
    accent: '#1461ed',
    secondary: '#5ba5fd',
    display: 'Bodoni Moda Variable',
    detail: 'Space Grotesk Variable',
    weight: 620,
  },
  {
    name: 'Signal',
    paper: '#151515',
    ink: '#f5f4ee',
    accent: '#ffc062',
    secondary: '#f24954',
    display: 'Anton',
    detail: 'IBM Plex Mono',
    weight: 400,
  },
]
export const roles = ['paper', 'ink', 'accent', 'secondary'] as const
export const roleNames = { paper: 'Paper', ink: 'Ink', accent: 'Accent', secondary: 'Contrast' }
export function shade(a: string, b: string, t: number) {
  const x = rgb(a),
    y = rgb(b)
  const v = x.map((c, k) => c + (y[k] - c) * t)
  return colorHex(v[0], v[1], v[2])
}
export const swatches = (style: Identity) => roles.map((r) => style[r])
export function chooseStyle(doc: Doc): Identity {
  if (doc.style) return doc.style
  const all = doc.items.filter((i) => !i.hidden)
  const title = all
    .filter((i) => i.type === 'text' || i.type === 'caption')
    .sort((a, b) => (b.size || 0) - (a.size || 0))
  const colors = all.find((i) => i.type === 'palette')?.colors || []
  const paper = doc.background !== 'transparent' ? doc.background : colors[0] || kits[0].paper
  const ink = title[0]?.color || colors[1] || kits[0].ink
  const rest = [
    ...new Set([
      ...colors,
      ...all
        .filter((i) => ['shape', 'path', 'motion', 'note', 'text', 'caption'].includes(i.type))
        .map((i) => i.color),
    ]),
  ].filter((v) => v !== paper && v !== ink)
  return {
    name: doc.name || 'Custom',
    paper,
    ink,
    accent: rest[0] || kits[0].accent,
    secondary: rest[1] || kits[0].secondary,
    display: title[0]?.font || kits[0].display,
    weight: title[0]?.weight || kits[0].weight,
    detail: title.at(-1)?.font || kits[0].detail,
  }
}
export type ApplyStyle = 'Save only' | 'Match colors' | 'Restyle'
export function restyle(doc: Doc, style: Identity, mode: ApplyStyle, only?: string[]) {
  if (mode === 'Save only') return { ...doc, style }
  const old = chooseStyle(doc)
  const colors = new Map(roles.map((k) => [old[k].toLowerCase(), style[k]]))
  const replace = (color: string) => colors.get(color.toLowerCase()) || color
  const body = doc.items.filter((i) => i.type === 'text' || i.type === 'caption')
  const title = Math.max(0, ...body.map((i) => i.size || 48))
  const items = doc.items.map((i) => {
    if (i.locked || doc.lanes.some((q) => q.id === i.lane && q.locked) || (only && !only.includes(i.id)))
      return i
    const next = { ...i }
    for (const key of ['color', 'textBox', 'strokeColor', 'shadowColor'] as const)
      if (i[key]) next[key] = replace(i[key])
    if (i.colors) next.colors = i.colors.map(replace)
    if (i.styles) next.styles = i.styles.map((s) => (s.color ? { ...s, color: replace(s.color) } : s))
    if (mode === 'Restyle') {
      if (i.type === 'palette') next.colors = swatches(style)
      if (i.type === 'text' || i.type === 'caption') {
        const major = (i.size || 48) >= title * 0.58 && i.type !== 'caption'
        next.font = major ? style.display : style.detail
        next.weight = major ? style.weight : 500
        if (!colors.has(i.color.toLowerCase())) next.color = style.ink
      }
      if (i.type === 'motion' || i.type === 'path') next.color = style.accent
      if (i.type === 'shape' && !colors.has(i.color.toLowerCase())) next.color = style.secondary
    }
    return next
  })
  return {
    ...doc,
    style,
    items,
    background:
      only || doc.background === 'transparent'
        ? doc.background
        : mode === 'Restyle'
          ? style.paper
          : replace(doc.background),
  }
}
