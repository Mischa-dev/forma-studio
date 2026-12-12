import { item, blank } from '../suite/model'
import { afterglow } from '../photo/demo'
export function mood() {
  const d = blank('board', 1660, 1050)
  d.name = 'Afterglow · Direction'
  const src = afterglow()
  d.sources = [src]
  const photo = item('image', 'Light reference', {
    x: 526,
    y: 430,
    w: 808,
    h: 532,
    source: src.id,
    radius: 20,
    fit: 'cover',
    shadow: 24,
    shadowY: 16,
    shadowColor: '#131215',
  })
  const note = item('note', 'Visual direction', {
    x: 1254,
    y: 308,
    w: 448,
    h: 289,
    color: '#ffb997',
    text: 'Liquid metal against a dark shoreline. Hold the last frame until the reverb disappears.',
    size: 28,
    rotation: 3.4,
  })
  const todo = item('tasks', 'Release checklist', {
    x: 1272,
    y: 742,
    w: 467,
    h: 411,
    color: '#33373f',
    text: 'Bounce the final mix\nChoose cover typography\nCut a 15-second teaser\nMake the vertical version\nListen on headphones',
    checks: [true, true, false, false, false],
    size: 23,
  })
  const title = item('text', 'Afterglow', {
    x: 570,
    y: 89,
    w: 900,
    h: 111,
    font: 'Space Grotesk Variable',
    text: 'Afterglow   /   Direction',
    weight: 640,
    tracking: -2.6,
    size: 77,
    align: 'left',
  })
  const spec = item('text', 'Catalogue', {
    x: 1280,
    y: 89,
    w: 440,
    h: 72,
    font: 'IBM Plex Mono',
    text: '01     —     SINGLE     /     144 BPM',
    size: 19,
    align: 'right',
    color: '#abb5c4',
  })
  const chips = item('palette', 'Sunset palette', {
    x: 526,
    y: 852,
    w: 806,
    h: 190,
    colors: ['#292328', '#745c64', '#b58382', '#ffa477', '#ffd79f'],
    color: '#303339',
  })
  d.items = [
    title,
    spec,
    photo,
    chips,
    note,
    todo,
    item('path', 'Direction', {
      x: 989,
      y: 329,
      w: 98,
      h: 70,
      from: photo.id,
      to: note.id,
      outline: 4,
      arrow: true,
      color: '#a4a7ba',
    }),
  ]
  return d
}
