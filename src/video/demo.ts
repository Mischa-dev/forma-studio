import { type Source, type Keyframe, blank, item, lane, nano } from '../suite/model'
import { afterglow } from '../photo/demo'
const length = 160 / 24
const key = (at: number, values: Keyframe['values']): Keyframe => ({ id: nano(), at, ease: 'smooth', values })
export function motionDemo() {
  const d = blank('video', 1280, 720)
  const movie: Source = {
    id: nano(),
    name: 'Drift.webm',
    mime: 'video/webm',
    builtin: 'drift',
    width: 1280,
    height: 720,
    duration: length,
    bytes: 8035076,
    hasAudio: false,
  }
  const audio: Source = {
    id: nano(),
    name: 'Neon Drift.ogg',
    mime: 'audio/ogg',
    builtin: 'signal',
    width: 0,
    height: 0,
    duration: length * 2,
    bytes: 235032,
    hasAudio: true,
  }
  const still = afterglow()
  d.sources = [movie, still, audio]
  d.fps = 24
  d.bpm = 144
  d.name = 'Neon Drift · Visualizer'
  const [graphics, title, picture, sound] = d.lanes
  const fx = lane('title', 'Motion', '#e798cc')
  const insert = lane('picture', 'Cutaways', '#779fed')
  title.type = 'title'
  title.name = 'Titles'
  title.color = '#ffba95'
  graphics.name = 'Typeset'
  graphics.color = '#f8db7a'
  sound.name = 'Soundtrack'
  picture.name = 'Picture'
  d.lanes = [graphics, title, fx, insert, picture, sound]
  const full = { x: 640, y: 360, w: 1280, h: 720 }
  const tint = '#dedbff'
  d.items = [
    item('video', 'Drift 01', {
      ...full,
      source: movie.id,
      lane: picture.id,
      duration: length,
      keys: [key(0, { scale: 1 }), key(length, { scale: 1.25 })],
    }),
    item('video', 'Drift 02', {
      ...full,
      source: movie.id,
      lane: picture.id,
      start: length,
      duration: length,
      flipX: true,
      grade: { hue: 48 },
      fadeOut: 0.6,
      transitionOut: 'fade',
      keys: [key(0, { scale: 1.25 }), key(length, { scale: 1 })],
    }),
    item('image', 'Cutaway', {
      ...full,
      source: still.id,
      lane: insert.id,
      start: 5,
      duration: 10 / 3,
      fit: 'cover',
      fadeIn: 0.6,
      transitionIn: 'iris',
      transitionOut: 'wipe',
      fadeOut: 0.5,
      keys: [key(0, { scale: 1.1 }), key(10 / 3, { scale: 1.52 })],
    }),
    item('audio', 'Neon Drift', { lane: sound.id, duration: length * 2, source: audio.id, audioOut: 0.71 }),
    item('motion', 'Spectrum', {
      lane: fx.id,
      duration: length * 2,
      x: 640,
      y: 637,
      w: 394,
      h: 60,
      color: tint,
      density: 64,
      intensity: 1.32,
      motion: 'spectrum',
      fadeOut: 0.5,
      transitionOut: 'fade',
    }),
    item('text', 'NEON', {
      text: 'NEON',
      lane: title.id,
      x: 228,
      y: 359,
      w: 438,
      h: 236,
      align: 'left',
      font: 'Anton',
      size: 196,
      color: '#faf9ff',
      tracking: -4,
      shadow: 16,
      shadowY: 5,
      shadowColor: '#100c22',
      duration: 5,
      transitionOut: 'rise',
      fadeOut: 0.5,
      keys: [key(0, { x: 278 }), key(5, { x: 304 })],
    }),
    item('text', 'DRIFT', {
      text: 'DRIFT',
      lane: title.id,
      x: 1020,
      y: 359,
      w: 438,
      h: 236,
      align: 'right',
      font: 'Anton',
      size: 196,
      color: '#faf9ff',
      tracking: -4,
      shadow: 16,
      shadowY: 5,
      shadowColor: '#100c22',
      duration: 5,
      transitionOut: 'rise',
      fadeOut: 0.5,
      keys: [key(0, { x: 1002 }), key(5, { x: 976 })],
    }),
    item('text', 'Afterglow', {
      lane: title.id,
      text: 'Afterglow',
      x: 640,
      y: 149,
      w: 1150,
      h: 260,
      font: 'Bodoni Moda Variable',
      size: 143,
      weight: 500,
      color: '#fff6da',
      start: 5,
      duration: 10 / 3,
      transitionIn: 'blur',
      fadeIn: 0.65,
      transitionOut: 'fade',
      fadeOut: 0.65,
    }),
    item('text', 'FMA / 01', {
      text: 'FMA   /   01',
      lane: graphics.id,
      x: 294,
      y: 64,
      w: 465,
      h: 55,
      size: 22,
      align: 'left',
      font: 'IBM Plex Mono',
      tracking: 3,
      color: tint,
      duration: length * 2,
      fadeOut: 0.62,
      transitionOut: 'fade',
    }),
    item('text', '144 BPM', {
      text: '144   BPM',
      lane: graphics.id,
      x: 986,
      y: 64,
      w: 465,
      h: 55,
      size: 22,
      align: 'right',
      font: 'IBM Plex Mono',
      tracking: 3,
      color: tint,
      duration: length * 2,
      fadeOut: 0.62,
      transitionOut: 'fade',
    }),
    item('text', 'NEON DRIFT', {
      lane: title.id,
      text: 'NEON DRIFT',
      font: 'Anton',
      size: 182,
      tracking: -2,
      x: 640,
      y: 360,
      w: 1240,
      h: 288,
      color: '#faf9ff',
      start: 25 / 3,
      duration: 5,
      transitionIn: 'zoom',
      fadeIn: 0.71,
      transitionOut: 'fade',
      fadeOut: 0.73,
    }),
  ]
  d.markers = [
    { id: nano(), name: 'Cutaway', at: 5, color: '#ffaf87' },
    { id: nano(), name: 'Return', at: 25 / 3, color: '#af9aff' },
  ]
  return d
}
