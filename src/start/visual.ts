import { blank, item, lane, nano, type Doc, type Item, type Kind, type Source } from '../suite/model'
import { afterglow } from '../photo/demo'
import { memeWords } from '../photo/meme'
import { build } from '../board/Templates'

// Editable starting points. Every picture, clip and song in them is a
// placeholder: Replace media keeps its position, timing and effects.
// Run `npm run template-art` after changing one to redraw its thumbnail.
export type Template = {
  id: string
  name: string
  info: string
  make: () => Doc
  /** The moment to draw in a video's thumbnail. */
  at?: number
  /** It can be built around someone's own picture from the start. */
  design?: 'meme'
}
const mono = { font: 'IBM Plex Mono', weight: 500 } as const
const grotesk = { font: 'Space Grotesk Variable', weight: 640 } as const

function start(kind: Kind, name: string, w: number, h: number, background: string): Doc {
  return { ...blank(kind, w, h), name, background }
}
const text = (name: string, copy: string, x: number, y: number, w: number, h: number, p: Partial<Item>) =>
  item('text', name, { text: copy, x, y, w, h, align: 'left', ...p })
const gradient = (name: string, w: number, h: number, colors: string[], angle = 90) =>
  item('shape', name, { shape: 'gradient', x: w / 2, y: h / 2, w, h, colors, gradientAngle: angle, locked: true })

