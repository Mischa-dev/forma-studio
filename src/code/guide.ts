// The manual an AI reads before it writes code for Forma. The lists of settings,
// sounds and effects come from the app itself, so they are always up to date.
import { fxCatalog, fxCategories } from '../fx'
import { firstStudio } from '../studioPatches'
import { instrumentEntries, presetEntries } from '../browse'
import { drumPrograms } from '../percussion'
import { factory } from '../orbit/presets'
import { voices } from '../monk/presets'
import { styles } from '../players/styles'
import { designSchema } from '../sdk/design'
import { projectSchema } from '../validate'
import { docSchema, fonts, names, type Workspace } from '../suite/model'
import { elementOf, inner, shapeOf } from './schema'

type Rule = Parameters<typeof inner>[0]
type Def = Record<string, any>

/** One rule in a few characters: 0..1, a|b|c, {…} or […]. */
export function describe(schema: Rule, depth = 3): string {
  const s = inner(schema)
  const d = s._zod.def as Def
  switch (d.type) {
    case 'number': {
      const { minValue: a, maxValue: b, isInt } = s as unknown as { minValue: number | null; maxValue: number | null; isInt: boolean }
      const wide = (n: number | null) => n === null || Math.abs(n) >= 1e6
      const range = wide(a) && wide(b) ? 'number' : (wide(a) ? '' : a) + '..' + (wide(b) ? '' : b)
      return isInt && range !== 'number' ? range + ' whole' : range
    }
    case 'boolean':
      return 'true/false'
    case 'enum':
      return Object.values(d.entries as object).map((v) => (/^[\w-]+$/.test(v) ? v : JSON.stringify(v))).join('|')
    case 'literal':
      return d.values.join('|')
    case 'union':
      return [...new Set(d.options.map((o: Rule) => describe(o, depth)))].join(' or ')
    case 'array':
      return depth ? '[' + describe(d.element, depth) + ', …]' : '[…]'
    case 'tuple':
      return '[' + d.items.map((x: Rule) => describe(x, depth)).join(', ') + ']'
    case 'record':
      return '{ ' + describe(d.keyType) + ': ' + describe(d.valueType, depth) + ' }'
    case 'object':
      return depth ? '{ ' + fields(s, [], depth - 1).join(', ') + ' }' : '{…}'
    case 'string':
      if ((s as any).safeParse('color(display-p3 1 0 0)').success && !(s as any).safeParse('a b').success) return 'color'
      return (s as unknown as { safeParse(v: string): { success: boolean } }).safeParse('#12ab34').success && !(s as any).safeParse('a b').success && !(s as any).safeParse('ab').success ? 'color' : 'text'
  }
  return d.type
}
function fields(schema: Rule, skip: string[], depth = 3) {
  const out: string[] = []
  // Settings that work alike share a line: exposure, blacks and whites: -100..100.
  const alike = new Map<string, string[]>()
  for (const [k, v] of Object.entries(shapeOf(schema) || {})) {
    if (k === 'id' || skip.includes(k)) continue
    const text = describe(v, depth)
    alike.set(text, [...(alike.get(text) || []), k])
  }
  for (const [text, keys] of alike) out.push(keys.join('/') + ': ' + text)
  return out
}
const lines = (schema: Rule, skip: string[] = [], depth = 3) => fields(schema, skip, depth).map((l) => '  ' + l).join('\n')
const row = (schema: Rule, key: string) => elementOf(shapeOf(schema)![key])!

