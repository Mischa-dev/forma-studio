import { item, nano, motions, type Doc, type Item, type Kind } from './model'
import { enclose, bounds } from './geometry'
import { ensureLane } from '../video/timeline'
type Asset = {
  id: string
  name: string
  category: 'Graphic' | 'Type' | 'Motion' | 'Layout'
  tags: string
  only?: Kind
}
export const assets: Asset[] = [
  { id: 'helix', name: 'Helix', category: 'Graphic', tags: 'orbital wireframe ellipse line art' },
  { id: 'eclipse', name: 'Eclipse', category: 'Graphic', tags: 'concentric rings echo optical' },
  { id: 'flare', name: 'Solar flare', category: 'Graphic', tags: 'retro starburst rays poster' },
  { id: 'meter', name: 'Meter', category: 'Graphic', tags: 'sound equalizer waveform' },
  { id: 'weave', name: 'Frequency', category: 'Graphic', tags: 'wave interference lines flowing' },
  { id: 'tunnel', name: 'Tunnel', category: 'Graphic', tags: 'square swirl op art' },
  { id: 'halftone', name: 'Dot screen', category: 'Graphic', tags: 'halftone texture dots' },
  { id: 'signal', name: 'Signal', category: 'Type', tags: 'poster condensed display track cover' },
  { id: 'editorial', name: 'Folio', category: 'Type', tags: 'serif masthead magazine' },
  { id: 'slate', name: 'Time slip', category: 'Type', tags: 'lower third credit subtitle' },
  { id: 'echo', name: 'Afterimage', category: 'Type', tags: 'offset title stack bold' },
  {
    id: 'brief',
    name: 'Creative brief',
    category: 'Layout',
    tags: 'goal audience concept deliverables checklist',
    only: 'board',
  },
  {
    id: 'arrangement',
    name: 'Song map',
    category: 'Layout',
    tags: 'intro verse chorus arrangement beats bars tempo',
    only: 'board',
  },
  {
    id: 'review',
    name: 'Review wall',
    category: 'Layout',
    tags: 'feedback revisions keep change decisions',
    only: 'board',
  },
  {
    id: 'paper-grid',
    name: 'Drafting paper',
    category: 'Graphic',
    tags: 'texture grid vector square millimeter graph blueprint',
  },
  { id: 'twill', name: 'Twill', category: 'Graphic', tags: 'texture textile weave vector fabric lines' },
  ...motions.map((id) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    category: 'Motion' as const,
    tags: 'animated overlay video ' + id,
    only: 'video' as const,
  })),
]
export type AssetOptions = {
  id: string
  font?: Item['font']
  color?: string
  title?: string
  subtitle?: string
  tempo?: number
}
export function placeAsset(source: Doc, time: number, options: AssetOptions) {
  const asset = assets.find((a) => a.id === options.id)
  if (!asset || (asset.only && asset.only !== source.kind)) throw Error('Choose an asset for this workspace.')
  const board = source.kind === 'board',
    film = source.kind === 'video'
  const lane = film ? ensureLane(source, 'title') : undefined
  const doc = lane?.d || source
  const rows: Item[] = []
  const w = board ? 1320 : doc.width,
    h = board ? 750 : doc.height
  const live = board ? doc.items.filter((i) => !i.hidden && !i.from) : []
  const box = live.length ? enclose(live.map(bounds)) : null
  const cx = box ? box.x + box.w + w / 2 + 80 : doc.width / 2,
    cy = box ? box.y + h / 2 : doc.height / 2
  const color = options.color || '#e1ff6b',
    title = options.title?.trim() || 'FORMA',
    sub = options.subtitle?.trim() || 'STUDIO   /   01'
  const group = board || film ? undefined : nano()
  function add(
    type: Item['type'],
    label: string,
    x: number,
    y: number,
    width: number,
    height: number,
    p: Partial<Item> = {},
  ) {
    const row = item(type, label, {
      x: cx + x,
      y: cy + y,
      w: width,
      h: height,
      color,
      group,
      lane: lane?.track.id,
      start: film ? time : 0,
      ...p,
    })
    if (film && type !== 'motion') {
      const delay = Math.min(0.65, rows.length * 0.025)
      row.keys = [
        { id: nano(), at: delay, ease: 'out', values: { opacity: 0, y: row.y + h * 0.05 } },
        { id: nano(), at: delay + 0.45, ease: 'smooth', values: { opacity: row.opacity, y: row.y } },
      ]
    }
    rows.push(row)
  }
  const u = Math.min(w, h),
    id = asset.id
  const shape = (x: number, y: number, width: number, height: number, p: Partial<Item> = {}) =>
    add('shape', asset.name, x, y, width, height, { shape: 'box', ...p })
  if (asset.category === 'Motion') {
    const full = ['ribbon', 'particles'].includes(id)
    add('motion', asset.name, 0, 0, full ? w : w * 0.72, full ? h : h * 0.46, {
      motion: id as Item['motion'],
      density: 58,
      intensity: 1,
      rate: 1,
    })
  } else if (asset.category === 'Graphic') {
    const outline = { fill: false, outline: Math.max(1, u * 0.0045), strokeColor: color }
    if (id === 'paper-grid') {
      const step = u * 0.043
      for (let n = -8; n <= 8; n++) {
        const line = Math.max(1, u * (n % 4 === 0 ? 0.0024 : 0.001))
        const opacity = n % 4 === 0 ? 0.88 : 0.4
        shape(n * step, 0, line, 16 * step, { opacity })
        shape(0, n * step, 16 * step, line, { opacity })
      }
    } else if (id === 'twill') {
      for (let row = 0; row < 8; row++)
        for (let col = 0; col < 10; col++) {
          shape((col - 4.5) * u * 0.064, (row - 3.5) * u * 0.064, u * 0.075, u * 0.018, {
            rotation: col % 2 ? 45 : -45,
            opacity: (col + row) % 3 === 0 ? 0.45 : 0.94,
          })
        }
    } else if (id === 'halftone') {
      for (let y = -4; y <= 4; y++)
        for (let x = -6; x <= 6; x++) {
          const s = u * 0.052 * (0.56 + 0.43 * Math.cos(Math.hypot(x, y) * 0.85))
          shape(u * x * 0.058, u * y * 0.058, s, s, { shape: 'ellipse' })
        }
    } else
      for (let j = 0; j < 22; j++) {
        const t = j / 21
        if (id === 'flare') shape(0, 0, u * (j % 2 ? 0.53 : 0.78), u * 0.014, { rotation: (j * 180) / 22 })
        if (id === 'meter')
          shape(
            (t - 0.5) * w * 0.76,
            0,
            w * 0.023,
            u * (0.04 + 0.44 * Math.abs(Math.sin(j * 0.75)) * Math.sin(t * Math.PI)),
            { radius: u * 0.02 },
          )
        if (id === 'helix')
          shape(0, 0, u * 0.245, u * 0.7, { shape: 'ellipse', ...outline, rotation: (j * 180) / 22 })
        if (id === 'tunnel')
          shape(0, 0, u * (0.1 + t * 0.52), u * (0.1 + t * 0.52), { ...outline, rotation: j * 4.8 })
        if (id === 'eclipse')
          shape(0, (t - 1) * u * 0.11, u * (0.13 + t * 0.64), u * (0.13 + t * 0.64), {
            shape: 'ellipse',
            ...outline,
          })
        if (id === 'weave') {
          const width = w * 0.77,
            height = h * 0.48
          add('path', 'Frequency', 0, 0, width, height, {
            ...outline,
            path: Array.from({ length: 100 }, (_, k) => ({
              x: (k / 99) * width,
              y: height * (0.5 + Math.sin(k * 0.095 + t * 2.75) * 0.34 + (t - 0.5) * 0.25),
            })),
          })
        }
      }
  } else if (asset.category === 'Type') {
    const low = id === 'slate',
      serif = id === 'editorial',
      base = low ? h * 0.27 : 0
    const align = low ? 'left' : 'center'
    const size = Math.max(
      1,
      Math.min(((w * 0.88) / Math.max(3, title.length)) * (serif ? 1 : 1.25), h * (low ? 0.106 : 0.23)),
    )
    if (low) shape(0, base, w * 0.95, size * 2.65, { color: '#101114', opacity: 0.9 })
    if (id === 'signal') shape(0, base - size * 0.81, w * 0.84, u * 0.005)
    for (let j = id === 'echo' ? 3 : 0; j >= 0; j--)
      add('text', title, 0, base + (j * 0.084 - 0.22) * size, w * 0.87, size * 1.34, {
        text: title,
        font: options.font ?? (serif ? 'Bodoni Moda Variable' : low ? 'Space Grotesk Variable' : 'Anton'),
        weight: serif ? 700 : low ? 600 : 400,
        size,
        opacity: j ? 0.18 : 1,
        align,
      })
    const detail = Math.max(1, Math.min(size * 0.27, ((w * 0.83) / Math.max(1, sub.length)) * 1.42))
    add('text', sub, 0, base + size * 0.64, w * 0.87, detail * 1.7, {
      text: sub,
      size: detail,
      font: 'IBM Plex Mono',
      tracking: detail * 0.11,
      align,
    })
  } else {
    const song = id === 'arrangement',
      review = id === 'review'
    const sections = song
      ? ['Intro', 'Verse', 'Hook', 'Verse', 'Hook', 'Outro']
      : review
        ? ['Keep', 'Revise', 'Decide']
        : ['Purpose', 'Audience', 'Deliverables']
    const notes = song
      ? [
          'Establish motif',
          'Leave space for voice',
          'Bring in full drums',
          'Change one texture',
          'Double the hook',
          'Resolve motif',
        ]
      : review
        ? ['What works?', 'Where does it drag?', 'What needs a decision?']
        : ['What should change?', 'Who is this for?', 'Master\nArtwork\nCredits']
    const bpm = options.tempo || doc.bpm

    add('text', asset.name, 0, -250, w, 95, {
      text: options.title || asset.name,
      font: 'Space Grotesk Variable',
      size: 49,
      weight: 650,
      align: 'left',
    })
    sections.forEach((section, j) => {
      const step = w / sections.length,
        x = step * (j + 0.5) - w / 2
      add('note', section, x, -72, step - 16, 204, { text: song ? '' : section, color, size: song ? 22 : 26 })
      const tasks = !song && !review && j === 2
      add(tasks ? 'tasks' : 'note', section + ' details', x, 193, step - 16, 260, {
        text: j === 0 && options.subtitle ? options.subtitle : notes[j],
        size: 22,
        color: tasks ? '#282b33' : '#e5e2d9',
        checks: tasks ? [false, false, false] : undefined,
      })
    })
    if (song) {
      sections.forEach((_, j) => {
        const head = rows[1 + 2 * j]
        head.section = {
          map: rows[0].id,
          slot: String(j).padStart(8, '0') + ':' + head.id,
          detail: rows[2 + 2 * j].id,
          bars: j === 0 || j === 5 ? 4 : 8,
          numerator: 4,
          denominator: 4,
          bpm,
        }
      })
    }
  }
  return { doc: { ...doc, items: [...doc.items, ...rows] }, rows, asset }
}