function albumCover() {
  const d = start('photo', 'Album cover', 2000, 2000, '#1d1531')
  const color = '#fff1dc'
  const label = { ...mono, size: 38, tracking: 4, color: '#4a2145' }
  d.items = [
    gradient('Sky', 2000, 2000, ['#24163f', '#743b73', '#f07f62', '#ffc877']),
    item('shape', 'Sun', {
      shape: 'gradient',
      colors: ['#fff0c4', '#ffb067'],
      gradientAngle: 90,
      x: 1000,
      y: 1060,
      w: 1000,
      h: 1000,
      radius: 500,
    }),
    ...[0, 1, 2, 3, 4, 5].map((k) =>
      item('shape', 'Line ' + (k + 1), {
        shape: 'box',
        x: 1000,
        y: 1150 + k * 70,
        w: 2 * Math.sqrt(500 ** 2 - (90 + k * 70) ** 2) + 6,
        h: 10 + k * 7,
        color: ['#dc6f63', '#e67562', '#ee7c62', '#f28665', '#f39068', '#f59b6b'][k],
      }),
    ),
    text('Title', 'Your title', 1000, 300, 1760, 330, {
      font: 'Bodoni Moda Variable',
      weight: 480,
      size: 280,
      tracking: -10,
      align: 'center',
      color,
    }),
    text('Artist', 'ARTIST NAME', 640, 1850, 960, 70, label),
    text('Details', 'TRACK / 01', 1440, 1850, 800, 70, { ...label, align: 'right' }),
    item('adjust', 'Film grain', { x: 1000, y: 1000, w: 2000, h: 2000, grade: { grain: 14, contrast: 4 } }),
  ]
  return d
}
function gigPoster() {
  const d = start('photo', 'Gig poster', 1600, 2000, '#efe5d2')
  const ink = '#1c1b22',
    red = '#ef4a2f'
  const info = { ...mono, size: 40, color: ink, leading: 1.45 }
  d.items = [
    item('shape', 'Big circle', { shape: 'ellipse', x: 1010, y: 810, w: 1080, h: 1080, color: red }),
    ...[0, 1, 2, 3, 4, 5, 6].map((k) =>
      item('shape', 'Ring ' + (k + 1), {
        shape: 'ellipse',
        x: 1010 - k * 34,
        y: 810 + k * 34,
        w: 940 - k * 128,
        h: 940 - k * 128,
        fill: false,
        outline: 13,
        strokeColor: '#efe5d2',
      }),
    ),
    item('shape', 'Dot', { shape: 'ellipse', x: 1330, y: 1545, w: 210, h: 210, color: '#2f55d4' }),
    text('Headliner', 'BAND\nNAME', 800, 1410, 1400, 640, {
      font: 'Anton',
      weight: 400,
      size: 330,
      leading: 1.02,
      tracking: -4,
      color: ink,
    }),
    item('shape', 'Rule', { shape: 'box', x: 800, y: 1770, w: 1400, h: 8, color: ink }),
    text('When', 'FRIDAY 12 JUNE\nDOORS 7 PM', 450, 1862, 700, 130, info),
    text('Where', 'THE VENUE\n12 STREET, CITY', 1150, 1862, 700, 130, { ...info, align: 'right' }),
    text('Presents', 'LIVE  /  ONE NIGHT ONLY', 800, 130, 1400, 70, info),
  ]
  return d
}
function meme() {
  const d = start('photo', 'Meme', 1200, 1000, '#15121c')
  const src = afterglow()
  d.sources = [src]
  d.items = [
    item('image', 'Photo (replace me)', { source: src.id, x: 600, y: 500, w: 1200, h: 1000, fit: 'cover' }),
    ...memeWords(d),
  ]
  return d
}
function story() {
  const d = start('photo', 'Story', 1080, 1920, '#15121c')
  const src = afterglow()
  d.sources = [src]
  d.items = [
    item('image', 'Photo (replace me)', {
      source: src.id,
      x: 540,
      y: 960,
      w: 1080,
      h: 1920,
      fit: 'cover',
      grade: { warmth: 10, contrast: 8 },
    }),
    gradient('Shade', 1080, 1920, ['#15121c', '#15121c'], 90),
    text('Kicker', 'OUT NOW', 540, 250, 880, 70, { ...mono, size: 38, tracking: 6, color: '#fff3e0' }),
    text('Title', 'Something\nnew is here', 540, 1395, 880, 350, {
      ...grotesk,
      size: 148,
      leading: 1,
      tracking: -7,
      color: '#ffffff',
    }),
    item('shape', 'Button', { shape: 'box', x: 322, y: 1680, w: 444, h: 112, radius: 56, color: '#ffd9a0' }),
    text('Button text', 'Listen now', 322, 1680, 400, 66, {
      ...grotesk,
      size: 46,
      align: 'center',
      color: '#1b1622',
      tracking: -1,
    }),
  ]
  d.items[1] = { ...d.items[1], opacity: 0.34 }
  return d
}
function quote() {
  const d = start('photo', 'Quote post', 1080, 1080, '#d8e6d2')
  const ink = '#17352b'
  d.items = [
    item('shape', 'Card', { shape: 'box', x: 540, y: 540, w: 920, h: 920, radius: 56, color: '#f6f2e6' }),
    item('shape', 'Corner', { shape: 'ellipse', x: 860, y: 230, w: 170, h: 170, color: '#ff8f6b' }),
    text('Quote mark', '“', 230, 280, 220, 260, {
      font: 'Bodoni Moda Variable',
      weight: 700,
      size: 300,
      color: ink,
    }),
    text('Quote', 'Write the line\nyou want people\nto remember.', 540, 560, 760, 360, {
      font: 'Bodoni Moda Variable',
      weight: 480,
      size: 98,
      leading: 1.12,
      tracking: -3,
      color: ink,
    }),
    text('Name', 'YOUR NAME', 540, 878, 760, 50, { ...mono, size: 28, tracking: 3, color: ink }),
  ]
  return d
}
function print() {
  const d = start('photo', 'Photo print', 1600, 2000, '#f4f1ea')
  const src = afterglow()
  d.sources = [src]
  d.items = [
    item('image', 'Photo (replace me)', {
      source: src.id,
      x: 800,
      y: 860,
      w: 1320,
      h: 1440,
      fit: 'cover',
      grade: { fade: 18, warmth: 14, contrast: 10, grain: 12, vignette: 14 },
    }),
    text('Caption', 'A good day', 800, 1745, 1320, 130, {
      font: 'Bodoni Moda Variable',
      italic: true,
      weight: 440,
      size: 104,
      align: 'center',
      color: '#2c2a2b',
    }),
    text('Date', 'SUMMER  /  ROLL 01', 800, 1864, 1320, 50, {
      ...mono,
      size: 28,
      tracking: 4,
      align: 'center',
      color: '#8b8580',
    }),
  ]
  return d
}
function sketchbook() {
  const d = start('photo', 'Drawing', 2400, 1800, '#f3ecdf')
  const curve = (points: [number, number][]) => points.map(([x, y]) => ({ x, y, p: 0.6 }))
  const stroke = (color: string, size: number, points: [number, number][]) => ({
    id: nano(),
    color,
    size,
    opacity: 1,
    softness: 0,
    mode: 'paint' as const,
    points: curve(points),
  })
  // A short sample of the brush, so the page doesn't open completely empty.
  const wave = (y: number, height: number): [number, number][] =>
    Array.from({ length: 90 }, (_, i) => [260 + i * 21, y + Math.sin(i / 7.2) * height + Math.sin(i / 2.9) * height * 0.13])
  const layer = (name: string, strokes: Item['strokes']) =>
    item('draw', name, { x: 1200, y: 900, w: 2400, h: 1800, strokes })
  d.items = [
    layer('Color', [
      stroke('#f7a072', 210, wave(980, 170)),
      stroke('#7cb8b0', 150, wave(1210, 150)),
      stroke('#f2cc6b', 90, wave(760, 160)),
    ]),
    layer('Lines', [stroke('#26242b', 14, wave(900, 172)), stroke('#26242b', 9, wave(1118, 150))]),
  ]
  return d
}