const common = `## How it works
You write plain JavaScript. Forma runs it in a sandbox and turns the result into ordinary, editable work: real tracks, notes, layers, shapes and clips that the person can go on changing by hand. There is no page, network, clock or import. The same code always gives the same result, chance included.

When code runs again, only what changed in the code is changed in the project. Edits people made by hand stay. So keep names steady: a thing is found again by its name.

Give everything a short name that says what it is, such as "Kick" or "Left window". People see these names.
Build with loops, functions and data, not long lists of copies. Aim for finished, detailed work, not a sketch.

## In every workspace
knob('Energy', 0.6, { min: 0, max: 1 }), choice('Mood', ['Warm', 'Cold']), toggle('Rain', true), colorKnob('Accent', '#ff8800') return a value, and give the person a live slider, menu, switch or color for it. Add 3 to 6 for the choices they are most likely to want to play with.
rand(a, b), irand(a, b), chance(p), pick(list), shuffle(list), seed(n), noise(x, y, z) from -1 to 1
range(n) or range(from, to, step), lerp(a, b, t), clamp(v, min, max)
hsl(h, s, l), color(css), mixColor(a, b, t) return '#rrggbb'
print(...) shows a line to you, for checking your work.
wave(name, seconds, (t, i) => sample, { rate }) draws a sound from a formula, up to 30 seconds. Return a number from -1 to 1, or [left, right].
held('name-1a2b3c4d') stands for something long the project already has, such as a recording. Keep these as they are. Never make one up.
Any setting can be given by its own name from the list of settings below. null takes a setting away.
`