const drift = (): Source => ({
  id: nano(),
  name: 'Drift.webm',
  mime: 'video/webm',
  builtin: 'drift',
  width: 1280,
  height: 720,
  duration: 160 / 24,
  bytes: 8035076,
  hasAudio: false,
})
const signal = (): Source => ({
  id: nano(),
  name: 'Neon Drift.ogg',
  mime: 'audio/ogg',
  builtin: 'signal',
  width: 0,
  height: 0,
  duration: 40 / 3,
  bytes: 235032,
  hasAudio: true,
})
function film(name: string, w: number, h: number) {
  const d = start('video', name, w, h, '#0b0a10')
  const titles = lane('title', 'Titles', '#ffba95'),
    motion = lane('title', 'Motion', '#e798cc'),
    picture = lane('picture', 'Picture'),
    sound = lane('audio', 'Music')
  d.lanes = [titles, motion, picture, sound]
  d.bpm = 144
  return { d, titles, motion, picture, sound }
}
function lyricVideo() {
  const { d, titles, motion, picture, sound } = film('Lyric video', 1920, 1080)
  const song = signal(),
    length = song.duration
  d.sources = [song]
  const lines = ['Your first line', 'goes right here', 'then the hook', 'sing it again']
  const each = length / lines.length
  d.items = [
    item('shape', 'Background', {
      lane: picture.id,
      shape: 'gradient',
      colors: ['#1c1140', '#6c2f77', '#ef6b5a'],
      gradientAngle: 62,
      x: 960,
      y: 540,
      w: 1920,
      h: 1080,
      duration: length,
    }),
    item('motion', 'Ribbon', {
      lane: motion.id,
      motion: 'ribbon',
      x: 960,
      y: 560,
      w: 1920,
      h: 900,
      color: '#ffc9a3',
      opacity: 0.2,
      density: 58,
      intensity: 1,
      rate: 1,
      duration: length,
    }),
    ...lines.map((line, k) =>
      text('Line ' + (k + 1), line, 960, 540, 1700, 420, {
        lane: titles.id,
        ...grotesk,
        size: 210,
        tracking: -10,
        align: 'center',
        color: '#fff7ec',
        start: k * each,
        duration: each,
        transitionIn: k % 2 ? 'rise' : 'blur',
        fadeIn: 0.45,
        transitionOut: 'fade',
        fadeOut: 0.35,
      }),
    ),
    item('audio', 'Song (replace me)', { lane: sound.id, source: song.id, duration: length }),
  ]
  return d
}
function reel() {
  const { d, titles, picture, sound } = film('Vertical reel', 1080, 1920)
  const movie = drift(),
    song = signal()
  d.sources = [movie, song]
  const full = { x: 540, y: 960, w: 1080, h: 1920, fit: 'cover' as const, lane: picture.id, source: movie.id }
  const words = { ...grotesk, lane: titles.id, align: 'center' as const, color: '#ffffff', shadow: 18, shadowColor: '#0b0a10' }
  d.items = [
    item('video', 'Clip 1 (replace me)', { ...full, duration: 3 }),
    item('video', 'Clip 2 (replace me)', { ...full, start: 3, duration: 3, offset: 3, flipX: true }),
    item('video', 'Clip 3 (replace me)', { ...full, start: 6, duration: 4, offset: 1, grade: { hue: 60 } }),
    text('Hook', 'Say the best\nbit first', 540, 560, 960, 380, {
      ...words,
      size: 150,
      leading: 1.02,
      tracking: -7,
      duration: 3,
      transitionOut: 'rise',
      fadeOut: 0.3,
    }),
    text('Caption', 'Then show how it happened', 540, 1420, 860, 220, {
      ...words,
      size: 76,
      tracking: -3,
      start: 3,
      duration: 3,
      transitionIn: 'rise',
      fadeIn: 0.3,
    }),
    text('Ending', 'Follow for\npart two', 540, 900, 960, 380, {
      ...words,
      size: 150,
      leading: 1.02,
      tracking: -7,
      start: 6,
      duration: 4,
      transitionIn: 'zoom',
      fadeIn: 0.4,
      transitionOut: 'fade',
      fadeOut: 0.5,
    }),
    item('audio', 'Song (replace me)', { lane: sound.id, source: song.id, duration: 10, audioOut: 0.8 }),
  ]
  return d
}
function slideshow() {
  const { d, titles, picture, sound } = film('Photo slideshow', 1920, 1080)
  const photo = afterglow(),
    song = signal()
  d.sources = [photo, song]
  const crops: [number, number, number, number][] = [
    [0, 0.08, 1, 0.84],
    [0.36, 0.2, 0.5, 0.42],
    [0.04, 0.42, 0.56, 0.47],
    [0.3, 0.05, 0.62, 0.52],
  ]
  const each = 3
  d.items = [
    ...crops.map((sourceRect, k) =>
      item('image', 'Photo ' + (k + 1) + ' (replace me)', {
        lane: picture.id,
        source: photo.id,
        sourceRect,
        fit: 'cover',
        x: 960,
        y: 540,
        w: 1920,
        h: 1080,
        start: k * each,
        duration: each,
        transitionIn: k ? 'fade' : undefined,
        fadeIn: k ? 0.6 : undefined,
        keys: [
          { id: nano(), at: 0, ease: 'smooth' as const, values: { scale: k % 2 ? 1.14 : 1 } },
          { id: nano(), at: each, ease: 'smooth' as const, values: { scale: k % 2 ? 1 : 1.14 } },
        ],
      }),
    ),
    text('Title', 'Our summer', 960, 500, 1700, 330, {
      lane: titles.id,
      font: 'Bodoni Moda Variable',
      weight: 460,
      size: 250,
      tracking: -8,
      align: 'center',
      color: '#fff6e6',
      shadow: 24,
      shadowColor: '#241624',
      duration: each,
      transitionIn: 'blur',
      fadeIn: 0.6,
      transitionOut: 'fade',
      fadeOut: 0.5,
    }),
    text('The end', 'The end', 960, 540, 1700, 260, {
      lane: titles.id,
      font: 'Bodoni Moda Variable',
      weight: 460,
      italic: true,
      size: 170,
      align: 'center',
      color: '#fff6e6',
      shadow: 24,
      shadowColor: '#241624',
      start: 3 * each,
      duration: each,
      transitionIn: 'fade',
      fadeIn: 0.6,
      transitionOut: 'fade',
      fadeOut: 0.9,
    }),
    item('audio', 'Music (replace me)', {
      lane: sound.id,
      source: song.id,
      duration: 4 * each,
      volume: 0.8,
      audioOut: 1.4,
    }),
  ]
  return d
}
function visualizer() {
  const { d, titles, motion, picture, sound } = film('Music visualizer', 1080, 1080)
  const cover = afterglow(),
    song = signal(),
    length = song.duration
  d.sources = [cover, song]
  const label = { ...mono, lane: titles.id, align: 'center' as const, duration: length }
  d.items = [
    item('image', 'Backdrop', {
      lane: picture.id,
      source: cover.id,
      fit: 'cover',
      x: 540,
      y: 540,
      w: 1240,
      h: 1240,
      duration: length,
      grade: { blur: 44, brightness: -34, saturation: 20 },
    }),
    item('image', 'Cover art (replace me)', {
      lane: motion.id,
      source: cover.id,
      fit: 'cover',
      x: 540,
      y: 420,
      w: 520,
      h: 520,
      radius: 26,
      shadow: 46,
      shadowY: 22,
      shadowColor: '#0c0813',
      duration: length,
    }),
    item('motion', 'Spectrum', {
      lane: titles.id,
      motion: 'spectrum',
      x: 540,
      y: 945,
      w: 760,
      h: 110,
      color: '#ffd4b0',
      density: 64,
      intensity: 1.3,
      duration: length,
    }),
    text('Song title', 'Song title', 540, 768, 900, 110, {
      ...grotesk,
      lane: titles.id,
      size: 78,
      tracking: -3,
      align: 'center',
      color: '#fff8ef',
      duration: length,
    }),
    text('Artist', 'ARTIST NAME', 540, 842, 900, 46, { ...label, size: 26, tracking: 5, color: '#ffd4b0' }),
    item('audio', 'Song (replace me)', { lane: sound.id, source: song.id, duration: length }),
  ]
  // One lane plays one thing at a time, so stacked titles need lanes of their own.
  const details = lane('title', 'Artist', '#f8db7a'),
    meter = lane('title', 'Spectrum', '#e798cc')
  d.lanes = [titles, details, meter, { ...motion, name: 'Cover', type: 'picture' }, picture, sound]
  d.items = d.items.map((i) =>
    i.name === 'Artist' ? { ...i, lane: details.id } : i.type === 'motion' ? { ...i, lane: meter.id } : i,
  )
  return d
}