const music = () => `# Forma code: Music

${common}
## Time, pitch and loudness
Time is in beats, where one beat is a quarter note. bar(n) is the beat where bar n starts, counting from 1. bars(n) is the length of n bars. Call song() first if the time signature isn't 4/4.
A pitch is a number (60 is middle C) or a name such as 'C4', 'F#3' or 'Bb2'. C4 is 60.
A note is [pitch, start, length, loudness], with the start counted from the beginning of its clip and loudness from 0 to 1.

## Song
song({ name, bpm, key: 'F minor', meter: '4/4', loop: [0, 32], master: 0.9, fx: [...], eq: [...] })
tempo(beat, bpm, { ramp: true }), meterAt(bar, '6/8')
chords(1, 'Fm9 | Dbmaj7 | Ab Eb/G | C7') writes the chord track, one bar for each cell. Session players follow it.
marker('Chorus', bar(9)) names a section. Session players follow these too.

## Tracks
track('Keys', { sound: 'Studio Grand Piano', volume: 0.8, pan: -0.2, fx: [...] }, [clip(...), clip(...)])
A track gets its sound from one of:
  sound: a name from the list of sounds
  kit: a drum kit, for drum tracks
  synth: { base: 'Init', a: { shape: 'Saw' }, hz: 900, … } to design a synth sound from scratch
  sampler: wave(...) or a sample name, to play one recording across the keys
Automation is [[beat, value], …]: automation for volume, from 0 to 1 times the fader, and curves: { cutoff: [...], pan: [...] } from 0 to 1. curve(from, to, a, b) makes a smooth ramp. Both count beats from the start of the song.

## Clips
clip('Verse', { start: bar(1), times: 4 }, notes) plays the notes 4 times. Its length is rounded up to whole bars unless you give a duration. Settings can also follow the notes: clip('Verse', bar(1), notes, { times: 4 }). Reuse a clip's notes by keeping them in a const.
audio('Riser', wave(...), { start, gain, fadeIn }) or audio('Loop', 'name from the sound library', { start })
player('Drummer', 'drums', { start: bar(1), duration: bars(8), style, energy: 0.7 }) is a session musician who writes and performs a part from the chords, markers and other tracks, and rewrites it when they change. Roles: ${Object.entries(styles).map(([role, list]) => role + ' (' + Object.keys(list).join(', ') + ')').join('; ')}. A track with only a player needs no sound.

## Writing notes
mini('c4 [e4 g4]*2 ~ <b4 a4>', { length: 4, cycles: 2, velocity: 0.8, gate: 0.9 }) is Strudel and TidalCycles notation: spaces split a cycle evenly, [ ] nests, < > takes turns, ~ rests, *n repeats, /n slows down, @n lasts longer, , stacks, (3,8) is a Euclidean rhythm, ? plays by chance and :0.5 sets loudness.
drums({ kick: 'x...x...', snare: '....X...', hat: 'xoxoxoxo' }, { step: 0.25, swing: 0.2 }): x hit, X accent, o soft, . rest. mini(text, { drums: true }) reads drum names too.
Drum names: kick, snare, snare2, clap, rim, hat, openhat, pedalhat, lowtom, midtom, hitom, floortom, crash, ride, ridebell, splash, china, cowbell.
chord('Am7', { octave: 3, inversion: 1, open: true, near: 'C4', bass: true }) returns pitches. scale('F minor pentatonic', step, octave) returns a pitch.
strum(chord, start, length, { gap, velocity, up }), arp(chord, { step, length, order: 'up'|'down'|'updown'|'random', gate })
transpose(notes, n), shift(notes, beats), stretch(notes, by), repeat(notes, times, length), reverse(notes), invert(notes, 'C4'), swing(notes, 0.3), humanize(notes, { time: 0.02, level: 0.08 }), euclid(3, 8)
Lists of notes can be nested or joined with [...a, ...b].

## Mixer
bus('Hall', { kind: 'aux', fx: [fx('reverb')] }), then track('Keys', { sends: [send('Hall', 0.3)] })
bus('Drums') is a group. Use it with output: 'Drums'. folder('Rhythm') tidies tracks: folder: 'Rhythm'.
fx('compressor', { threshold: -20 }, { mix: 0.8 }). Settings you leave out keep their usual value.
An older song's compressor, limiter or parallel says exact: false, which keeps the sound it was mixed with. Leave that as it is unless someone asks for the corrected sound, and never write it for a new effect.
eq: [{ type: 'highpass', freq: 90 }, { type: 'peaking', freq: 2500, gain: -3, q: 1.2 }]
duck: { source: 'Kick', depth: 0.7 } dips a track whenever another one plays.
scene('Drop', { bars: 8, slots: { Keys: 'Verse', Drums: 'Beat', Bass: 'hold' } }) for the live view.

## Making it sound good
Give each part its own register and rhythm, and leave space. Write bass lines that lock to the kick, voice chords close together with near, and vary loudness. Build an arrangement with an intro, contrast and an ending, not one loop. Add fills, pickups and automation at section changes. Keep faders around 0.5 to 0.8 so the mix has headroom, cut lows with a highpass on everything but kick and bass, and pan supporting parts. Put reverb on an aux bus.
Prefer the Studio Instruments, which are recordings of real players.

## Sounds
Studio Instruments: ${instrumentEntries.filter((e) => e.patch! >= firstStudio).map((e) => e.name).join(', ')}
Orbit synth: Init, ${factory.map((f) => f.preset.orbit.name).join(', ')}
Voices: ${voices.map((v) => v.preset.monk.name).join(', ')}
More: ${presetEntries.map((e) => e.name).join(', ')}
General MIDI: ${instrumentEntries.filter((e) => e.patch! < firstStudio).map((e) => e.name).join(', ')}
Drum kits: ${drumPrograms.join(', ')}

## Effects
${fxCategories.map((c) => c + '\n' + Object.entries(fxCatalog).filter(([, s]) => s.category === c).map(([type, s]) => '  ' + type + ' { ' + Object.entries(s.params).map(([k, p]) => k + ': ' + p.initial + ' (' + (p.labels ? p.labels.map((l, i) => i + ' ' + l).join(', ') : p.min + '..' + p.max + (p.unit ? ' ' + p.unit : '')) + ')').join(', ') + ' }').join('\n')).join('\n')}

## Settings for synth
${lines(designSchema)}

## Settings of a track
${lines(row(projectSchema, 'tracks'), ['clips', 'zones', 'pads', 'orbit', 'monk', 'plugin', 'fx', 'eq', 'sends', 'automation', 'curves', 'color', 'name', 'folder', 'output'])}
  pads: { 36: { tune: 2, level: 0.8, sample: wave(...) or a name }, … } by drum note, with ${fields(elementOf(shapeOf(row(projectSchema, 'tracks'))!.pads)!, ['sample']).join(', ')}
  zones: [{ sample, root, low, high, soft, hard, articulation, level }] for multisampled instruments
  orbit: the synth, with the same names as synth
  monk: ${describe(shapeOf(row(projectSchema, 'tracks'))!.monk)}
  curves can move: ${describe((inner(shapeOf(row(projectSchema, 'tracks'))!.curves)._zod.def as Def).keyType)}

## Settings of a clip
${lines(elementOf(shapeOf(row(projectSchema, 'tracks'))!.clips)!, ['notes', 'head', 'peaks', 'audio', 'name', 'origin', 'sourceTempos'])}

## Settings of the song
${lines(projectSchema, ['tracks', 'buses', 'folders', 'scenes', 'scripts', 'chords', 'markers', 'tempos', 'meters', 'fx', 'eq'])}
`

const layerSkip = ['name', 'type', 'contours', 'path', 'strokes', 'group', 'groupName', 'nest', 'keys', 'windows', 'section', 'component', 'develop', 'shotLabel', 'lane', 'source', 'maskSource', 'from', 'to', 'sourceRect', 'smart', 'ink', 'strokeInk', 'text']
const visual = (kind: 'photo' | 'video' | 'board') => {
  const item = row(docSchema, 'items')
  return `# Forma code: ${names[kind]}

${common}
## Canvas
canvas({ size: '1600x1600', background: '#102030', name })${kind === 'video' ? " also takes fps, bpm and master. Use '1920x1080', '1080x1920' or '1080x1080'." : ' or background: "transparent". For a picture with richer color, add depth: 16 and gamut: "display-p3". Then a color can also be "color(display-p3 1 0.2 0)".'}
Positions are in pixels from the top left corner. x and y are the CENTER of a layer, and w and h its size. You can also place a layer with left, top, right and bottom, which are distances from those edges of the canvas, as in CSS. left: 0, right: 0 spans the whole width. Layers made later are in front.

## Layers
rect, ellipse, star, triangle, diamond, polygon: rect('Card', { x, y, w, h, radius: 24, fill: '#fff', stroke: '#000', strokeWidth: 2 })
path('Hill', 'M0 900C400 700 900 1000 1600 800V1600H0Z', { fill }) takes any SVG path, drawn in canvas pixels. With view: [24, 24] the path is drawn on a 24 by 24 grid and scaled to w and h, which suits icons.
line('Wire', [[x, y], …], { stroke, strokeWidth })
svg('Logo', '<svg viewBox="…">…</svg>', { x, y, w }) turns a whole SVG drawing into editable layers.
text('Title', 'HELLO', { size: 120, font: 'Anton', weight: 700, color, align: 'center', w, h, tracking, leading })
image('Photo', 'beach.jpg', { x, y, w }) shows a file of this project. Files are listed at the top of the project's code.
pixels('grain', 512, 512, (x, y) => [r, g, b, a]) draws a picture from a formula, with x and y from 0 to 1, colors from 0 to 255 and opacity a from 0 to 1 (leave it out for solid). Use it as the source of an image, for textures, noise, gradients and light. Scale it up with w and h.
adjust('Grade', { exposure: 0.2, contrast: 12, warmth: 15 }) changes the color of everything below it.
group('Tree', () => { … }) keeps the layers made inside it together. Groups can hold groups.
smart('Badge', { width: 600, height: 600, x, y, w, h }, () => { … }) puts layers on a small canvas of their own.
layer(type, name, settings) makes any kind of layer.
fill and stroke take a color, 'none', or a gradient: linear(['#f00', '#00f'], 90) with an angle in degrees, where 0 runs to the right and 90 down, or radial([...]). A stop can be [position, color, alpha].
opacity, blend: 'multiply'|'screen'|'overlay'|…, rotation, shadow (blur) with shadowX, shadowY, shadowColor and shadowOpacity, effects: { glow: { size: 40, color }, outline: true, innerShadow: true, bevel: true, gradient: {…} }, clipBelow: true to show only where the layer below is.
develop on a camera photo is its darkroom setting. Leave it as it is, and use grade to change color.
strokes: [{ color, size, softness: 0.5, opacity, points: [[x, y, pressure], …], brush }] paints on a layer of type 'draw', or on an image. Points are measured from the layer's top left corner.
${
  kind === 'video'
    ? `
## Clips and time
Times are in seconds. Every layer is also a clip: start, duration, fadeIn, fadeOut, transitionIn, transitionOut, looks: ['handheld'], titleReveal: 'Words'.
footage('Walk', 'walk.mp4', { start, duration, offset, speed }) plays a video file, and sound('Music', 'song.mp3' or wave(...), { start, volume }) a sound. offset skips into the file. Sound keeps its pitch at any speed; holdPitch: false lets the pitch move with the speed, like a tape.
motion('Bars', 'spectrum', { … }) draws graphics that move with the sound: spectrum, wave, pulse, orbit, ribbon, particles, bars, timecode, countdown.
caption('Words on screen', start, duration)
keys: animate({ 0: { opacity: 0, y: 700 }, 0.6: { opacity: 1, y: 540 } }) animates x, y, w, h, rotation, scale, opacity and volume. Times count from the start of the clip. Eases: linear, smooth, in, out, hold, such as { 0.6: { y: 540, ease: 'out' } }.
lane('Titles', 'title'), lane('Overlay', 'picture'), lane('Music', 'audio') make tracks. Clips pick a fitting track by themselves, or use lane: 'Overlay'. Tracks listed first are in front. Two clips on one track shouldn't overlap unless one is meant to cover the other.
marker('Drop', 12.5)
Mask or blur part of a picture with windows: [{ shape: 'Ellipse', effect: 'Blur', x: 0.5, y: 0.5, w: 0.3, h: 0.4 }], measured from 0 to 1.
`
    : ''
}${
    kind === 'board'
      ? `
## Cards
note('Idea', 'Text', { color }), tasks('To do', ['First', { name: 'Second', stage: 'Done', due: '2026-01-31', owner }]), palette('Colors', ['#112233', …]), link('Site', 'https://…'), frame('Scene 1', { order: 1, shot: { framing: 'Wide', direction } }), image(...)
connect(a, b, { color }) draws an arrow between two cards: const a = note(…), b = note(…); connect(a, b)
Cards without x and y are laid out in rows. For a clear board, place them yourself with about 60 pixels between them, and use frames and headings to make sections.
`
      : ''
  }
style({ name, paper, ink, accent, secondary, display, detail, weight }) sets the project's colors and fonts. artboard('Story', { x, y, w, h }) adds a page.
Fonts: ${fonts.join(', ')}, or any font already in the project.

## Making it look good
Choose a small palette and one clear focus. Use layers of depth: background, middle, front, with light that comes from one side. Combine many simple shapes, gradients, soft shadows and a little texture. Vary size, spacing and angle with rand and noise so nothing looks stamped. Keep text large, readable and away from the edges. Look at the result, then refine it.

## Settings of a layer
${lines(item, layerSkip, 2)}
  windows: ${describe(elementOf(shapeOf(item)!.windows)!, 1)}
  strokes: ${describe(elementOf(shapeOf(item)!.strokes)!, 2)}
  ink/strokeInk: a gradient

## Settings of the project
${lines(docSchema, ['items', 'sources', 'fonts', 'lanes', 'markers', 'artboards', 'version', 'kind', 'scripts'])}
  lane: ${describe(row(docSchema, 'lanes'))}
  artboard: ${describe(row(docSchema, 'artboards'))}
`
}
const made = new Map<Workspace, string>()
export function guide(kind: Workspace) {
  let text = made.get(kind)
  if (!text) made.set(kind, (text = kind === 'studio' ? music() : visual(kind)))
  return text
}