function moodboard() {
  const d = start('board', 'Moodboard', 1760, 1120, '#202226')
  const src = afterglow()
  d.sources = [src]
  const crop = (name: string, x: number, y: number, w: number, h: number, sourceRect: Item['sourceRect'], rotation = 0) =>
    item('image', name, { source: src.id, x, y, w, h, sourceRect, rotation, fit: 'cover', radius: 14, shadow: 18, shadowY: 10, shadowColor: '#121215' })
  d.items = [
    text('Title', 'The feeling', 520, 90, 900, 110, { ...grotesk, size: 80, tracking: -3, color: '#f5f3ee' }),
    crop('Main picture (replace me)', 420, 430, 700, 500, [0, 0, 1, 1]),
    crop('Detail (replace me)', 960, 370, 320, 380, [0.42, 0.2, 0.3, 0.52], 2),
    crop('Texture (replace me)', 250, 860, 360, 280, [0.02, 0.6, 0.4, 0.38], -2),
    item('palette', 'Colors', {
      x: 760,
      y: 860,
      w: 600,
      h: 190,
      colors: ['#292328', '#745c64', '#b58382', '#ffa477', '#ffd79f'],
      color: '#303339',
    }),
    item('note', 'Words', {
      x: 1400,
      y: 350,
      w: 420,
      h: 340,
      color: '#ffb997',
      text: 'Three words for how it should feel:\n\nwarm\nslow\nshiny',
      size: 28,
      rotation: 1.5,
    }),
    item('note', 'Not this', {
      x: 1400,
      y: 740,
      w: 420,
      h: 260,
      color: '#b9c7ff',
      text: 'What it should not look like…',
      size: 28,
      rotation: -1.5,
    }),
  ]
  return d
}
function storyboard() {
  const d = start('board', 'Storyboard', 1760, 1120, '#3d424f')
  d.items = build(d, 'Song teaser', '16:9', [], 'Storyboard')
  return d
}
function releasePlan() {
  const d = start('board', 'Release plan', 1760, 1120, '#202226')
  const list = (name: string, x: number, color: string, rows: string[]) => [
    item('shape', name + ' bar', { shape: 'box', x, y: 250, w: 480, h: 14, radius: 7, color }),
    item('tasks', name, {
      x,
      y: 540,
      w: 480,
      h: 520,
      color: '#33373f',
      text: rows.join('\n'),
      checks: rows.map(() => false),
      size: 26,
    }),
  ]
  d.items = [
    text('Title', 'Release plan', 580, 90, 1000, 120, { ...grotesk, size: 84, tracking: -3, color: '#f5f3ee' }),
    text('Date', 'OUT ON  /  ADD A DATE', 1290, 100, 620, 60, {
      ...mono,
      size: 28,
      align: 'right',
      color: '#abb5c4',
    }),
    ...list('Song', 320, '#c9f27b', ['Finish the arrangement', 'Record vocals', 'Mix it', 'Listen on headphones', 'Export the master']),
    ...list('Artwork', 840, '#ffb997', ['Collect references', 'Design the cover', 'Make a story version', 'Check the small size']),
    ...list('Video', 1360, '#c4b5ff', ['Sketch the shots', 'Film or gather clips', 'Cut it to the song', 'Export a vertical teaser']),
  ]
  return d
}
function songIdea() {
  const d = start('board', 'Song idea', 1760, 1120, '#202226')
  const part = (name: string, color: string, copy: string, k: number) => {
    const x = 300 + (k % 3) * 520,
      y = 400 + Math.floor(k / 3) * 420
    return item('note', name, { x, y, w: 480, h: 370, color, text: copy, size: 27 })
  }
  d.items = [
    text('Title', 'What is this song about?', 760, 90, 1400, 120, {
      ...grotesk,
      size: 84,
      tracking: -3,
      color: '#f5f3ee',
    }),
    part('Verse 1', '#c9f27b', 'Set the scene. Where are we?', 0),
    part('Chorus', '#ffb997', 'The one line people sing back.', 1),
    part('Verse 2', '#c9f27b', 'What changed since verse 1?', 2),
    part('Bridge', '#c4b5ff', 'Say it a different way.', 3),
    part('Sounds', '#9adcf5', 'Drums, synths and textures to try.', 4),
    part('Songs like this', '#f4d47c', 'References, and what you love about them.', 5),
  ]
  return d
}
function brainstorm() {
  const d = start('board', 'Brainstorm', 1760, 1120, '#202226')
  const center = item('note', 'Big idea', { x: 880, y: 560, w: 460, h: 260, color: '#ffd76e', text: 'Write it here', size: 42 })
  const around: [string, string, number, number, string][] = [
    ['Who is it for?', 'A person you know…', 340, 260, '#ffb997'],
    ['What makes it yours?', 'Something only you would do…', 1420, 260, '#c4b5ff'],
    ['What do you already have?', 'Sketches, sounds, footage…', 340, 860, '#9adcf5'],
    ['What is the first step?', 'Small enough for today…', 1420, 860, '#c9f27b'],
  ]
  const notes = around.map(([name, copy, x, y, color]) =>
    item('note', name, { x, y, w: 420, h: 240, color, text: copy, size: 30 }),
  )
  d.items = [
    center,
    ...notes,
    ...notes.map((n) =>
      item('path', 'Connection', { x: (center.x + n.x) / 2, y: (center.y + n.y) / 2, w: 100, h: 100, from: center.id, to: n.id, outline: 4, arrow: true, color: '#8d92a3' }),
    ),
  ]
  return d
}

export const templates: Record<Kind, Template[]> = {
  photo: [
    { id: 'meme', name: 'Meme', info: 'Your picture, big words on it', make: meme, design: 'meme' },
    { id: 'album-cover', name: 'Album cover', info: 'Square, ready for streaming', make: albumCover },
    { id: 'gig-poster', name: 'Gig poster', info: 'Bold type, date and venue', make: gigPoster },
    { id: 'story', name: 'Story', info: 'A tall post with your photo', make: story },
    { id: 'quote-post', name: 'Quote post', info: 'Words on a square card', make: quote },
    { id: 'photo-print', name: 'Photo print', info: 'A warm film look and a caption', make: print },
    { id: 'drawing', name: 'Drawing', info: 'Paper with color and line layers', make: sketchbook },
  ],
  video: [
    { id: 'lyric-video', name: 'Lyric video', info: 'Big words over a moving color', make: lyricVideo, at: 1.6 },
    { id: 'reel', name: 'Vertical reel', info: 'Three clips, a hook and captions', make: reel, at: 1 },
    { id: 'slideshow', name: 'Photo slideshow', info: 'Slow zooms, fades and a title', make: slideshow, at: 1.5 },
    { id: 'visualizer', name: 'Music visualizer', info: 'Cover art that moves with a song', make: visualizer, at: 3 },
  ],
  board: [
    { id: 'moodboard', name: 'Moodboard', info: 'Pictures, colors and words', make: moodboard },
    { id: 'storyboard', name: 'Storyboard', info: 'Six shots you can send to Video', make: storyboard },
    { id: 'release-plan', name: 'Release plan', info: 'Checklists for song, art and video', make: releasePlan },
    { id: 'song-idea', name: 'Song idea', info: 'Lyrics and sounds, part by part', make: songIdea },
    { id: 'brainstorm', name: 'Brainstorm', info: 'One idea with room to grow', make: brainstorm },
  ],
}
export const artURL = (id: string) => '/art/templates/' + id + '.webp'
